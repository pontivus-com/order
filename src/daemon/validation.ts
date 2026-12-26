import { canonicalJson } from "../core/canonical.ts";
import {
  type Approval,
  type EvidenceRef,
  type ExecutionTask,
  type GateId,
  type RepositoryPath,
  type Run,
  type RunEvent,
  type RunEventPayload,
  type RunId,
  repositoryPathNamesAgentInstruction,
  type ValidationStage,
} from "../core/contracts.ts";
import {
  dependencyIsSatisfied,
  isDeterministicTaskBlockFailure,
  signedOperationCarrierIsAdmitted,
} from "../core/execution.ts";
import { processSettlementUnproved, runVerificationGate } from "../shell/process.ts";
import { repositoryPatternMatches, resolveGovernanceGateIds } from "../shell/project.ts";
import { isRepositoryUnavailableFailure, proveRepositoryRoot, resolveHeadCommit } from "../shell/repository.ts";
import { workspacePathForRun } from "../shell/runtime.ts";
import { withTransaction } from "../shell/sqlite.ts";
import {
  canonicalTasksForApproval,
  currentMaterialFresh,
  signedManifestForClosure,
  verifyApprovalClosureBytes,
} from "./approval-authority";
import { getWorkItem } from "./authority.ts";
import { appendRunEvent, listRunEvents, runAcceptsFinalization } from "./run.ts";
import { writeRunEvidence } from "./run-evidence";
import { type CoordinatorRuntime, rethrowUnprovedInfrastructureFailure } from "./runtime.ts";

export const validationStages = ["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7"] as const;

export const appendValidationPassed = (
  runtime: CoordinatorRuntime,
  runId: RunId,
  stage: ValidationStage,
  evidence: readonly EvidenceRef[] = [],
): RunEvent =>
  appendRunEvent(runtime, runId, {
    tag: "VALIDATION_PASSED",
    stage,
    evidence,
  });

export type PendingValidationFailure = Extract<RunEventPayload, { tag: "VALIDATION_FAILED" }>;

export const validationFailure = (
  stage: ValidationStage,
  classification: PendingValidationFailure["classification"],
  summary: string,
  evidence: readonly EvidenceRef[] = [],
): PendingValidationFailure => ({
  tag: "VALIDATION_FAILED",
  stage,
  classification,
  summary: summary.length > 0 ? summary : classification,
  evidence,
});

// §21/§40.4: distinguish a temporarily inaccessible required resource from a
// proved blocker before classifying a preparation/execution/QA prerequisite
// as failed. Only typed unavailability observations and transient OS transport
// errors defer; a proved missing/invalid declaration is not deferred.
const transientReadinessCodes = new Set<string>([
  "OPENCODE_MODEL_OBSERVATION_FAILED",
  "OPENCODE_ACCOUNT_OBSERVATION_FAILED",
  "OPENCODE_ACCOUNT_STATE_OBSERVATION_FAILED",
  "REPOSITORY_UNAVAILABLE",
]);
const transientSystemCodes = new Set<string>([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENOTFOUND",
  "EBUSY",
  "EMFILE",
  "ENFILE",
  "EAGAIN",
  "EPIPE",
]);

export const prerequisiteIsTransientlyUnavailable = (error: unknown): boolean => {
  if (error === null || typeof error !== "object") return false;
  if (isRepositoryUnavailableFailure(error)) return true;
  if ("orderCode" in error && typeof error.orderCode === "string" && transientReadinessCodes.has(error.orderCode))
    return true;
  return "code" in error && typeof error.code === "string" && transientSystemCodes.has(error.code);
};

export const preflightExecutionRun = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  task: ExecutionTask,
): Promise<readonly [readonly RunEvent[], PendingValidationFailure | null] | null> => {
  if (
    run.workItemId !== approval.workItemId ||
    run.executionTaskId !== task.id ||
    task.approvalId !== approval.id ||
    run.baselineCommit !== approval.baselineCommit
  ) {
    throw new TypeError("execution preflight lacks exact Run, task and Approval identity");
  }
  const events: RunEvent[] = [];
  if (!runAcceptsFinalization(runtime, run.id, approval.id)) return null;
  try {
    const closure = await verifyApprovalClosureBytes(runtime, approval);
    const manifest = (await signedManifestForClosure(runtime, approval, closure)).manifest;
    const tasks = await canonicalTasksForApproval(runtime, approval);
    const currentTask = tasks.find((candidate) => candidate.id === task.id);
    if (currentTask === undefined || canonicalJson(currentTask) !== canonicalJson(task))
      throw new TypeError("ExecutionTask does not match its current signed identity");
    // §40.3: the additive signed operation carrier is a deterministic signed
    // specification obligation, admitted separately from V3/V5/V7 gates.
    signedOperationCarrierIsAdmitted(
      currentTask,
      new Set(Object.keys(manifest.operations ?? {})),
      new Map(Object.entries(manifest.operations ?? {})),
    );
    const byId = new Map(tasks.map((candidate) => [candidate.id, candidate] as const));
    if (
      !task.dependsOn.every((id) => {
        const dependency = byId.get(id);
        return dependency !== undefined && dependencyIsSatisfied(dependency.state);
      })
    )
      throw new TypeError("ExecutionTask dependencies are not complete");
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return null;
    // §21: a temporarily inaccessible required resource defers under the local
    // proof rule; the unchanged prerequisite is rechecked once per existing
    // readiness/refill pass, including after restart. No new Run, retry charge,
    // hold or block is created for this wait.
    if (prerequisiteIsTransientlyUnavailable(error)) return null;
    // A proved signed-carrier defect is a specification failure, not an
    // operational prerequisite or a gate failure.
    if (isDeterministicTaskBlockFailure(error)) return [events, validationFailure("V0", "SPEC_INVALID", error.message)];
    // Unavailable or corrupt proof does not establish an invalid signed
    // specification. Preserve the actual prerequisite diagnostic.
    return [
      events,
      validationFailure("V0", "PRECONDITION_FAILED", error instanceof Error ? error.message : String(error)),
    ];
  }
  if (!runAcceptsFinalization(runtime, run.id, approval.id)) return null;
  // A late or duplicate preflight invocation must not emit a second controlling
  // pass for a stage that is already admitted in this Run.
  if (
    listRunEvents(runtime, run.id).some(
      (event) => event.event.tag === "VALIDATION_PASSED" && event.event.stage === "V0",
    )
  )
    return null;
  events.push(appendValidationPassed(runtime, run.id, "V0"));

  try {
    await proveRepositoryRoot(getWorkItem(runtime, run.workItemId).repositoryRoot);
    const fresh = await currentMaterialFresh(runtime, approval);
    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return null;
    if (!fresh)
      return [
        events,
        validationFailure(
          "V1",
          "APPROVAL_STALE",
          "current material authority no longer matches the signed Approval closure",
        ),
      ];
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return null;
    return [
      events,
      validationFailure("V1", "PRECONDITION_FAILED", error instanceof Error ? error.message : String(error)),
    ];
  }
  if (!runAcceptsFinalization(runtime, run.id, approval.id)) return null;
  if (
    listRunEvents(runtime, run.id).some(
      (event) => event.event.tag === "VALIDATION_PASSED" && event.event.stage === "V1",
    )
  )
    return null;
  events.push(appendValidationPassed(runtime, run.id, "V1"));
  return [events, null];
};

export const validateChangedPaths = (
  task: ExecutionTask,
  changedPaths: readonly RepositoryPath[],
  protectedPaths: readonly RepositoryPath[] = [],
): string | null => {
  const protectedSet = new Set(protectedPaths);
  for (const path of changedPaths) {
    if (repositoryPathNamesAgentInstruction(path)) {
      return `candidate changed immutable repository instruction path: ${path}`;
    }
    if (protectedSet.has(path)) {
      return `candidate changed signed authority/governance/verification path: ${path}`;
    }
    if (!task.scope.some((pattern) => repositoryPatternMatches(pattern, path))) {
      return `candidate changed path outside signed scope: ${path}`;
    }
    if (task.exclusions.some((pattern) => repositoryPatternMatches(pattern, path))) {
      return `candidate changed excluded path: ${path}`;
    }
  }
  return null;
};

export const forecastVariancePaths = (
  task: ExecutionTask,
  changedPaths: readonly RepositoryPath[],
): readonly RepositoryPath[] => changedPaths.filter((path) => !task.changeSurface.includes(path));

export const gateEvidence = (
  runtime: CoordinatorRuntime,
  run: Run,
  stage: "V3" | "V5" | "V7",
  gateId: string,
  result: Awaited<ReturnType<typeof runVerificationGate>>,
  ordinal: number,
): EvidenceRef =>
  writeRunEvidence(
    runtime,
    run.id,
    `validation/${stage.toLowerCase()}-gate-${ordinal}-${gateId}.json`,
    new TextEncoder().encode(
      canonicalJson({
        gateId,
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        cancelled: result.cancelled,
        stdout: new TextDecoder().decode(result.stdout),
        stderr: new TextDecoder().decode(result.stderr),
      }),
    ),
    "application/json",
  );

// Retained gate definitions are verified against the admitted Approval,
// not read from the mutable project manifest. Recheck ownership and
// freshness immediately before each effect and after each awaited result.
const signedGateManifest = async (runtime: CoordinatorRuntime, approval: Approval) =>
  (await signedManifestForClosure(runtime, approval, await verifyApprovalClosureBytes(runtime, approval))).manifest;

const gateRefusal = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  stage: ValidationStage,
  workspace?: string,
): Promise<PendingValidationFailure | "RETIRED" | null> => {
  if (runtime.schedulerStopped || !runAcceptsFinalization(runtime, run.id, approval.id)) return "RETIRED";
  try {
    if (
      workspace !== undefined &&
      (workspace !== workspacePathForRun(runtime.stateRoot, run.id) ||
        (await proveRepositoryRoot(workspace)) !== workspace ||
        (await resolveHeadCommit(workspace)) !== approval.baselineCommit)
    ) {
      throw new TypeError("verification gate workspace is not the exact Run baseline checkout");
    }
    if (runtime.schedulerStopped || !runAcceptsFinalization(runtime, run.id, approval.id)) return "RETIRED";
    const fresh = await currentMaterialFresh(runtime, approval);
    if (runtime.schedulerStopped || !runAcceptsFinalization(runtime, run.id, approval.id)) return "RETIRED";
    return fresh ? null : validationFailure(stage, "APPROVAL_STALE", "signed authority changed before verification");
  } catch (error) {
    rethrowUnprovedInfrastructureFailure(runtime, error);
    if (runtime.schedulerStopped || !runAcceptsFinalization(runtime, run.id, approval.id)) return "RETIRED";
    return validationFailure(stage, "PRECONDITION_FAILED", error instanceof Error ? error.message : String(error));
  }
};

const requireSignedGateTask = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  task: ExecutionTask,
): Promise<ExecutionTask> => {
  const signed = (await canonicalTasksForApproval(runtime, approval)).find((member) => member.id === task.id);
  if (
    signed === undefined ||
    signed.approvalId !== approval.id ||
    signed.id !== run.executionTaskId ||
    signed.state !== "RUNNING" ||
    canonicalJson(signed) !== canonicalJson(task)
  ) {
    throw new TypeError("verification gate task does not match exact signed membership");
  }
  return signed;
};

const runOwnedGate = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  manifest: Awaited<ReturnType<typeof signedGateManifest>>,
  gateId: GateId,
  workspace: string,
) => {
  if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return null;
  if (workspace !== workspacePathForRun(runtime.stateRoot, run.id)) {
    throw new TypeError("verification gate workspace is not the exact Run checkout");
  }
  if (runtime.executionGateAborts.has(run.id)) throw new TypeError("Run already owns a verification process");
  const controller = new AbortController();
  runtime.executionGateAborts.set(run.id, controller);
  try {
    const result = await runVerificationGate(workspace, manifest, gateId, runtime.environment, controller.signal);
    runtime.executionGateAborts.delete(run.id);
    return result;
  } catch (error) {
    if (!processSettlementUnproved(error)) runtime.executionGateAborts.delete(run.id);
    rethrowUnprovedInfrastructureFailure(runtime, error);
    throw error;
  }
};

export const runCheckpointGate = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  task: ExecutionTask,
  gateId: GateId,
  workspace: string,
  ordinal: number,
): Promise<RunEvent | PendingValidationFailure | null> => {
  if (run.role !== "BUILDER") throw new TypeError("checkpoint gates are admitted only for BUILDER Runs");
  if (
    task.approvalId !== approval.id ||
    task.id !== run.executionTaskId ||
    run.workItemId !== approval.workItemId ||
    run.baselineCommit !== approval.baselineCommit ||
    !task.gateIds.includes(gateId)
  )
    throw new TypeError("checkpoint is not an admitted signed task gate");
  if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return null;
  const signed = await requireSignedGateTask(runtime, run, approval, task);
  if (!signed.gateIds.includes(gateId)) throw new TypeError("checkpoint is not a signed gate");
  // The gate effect must correspond to an admitted, not-yet-settled checkpoint
  // request on this exact Run. A stale or duplicate late result has no effect.
  const gateHistory = listRunEvents(runtime, run.id);
  const requests = gateHistory.filter(
    (event) => event.event.tag === "GATE_CHECKPOINT_REQUESTED" && event.event.gateId === gateId,
  ).length;
  const settled = gateHistory.filter(
    (event) =>
      (event.event.tag === "GATE_PASSED" || event.event.tag === "GATE_FAILED") && event.event.gateId === gateId,
  ).length;
  if (requests <= settled) return null;
  const manifest = await signedGateManifest(runtime, approval);
  const refusal = await gateRefusal(runtime, run, approval, "V1", workspace);
  if (refusal === "RETIRED") return null;
  if (refusal !== null) return refusal;
  const result = await runOwnedGate(runtime, run, approval, manifest, gateId, workspace);
  if (result === null) return null;
  const beforeEvidence = await gateRefusal(runtime, run, approval, "V1", workspace);
  if (beforeEvidence === "RETIRED" || runtime.schedulerStopped) return null;
  if (beforeEvidence !== null) return beforeEvidence;
  const ref = writeRunEvidence(
    runtime,
    run.id,
    `validation/checkpoint-${ordinal}-${gateId}.json`,
    new TextEncoder().encode(
      canonicalJson({
        gateId,
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        cancelled: result.cancelled,
        stdout: new TextDecoder().decode(result.stdout),
        stderr: new TextDecoder().decode(result.stderr),
      }),
    ),
    "application/json",
  );
  const after = await gateRefusal(runtime, run, approval, "V1", workspace);
  if (after === "RETIRED" || runtime.schedulerStopped) return null;
  if (after !== null) return after;
  const passed = result.exitCode === 0 && !result.timedOut && !result.cancelled;
  const classification = resolveGovernanceGateIds(manifest).includes(gateId) ? "GOVERNANCE_BREACH" : "TEST_FAILURE";
  return withTransaction(runtime.database, () =>
    !runtime.schedulerStopped && runAcceptsFinalization(runtime, run.id, approval.id)
      ? appendRunEvent(
          runtime,
          run.id,
          passed
            ? { tag: "GATE_PASSED", gateId, evidence: [ref] }
            : { tag: "GATE_FAILED", gateId, classification, evidence: [ref] },
        )
      : null,
  );
};

export const runRequiredGates = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  task: ExecutionTask,
  workspace: string,
  stage: "V3" | "V5" | "V7",
): Promise<RunEvent | readonly [PendingValidationFailure, readonly RunEventPayload[]] | null> => {
  if (run.role !== "REVIEWER") throw new TypeError("required validation gates are admitted only for REVIEWER Runs");
  if (task.approvalId !== approval.id || task.id !== run.executionTaskId)
    throw new TypeError("required gates lack exact signed task identity");
  if (run.workItemId !== approval.workItemId || run.baselineCommit !== approval.baselineCommit)
    throw new TypeError("required gates lack exact Run and Approval identity");
  if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return null;
  // Validation stages are single-use per Run: an already admitted stage pass
  // refuses a late replay instead of emitting a second controlling effect.
  if (
    listRunEvents(runtime, run.id).some(
      (event) => event.event.tag === "VALIDATION_PASSED" && event.event.stage === stage,
    )
  )
    return null;
  const signed = await requireSignedGateTask(runtime, run, approval, task);
  const manifest = await signedGateManifest(runtime, approval);
  const gateIds = stage === "V5" ? resolveGovernanceGateIds(manifest) : signed.gateIds;
  const evidence: EvidenceRef[] = [];
  for (const [index, gateId] of gateIds.entries()) {
    const refusal = await gateRefusal(runtime, run, approval, stage, workspace);
    if (refusal === "RETIRED") return null;
    if (refusal !== null) return [refusal, []];
    const result = await runOwnedGate(runtime, run, approval, manifest, gateId, workspace);
    if (result === null) return null;
    const beforeEvidence = await gateRefusal(runtime, run, approval, stage, workspace);
    if (beforeEvidence === "RETIRED" || runtime.schedulerStopped) return null;
    if (beforeEvidence !== null) return [beforeEvidence, []];
    const ref = gateEvidence(runtime, run, stage, gateId, result, index + 1);
    evidence.push(ref);
    const after = await gateRefusal(runtime, run, approval, stage, workspace);
    if (after === "RETIRED" || runtime.schedulerStopped) return null;
    if (after !== null) return [after, []];
    const classification = stage === "V5" ? "GOVERNANCE_BREACH" : "TEST_FAILURE";
    if (result.exitCode !== 0 || result.timedOut || result.cancelled) {
      return [
        validationFailure(stage, classification, `verification gate failed: ${gateId}`, evidence),
        [{ tag: "GATE_FAILED", gateId, classification, evidence: [ref] }],
      ];
    }
    const persisted = withTransaction(runtime.database, () =>
      !runtime.schedulerStopped && runAcceptsFinalization(runtime, run.id, approval.id)
        ? appendRunEvent(runtime, run.id, { tag: "GATE_PASSED", gateId, evidence: [ref] })
        : null,
    );
    if (persisted === null) return null;
  }
  const final = await gateRefusal(runtime, run, approval, stage, workspace);
  if (final === "RETIRED" || runtime.schedulerStopped) return null;
  if (final !== null) return [final, []];
  return withTransaction(runtime.database, () =>
    !runtime.schedulerStopped && runAcceptsFinalization(runtime, run.id, approval.id)
      ? appendValidationPassed(runtime, run.id, stage, evidence)
      : null,
  );
};
