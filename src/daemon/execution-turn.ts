import { resolve, sep } from "node:path";
import { renderInstructionMethod } from "../core/agent-instructions.ts";
import { signedContextUsesV4 } from "../core/authority-selection.ts";
import { candidateSubmissionFindingIds } from "../core/candidate-verification.ts";
import { canonicalJson } from "../core/canonical.ts";
import type {
  Approval,
  ApprovalId,
  CandidateReviewEventId,
  EvidenceRef,
  ExecutionTask,
  GateId,
  InstructionMethod,
  Operation,
  OperationClassification,
  OperationId,
  OperationRequestedPayload,
  OperationResultPayload,
  RepositoryPath,
  Run,
  RunEvent,
  RunEventId,
  RunEventPayload,
  RunRole,
  ValidationStage,
  WorkItem,
} from "../core/contracts.ts";
import {
  admittedOperationRequestForTurn,
  builderCheckpointRequestForTurn,
  criterionCitationFailure,
  type CriterionProofEligibility,
  criterionProofEligibility,
  nextSignedRunSettlement,
  nextSignedTaskState,
  reviewerProviderTurnIsAdmitted,
  semanticRepairIsAllowed,
} from "../core/execution.ts";
import { routeApprovalStale, routeValidationFailure } from "../core/lifecycle.ts";
import { providerEventIsAdmitted } from "../core/provider-contract.ts";
import { workItemKindForSchema } from "../core/work-item-source.ts";
import { noOpObserverProofIsAdmitted } from "../core/workflow-observation.ts";
import {
  type CandidateCapture,
  captureCandidate,
  captureDeclaredOperationOutputs,
  replayAndVerifyCandidate,
  withReadOnlyOperationWorkspace,
} from "../shell/candidate-workspace.ts";
import {
  productiveInvocationFailure,
  productiveInvocationFailureClassification,
  stopOpenCodeServer,
} from "../shell/opencode";
import {
  clearOperationCustodyReceipt,
  type OperationDisclosureGuard,
  type ProcessResult,
  runOperation,
  writeOperationCustodyReceipt,
} from "../shell/process.ts";
import { admitProductiveOpenCode } from "../shell/opencode.ts";
import {
  type ProviderOutputProjection,
  providerOutputProjectionForRole,
  runOpenCodeTurn,
} from "../shell/opencode-turn.ts";
import { createFreshCheckout } from "../shell/repository.ts";
import { newRunEventId, nowIsoDateTime } from "../shell/runtime.ts";
import { loadCandidateReviewEvents, withTransaction } from "../shell/sqlite.ts";
import {
  approvalChangedOwners,
  approvalClosure,
  approvalContextForRun,
  currentMaterialFresh,
  signedManifestForClosure,
  signedPlanBytes,
} from "./approval-authority.ts";
import { currentApprovalForWorkItem, getWorkItem, type ResolvedContext } from "./authority";
import { assertExecutionRunIdentity } from "./execution-candidate";
import { candidateForRun, loadCandidateCapture, publishCandidate, workspaceForRun } from "./execution-candidate.ts";
import { priorSemanticRepairClassifications } from "./execution-history.ts";
import {
  appendOperationResultOnce,
  completeExecutionAggregate,
  drainRetiredExecutionEffects,
  settleExecutionRunFailure,
} from "./execution-settlement";
import { applyExecutionBlockDecision, blockOldApprovalAndReturn, markTaskState } from "./execution-settlement.ts";
import {
  type BoundInstructionMethod,
  hasInstructionBinding,
  instructionBindingEvidenceForRun,
  type RetainedModelSelection,
  resolveBoundInstructionMethod,
  resolveRetainedModelForRun,
} from "./instruction-binding.ts";
import {
  createInvocationEvidenceSink,
  providerTurnUsedFormatRepair,
  readConfirmedProviderTurnEvidence,
} from "./provider-invocation.ts";
import {
  appendRunEvent,
  getRun,
  getRunEvent,
  listRuns,
  listRunEvents,
  runAcceptsFinalization,
  stopActiveProvider,
  updateRun,
} from "./run.ts";
import {
  confirmProviderResultEvidence,
  createAgentActivityRecorder,
  offeredProviderEvidence,
  persistProviderEvents,
  recordProviderDiagnostics,
  validatePayloadEvidence,
  writeRunEvidence,
} from "./run-evidence";
import {
  readRequiredTextEvidence,
  renderArtifacts,
  renderRequiredEventEvidence,
  renderRequiredQaEvidence,
} from "./run-evidence.ts";
import { latestProviderDiagnosticEvidence } from "./run-failure.ts";
import {
  type ActiveProvider,
  type CoordinatorRuntime,
  latchRuntimeInfrastructureFault,
  operationCustodyOwner,
  rethrowUnprovedInfrastructureFailure,
  withOperationCustody,
} from "./runtime.ts";
import {
  appendValidationPassed,
  forecastVariancePaths,
  type PendingValidationFailure,
  preflightExecutionRun,
  runCheckpointGate,
  runRequiredGates,
  validateChangedPaths,
  validationFailure,
  validationStages,
} from "./validation.ts";

/**
 * The shared prompt renderer consumes only the immutable prompt/skill bytes and
 * method identity. Project/model origins remain in the retained binding; they
 * are conveyed to the provider separately and are never re-rendered as policy.
 */
const renderableInstructionMethod = (method: BoundInstructionMethod): InstructionMethod => ({
  kind: method.kind,
  stage: method.stage,
  role: method.role,
  qa: method.qa,
  prompt: method.prompt,
  skills: method.skills,
});

export const executionPrompt = async (
  workItem: WorkItem,
  role: Exclude<RunRole, "STAGE">,
  task: ExecutionTask,
  context: ResolvedContext,
  failure?: RunEvent,
  reviewerInputs?: string,
  stateRoot?: string,
  method: BoundInstructionMethod | null = null,
): Promise<string> => {
  const roleInstruction =
    role === "BUILDER"
      ? "Before editing, inspect the signed task against the fresh baseline. If the required outcome is already satisfied, make no edits and emit TASK_ALREADY_SATISFIED with a concise factual summary. Otherwise implement exactly the signed task and do not emit TASK_ALREADY_SATISFIED. Stay within signed scope/exclusions; changeSurface is the reviewed physical forecast, not permission to avoid a minimum same-layer split required by the signed design. Preserve declared module responsibilities. At every P7-defined architecture feedback checkpoint, emit GATE_CHECKPOINT_REQUESTED with the applicable signed gateId as the terminal action of the turn. The coordinator executes the gate; continue only from its GATE_PASSED/GATE_FAILED result in this same Run/session. Do not use shell/execute for checkpoints and do not redesign."
      : role === "REVIEWER"
        ? "Independently review the replayed candidate against the signed task and resolved authority. Establish satisfaction of each applicable signed acceptanceRef using actual gate and independent review evidence; copying authority bytes or citing a green label is not proof. Compare the exact actual changed paths with the signed changeSurface forecast. Any unforecast production path is acceptable only when it is the minimum same-layer physical decomposition needed to preserve an already-resolved responsibility/effect boundary with no semantic-owner, public-contract, state, dependency, validation-contract or behavior change; otherwise fail. Explicitly check module cohesion/decomposition and minimum change. File length alone is not the criterion. Do not edit. If V4 semantics fail, emit REVIEW_FAILED. If V4 semantics pass, emit REVIEW_PASSED with minimumChange=MINIMUM_SUFFICIENT and minimumChangeSummary=null when no removable surface exists, or minimumChange=CHANGE_BLOAT with a non-empty minimumChangeSummary identifying the removable surface when the candidate is semantically correct but unnecessarily large."
        : "Correct only the proven triggering failure in the replayed candidate. Preserve declared module responsibilities and do not broaden scope.";
  const { state: _mutableState, ...immutableTask } = task;
  const prompt = [
    `Order execution role: ${role}`,
    roleInstruction,
    role === "BUILDER" && task.operationIds?.length
      ? "Before TASK_ALREADY_SATISFIED, request the signed observer for every authorized shared mutation after its last attempt. Confirm the desired state from current evidence even when the workspace has no changes."
      : "",
    role === "REVIEWER" && task.criterionProofs !== undefined
      ? "Before REVIEW_PASSED, request any missing signed READ_ONLY checks on this candidate. In criterionProofCitations cite one offered event for every distinct target across all bindings. Cite shared targets only once. A producer's observer check cannot replace your independent check."
      : "",
    role === "BUILDER" && task.gateIds.length > 0
      ? `Signed checkpoint gates admitted for this task: ${canonicalJson(task.gateIds)}. Request at most one as the terminal action of a turn.`
      : "",
    "Return only a JSON array of canonical provider-emittable RunEventPayload values for this role.",
    `ExecutionTask: ${canonicalJson(context.qa === undefined && !signedContextUsesV4(context.artifacts) ? task : immutableTask)}`,
    context.qa === undefined
      ? ""
      : [
          `Exact QA correction trigger: ${context.qa.triggerEventId}`,
          "Immutable submitted QA events (original report and any preceding failed retest; historical observations are not automatically current evidence):",
          canonicalJson(context.qa.events),
          role === "REVIEWER"
            ? "Independently assess every submitted finding exactly once in qaAssessments with verdict, rationale and verified evidence. PASS requires all findings SATISFIED or NOT_REPRODUCED and the ordinary V4 review to pass. Route UPSTREAM findings to BLOCKED_FOR_REANALYSIS, FAIL_REPAIRABLE to REVIEW_FAILURE unless upstream is required. Ordinary V4 may fail an independent obligation even if all findings pass. Do not edit or issue human disposition."
            : "Correct only the proven triggering failure and retain exact submitted finding context; do not issue reviewer assessment or human disposition.",
        ].join("\n"),
    failure === undefined ? "" : `Triggering failure: ${canonicalJson(failure)}`,
    reviewerInputs ?? "",
    "Resolved canonical sources:",
    await renderArtifacts(workItem, context.promptArtifacts ?? context.artifacts, stateRoot),
  ]
    .filter((value) => value.length > 0)
    .join("\n\n");
  return method === null ? prompt : `${prompt}\n\n${renderInstructionMethod(renderableInstructionMethod(method))}`;
};

/** Read only the retained model selection for an execution Run/turn (D06.2). */
const retainedModelForExecutionTurn = (
  runtime: CoordinatorRuntime,
  run: Run,
  workItem: WorkItem,
  approvalId: ApprovalId | null,
  context: ResolvedContext,
): RetainedModelSelection | null =>
  resolveRetainedModelForRun(runtime, run, approvalId, {
    kind: workItemKindForSchema(workItem.schemaId),
    stage: "EXECUTION",
    role: run.role as Exclude<RunRole, "STAGE">,
    qa: context.qa !== undefined,
  });

/** Resolve the immutable retained method for an execution Run/turn, if governed. */
const boundMethodForExecutionRun = (
  runtime: CoordinatorRuntime,
  run: Run,
  workItem: WorkItem,
  task: ExecutionTask,
  context: ResolvedContext,
): BoundInstructionMethod | null => {
  if (!hasInstructionBinding(runtime, run)) return null;
  return resolveBoundInstructionMethod(runtime, run, task.approvalId, {
    kind: workItemKindForSchema(workItem.schemaId),
    stage: "EXECUTION",
    role: run.role as Exclude<RunRole, "STAGE">,
    qa: context.qa !== undefined,
  });
};
type MutatingControlOutcome = Readonly<
  | { tag: "REFUSE"; detail: string }
  | { tag: "NONE" }
  | { tag: "CHECKPOINT"; gateId: GateId }
  | {
      tag: "OPERATION";
      operationId: OperationId;
      operationClass: OperationClassification;
      request: OperationRequestedPayload;
    }
  | { tag: "BLOCK" }
  | { tag: "NO_OP" }
>;

// §40: the exact signed operation capability for one task turn. Both the
// provider projection and the post-turn admission consume this one derived
// set, so no operation outside the signed task (or the role narrowing applied
// in core/provider-contract) can ever be granted.
type OperationAdmission = Readonly<{
  admittedOperationIds: ReadonlySet<OperationId>;
  signedClassById: ReadonlyMap<OperationId, OperationClassification>;
  operationById: ReadonlyMap<OperationId, Operation>;
}>;

const signedOperationAdmission = async (
  runtime: CoordinatorRuntime,
  approval: Approval,
  task: ExecutionTask,
  closure: ReturnType<typeof approvalClosure>,
): Promise<OperationAdmission> => {
  const { manifest } = await signedManifestForClosure(runtime, approval, closure);
  const operationById = new Map<OperationId, Operation>(Object.entries(manifest.operations ?? {}));
  // The signed task is the sole source of admitted ids; manifest entries that
  // are not named by the task grant nothing.
  const admittedOperationIds = new Set((task.operationIds ?? []).filter((id) => operationById.has(id)));
  const signedClassById = new Map<OperationId, OperationClassification>(
    [...admittedOperationIds].map((id) => [id, operationById.get(id)!.classification]),
  );
  return { admittedOperationIds, signedClassById, operationById };
};

const operationProjectionContext = (operations: OperationAdmission) => ({
  admittedOperationIds: [...operations.admittedOperationIds],
  admittedOperationClassById: Object.fromEntries(operations.signedClassById),
});

// §40.3: recheck the Approval, task, current Run, workspace scope and request
// ownership under the owning coordinator guard before persisting a request.
const admitOperationAdmissionIsCurrent = (
  runtime: CoordinatorRuntime,
  run: Run,
  task: ExecutionTask,
  approval: Approval,
  workspace: string,
): void => {
  if (!runAcceptsFinalization(runtime, run.id, approval.id))
    throw new TypeError("signed operation request owner is not finalizable");
  const current = getRun(runtime, run.id);
  if (
    current.id !== run.id ||
    current.status !== "RUNNING" ||
    current.executionTaskId !== task.id ||
    current.baselineCommit !== approval.baselineCommit ||
    current.role !== run.role ||
    task.approvalId !== approval.id
  )
    throw new TypeError("signed operation request Run/task identity changed");
  const owner = getWorkItem(runtime, run.workItemId);
  if (owner.id !== run.workItemId || currentApprovalForWorkItem(runtime, owner.id)?.id !== approval.id)
    throw new TypeError("signed operation request Approval changed");
  if (workspace !== workspaceForRun(runtime, run.id))
    throw new TypeError("signed operation request workspace scope changed");
  // Sequence guard: at most one unresulted request may exist on the Run, and a
  // new request may not be admitted while a prior one is still open.
  const events = listRunEvents(runtime, run.id);
  const settled = new Set(
    events.flatMap((event) => (event.event.tag === "OPERATION_RESULT" ? [event.event.requestEventId] : [])),
  );
  if (events.some((event) => event.event.tag === "OPERATION_REQUESTED" && !settled.has(event.id)))
    throw new TypeError("another signed operation request is still open on this Run");
};

type OperationOutcome = Readonly<
  | { tag: "EXECUTED"; exitCode: number; evidence: readonly EvidenceRef[] }
  | { tag: "NOT_EXECUTED"; reason: "PRECONDITION" | "ALREADY_APPLIED"; evidence: readonly EvidenceRef[] }
  | {
      tag: "NOT_EXECUTED";
      reason: "CONFLICT";
      competingRequestEventId: string;
      evidence: readonly EvidenceRef[];
    }
  | { tag: "INTERRUPTED"; evidence: readonly EvidenceRef[] }
>;

const operationCwd = (root: string, cwd: string): string => {
  const resolved = resolve(root, cwd);
  if (resolved !== root && !resolved.startsWith(`${root}${sep}`))
    throw new TypeError("signed operation cwd escapes its workspace");
  return resolved;
};

// Inherited environment values are checked in memory by runOperation's guard
// and are never persisted. Only exit/timing facts and the bounded captured
// bytes reach this evidence; no value is parsed from stdout/stderr.
const operationObservationEvidence = (
  runtime: CoordinatorRuntime,
  run: Run,
  requestEventId: RunEventId,
  operationId: OperationId,
  result: ProcessResult,
  label: string,
): EvidenceRef =>
  writeRunEvidence(
    runtime,
    run.id,
    `operations/${requestEventId}/${operationId}/${label}.json`,
    new TextEncoder().encode(
      canonicalJson({
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        cancelled: result.cancelled,
        stdout: new TextDecoder().decode(result.stdout),
        stderr: new TextDecoder().decode(result.stderr),
      }),
    ),
    "application/json",
  );

const operationOutcomeForProcess = (result: ProcessResult, evidence: readonly EvidenceRef[]): OperationOutcome =>
  result.timedOut || result.cancelled || !Number.isInteger(result.exitCode)
    ? { tag: "INTERRUPTED", evidence }
    : { tag: "EXECUTED", exitCode: Math.trunc(result.exitCode), evidence };

const operationResultPayload = (requestEvent: RunEvent, outcome: OperationOutcome): OperationResultPayload => {
  if (requestEvent.event.tag !== "OPERATION_REQUESTED")
    throw new TypeError("operation result requires its exact request event");
  const base = {
    tag: "OPERATION_RESULT" as const,
    requestEventId: requestEvent.id,
    operationId: requestEvent.event.operationId,
    evidence: outcome.evidence,
  };
  if (outcome.tag === "EXECUTED") return { ...base, result: "EXECUTED", exitCode: outcome.exitCode };
  if (outcome.tag === "INTERRUPTED") return { ...base, result: "INTERRUPTED" };
  if (outcome.reason === "CONFLICT")
    return {
      ...base,
      result: "NOT_EXECUTED",
      reason: "CONFLICT",
      competingRequestEventId: outcome.competingRequestEventId,
    };
  return { ...base, result: "NOT_EXECUTED", reason: outcome.reason };
};

const commitOperationResult = (
  runtime: CoordinatorRuntime,
  run: Run,
  requestEvent: RunEvent,
  outcome: OperationOutcome,
): RunEvent =>
  withTransaction(runtime.database, () =>
    appendOperationResultOnce(runtime, run.id, operationResultPayload(requestEvent, outcome)),
  );

// READ_ONLY operations (including bound observers) replay the exact verified
// candidate for a REVIEWER or the live Git-visible delta for a builder; the
// disposable copy never becomes candidate state.
const runReadOnlyOperation = async (
  runtime: CoordinatorRuntime,
  run: Run,
  requestEventId: RunEventId,
  workItemRoot: string,
  approval: Approval,
  expected: CandidateCapture,
  role: "REVIEWER" | "BUILDER" | "REMEDIATOR",
  operation: Operation,
  operationId: OperationId,
  signal: AbortSignal | undefined,
  label: string,
  liveRepositoryRoot?: string,
  onSpawn?: () => void,
): Promise<OperationOutcome> => {
  let guard: OperationDisclosureGuard | null = null;
  const { value, evidence } = await withReadOnlyOperationWorkspace({
    sourceRepositoryRoot: workItemRoot,
    baselineCommit: approval.baselineCommit,
    role,
    expected,
    // §14: a non-REVIEWER replay must prove the live Git-visible delta of the
    // exact Run workspace; REVIEWER stays on the verified candidate replay.
    ...(liveRepositoryRoot === undefined ? {} : { liveRepositoryRoot }),
    stateRoot: runtime.stateRoot,
    runId: run.id,
    requestEventId,
    operationId,
    outputPaths: operation.outputPaths ?? [],
    evidenceGuard: (bytes) => guard?.assertBytesUndisclosed(bytes),
    use: async (copy) => {
      const executed = await runOperation(
        {
          argv: operation.argv,
          cwd: operationCwd(copy, operation.cwd),
          timeoutSeconds: operation.timeoutSeconds,
          inheritEnv: operation.inheritEnv,
        },
        runtime.environment,
        signal,
        onSpawn,
      );
      guard = executed.disclosureGuard;
      return executed.result;
    },
  });
  return operationOutcomeForProcess(value, [
    operationObservationEvidence(runtime, run, requestEventId, operationId, value, label),
    ...evidence,
  ]);
};

const executeAdmittedOperation = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  operations: OperationAdmission,
  request: OperationRequestedPayload,
  requestEvent: RunEvent,
  workspace: string,
  candidate: RunEvent | null,
  signal: AbortSignal | undefined,
): Promise<RunEvent> => {
  const operation = operations.operationById.get(request.operationId);
  if (operation === undefined) {
    return commitOperationResult(runtime, run, requestEvent, {
      tag: "NOT_EXECUTED",
      reason: "PRECONDITION",
      evidence: [],
    });
  }
  // A name absent at runtime is a typed precondition failure, never a
  // substituted or empty value and never a command invocation.
  if (operation.inheritEnv.some((name) => runtime.environment[name] === undefined)) {
    return commitOperationResult(runtime, run, requestEvent, {
      tag: "NOT_EXECUTED",
      reason: "PRECONDITION",
      evidence: [],
    });
  }
  const workItemRoot = getWorkItem(runtime, run.workItemId).repositoryRoot;
  const role = run.role as "REVIEWER" | "BUILDER" | "REMEDIATOR";
  // A skipped mutation has no group to drain. A launched mutation must
  // publish its own receipt and prove drain before retiring that receipt.
  let invoked = false;
  let receiptPublished = false;
  let drained = false;
  let releaseEligible = false;

  const computeOutcome = async (): Promise<OperationOutcome> => {
    let precheckEvidence: readonly EvidenceRef[] = [];
    try {
      if (request.operationClass === "READ_ONLY") {
        const expected =
          role === "REVIEWER"
            ? candidate === null
              ? null
              : loadCandidateCapture(runtime, candidate)
            : await captureCandidate(workspace);
        if (expected === null) throw new TypeError("READ_ONLY operation has no verified candidate capture");
        return await runReadOnlyOperation(
          runtime,
          run,
          requestEvent.id,
          workItemRoot,
          approval,
          expected,
          role,
          operation,
          request.operationId,
          signal,
          "read-only",
          role === "REVIEWER" ? undefined : workspace,
          () => {
            invoked = true;
          },
        );
      }
      // §14: a MUTATING operation runs in the exact Run workspace. A command
      // failure is an observation, never a blind replay.
      const invoke = async (): Promise<OperationOutcome> => {
        const launched = await runOperation(
          {
            argv: operation.argv,
            cwd: operationCwd(workspace, operation.cwd),
            timeoutSeconds: operation.timeoutSeconds,
            inheritEnv: operation.inheritEnv,
          },
          runtime.environment,
          signal,
          (processGroupId) => {
            invoked = true;
            if (operation.effectKey !== undefined) {
              writeOperationCustodyReceipt(runtime.stateRoot, operation.effectKey, processGroupId);
              receiptPublished = true;
            }
          },
          () => {
            drained = true;
          },
        );
        const evidence: EvidenceRef[] = [
          operationObservationEvidence(runtime, run, requestEvent.id, request.operationId, launched.result, "mutating"),
          ...precheckEvidence,
        ];
        // §40.1: declared outputs are copied after the invocation's process
        // group has drained and before the result is committed. The disclosure
        // guard checks each byte before any evidence is written.
        if ((operation.outputPaths?.length ?? 0) > 0) {
          evidence.push(
            ...captureDeclaredOperationOutputs(workspace, runtime.stateRoot, run.id, {
              requestEventId: requestEvent.id,
              operationId: request.operationId,
              outputPaths: operation.outputPaths ?? [],
              evidenceGuard: (bytes) => launched.disclosureGuard.assertBytesUndisclosed(bytes),
            }),
          );
        }
        return operationOutcomeForProcess(launched.result, evidence);
      };
      if (operation.effectKey === undefined) return await invoke();
      // §40.2: the bound observer runs under the same key before every shared
      // invocation, including the first and every successor. Exit 0 skips,
      // exit 1 invokes once, anything else is inconclusive and refuses.
      const observerId = operation.observeOperationId;
      const observer = observerId === undefined ? undefined : operations.operationById.get(observerId);
      if (observerId === undefined || observer === undefined || observer.classification !== "READ_ONLY")
        return { tag: "NOT_EXECUTED", reason: "PRECONDITION", evidence: [] };
      const expected = await captureCandidate(workspace);
      const check = await runReadOnlyOperation(
        runtime,
        run,
        requestEvent.id,
        workItemRoot,
        approval,
        expected,
        role === "REVIEWER" ? "REVIEWER" : role,
        observer,
        observerId,
        signal,
        "observer",
        workspace,
      );
      if (check.tag !== "EXECUTED") return { tag: "NOT_EXECUTED", reason: "PRECONDITION", evidence: check.evidence };
      if (check.exitCode === 0) return { tag: "NOT_EXECUTED", reason: "ALREADY_APPLIED", evidence: check.evidence };
      if (check.exitCode !== 1) return { tag: "NOT_EXECUTED", reason: "PRECONDITION", evidence: check.evidence };
      // §40.2: the verified observer evidence travels with the shared result.
      precheckEvidence = check.evidence;
      return await invoke();
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      // A proved pre-invocation refusal is PRECONDITION; a timeout, involuntary
      // abort or missing outcome after drain is INTERRUPTED. Never replay and
      // never assert external state from an interrupted command.
      return invoked
        ? { tag: "INTERRUPTED", evidence: precheckEvidence }
        : { tag: "NOT_EXECUTED", reason: "PRECONDITION", evidence: precheckEvidence };
    }
  };

  const effectKey = operation.effectKey;
  if (effectKey !== undefined) {
    const competing = operationCustodyOwner(runtime, effectKey)?.requestEventId ?? null;
    try {
      // Retain custody until the invocation has drained and its single result
      // is committed; a terminal Run alone never retires the key.
      return await withOperationCustody(
        runtime,
        effectKey,
        { runId: run.id, requestEventId: requestEvent.id },
        async () => {
          const outcome = await computeOutcome();
          // Commit inside the custody scope: the key is retired only after the
          // one result is admitted. The on-disk receipt is cleared only after
          // that commit and a positively proved group drain; an unproved
          // settlement leaves it on disk for cold-recovery drain.
          const resultEvent = commitOperationResult(runtime, run, requestEvent, outcome);
          if (receiptPublished && drained) clearOperationCustodyReceipt(runtime.stateRoot, effectKey);
          releaseEligible = !invoked || (receiptPublished && drained);
          return resultEvent;
        },
        // An unproved drain or a failed commit keeps the effect key excluded
        // in-process, so no successor can reach physical launch before cold
        // recovery proves drain.
        () => releaseEligible,
      );
    } catch (error) {
      if (!(error instanceof TypeError && error.message === "OPERATION_EFFECT_IN_PROGRESS")) throw error;
      if (competing === null)
        return commitOperationResult(runtime, run, requestEvent, {
          tag: "NOT_EXECUTED",
          reason: "PRECONDITION",
          evidence: [],
        });
      return commitOperationResult(runtime, run, requestEvent, {
        tag: "NOT_EXECUTED",
        reason: "CONFLICT",
        competingRequestEventId: competing,
        evidence: [],
      });
    }
  }
  const outcome = await computeOutcome();
  return commitOperationResult(runtime, run, requestEvent, outcome);
};

// §40.4: RunEventIds whose evidence was read back and hash-verified by this
// caller. The core proof decisions consume this set as their immutable-evidence
// precondition; an event whose evidence cannot be verified is never offered,
// never silently credited. Infrastructure faults keep their own classification.
const verifiedEvidenceEventIds = (
  runtime: CoordinatorRuntime,
  events: readonly RunEvent[],
): ReadonlySet<RunEventId> => {
  const verified = new Set<RunEventId>();
  for (const event of events) {
    if (!("evidence" in event.event) || event.event.evidence.length === 0) continue;
    try {
      validatePayloadEvidence(runtime, event.runId, event.event);
      verified.add(event.id);
    } catch (error) {
      rethrowUnprovedInfrastructureFailure(runtime, error);
      if (productiveInvocationFailureClassification(error) === null) throw error;
    }
  }
  return verified;
};

// §40.3/§40.4: before each REVIEWER turn, consume the single pure
// criterionProofEligibility decision for the exact current member lineage. Its
// offered event ids are the only ids projected for citation; an extended task
// additionally requires citations through the provider projection options. No
// lineage, ordering or immutable-evidence rule is reimplemented here.
const reviewerCriterionProof = (
  runtime: CoordinatorRuntime,
  run: Run,
  task: ExecutionTask,
  approval: Approval,
  candidateEvent: RunEvent,
  operations: OperationAdmission,
): Readonly<{ eligibility: CriterionProofEligibility; offeredEvents: readonly RunEvent[] }> => {
  const runs = listRuns(runtime, run.workItemId);
  const events = runs.flatMap((member) => listRunEvents(runtime, member.id));
  const byId = new Map(events.map((event) => [event.id, event] as const));
  const memberRun = getRun(runtime, candidateEvent.runId);
  const eligibility = criterionProofEligibility({
    phase: "PROSPECTIVE",
    task,
    approval,
    member: { event: candidateEvent, run: memberRun },
    reviewerRun: run,
    review: null,
    candidateState: candidateEvent,
    runs,
    events,
    candidateReviewEvents: loadCandidateReviewEvents(runtime.database, approval.id),
    verifiedEvidenceEventIds: verifiedEvidenceEventIds(runtime, events),
    operations: operations.operationById,
  });
  const offeredEvents =
    eligibility.tag === "ELIGIBLE"
      ? [...eligibility.offeredProofEventIds].flatMap((id) => {
          const event = byId.get(id);
          return event === undefined ? [] : [event];
        })
      : [];
  return { eligibility, offeredEvents };
};

const reviewerProofInputs = (runtime: CoordinatorRuntime, events: readonly RunEvent[]): string => {
  if (events.length === 0) return "";
  return [
    "Exact admitted executable proof events available for criterion citation (cite only these RunEventIds):",
    ...events.map((event) =>
      canonicalJson({
        runEventId: event.id,
        runId: event.runId,
        tag: event.event.tag,
        event: event.event,
        evidence: "evidence" in event.event ? event.event.evidence : [],
      }),
    ),
    renderRequiredEventEvidence(runtime, events),
    "A criterionProofCitations entry must name one of the exact RunEventIds above; a checkpoint result is not V3/V5/V7 proof and an exit code alone proves no acceptance.",
  ].join("\n\n");
};

/**
 * Whole-batch, mutually exclusive controlling-outcome admission for a mutating
 * provider turn. This composes the canonical core role/schema admission with
 * the signed task's gate membership. The decision is made before any provider
 * event persistence, gate launch or terminal/candidate effect: a valid-shaped
 * but contradictory or foreign batch is refused as a whole, never partially
 * settled by later event selection. Provider invocation success is not effect
 * authority. The checkpoint decision delegates to the core shared policy so
 * prompt projection and machine admission use one admitted gate membership.
 */
const admitMutatingControl = (
  role: Exclude<RunRole, "STAGE">,
  payloads: readonly RunEventPayload[],
  task: ExecutionTask,
  context: ProviderOutputProjection["context"],
  operations: OperationAdmission,
  repairAttempted: boolean,
): MutatingControlOutcome => {
  for (const payload of payloads) {
    if (!providerEventIsAdmitted(role, payload, context)) {
      return { tag: "REFUSE", detail: `provider output ${payload.tag} is not admitted for ${role}` };
    }
  }
  // §25/§40.3: a deny-all format-repair turn may only re-encode its preceding
  // answer. It can never originate a signed operation, even if a shell parse
  // would have admitted one.
  if (repairAttempted && payloads.some((payload) => payload.tag === "OPERATION_REQUESTED"))
    return { tag: "REFUSE", detail: "a format-repair turn cannot originate an OPERATION_REQUESTED" };
  // The core shared policy already refuses duplicate/contradictory controlling
  // actions for the whole batch, including when no checkpoint was requested.
  let checkpoint: ReturnType<typeof builderCheckpointRequestForTurn> = null;
  try {
    checkpoint = builderCheckpointRequestForTurn(role, payloads);
  } catch (error) {
    return { tag: "REFUSE", detail: error instanceof Error ? error.message : String(error) };
  }
  if (checkpoint !== null) {
    if (!task.gateIds.includes(checkpoint.gateId)) {
      return { tag: "REFUSE", detail: `BUILDER requested unsigned checkpoint gate ${checkpoint.gateId}` };
    }
    return { tag: "CHECKPOINT", gateId: checkpoint.gateId };
  }
  // §40.3: resolve the single admitted terminal operation action before any
  // persistence or effect. Contradictory batches throw in the shared core
  // exclusivity owner and are refused as a whole.
  let operation: ReturnType<typeof admittedOperationRequestForTurn>;
  try {
    operation = admittedOperationRequestForTurn(
      payloads,
      operations.admittedOperationIds,
      operations.signedClassById,
      role,
    );
  } catch (error) {
    return { tag: "REFUSE", detail: error instanceof Error ? error.message : String(error) };
  }
  if (operation.tag === "REFUSE") return { tag: "REFUSE", detail: operation.detail };
  if (operation.tag === "OPERATION") {
    return {
      tag: "OPERATION",
      operationId: operation.operationId,
      operationClass: operation.operationClass,
      request: operation.request,
    };
  }
  const blocks = payloads.filter((payload) => payload.tag === "STAGE_BLOCKED");
  const noOps = payloads.filter((payload) => payload.tag === "TASK_ALREADY_SATISFIED");
  if (blocks.length === 1) return { tag: "BLOCK" };
  if (noOps.length === 1) {
    if (role !== "BUILDER") {
      return { tag: "REFUSE", detail: "TASK_ALREADY_SATISFIED requires a BUILDER turn" };
    }
    return { tag: "NO_OP" };
  }
  return { tag: "NONE" };
};

type ReviewerControlOutcome = Readonly<
  | { tag: "REFUSE"; detail: string }
  | {
      tag: "OPERATION";
      operationId: OperationId;
      operationClass: OperationClassification;
      request: OperationRequestedPayload;
    }
  | { tag: "FAIL" }
  | { tag: "PASS" }
>;

/**
 * Whole-batch admission for an independent or QA-linked REVIEWER turn: exactly
 * one verdict, the canonical QA assessment membership, and no foreign branch.
 * The shared core whole-batch owner remains the sole verdict/assessment
 * authority; this gate only makes its refusal precede persistence and
 * validation effects.
 */
const admitReviewerControl = (
  payloads: readonly RunEventPayload[],
  submitted: readonly CandidateReviewEventId[] | null,
  context: ProviderOutputProjection["context"],
  operations: OperationAdmission,
  repairAttempted: boolean,
  criterion: ReturnType<typeof reviewerCriterionProof>,
): ReviewerControlOutcome => {
  for (const payload of payloads) {
    if (!providerEventIsAdmitted("REVIEWER", payload, context)) {
      return { tag: "REFUSE", detail: `provider output ${payload.tag} is not admitted for REVIEWER` };
    }
  }
  if (repairAttempted && payloads.some((payload) => payload.tag === "OPERATION_REQUESTED"))
    return { tag: "REFUSE", detail: "a format-repair turn cannot originate an OPERATION_REQUESTED" };
  // §40.3: a REVIEWER may request a signed READ_ONLY operation as its terminal
  // action and continue the same Run with the result before a verdict. It can
  // never combine an operation with a verdict in one batch.
  let operation: ReturnType<typeof admittedOperationRequestForTurn>;
  try {
    operation = admittedOperationRequestForTurn(
      payloads,
      operations.admittedOperationIds,
      operations.signedClassById,
      "REVIEWER",
    );
  } catch (error) {
    return { tag: "REFUSE", detail: error instanceof Error ? error.message : String(error) };
  }
  if (operation.tag === "REFUSE") return { tag: "REFUSE", detail: operation.detail };
  if (operation.tag === "OPERATION") {
    if (payloads.some((payload) => payload.tag === "REVIEW_PASSED" || payload.tag === "REVIEW_FAILED"))
      return { tag: "REFUSE", detail: "REVIEWER cannot combine an operation request with a verdict" };
    return {
      tag: "OPERATION",
      operationId: operation.operationId,
      operationClass: operation.operationClass,
      request: operation.request,
    };
  }
  if (!reviewerProviderTurnIsAdmitted(payloads, submitted)) {
    return { tag: "REFUSE", detail: "REVIEWER batch is not an admitted verdict set" };
  }
  const verdict = payloads.find((payload) => payload.tag === "REVIEW_PASSED" || payload.tag === "REVIEW_FAILED");
  if (verdict?.tag === "REVIEW_FAILED") return { tag: "FAIL" };
  // §40.4: a productive REVIEW_PASSED is admitted only when the single core
  // proof-eligibility decision admits the extended task. Historical and
  // evidence-only no-op members are unaffected; an ineligible binding is a
  // whole-batch refusal before any verdict effect.
  if (verdict?.tag === "REVIEW_PASSED") {
    const decision = criterion.eligibility;
    if (decision.tag === "INELIGIBLE") return { tag: "REFUSE", detail: decision.detail };
    if (decision.tag === "ELIGIBLE") {
      const failure = criterionCitationFailure(decision, verdict.criterionProofCitations, criterion.offeredEvents);
      if (failure !== null) return { tag: "REFUSE", detail: failure };
    }
  }
  return { tag: "PASS" };
};
const persistExecutionProviderEvents = (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  payloads: readonly RunEventPayload[],
  confirmTurn: () => readonly EvidenceRef[],
): readonly RunEvent[] | null =>
  withTransaction(runtime.database, () => {
    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return null;
    const current = getRun(runtime, run.id);
    if (current.status !== "RUNNING") {
      throw new TypeError(`execution Run cannot accept provider result from status ${current.status}`);
    }
    confirmTurn();
    return persistProviderEvents(runtime, current, payloads);
  });
export const startProviderForExecutionRun = async (
  runtime: CoordinatorRuntime,
  run: Run,
  task: ExecutionTask,
  context: ResolvedContext,
  workspace: string,
  protectedPaths: readonly RepositoryPath[] = [],
): Promise<ActiveProvider> => {
  // D06.2/D06.3: admit the strict retained Project-qualified model only; an
  // unbound or unproved method is a typed refusal, never the live default.
  const workItem = getWorkItem(runtime, run.workItemId);
  const approvalId = task.approvalId;
  if (
    !runAcceptsFinalization(runtime, run.id, approvalId) ||
    runtime.schedulerStopped ||
    runtime.activeProviders.has(run.id) ||
    run.workItemId !== workItem.id ||
    context.contextHash !== run.contextHash
  )
    throw productiveInvocationFailure(
      "PRECONDITION_FAILED",
      new TypeError("execution provider admission owner changed or already owns a session"),
    );
  const retainedModel = resolveRetainedModelForRun(runtime, run, approvalId, {
    kind: workItemKindForSchema(workItem.schemaId),
    stage: "EXECUTION",
    role: run.role as Exclude<RunRole, "STAGE">,
    qa: context.qa !== undefined,
  });
  const configuredModel = retainedModel?.model ?? null;
  if (configuredModel === null) {
    throw productiveInvocationFailure(
      "PRECONDITION_FAILED",
      new TypeError("a proved retained model is required for productive execution work"),
    );
  }
  const admission = await admitProductiveOpenCode(
    runtime.stateRoot,
    workspace,
    configuredModel,
    runtime.environment,
    run.role,
    task,
    context.artifacts,
    [], // External directories are a STAGE-only grant.
    protectedPaths,
    retainedModel,
  );
  if (
    !runAcceptsFinalization(runtime, run.id, approvalId) ||
    runtime.schedulerStopped ||
    runtime.activeProviders.has(run.id) ||
    runtime.activeProviderDrains.has(run.id)
  ) {
    try {
      await stopOpenCodeServer(admission.server);
    } catch (error) {
      throw latchRuntimeInfrastructureFault(runtime, error);
    }
    throw productiveInvocationFailure(
      "PRECONDITION_FAILED",
      new TypeError("execution provider admission retired before session binding"),
    );
  }
  const active: ActiveProvider = {
    server: admission.server,
    sessionId: admission.sessionId,
    trustedAccountId: admission.trustedAccountId,
    stageMaterialIdentity: null,
    cancellation: new AbortController(),
  };
  runtime.activeProviders.set(run.id, active);
  updateRun(runtime, run.id, { providerSessionId: admission.sessionId });
  return active;
};

const assertExecutionTransportOwner = (
  runtime: CoordinatorRuntime,
  run: Run,
  approvalId: ApprovalId,
  active: ActiveProvider,
): void => {
  if (
    runtime.schedulerStopped ||
    !runAcceptsFinalization(runtime, run.id, approvalId) ||
    getRun(runtime, run.id).providerSessionId !== active.sessionId ||
    runtime.activeProviders.get(run.id) !== active ||
    runtime.activeProviderDrains.has(run.id)
  ) {
    throw new TypeError("execution transport owner retired");
  }
};
export const executeMutatingRun = async (
  runtime: CoordinatorRuntime,
  run: Run,
  task: ExecutionTask,
  approval: Approval,
): Promise<void> => {
  if (run.role !== "BUILDER" && run.role !== "REMEDIATOR") {
    throw new TypeError("mutating execution Run must be BUILDER or REMEDIATOR");
  }
  assertExecutionRunIdentity(run, task, approval);
  if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
  const workItem = getWorkItem(runtime, run.workItemId);
  const context = await approvalContextForRun(runtime, approval, task, run);
  const workspace = workspaceForRun(runtime, run.id);
  const closure = approvalClosure(runtime, approval);
  const protectedPaths = [closure.plan, closure.r3, ...closure.material]
    .filter((artifact) => artifact.orderSource === undefined)
    .map((artifact) => artifact.repositoryPath);
  const parentCandidate = candidateForRun(runtime, run, approval);
  if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
  try {
    if (parentCandidate === null) {
      await createFreshCheckout(workItem.repositoryRoot, workspace, approval.baselineCommit);
    } else {
      await replayAndVerifyCandidate(
        workItem.repositoryRoot,
        workspace,
        approval.baselineCommit,
        loadCandidateCapture(runtime, parentCandidate),
      );
    }
  } catch (error) {
    await settleExecutionRunFailure(runtime, run, approval, task, "PRECONDITION_FAILED", error);
    return;
  }

  const preflightResult = await preflightExecutionRun(runtime, run, approval, task);
  if (preflightResult === null) return;
  const [, preflightFailure] = preflightResult;
  if (preflightFailure !== null) {
    await reviewFailureReaction(runtime, run, approval, task, preflightFailure);
    return;
  }

  const trigger = appendRunEvent(runtime, run.id, {
    tag: "OBSERVATION_RECORDED",
    title: "EXECUTION_CONTEXT_READY",
    detail: `fresh baseline workspace prepared for ${run.role}`,
    evidence: [],
  });
  let terminalBatch: readonly RunEventPayload[] = [];
  let terminalOutcome: "BLOCK" | "NO_OP" | null = null;
  let confirmTerminalTurn: (() => readonly EvidenceRef[]) | null = null;
  let diagnosticEvidence: readonly EvidenceRef[] = [];
  let providerPhase = false;
  try {
    const failure =
      run.role === "REMEDIATOR" && run.triggerEventId !== null ? getRunEvent(runtime, run.triggerEventId) : undefined;
    const review =
      failure === undefined
        ? undefined
        : listRunEvents(runtime, failure.runId).findLast(
            (event) =>
              event.sequence < failure.sequence &&
              (event.event.tag === "REVIEW_FAILED" || event.event.tag === "REVIEW_PASSED"),
          );
    const causalEvents = [parentCandidate, review, failure].filter((event): event is RunEvent => event != null);
    const seen = new Set<string>();
    const causalInputs = [
      ...causalEvents.map((event) => canonicalJson(event)),
      renderRequiredEventEvidence(runtime, causalEvents, seen),
      renderRequiredQaEvidence(runtime, context.qa?.events ?? [], seen),
    ]
      .filter(Boolean)
      .join("\n\n");
    let triggeringEvent = trigger;
    let prompt = await executionPrompt(
      workItem,
      run.role,
      task,
      context,
      failure,
      causalInputs,
      runtime.stateRoot,
      boundMethodForExecutionRun(runtime, run, workItem, task, context),
    );
    if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
    providerPhase = true;
    const active = await startProviderForExecutionRun(runtime, run, task, context, workspace, protectedPaths);
    providerPhase = false;
    let checkpointOrdinal = 0;
    const binding = instructionBindingEvidenceForRun(runtime, run);
    const selectedModel = retainedModelForExecutionTurn(runtime, run, workItem, approval.id, context);
    if (binding === null || selectedModel === null)
      throw productiveInvocationFailure(
        "PRECONDITION_FAILED",
        new TypeError("execution turn requires exact retained binding and model"),
      );
    // Exact admitted signed post-signoff task/gate context, derived from the
    // same task whose gateIds bound the whole-batch checkpoint admission and
    // the checkpoint gate verification. Held constant across the initial turn,
    // every result-triggered checkpoint continuation and repair (REMEDIATOR)
    // turns, so transport and confirmation cannot drift to a role-only
    // contract between turns. The exact signed task.gateIds constrain the
    // GATE_CHECKPOINT_REQUESTED branch in the provider schema/parser as well
    // as in admitMutatingControl and runCheckpointGate before any gate effect.
    const mutatingContext = {
      stageBlockedOwningStage: "EXECUTION" as const,
      admittedGateIds: task.gateIds,
    };
    const operations = await signedOperationAdmission(runtime, approval, task, closure);
    while (true) {
      if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
      providerPhase = true;
      const triggerId = triggeringEvent.id;
      const turnPrompt = prompt;
      // Signed gate membership stays fixed; only explicitly supplied evidence
      // may be offered for the current productive turn (including checkpoint results).
      const projection: ProviderOutputProjection = providerOutputProjectionForRole(run.role, {
        ...mutatingContext,
        ...operationProjectionContext(operations),
        admittedEvidenceRefs: offeredProviderEvidence(
          runtime,
          run,
          triggeringEvent.id === trigger.id ? causalEvents : [triggeringEvent],
        ),
      });
      const confirmTurn = (): readonly EvidenceRef[] =>
        confirmProviderResultEvidence(runtime, run, payloads, () =>
          readConfirmedProviderTurnEvidence(
            runtime,
            run,
            approval.id,
            triggerId,
            binding,
            selectedModel,
            turnPrompt,
            projection,
          ),
        );
      const payloads = await runOpenCodeTurn(
        active.server,
        active.sessionId,
        run,
        triggerId,
        run.role,
        task,
        [],
        turnPrompt,
        selectedModel,
        (record, stderr) => {
          diagnosticEvidence = recordProviderDiagnostics(runtime, run.id, record, stderr);
        },
        createAgentActivityRecorder(runtime, run.id),
        createInvocationEvidenceSink(runtime, run, approval.id, triggerId, binding, selectedModel),
        () => assertExecutionTransportOwner(runtime, run, approval.id, active),
        active.cancellation.signal,
        projection,
      );

      if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
      assertExecutionTransportOwner(runtime, run, approval.id, active);
      confirmTurn();
      assertExecutionTransportOwner(runtime, run, approval.id, active);
      const repairAttempted = providerTurnUsedFormatRepair(runtime, run, triggerId);
      // Admit the whole batch as one mutually exclusive controlling outcome
      // before any provider event persistence, gate launch or terminal effect.
      const outcome = admitMutatingControl(run.role, payloads, task, projection.context, operations, repairAttempted);
      providerPhase = false;
      if (outcome.tag === "REFUSE") {
        await settleExecutionRunFailure(
          runtime,
          run,
          approval,
          task,
          "PRECONDITION_FAILED",
          new TypeError(outcome.detail),
          diagnosticEvidence,
        );
        return;
      }
      if (outcome.tag === "OPERATION") {
        // §40.3: recheck ownership/scope under the coordinator guard before the
        // request is persisted, then execute once and commit its one result.
        admitOperationAdmissionIsCurrent(runtime, run, task, approval, workspace);
        const persisted = persistExecutionProviderEvents(runtime, run, approval, payloads, confirmTurn);
        if (persisted === null) return;
        const requestEvent = persisted.find((event) => event.event.tag === "OPERATION_REQUESTED");
        if (requestEvent === undefined || requestEvent.event.tag !== "OPERATION_REQUESTED")
          throw new TypeError("admitted OPERATION_REQUESTED was not persisted");
        const resultEvent = await executeAdmittedOperation(
          runtime,
          run,
          approval,
          operations,
          outcome.request,
          requestEvent,
          workspace,
          null,
          active.cancellation.signal,
        );
        triggeringEvent = resultEvent;
        prompt = [
          "Coordinator operation result:",
          canonicalJson(resultEvent.event),
          renderRequiredEventEvidence(runtime, [resultEvent]),
          "This result is an observation, not a semantic verdict or acceptance proof. Continue the signed task in this same Run/session; a nonzero exit code alone proves nothing, and a not-executed result confers no credit.",
        ].join("\n\n");
        continue;
      }
      if (outcome.tag === "CHECKPOINT") {
        if (!(await executionAuthorityIsFreshForSuccess(runtime, run, approval, task))) {
          return;
        }
        const checkpointCapture = await captureCandidate(workspace);
        const scopeError = validateChangedPaths(task, checkpointCapture.changedPaths, protectedPaths);
        if (scopeError !== null) {
          const failure = validationFailure("V2", "SCOPE_BREACH", scopeError);
          await reviewFailureReaction(runtime, run, approval, task, failure);
          return;
        }
      }

      if (outcome.tag === "BLOCK" || outcome.tag === "NO_OP") {
        terminalBatch = payloads;
        terminalOutcome = outcome.tag;
        confirmTerminalTurn = confirmTurn;
        break;
      }
      assertExecutionTransportOwner(runtime, run, approval.id, active);
      const accepted = persistExecutionProviderEvents(runtime, run, approval, payloads, confirmTurn);
      if (accepted === null) return;
      if (outcome.tag === "NONE") break;

      checkpointOrdinal += 1;
      const result = await runCheckpointGate(
        runtime,
        getRun(runtime, run.id),
        approval,
        task,
        outcome.gateId,
        workspace,
        checkpointOrdinal,
      );
      if (result === null) return;
      if (!("event" in result)) {
        await reviewFailureReaction(runtime, run, approval, task, result);
        return;
      }
      triggeringEvent = result;
      prompt = [
        "Coordinator checkpoint result:",
        canonicalJson(result.event),
        renderRequiredEventEvidence(runtime, [result]),
        result.event.tag === "GATE_PASSED"
          ? "The signed checkpoint passed. Continue the signed task in this same Run/session. Request the next signed checkpoint only when the PLAN requires it."
          : "The signed checkpoint failed. Correct only within the signed design and scope, then request the required signed checkpoint again if needed; otherwise emit STAGE_BLOCKED for EXECUTION. Do not redesign or broaden scope.",
      ].join("\n\n");
    }
  } catch (error) {
    await stopActiveProvider(runtime, run.id);
    // A failed gate, database mutation or authority proof is not a provider
    // failure. Let the owning recovery path preserve the unproved settlement.
    const classification = productiveInvocationFailureClassification(error);
    if (!providerPhase && classification === null) throw error;
    await settleExecutionRunFailure(runtime, run, approval, task, classification, error, diagnosticEvidence);
    return;
  } finally {
    await stopActiveProvider(runtime, run.id);
  }

  if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;

  try {
    if (terminalOutcome === "BLOCK") {
      const plan = await signedPlanBytes(runtime, approval);
      withTransaction(runtime.database, () => {
        if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;
        if (confirmTerminalTurn === null) throw new TypeError("blocked execution result has no confirmed turn");
        confirmTerminalTurn();
        persistProviderEvents(runtime, getRun(runtime, run.id), terminalBatch);
        updateRun(runtime, run.id, {
          ...nextSignedRunSettlement(getRun(runtime, run.id), { tag: "PROOF_BLOCK" }),
          endedAt: nowIsoDateTime(),
        });
        markTaskState(runtime, task.id, nextSignedTaskState(task.state, { tag: "BLOCK" }));
        applyExecutionBlockDecision(runtime, approval, plan);
      });
      return;
    }

    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;
    const capture = await captureCandidate(workspace);
    if (terminalOutcome === "NO_OP") {
      if (run.role !== "BUILDER" || capture.changedPaths.length !== 0) {
        await settleExecutionRunFailure(
          runtime,
          run,
          approval,
          task,
          null,
          new TypeError("TASK_ALREADY_SATISFIED requires a zero-diff BUILDER Run"),
          diagnosticEvidence,
        );
        return;
      }
      if (!(await executionAuthorityIsFreshForSuccess(runtime, run, approval, task))) {
        return;
      }
      // §40.4: an evidence-only no-op is not self-justifying. Require the single
      // pure no-op observer-proof decision before finalizing TASK_ALREADY_SATISFIED
      // for every authorized shared mutation. The no-op payload is not persisted
      // until the settlement below, so project it with a sequence after every
      // existing event solely for this decision; no state is written here.
      const noOpPayload = terminalBatch.find((payload) => payload.tag === "TASK_ALREADY_SATISFIED");
      const persistedEvents = listRunEvents(runtime, run.id);
      const noOpOperations = await signedOperationAdmission(runtime, approval, task, closure);
      const noOpEvents =
        noOpPayload === undefined
          ? persistedEvents
          : [
              ...persistedEvents,
              {
                id: newRunEventId(),
                runId: run.id,
                sequence: persistedEvents.reduce((max, event) => Math.max(max, event.sequence), 0) + 1,
                occurredAt: nowIsoDateTime(),
                event: noOpPayload,
              } satisfies RunEvent,
            ];
      if (
        noOpPayload === undefined ||
        !noOpObserverProofIsAdmitted({
          task,
          operations: noOpOperations.operationById,
          builderRun: run,
          events: noOpEvents,
          verifiedEvidenceEventIds: verifiedEvidenceEventIds(runtime, noOpEvents),
        })
      ) {
        await settleExecutionRunFailure(
          runtime,
          run,
          approval,
          task,
          null,
          new TypeError("TASK_ALREADY_SATISFIED lacks admitted no-op observer proof"),
          diagnosticEvidence,
        );
        return;
      }
      const plan = await signedPlanBytes(runtime, approval);
      const finalized = withTransaction(runtime.database, () => {
        if (!runAcceptsFinalization(runtime, run.id, approval.id)) return false;
        if (confirmTerminalTurn === null) throw new TypeError("no-op execution result has no confirmed turn");
        confirmTerminalTurn();
        persistProviderEvents(runtime, getRun(runtime, run.id), terminalBatch);
        updateRun(runtime, run.id, {
          ...nextSignedRunSettlement(getRun(runtime, run.id), { tag: "NO_OP" }),
          endedAt: nowIsoDateTime(),
        });
        markTaskState(runtime, task.id, nextSignedTaskState(task.state, { tag: "NO_OP" }));
        completeExecutionAggregate(runtime, approval, plan, getRun(runtime, run.id));
        return true;
      });
      if (!finalized) return;
      return;
    }
    if (run.role === "BUILDER" && capture.changedPaths.length === 0) {
      const failureEvidence = latestProviderDiagnosticEvidence(runtime, run.id) ?? diagnosticEvidence;
      await settleExecutionRunFailure(
        runtime,
        run,
        approval,
        task,
        null,
        new TypeError("zero-diff BUILDER Run did not explicitly classify the task as already satisfied"),
        failureEvidence,
      );
      return;
    }
    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;
    publishCandidate(runtime, getRun(runtime, run.id), capture);
  } catch (error) {
    const classification = productiveInvocationFailureClassification(error);
    if (classification === null) throw error;
    await settleExecutionRunFailure(runtime, run, approval, task, classification, error, diagnosticEvidence);
  }
};

// Final-success authority freshness belongs to the turn that commits success:
// every caller is a turn function, and its only downstream effect is this
// owner's reviewFailureReaction. Keeping it here removes the former
// execution-settlement -> execution-turn import edge and leaves one direction.
export const executionAuthorityIsFreshForSuccess = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  task: ExecutionTask,
): Promise<boolean> => {
  let fresh: boolean;
  try {
    fresh = await currentMaterialFresh(runtime, approval);
  } catch (error) {
    const failure = validationFailure(
      "V1",
      "PRECONDITION_FAILED",
      error instanceof Error ? error.message : String(error),
    );
    await reviewFailureReaction(runtime, run, approval, task, failure);
    return false;
  }
  if (!runAcceptsFinalization(runtime, run.id, approval.id)) return false;
  if (fresh) return true;

  const failure = validationFailure(
    "V1",
    "APPROVAL_STALE",
    "current material authority changed before execution success could be committed",
  );
  await reviewFailureReaction(runtime, run, approval, task, failure);
  return false;
};

export const reviewFailureReaction = async (
  runtime: CoordinatorRuntime,
  run: Run,
  approval: Approval,
  task: ExecutionTask,
  failure: PendingValidationFailure,
  preceding: readonly RunEventPayload[] = [],
  confirmTurn?: () => readonly EvidenceRef[],
): Promise<void> => {
  assertExecutionRunIdentity(run, task, approval);
  if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;
  if (task.id !== run.executionTaskId || task.approvalId !== approval.id)
    throw new TypeError("validation reaction lacks the admitted task identity");
  const classification = failure.classification;
  const repairable =
    classification === "TEST_FAILURE" || classification === "REVIEW_FAILURE" || classification === "CHANGE_BLOAT";
  let route: "R1" | "R2" | "DESIGN" | "PLAN" | "R3" | null = null;
  if (classification === "BLOCKED_FOR_REANALYSIS") {
    const review = preceding.find(
      (payload) => payload.tag === "REVIEW_FAILED" && payload.classification === "BLOCKED_FOR_REANALYSIS",
    );
    if (review?.tag !== "REVIEW_FAILED" || review.classification !== "BLOCKED_FOR_REANALYSIS")
      throw new TypeError("BLOCKED_FOR_REANALYSIS requires the owning REVIEW_FAILED payload");
    route = review.returnTo;
  } else if (classification === "APPROVAL_STALE") {
    const owners = await approvalChangedOwners(runtime, approval);
    if (owners.length === 0) throw new TypeError("earlier stale authority owner is unproved");
    route = routeApprovalStale(owners);
  } else if (!repairable) {
    route = routeValidationFailure(classification);
  }
  const plan = route === null ? await signedPlanBytes(runtime, approval) : null;
  const returned = withTransaction(runtime.database, () => {
    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return false;
    const canRepair =
      repairable && semanticRepairIsAllowed(classification, priorSemanticRepairClassifications(runtime, task.id));
    confirmTurn?.();
    const persisted = persistProviderEvents(runtime, getRun(runtime, run.id), [...preceding, failure]);
    updateRun(runtime, run.id, {
      ...nextSignedRunSettlement(getRun(runtime, run.id), {
        tag: "VALIDATION_FAILURE",
        classification,
        repairable: canRepair,
      }),
      endedAt: nowIsoDateTime(),
    });
    if (route !== null) {
      if (
        classification !== "SPEC_INVALID" &&
        classification !== "SCOPE_BREACH" &&
        classification !== "GOVERNANCE_BREACH" &&
        classification !== "BLOCKED_FOR_REANALYSIS" &&
        classification !== "APPROVAL_STALE"
      )
        throw new TypeError("unclassified signed return");
      const controllingEvent = persisted.at(-1);
      if (controllingEvent?.event.tag !== "VALIDATION_FAILED")
        throw new TypeError("signed return lacks persisted failure");
      blockOldApprovalAndReturn(runtime, approval, route, classification, controllingEvent);
      return true;
    }
    if (!canRepair) {
      if (plan === null) throw new TypeError("missing signed PLAN for execution block");
      markTaskState(runtime, task.id, nextSignedTaskState(task.state, { tag: "BLOCK" }));
      applyExecutionBlockDecision(runtime, approval, plan);
    } else {
      nextSignedTaskState(task.state, { tag: "REPAIRABLE_FAILURE" });
    }
    return false;
  });
  if (returned) await drainRetiredExecutionEffects(runtime, approval);
};
const reviewerInputs = (
  runtime: CoordinatorRuntime,
  candidateEvent: RunEvent,
  capture: CandidateCapture,
  mechanicalEvents: readonly RunEvent[],
): string => {
  if (candidateEvent.event.tag !== "CANDIDATE_STATE_RECORDED") {
    throw new TypeError("reviewer inputs require the exact candidate-state event");
  }
  // Use the shared run-owned required-text reader so the rendered diff and
  // every cited evidence ref pass identical hash, media-type and fatal UTF-8
  // proof; rendering policy is not duplicated at this consumer.
  const patchText = readRequiredTextEvidence(runtime, candidateEvent.runId, candidateEvent.event.patch);
  const evidence = renderRequiredEventEvidence(runtime, mechanicalEvents);
  return [
    "V4 reviewer inputs supplied by the coordinator:",
    `Replayed candidate changed paths: ${canonicalJson(capture.changedPaths)}`,
    "Exact resulting candidate diff:",
    patchText,
    "Mechanical validation events completed before V4:",
    ...mechanicalEvents.map((event) => canonicalJson(event.event)),
    evidence.length === 0 ? "" : "Mechanical validation evidence bytes:",
    evidence,
    "The mechanical gates above are already executed coordinator evidence. Do not rerun them through shell/execute. Use read/glob/grep only if additional repository inspection is materially required.",
  ]
    .filter((value) => value.length > 0)
    .join("\n\n");
};

export const executeReviewerRun = async (
  runtime: CoordinatorRuntime,
  run: Run,
  task: ExecutionTask,
  approval: Approval,
): Promise<void> => {
  if (run.role !== "REVIEWER") throw new TypeError("review execution Run must be REVIEWER");
  assertExecutionRunIdentity(run, task, approval);
  if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
  const candidateEvent = candidateForRun(runtime, run, approval);
  if (candidateEvent === null) throw new TypeError("REVIEWER requires candidate trigger");
  const capture = loadCandidateCapture(runtime, candidateEvent);
  const workItem = getWorkItem(runtime, run.workItemId);
  const workspace = workspaceForRun(runtime, run.id);

  try {
    await replayAndVerifyCandidate(workItem.repositoryRoot, workspace, approval.baselineCommit, capture);
  } catch (error) {
    const failure = validationFailure(
      "V1",
      "PRECONDITION_FAILED",
      error instanceof Error ? error.message : String(error),
    );
    await reviewFailureReaction(runtime, run, approval, task, failure);
    return;
  }

  const preflightResult = await preflightExecutionRun(runtime, run, approval, task);
  if (preflightResult === null) return;
  const [preflight, preflightFailure] = preflightResult;
  if (preflightFailure !== null) {
    await reviewFailureReaction(runtime, run, approval, task, preflightFailure);
    return;
  }

  const closure = approvalClosure(runtime, approval);
  const operations = await signedOperationAdmission(runtime, approval, task, closure);
  const protectedPaths = [closure.plan, closure.r3, ...closure.material]
    .filter((artifact) => artifact.orderSource === undefined)
    .map((artifact) => artifact.repositoryPath);
  const scopeError = validateChangedPaths(task, capture.changedPaths, protectedPaths);
  if (scopeError !== null) {
    const failure = validationFailure("V2", "SCOPE_BREACH", scopeError);
    await reviewFailureReaction(runtime, run, approval, task, failure);
    return;
  }
  const v2 = appendValidationPassed(runtime, run.id, "V2");

  const context = await approvalContextForRun(runtime, approval, task, run);
  const v3 = await runRequiredGates(runtime, run, approval, task, workspace, "V3");
  if (v3 === null) return;
  if (!("event" in v3)) {
    await reviewFailureReaction(runtime, run, approval, task, ...v3);
    return;
  }

  let reviewPayloads: readonly RunEventPayload[];
  let confirmReviewTurn: () => readonly EvidenceRef[];
  let reviewOutcome: "PASS" | "FAIL" | null = null;
  let diagnosticEvidence: readonly EvidenceRef[] = [];
  try {
    let triggeringEvent: RunEvent = v3;
    // §40.3: the full reviewer input set is rebuilt on EVERY turn. Proof-event
    // identities are recomputed so a freshly obtained read-only result is
    // offered for citation, and operator results are appended rather than
    // replacing the reviewer inputs or the offered-evidence set.
    let operationResultText = "";
    const offeredEvents: RunEvent[] = [...preflight, v2, v3];
    const renderReviewPrompt = (offeredProofEvents: readonly RunEvent[]): Promise<string> =>
      executionPrompt(
        workItem,
        "REVIEWER",
        task,
        context,
        undefined,
        [
          reviewerInputs(runtime, candidateEvent, capture, [...preflight, v2, v3]),
          reviewerProofInputs(runtime, offeredProofEvents),
          renderRequiredQaEvidence(runtime, context.qa?.events ?? []),
          operationResultText,
        ]
          .filter(Boolean)
          .join("\n\n"),
        runtime.stateRoot,
        boundMethodForExecutionRun(runtime, run, workItem, task, context),
      );
    if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
    const active = await startProviderForExecutionRun(runtime, run, task, context, workspace);
    if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) {
      await stopActiveProvider(runtime, run.id);
      return;
    }
    const binding = instructionBindingEvidenceForRun(runtime, run);
    const selectedModel = retainedModelForExecutionTurn(runtime, run, workItem, approval.id, context);
    if (binding === null || selectedModel === null)
      throw productiveInvocationFailure(
        "PRECONDITION_FAILED",
        new TypeError("review turn requires exact retained binding and model"),
      );
    const submission = context.qa?.events[0];
    const submitted = submission === undefined ? null : candidateSubmissionFindingIds(submission);
    while (true) {
      if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) return;
      const triggerId = triggeringEvent.id;
      // §40.3/§40.4: the single core proof-eligibility decision is recomputed
      // every turn so a freshly obtained read-only result can be offered and
      // cited; its offered ids drive both the prompt and the projection, and
      // extended tasks additionally require citations at admission.
      const criterion = reviewerCriterionProof(runtime, run, task, approval, candidateEvent, operations);
      const turnPrompt = await renderReviewPrompt(criterion.offeredEvents);
      // QA-linked REVIEWER binds the exact submitted finding IDs in the one
      // projection used for both transport schema and same-turn confirmation.
      // §40.3 narrows OPERATION_REQUESTED to signed READ_ONLY ids for REVIEWER.
      // §40.4 sets the proof-citation options only for an eligible extended
      // task; historical and evidence-only no-op tasks leave them unset.
      const projection: ProviderOutputProjection = providerOutputProjectionForRole("REVIEWER", {
        ...(submitted === null ? {} : { qaFindingIds: submitted }),
        ...operationProjectionContext(operations),
        ...(criterion.eligibility.tag === "ELIGIBLE"
          ? {
              requireCriterionProofCitations: true,
              admittedCriterionProofEventIds: [...criterion.eligibility.offeredProofEventIds],
            }
          : {}),
        admittedEvidenceRefs: offeredProviderEvidence(runtime, run, offeredEvents),
      });
      confirmReviewTurn = () =>
        confirmProviderResultEvidence(runtime, run, payloads, () =>
          readConfirmedProviderTurnEvidence(
            runtime,
            run,
            approval.id,
            triggerId,
            binding,
            selectedModel,
            turnPrompt,
            projection,
          ),
        );
      const payloads = await runOpenCodeTurn(
        active.server,
        active.sessionId,
        run,
        triggerId,
        "REVIEWER",
        task,
        [],
        turnPrompt,
        selectedModel,
        (record, stderr) => {
          diagnosticEvidence = recordProviderDiagnostics(runtime, run.id, record, stderr);
        },
        createAgentActivityRecorder(runtime, run.id),
        createInvocationEvidenceSink(runtime, run, approval.id, triggerId, binding, selectedModel),
        () => assertExecutionTransportOwner(runtime, run, approval.id, active),
        active.cancellation.signal,
        projection,
      );
      if (!runAcceptsFinalization(runtime, run.id, approval.id) || runtime.schedulerStopped) {
        await stopActiveProvider(runtime, run.id);
        return;
      }
      assertExecutionTransportOwner(runtime, run, approval.id, active);
      confirmReviewTurn();
      assertExecutionTransportOwner(runtime, run, approval.id, active);
      const repairAttempted = providerTurnUsedFormatRepair(runtime, run, triggerId);
      // Admit the whole batch before any operation, validation/event effect.
      const outcome = admitReviewerControl(
        payloads,
        submitted,
        projection.context,
        operations,
        repairAttempted,
        criterion,
      );
      if (outcome.tag === "REFUSE") {
        await stopActiveProvider(runtime, run.id);
        await settleExecutionRunFailure(
          runtime,
          run,
          approval,
          task,
          "PRECONDITION_FAILED",
          new TypeError(outcome.detail),
          diagnosticEvidence,
        );
        return;
      }
      if (outcome.tag === "OPERATION") {
        // §40.3: recheck ownership/scope before persistence, execute once and
        // continue this same Run/session with the result and its evidence.
        admitOperationAdmissionIsCurrent(runtime, run, task, approval, workspace);
        const persisted = persistExecutionProviderEvents(runtime, run, approval, payloads, confirmReviewTurn);
        if (persisted === null) return;
        const requestEvent = persisted.find((event) => event.event.tag === "OPERATION_REQUESTED");
        if (requestEvent === undefined || requestEvent.event.tag !== "OPERATION_REQUESTED")
          throw new TypeError("admitted OPERATION_REQUESTED was not persisted");
        const resultEvent = await executeAdmittedOperation(
          runtime,
          run,
          approval,
          operations,
          outcome.request,
          requestEvent,
          workspace,
          candidateEvent,
          active.cancellation.signal,
        );
        triggeringEvent = resultEvent;
        offeredEvents.push(requestEvent, resultEvent);
        operationResultText = [
          operationResultText,
          "Coordinator operation result:",
          canonicalJson(resultEvent.event),
          renderRequiredEventEvidence(runtime, [resultEvent]),
          "This read-only result is an observation, not a semantic verdict. Continue this same Run/session; a nonzero exit code alone proves no acceptance, and a not-executed result confers no criterion credit.",
        ]
          .filter(Boolean)
          .join("\n\n");
        continue;
      }
      reviewOutcome = outcome.tag;
      reviewPayloads = payloads;
      break;
    }
  } catch (error) {
    await stopActiveProvider(runtime, run.id);
    const classification = productiveInvocationFailureClassification(error);
    await settleExecutionRunFailure(runtime, run, approval, task, classification, error, diagnosticEvidence);
    return;
  }
  await stopActiveProvider(runtime, run.id);
  if (!runAcceptsFinalization(runtime, run.id, approval.id)) return;
  if (reviewOutcome === null) return;
  if (reviewOutcome === "FAIL") {
    const reviewFailure = reviewPayloads.find((event) => event.tag === "REVIEW_FAILED");
    if (reviewFailure?.tag !== "REVIEW_FAILED") {
      throw new TypeError("admitted REVIEW_FAILED payload missing from review batch");
    }
    const failure = validationFailure(
      "V4",
      reviewFailure.classification,
      reviewFailure.summary,
      reviewFailure.evidence,
    );
    try {
      await reviewFailureReaction(runtime, run, approval, task, failure, reviewPayloads, confirmReviewTurn);
    } catch (error) {
      const classification = productiveInvocationFailureClassification(error);
      if (classification === null) throw error;
      await settleExecutionRunFailure(runtime, run, approval, task, classification, error, diagnosticEvidence);
    }
    return;
  }
  const reviewPass = reviewPayloads.find((event) => event.tag === "REVIEW_PASSED");
  if (
    reviewPass?.tag !== "REVIEW_PASSED" ||
    reviewPass.minimumChange === undefined ||
    reviewPass.minimumChangeSummary === undefined
  ) {
    await settleExecutionRunFailure(
      runtime,
      run,
      approval,
      task,
      null,
      new TypeError("REVIEWER did not emit a complete REVIEW_PASSED result"),
      diagnosticEvidence,
    );
    return;
  }
  const reviewEvidence = reviewPass.evidence;
  let v4: RunEvent | null;
  try {
    v4 = withTransaction(runtime.database, () => {
      if (!runAcceptsFinalization(runtime, run.id, approval.id)) return null;
      confirmReviewTurn();
      persistProviderEvents(runtime, getRun(runtime, run.id), reviewPayloads);
      return appendValidationPassed(runtime, run.id, "V4", reviewEvidence);
    });
  } catch (error) {
    const classification = productiveInvocationFailureClassification(error);
    if (classification === null) throw error;
    await settleExecutionRunFailure(runtime, run, approval, task, classification, error, diagnosticEvidence);
    return;
  }
  if (v4 === null) return;

  const authorityPaths = new Set(protectedPaths);
  const governanceViolation = capture.changedPaths.find((path) => authorityPaths.has(path));
  if (governanceViolation !== undefined) {
    const failure = validationFailure(
      "V5",
      "GOVERNANCE_BREACH",
      `candidate mutates signed authority: ${governanceViolation}`,
    );
    await reviewFailureReaction(runtime, run, approval, task, failure);
    return;
  }
  const v5 = await runRequiredGates(runtime, run, approval, task, workspace, "V5");
  if (v5 === null) return;
  if (!("event" in v5)) {
    await reviewFailureReaction(runtime, run, approval, task, ...v5);
    return;
  }

  const forecastVariance = forecastVariancePaths(task, capture.changedPaths);
  const varianceEvidence = writeRunEvidence(
    runtime,
    run.id,
    "validation/v6-change-surface.json",
    new TextEncoder().encode(
      canonicalJson({
        forecast: task.changeSurface,
        actual: capture.changedPaths,
        unforecast: forecastVariance,
      }),
    ),
    "application/json",
  );
  const v6Evidence = [...reviewEvidence, varianceEvidence];
  if (reviewPass.minimumChange === "CHANGE_BLOAT") {
    if (reviewPass.minimumChangeSummary === null) {
      throw new TypeError("CHANGE_BLOAT review pass requires a summary");
    }
    const failure = validationFailure("V6", "CHANGE_BLOAT", reviewPass.minimumChangeSummary, v6Evidence);
    await reviewFailureReaction(runtime, run, approval, task, failure);
    return;
  }
  const v6 = withTransaction(runtime.database, () =>
    runAcceptsFinalization(runtime, run.id, approval.id)
      ? appendValidationPassed(runtime, run.id, "V6", v6Evidence)
      : null,
  );
  if (v6 === null) return;

  const v7 = await runRequiredGates(runtime, run, approval, task, workspace, "V7");
  if (v7 === null) return;
  if (!("event" in v7)) {
    await reviewFailureReaction(runtime, run, approval, task, ...v7);
    return;
  }
  if (!(await executionAuthorityIsFreshForSuccess(runtime, run, approval, task))) {
    return;
  }

  const validationEvents = [
    ...preflight.filter((event) => event.event.tag === "VALIDATION_PASSED"),
    v2,
    v3,
    v4,
    v5,
    v6,
    v7,
  ];
  const byStage = new Map<ValidationStage, RunEvent>();
  for (const event of validationEvents) {
    if (event.event.tag === "VALIDATION_PASSED") byStage.set(event.event.stage, event);
  }
  const ordered = validationStages.map((stage) => {
    const event = byStage.get(stage);
    if (event === undefined) throw new TypeError(`missing final REVIEWER validation pass ${stage}`);
    return event.id;
  });

  const plan = await signedPlanBytes(runtime, approval);
  const finalized = withTransaction(runtime.database, () => {
    if (!runAcceptsFinalization(runtime, run.id, approval.id)) return false;
    const member = appendRunEvent(runtime, run.id, {
      tag: "CANDIDATE_RECORDED",
      candidateStateEventId: candidateEvent.id,
      validationEventIds: ordered,
    });
    updateRun(runtime, run.id, {
      ...nextSignedRunSettlement(getRun(runtime, run.id), { tag: "CANDIDATE_COMPLETE" }),
      endedAt: nowIsoDateTime(),
    });
    markTaskState(runtime, task.id, nextSignedTaskState(task.state, { tag: "CANDIDATE_COMPLETE" }));
    completeExecutionAggregate(runtime, approval, plan, getRun(runtime, run.id), member);
    return true;
  });
  if (!finalized) return;
};
