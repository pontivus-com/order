import {
  canonicalJson,
  classifyStageInput,
  currentReadinessFinding,
  isProviderTurnTrigger,
  latestCurrentStageRun,
  orderedEvents,
} from "./canonical.ts";
import {
  type AdmittedArtifactProposalTuple,
  type Approval,
  type ArtifactProposalCreatedContent,
  type ArtifactRef,
  type ArtifactRefId,
  artifactProposalMatchesAdmittedTuple,
  type CandidateReviewEvent,
  type EvidenceRef,
  type ProviderPreparedRequest,
  type ReadinessEdit,
  type ReadinessGap,
  type ReadinessReturnTarget,
  type ReconcileWorkItemAuthority,
  type ReconcileWorkItemSourcesCommand,
  type ResumeWorkItem,
  type Run,
  type RunEvent,
  type RunEventId,
  type RunEventPayload,
  type RunId,
  type Sha256,
  type StageCompletion,
  StageCompletionSchema,
  type StageDecision,
  type StageDecisionCommand,
  type StageProviderBatchRejectionCode,
  type StartWorkItemRun,
  type UpstreamReturnStage,
  type WorkItem,
  type WorkItemDecision,
  type WorkItemId,
  type WorkItemSourceSnapshot,
  type WorkStage,
} from "./contracts.ts";
import { conformanceEventMatchesRepair } from "./governance.ts";
import {
  artifactDirectEditIsAllowed,
  artifactReturnOwner,
  evaluateStageCompletion,
  preSignoffResumeOwnerIsAdmitted,
  stageCompletionDestination,
  stageRank,
} from "./lifecycle.ts";
import { markdownSections } from "./markdown-blocks.ts";
import { providerTagsForRole } from "./provider-contract.ts";
import {
  allowedR1CompletionsForSchema,
  projectRequirementOwners,
  prospectiveR1CompletionsForSchema,
} from "./work-item-source.ts";

export type { UpstreamReturnStage } from "./contracts.ts";

export type StageRunInteraction =
  | Readonly<{ tag: "PROCESSING" }>
  | Readonly<{ tag: "OPEN" }>
  | Readonly<{ tag: "REQUIRED_INPUT"; requestEventId: RunEventId }>
  | Readonly<{ tag: "CLOSED" }>;

export type ProposalDecision =
  | Readonly<{ tag: "NONE" }>
  | Readonly<{ tag: "PENDING"; proposalEventId: RunEventId }>
  | Readonly<{ tag: "ADOPTION_IN_PROGRESS"; proposalEventId: RunEventId }>;
export type MaterialCurrentness = Readonly<{ tag: "CURRENT" }> | Readonly<{ tag: "STALE"; owner: UpstreamReturnStage }>;
export type RecoveryDisposition =
  | Readonly<{ tag: "NONE" }>
  | Readonly<{ tag: "RETRY_CURRENT_STAGE" }>
  | Readonly<{ tag: "START_NEW_STAGE_ATTEMPT" }>
  | Readonly<{ tag: "RESUME_CURRENT_OWNER" }>
  | Readonly<{ tag: "RECONCILE_AUTHORITY" }>;

export type StageRunStatusCause =
  | Readonly<{ tag: "INPUT_REQUESTED" | "INPUT_RECEIVED" | "CONFORMANCE_PASSED" | "CONFORMANCE_FAILED" | "RETIRE" }>
  | Readonly<{ tag: "HUMAN_DECISION"; decision: "ACCEPT" | "RETURN" }>;

export const nextStageRunStatus = (run: Pick<Run, "role" | "status">, cause: StageRunStatusCause): Run["status"] => {
  if (run.role !== "STAGE" || (run.status !== "RUNNING" && run.status !== "WAITING_FOR_INPUT")) {
    throw new TypeError("STAGE status transition requires an active STAGE Run");
  }
  switch (cause.tag) {
    case "INPUT_REQUESTED":
      if (run.status !== "RUNNING") throw new TypeError("input request requires RUNNING STAGE Run");
      return "WAITING_FOR_INPUT";
    case "INPUT_RECEIVED":
      if (run.status !== "WAITING_FOR_INPUT") throw new TypeError("input reply requires WAITING_FOR_INPUT STAGE Run");
      return "RUNNING";
    case "CONFORMANCE_PASSED":
      return "COMPLETED";
    case "CONFORMANCE_FAILED":
      return "BLOCKED";
    case "RETIRE":
      return "CANCELLED";
    case "HUMAN_DECISION":
      return cause.decision === "ACCEPT" ? "COMPLETED" : "CANCELLED";
  }
};

export const stageEntryPredecessorOwner = (
  workItem: Pick<WorkItem, "id" | "stage">,
): Pick<WorkItem, "id" | "stage"> => ({
  id: workItem.id,
  stage:
    workItem.stage === "AWAITING_SIGNOFF" || workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE"
      ? "R3"
      : workItem.stage,
});

export const unresolvedInputRequests = (run: Run, events: readonly RunEvent[]): readonly RunEvent[] => {
  let pending: RunEvent | null = null;
  for (const event of events) {
    if (event.event.tag === "HUMAN_INPUT_REQUESTED") {
      if (pending !== null) {
        throw new TypeError("STAGE Run has multiple unresolved input requests");
      }
      pending = event;
      continue;
    }
    if (event.event.tag !== "HUMAN_INPUT_RECEIVED") continue;

    const kind = classifyStageInput(run, event, events);
    if (kind === null) throw new TypeError("unqualified stage input");
    if (kind !== "ANSWER") {
      if (pending !== null) {
        throw new TypeError("free-form human input cannot bypass a required input request");
      }
      continue;
    }
    if (pending === null || pending.id !== event.event.requestEventId) {
      throw new TypeError("human input response must bind the exact current required request");
    }
    pending = null;
  }
  return pending === null ? [] : [pending];
};
export const stageRunInteraction = (run: Run, events: readonly RunEvent[]): StageRunInteraction => {
  if (run.role !== "STAGE") {
    throw new TypeError("stageRunInteraction requires a STAGE Run");
  }
  // Callers may supply the exact linked history across STAGE attempts. This
  // derivation is always Run-local: numeric RunEvent.sequence belongs to its
  // owning Run and is never compared against another Run's sequence here.
  const history = orderedEvents(
    run,
    events.filter((event) => event.runId === run.id),
  );
  if (run.status === "COMPLETED" || run.status === "BLOCKED" || run.status === "FAILED" || run.status === "CANCELLED") {
    return { tag: "CLOSED" };
  }

  const started = history.filter((event) => event.event.tag === "STAGE_STARTED");
  if (
    started.length !== 1 ||
    started[0]?.event.tag !== "STAGE_STARTED" ||
    started[0].event.stage !== run.stage ||
    started[0].event.mode !== run.mode ||
    started[0].event.continuedFromRunId === run.id
  ) {
    throw new TypeError("active STAGE Run requires exactly one linked STAGE_STARTED");
  }

  const unresolved = unresolvedInputRequests(run, history);
  if (unresolved.length > 1) {
    throw new TypeError("STAGE Run has multiple unresolved input requests");
  }
  if (run.status === "WAITING_FOR_INPUT") {
    const request = unresolved[0];
    if (request === undefined) {
      throw new TypeError("WAITING_FOR_INPUT requires one unresolved request");
    }
    return { tag: "REQUIRED_INPUT", requestEventId: request.id };
  }
  if (unresolved.length !== 0) {
    throw new TypeError("RUNNING STAGE Run cannot have unresolved required input");
  }

  const triggerIndex = history.findLastIndex((event) => isProviderTurnTrigger(run, event, history));
  if (triggerIndex < 0) {
    throw new TypeError("STAGE Run has no provider-turn trigger");
  }
  const result = history
    .slice(triggerIndex + 1)
    .filter(
      (event) =>
        event.event.tag !== "PROVIDER_DIAGNOSTICS_RECORDED" &&
        event.event.tag !== "AGENT_ACTIVITY_RECORDED" &&
        event.event.tag !== "STAGE_ENTRY_RECORDED" &&
        event.event.tag !== "STAGE_SAVE_REQUESTED" &&
        event.event.tag !== "STAGE_SAVE_ABORTED" &&
        event.event.tag !== "STAGE_CONTINUATION_HELD" &&
        event.event.tag !== "STAGE_CONTINUATION_RESUMED",
    );
  if (result.length === 0) return { tag: "PROCESSING" };
  if (result.some((event) => event.event.tag === "STAGE_BLOCKED" || event.event.tag === "STAGE_COMPLETED")) {
    throw new TypeError("active STAGE Run contains terminal provider control");
  }
  const finalMessages = result.filter((event) => event.event.tag === "AGENT_MESSAGE_FINAL");
  if (
    finalMessages.length !== 1 ||
    finalMessages[0]?.event.tag !== "AGENT_MESSAGE_FINAL" ||
    finalMessages[0].event.text.trim().length === 0
  ) {
    return { tag: "PROCESSING" };
  }
  return { tag: "OPEN" };
};
/** One unsettled human ACCEPT in the current stage-entry occurrence.
 * Independent attempts do not erase consent; a later lawful return to the
 * same stage has a different entry identity. All facts are canonical Runs/events. */
export const unfinishedAcceptedStageCustody = (
  input: Omit<DraftHeadInput, "decisions">,
): readonly [decision: RunEvent, predecessor: Run] | null => {
  const owned = input.runs.filter(
    (run) => run.workItemId === input.workItemId && run.role === "STAGE" && run.stage === input.stage,
  );
  const latest = latestCurrentStageRun({ id: input.workItemId, stage: input.stage }, owned);
  if (latest === null) return null;
  const byId = new Map(owned.map((run) => [run.id, run] as const));
  const starts = new Map(
    owned.flatMap((run) => {
      const own = input.events.filter((event) => event.runId === run.id && event.event.tag === "STAGE_STARTED");
      if (own.length > 1) throw new TypeError("stage entry has multiple starts");
      return own.length === 0 ? [] : [[run.id, own[0]!] as const];
    }),
  );
  if (!starts.has(latest.id)) {
    // A historical Run without STAGE_STARTED cannot displace durable consent.
    // Missing causal evidence fails closed rather than creating new Start authority.
    if (
      input.events.some(
        (event) =>
          byId.has(event.runId) &&
          event.event.tag === "STAGE_DECISION_RECORDED" &&
          event.event.decision.tag === "ACCEPT",
      )
    )
      throw new TypeError("latest STAGE Run lacks its start in accepted conformance history");
    return null;
  }
  const entryFor = (runId: RunId, seen: Set<RunId> = new Set()): RunEventId => {
    if (seen.has(runId)) throw new TypeError("cyclic accepted stage entry lineage");
    seen.add(runId);
    const start = starts.get(runId);
    if (start?.event.tag !== "STAGE_STARTED") throw new TypeError("accepted stage entry start is missing");
    const entryId = "entryEventId" in start.event ? start.event.entryEventId : null;
    const prior = start.event.continuedFromRunId;
    if (prior === undefined) {
      if ("acceptedDecisionEventId" in start.event && typeof start.event.acceptedDecisionEventId === "string")
        throw new TypeError("accepted stage conformance requires a linked predecessor");
      return entryId ?? start.id;
    }
    if (!byId.has(prior)) throw new TypeError("accepted stage entry predecessor is foreign");
    const previousEntry = entryFor(prior, seen);
    if (entryId !== null && entryId !== previousEntry)
      throw new TypeError("accepted stage conformance entry differs from its predecessor");
    return previousEntry;
  };
  const entryId = entryFor(latest.id);
  if (
    input.events.some(
      (event) =>
        event.event.tag === "STAGE_ENTRY_RECORDED" &&
        event.event.to === input.stage &&
        !stageEntryIsConsumed(input.events, event.id),
    )
  )
    return null;
  const members = owned.filter((run) => starts.has(run.id) && entryFor(run.id) === entryId);
  const memberIds = new Set(members.map((run) => run.id));
  const accepted = input.events.filter(
    (event) =>
      memberIds.has(event.runId) &&
      event.event.tag === "STAGE_DECISION_RECORDED" &&
      event.event.decision.tag === "ACCEPT",
  );
  const decisions = new Map(accepted.map((event) => [event.id, event] as const));
  for (const run of members) {
    const start = starts.get(run.id);
    if (
      start?.event.tag !== "STAGE_STARTED" ||
      !("acceptedDecisionEventId" in start.event) ||
      typeof start.event.acceptedDecisionEventId !== "string"
    )
      continue;
    const decision = decisions.get(start.event.acceptedDecisionEventId);
    if (decision?.event.tag !== "STAGE_DECISION_RECORDED" || decision.runId === run.id)
      throw new TypeError("accepted stage continuation lacks its exact predecessor decision");
    // The explicit ACCEPT id must be inherited along actual continuedFromRunId
    // links, not copied onto a same-entry independent Run.
    const seen = new Set<RunId>();
    let cursor = run.id;
    while (cursor !== decision.runId) {
      if (seen.has(cursor)) throw new TypeError("cyclic accepted conformance lineage");
      seen.add(cursor);
      const link = starts.get(cursor);
      if (
        link?.event.tag !== "STAGE_STARTED" ||
        !("acceptedDecisionEventId" in link.event) ||
        link.event.acceptedDecisionEventId !== decision.id ||
        link.event.continuedFromRunId === undefined ||
        !byId.has(link.event.continuedFromRunId)
      )
        throw new TypeError("accepted conformance does not inherit the exact linked decision");
      cursor = link.event.continuedFromRunId;
    }
  }
  let governing: RunEvent | null = null;
  if (accepted.length > 1) {
    const roots = accepted.filter(
      (event) =>
        event.event.tag === "STAGE_DECISION_RECORDED" &&
        event.event.decision.tag === "ACCEPT" &&
        event.event.decision.target.tag === "PROPOSAL",
    );
    const root = roots[0];
    const rootStart = root === undefined ? undefined : starts.get(root.runId)?.event;
    if (
      roots.length !== 1 ||
      root?.event.tag !== "STAGE_DECISION_RECORDED" ||
      root.event.decision.tag !== "ACCEPT" ||
      root.event.decision.target.tag !== "PROPOSAL" ||
      root.event.owningStage !== input.stage ||
      rootStart?.tag !== "STAGE_STARTED" ||
      !("entryEventId" in rootStart) ||
      rootStart.entryEventId !== entryId
    )
      throw new TypeError("stage entry has no unique causal acceptance root");
    const proposalId = root.event.decision.target.proposalEventId;
    const proposals = input.events.filter((event) => event.id === proposalId);
    const proposal = proposals[0];
    const requests = input.events.filter(
      (event) =>
        memberIds.has(event.runId) &&
        event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
        event.event.proposalEventId === proposalId,
    );
    const request = requests[0];
    const dispositions = input.events.filter(
      (event) =>
        memberIds.has(event.runId) &&
        event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        event.event.proposalEventId === proposalId,
    );
    const disposition = dispositions[0];
    if (
      proposals.length !== 1 ||
      proposal?.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
      proposal.runId !== root.runId ||
      proposal.event.role !== input.stage ||
      proposal.event.authorityLayer !== null ||
      proposal.sequence >= root.sequence ||
      requests.length !== 1 ||
      request?.event.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" ||
      request.runId !== root.runId ||
      !("stageDecisionEventId" in request.event) ||
      request.event.stageDecisionEventId !== root.id ||
      request.sequence <= root.sequence ||
      dispositions.length !== 1 ||
      disposition?.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED" ||
      disposition.runId !== root.runId ||
      disposition.event.disposition !== "ADOPTED" ||
      disposition.event.adoptedArtifactRefId === null ||
      disposition.sequence <= request.sequence
    )
      throw new TypeError("retained acceptance lacks its exact causal publication proof");
    const artifactId = disposition.event.adoptedArtifactRefId;
    const rootDecision = root.event.decision;
    const rootOutcomes = input.events.filter(
      (event) => event.id === rootDecision.outcomeEventId && event.runId === root.runId,
    );
    const rootOutcome = rootOutcomes[0];
    if (
      rootOutcomes.length !== 1 ||
      rootOutcome?.event.tag !== "STAGE_OUTCOME_PROPOSED" ||
      rootOutcome.sequence >= root.sequence ||
      rootOutcome.event.completion.stage !== input.stage
    )
      throw new TypeError("retained acceptance root lacks its exact proposed outcome");
    for (const decision of accepted) {
      if (decision.event.tag !== "STAGE_DECISION_RECORDED" || decision.event.decision.tag !== "ACCEPT")
        throw new TypeError("retained acceptance is not canonical");
      const acceptedDecision = decision.event.decision;
      const outcomes = input.events.filter(
        (event) => event.id === acceptedDecision.outcomeEventId && event.runId === decision.runId,
      );
      const outcome = outcomes[0];
      if (
        decision.event.owningStage !== input.stage ||
        outcomes.length !== 1 ||
        outcome?.event.tag !== "STAGE_OUTCOME_PROPOSED" ||
        outcome.sequence >= decision.sequence ||
        canonicalJson(outcome.event.completion) !== canonicalJson(rootOutcome.event.completion) ||
        (decision.id !== root.id &&
          (decision.event.decision.target.tag !== "ARTIFACT" ||
            decision.event.decision.target.artifactRefId !== artifactId))
      )
        throw new TypeError("retained acceptance conflicts with its causal root");
    }
    for (const event of input.events.filter((value) => memberIds.has(value.runId))) {
      // Material considered by the original human consent is not a later
      // invalidation. Cross-Run ordering is never inferred from timestamps.
      if (event.runId === root.runId && event.sequence < root.sequence) continue;
      switch (event.event.tag) {
        case "STAGE_STARTED":
        case "AGENT_ACTIVITY_RECORDED":
        case "AGENT_MESSAGE_FINAL":
        case "PROVIDER_DIAGNOSTICS_RECORDED":
        case "PROVIDER_FAILED":
        case "STAGE_CONTINUATION_HELD":
        case "STAGE_CONTINUATION_RESUMED":
        case "STAGE_COMPLETED":
        case "CONFORMANCE_PASSED":
        case "STAGE_ENTRY_RECORDED":
          break;
        case "STAGE_OUTCOME_PROPOSED":
          if (canonicalJson(event.event.completion) !== canonicalJson(rootOutcome.event.completion))
            throw new TypeError("retained acceptance has conflicting proposed material");
          break;
        case "STAGE_DECISION_RECORDED":
          if (!decisions.has(event.id)) throw new TypeError("retained acceptance has a competing decision");
          break;
        case "ARTIFACT_PROPOSAL_CREATED":
        case "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED":
        case "ARTIFACT_PROPOSAL_DISPOSITIONED":
          if (event.id !== proposal.id && event.id !== request.id && event.id !== disposition.id)
            throw new TypeError("retained acceptance has competing publication material");
          break;
        default:
          throw new TypeError("retained acceptance has invalidating or unproved material");
      }
    }
    governing = root;
  }
  const unfinished = accepted.filter((decision) => {
    if (decision.event.tag !== "STAGE_DECISION_RECORDED" || decision.event.decision.tag !== "ACCEPT")
      throw new TypeError("accepted stage decision is not canonical");
    const acceptedOutcomeEventId = decision.event.decision.outcomeEventId;
    const outcome = input.events.find(
      (event) =>
        event.id === acceptedOutcomeEventId &&
        event.runId === decision.runId &&
        event.event.tag === "STAGE_OUTCOME_PROPOSED",
    );
    if (outcome?.event.tag !== "STAGE_OUTCOME_PROPOSED")
      throw new TypeError("accepted stage decision lacks its exact outcome");
    const target = decision.event.decision.target;
    const acceptedCompletion = outcome.event.completion;
    const proposal =
      target.tag === "PROPOSAL"
        ? input.events.find(
            (event) =>
              memberIds.has(event.runId) &&
              event.id === target.proposalEventId &&
              event.event.tag === "ARTIFACT_PROPOSAL_CREATED",
          )
        : null;
    const adopted =
      proposal == null
        ? null
        : input.events.find(
            (event) =>
              event.runId === proposal.runId &&
              event.sequence > proposal.sequence &&
              event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
              event.event.proposalEventId === proposal.id &&
              event.event.disposition === "ADOPTED",
          );
    const entitledArtifactId =
      target.tag === "ARTIFACT"
        ? target.artifactRefId
        : adopted?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
          ? adopted.event.adoptedArtifactRefId
          : null;
    return !members.some((run) => {
      const start = starts.get(run.id);
      if (
        start?.event.tag !== "STAGE_STARTED" ||
        !("acceptedDecisionEventId" in start.event) ||
        start.event.acceptedDecisionEventId !== decision.id
      )
        return false;
      const admitted = admittedStageCompletion(input.workItemId, run, input.events);
      if (
        admitted === null ||
        canonicalJson(admitted.completion) !== canonicalJson(acceptedCompletion) ||
        entitledArtifactId === null ||
        admitted.artifactRefIds[0] !== entitledArtifactId
      )
        return false;
      const completionEvent = input.events.find(
        (event) => event.runId === run.id && event.event.tag === "STAGE_COMPLETED",
      );
      const passEvent = input.events.find(
        (event) => event.runId === run.id && event.event.tag === "CONFORMANCE_PASSED",
      );
      const destination = stageCompletionDestination(admitted.completion);
      // A terminal R1 has no successor stage-entry event. Its transition to
      // WorkItem COMPLETE cannot be proved from this stage-local Run history.
      // Retain the ACCEPT while the WorkItem still owns R1; the WorkItem-level
      // projection releases custody only when the canonical stage is COMPLETE.
      if (destination === "COMPLETE") return false;
      return input.events.some(
        (event) =>
          event.runId === run.id &&
          event.event.tag === "STAGE_ENTRY_RECORDED" &&
          event.event.from === run.stage &&
          event.event.to === destination &&
          event.event.cause.tag === "CONFORMANCE" &&
          event.event.cause.completionEventId === completionEvent?.id &&
          event.event.cause.conformanceEventId === passEvent?.id,
      );
    });
  });
  if (governing !== null) {
    const governingId = governing.id;
    if (!unfinished.some((decision) => decision.id === governingId)) return null;
    if (unfinished.length !== accepted.length)
      throw new TypeError("a duplicate acceptance branch already settled independently");
    let leaf = byId.get(governing.runId)!;
    const visited = new Set<RunId>();
    for (;;) {
      if (visited.has(leaf.id)) throw new TypeError("cyclic governing acceptance branch");
      visited.add(leaf.id);
      const children = members.filter((run) => {
        const start = starts.get(run.id)?.event;
        return start?.tag === "STAGE_STARTED" && start.continuedFromRunId === leaf.id;
      });
      if (children.length === 0) break;
      const child = children[0]!;
      const start = starts.get(child.id)?.event;
      if (
        children.length !== 1 ||
        start?.tag !== "STAGE_STARTED" ||
        !("acceptedDecisionEventId" in start) ||
        start.acceptedDecisionEventId !== governing.id
      )
        throw new TypeError("governing acceptance branch has a fork or foreign successor");
      leaf = child;
    }
    if (members.some((run) => !visited.has(run.id) && activeLifecycleRun(run)))
      throw new TypeError("duplicate acceptance branch still owns active work");
    for (const hold of input.events) {
      if (!memberIds.has(hold.runId) || visited.has(hold.runId) || hold.event.tag !== "STAGE_CONTINUATION_HELD")
        continue;
      const resumed = input.events.filter(
        (event) => event.event.tag === "STAGE_CONTINUATION_RESUMED" && event.event.holdEventId === hold.id,
      );
      if (resumed.length !== 1 || resumed[0]!.runId !== hold.runId || resumed[0]!.sequence <= hold.sequence)
        throw new TypeError("duplicate acceptance branch retains unresolved or invalid hold custody");
    }
    return [governing, leaf];
  }
  if (unfinished.length > 1) throw new TypeError("stage entry has multiple unfinished human ACCEPT decisions");
  const decision = unfinished[0] ?? null;
  if (decision !== null && latest.id !== decision.runId) {
    const started = starts.get(latest.id);
    if (
      started?.event.tag !== "STAGE_STARTED" ||
      !("acceptedDecisionEventId" in started.event) ||
      started.event.acceptedDecisionEventId !== decision.id
    )
      throw new TypeError("unfinished accepted conformance was bypassed by an independent stage Run");
  }
  return decision === null ? null : [decision, latest];
};

export const unfinishedAcceptedStageDecision = (input: Omit<DraftHeadInput, "decisions">): RunEvent | null =>
  unfinishedAcceptedStageCustody(input)?.[0] ?? null;

/** Shared stage-local projection for admission, recovery and UI consumers. */
export const unfinishedAcceptedDecisionForWorkItem = (
  workItem: Pick<WorkItem, "id" | "stage">,
  runs: readonly Run[],
  events: readonly RunEvent[],
): RunEvent | null => {
  const stage = workItem.stage;
  if (stage !== "R1" && stage !== "R2" && stage !== "DESIGN" && stage !== "PLAN" && stage !== "R3") return null;
  return unfinishedAcceptedStageDecision({ workItemId: workItem.id, stage, runs, events });
};

export const stageInputIsAdmitted = (interaction: StageRunInteraction, requestEventId: RunEventId | null): boolean => {
  switch (interaction.tag) {
    case "OPEN":
      return requestEventId === null;
    case "REQUIRED_INPUT":
      return requestEventId === interaction.requestEventId;
    case "PROCESSING":
    case "CLOSED":
      return false;
  }
};
type ArtifactProposalPayload = Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }>;
type CurrentContentProposal = ArtifactProposalPayload & { readonly content: string };
/** Current content-bearing proposal: its exact UTF-8 bytes are the postimage. */
export const proposalIsCurrentContent = (payload: RunEventPayload): payload is CurrentContentProposal =>
  payload.tag === "ARTIFACT_PROPOSAL_CREATED" && "content" in payload;
type PermanentAuthorityProposalAdmission = (proposal: ArtifactProposalPayload) => boolean;
const artifactProposalPayload = (run: Run, payload: RunEventPayload): payload is ArtifactProposalPayload => {
  if (payload.tag !== "ARTIFACT_PROPOSAL_CREATED") return false;
  if (
    run.stage !== "R1" &&
    run.stage !== "R2" &&
    run.stage !== "DESIGN" &&
    run.stage !== "PLAN" &&
    run.stage !== "R3"
  ) {
    throw new TypeError("artifact proposal requires a lifecycle artifact-owning stage");
  }
  return true;
};
type WorkingDraft = Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }>;
const draftSupersedes = (event: RunEvent): RunEventId | null | undefined =>
  event.event.tag === "ARTIFACT_PROPOSAL_CREATED" ? event.event.supersedesProposalEventId : undefined;

/** P6 §11: the one admitted current working-draft head over the exact linked
 * STAGE lineage. Callers pass the admitted linked runs and their events; the
 * derivation alone decides what is current, never a timestamp or a filename. */
export type AdmittedDraftStage = Extract<WorkStage, "R1" | "R2" | "DESIGN" | "PLAN" | "R3">;
/** Select the sole observed current null-layer lifecycle output. Callers
 * supply current material observations; history is never promoted by order. */
export const currentLifecycleOutput = (
  workItemId: WorkItemId,
  stage: WorkStage,
  artifacts: readonly ArtifactRef[],
): ArtifactRef | null => {
  if (stage !== "R1" && stage !== "R2" && stage !== "DESIGN" && stage !== "PLAN" && stage !== "R3") return null;
  const matches = artifacts.filter(
    (artifact) =>
      artifact.workItemId === workItemId &&
      artifact.role === stage &&
      artifact.authorityLayer === null &&
      artifact.orderSource === undefined,
  );
  const distinct = new Map(matches.map((artifact) => [artifact.id, artifact] as const));
  if (distinct.size > 1) throw new TypeError("ambiguous current lifecycle output");
  return distinct.values().next().value ?? null;
};
export type DraftHeadInput = Readonly<{
  decisions: readonly WorkItemDecision[];
  workItemId: WorkItemId;
  stage: AdmittedDraftStage;
  runs: readonly Run[];
  events: readonly RunEvent[];
}>;
export type CurrentDraftHead = Readonly<{
  proposal: RunEvent & { event: WorkingDraft };
  run: Run;
}>;

const admittedDraftChain = (input: DraftHeadInput): readonly Run[] => {
  const byRun = new Map<RunId, RunEvent[]>();
  const ids = new Set<RunEventId>();
  for (const event of input.events) {
    if (ids.has(event.id)) throw new TypeError("linked draft history has duplicate RunEvents");
    ids.add(event.id);
    const list = byRun.get(event.runId) ?? [];
    list.push(event);
    byRun.set(event.runId, list);
  }
  for (const [runId, list] of byRun) {
    const ordered = [...list].sort((left, right) => left.sequence - right.sequence);
    orderedEvents({ id: runId }, ordered);
    byRun.set(runId, ordered);
  }
  const stageRuns = input.runs
    .filter((run) => run.workItemId === input.workItemId && run.role === "STAGE" && run.stage === input.stage)
    .sort(
      (left, right) =>
        right.attempt - left.attempt ||
        right.startedAt.localeCompare(left.startedAt) ||
        right.id.localeCompare(left.id),
    );
  const current = stageRuns[0];
  if (current === undefined) return [];
  const chain: Run[] = [];
  const seen = new Set<RunId>();
  let cursor: Run | undefined = current;
  for (;;) {
    if (cursor === undefined) break;
    if (seen.has(cursor.id)) throw new TypeError("linked STAGE draft lineage is cyclic");
    seen.add(cursor.id);
    chain.push(cursor);
    const start: RunEvent | undefined = (byRun.get(cursor.id) ?? []).find(
      (event) => event.event.tag === "STAGE_STARTED",
    );
    const predecessorId: RunId | null | undefined =
      start !== undefined && start.event.tag === "STAGE_STARTED" ? start.event.continuedFromRunId : null;
    if (predecessorId === null || predecessorId === undefined) break;
    const predecessor: Run | undefined = stageRuns.find((run) => run.id === predecessorId);
    if (predecessor === undefined || predecessor.attempt >= cursor.attempt) {
      throw new TypeError("linked STAGE draft predecessor is missing or not earlier");
    }
    cursor = predecessor;
  }
  return chain;
};

/** P6 §11.1: one current unaccepted head, excluding superseded, disposed,
 * foreign and retired drafts. Durable publication intent is a separate fact,
 * consumed by the decision and by supersession admission; it never creates a
 * second head. Candidate-review sequences are a different domain and are never
 * compared here. */
export const currentUnacceptedDraftHead = (input: DraftHeadInput): CurrentDraftHead | null => {
  const chain = admittedDraftChain(input);
  if (chain.length === 0) return null;
  const admittedRunIds = new Set(chain.map((run) => run.id));
  const events = input.events.filter((event) => admittedRunIds.has(event.runId));
  const created = events.filter((event) => event.event.tag === "ARTIFACT_PROPOSAL_CREATED");
  const controls = events.filter(
    (event) =>
      event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" ||
      event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
  );
  const proposalById = new Map(created.map((proposal) => [proposal.id, proposal] as const));
  for (const control of controls) {
    if (
      control.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
      control.event.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"
    )
      continue;
    const proposal = proposalById.get(control.event.proposalEventId);
    if (
      proposal === undefined ||
      (control.runId !== proposal.runId
        ? !("members" in control.event) ||
          chain.findIndex((r) => r.id === control.runId) >= chain.findIndex((r) => r.id === proposal.runId)
        : control.sequence <= proposal.sequence)
    ) {
      throw new TypeError("proposal control event lacks its exact prior proposal");
    }
  }
  const disposed = new Set<RunEventId>();
  for (const event of events) {
    if (event.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED") continue;
    if (disposed.has(event.event.proposalEventId)) {
      throw new TypeError("proposal has duplicate disposition");
    }
    disposed.add(event.event.proposalEventId);
  }
  const adopted = new Set<RunEventId>();
  const adoptionByProposal = new Map<RunEventId, RunEvent>();
  for (const event of events) {
    if (event.event.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED") continue;
    if (adopted.has(event.event.proposalEventId)) {
      throw new TypeError("proposal has duplicate adoption intent");
    }
    adopted.add(event.event.proposalEventId);
    adoptionByProposal.set(event.event.proposalEventId, event);
  }
  for (const event of events) {
    if (event.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED") continue;
    const adoption = adoptionByProposal.get(event.event.proposalEventId);
    if (adoption !== undefined && adoption.runId === event.runId && adoption.sequence >= event.sequence) {
      throw new TypeError("proposal adoption intent must precede disposition");
    }
    if (event.event.disposition === "ADOPTED" && adoption === undefined) {
      throw new TypeError("adopted proposal requires durable adoption intent");
    }
    if (event.event.disposition === "REJECTED" && adoption !== undefined) {
      throw new TypeError("rejected proposal cannot have adoption intent");
    }
  }
  const superseded = new Set<RunEventId>();
  for (const event of created) {
    const prior = draftSupersedes(event);
    if (prior === null || prior === undefined) continue;
    if (!proposalById.has(prior)) throw new TypeError("draft supersedes a foreign proposal");
    superseded.add(prior);
  }
  for (const intent of adoptionByProposal.values()) {
    const payload = intent.event;
    if (payload.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" || !("members" in payload)) continue;
    const receipt = input.decisions.find(
      (d) =>
        d.workItemId === input.workItemId &&
        d.event.tag === "READINESS_REPAIR_RECORDED" &&
        d.event.proposalEventId === payload.proposalEventId,
    );
    if (!receipt) continue;
    const consent = events.find(
      (e) => e.id === payload.consentEventId && e.runId === intent.runId && e.sequence === intent.sequence - 1,
    );
    if (!consent || !setReceiptMatchesIntent(receipt, consent, intent))
      throw new TypeError("inconsistent findings receipt");
    disposed.add(payload.proposalEventId);
  }
  const heads = created.filter((event) => !superseded.has(event.id) && !disposed.has(event.id));
  if (heads.length === 0) return null;
  if (heads.length !== 1) throw new TypeError("linked draft lineage has multiple unaccepted heads");
  const proposal = heads[0]!;
  const run = chain.find((candidate) => candidate.id === proposal.runId);
  if (run === undefined || run.workItemId !== input.workItemId || run.stage !== input.stage) {
    throw new TypeError("draft head has foreign Run lineage");
  }
  // Every supersession step is one correlated identity over the admitted chain.
  let cursor: RunEvent = proposal;
  for (;;) {
    const priorId = draftSupersedes(cursor);
    if (priorId === undefined || priorId === null) break;
    const prior = proposalById.get(priorId);
    const head = cursor.event;
    const previous = prior?.event;
    if (
      prior === undefined ||
      head.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
      previous?.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
      previous.role !== head.role ||
      previous.authorityLayer !== head.authorityLayer ||
      previous.targetPath !== head.targetPath ||
      previous.baseSha256 !== head.baseSha256 ||
      !chain.some((candidate) => candidate.id === prior.runId)
    ) {
      throw new TypeError("draft supersession breaks exact role/layer/path/base lineage");
    }
    cursor = prior;
  }
  return { proposal, run } as CurrentDraftHead;
};

/** The exact durable publication intent, if any, owned by one proposal. The
 * intent lives with the proposal's own Run, never with a later interaction Run.
 * A second intent or an intent on a superseded, undisposed draft is an
 * inconsistent history and is refused instead of fabricating another head. */
const adoptionIntentForProposal = (
  input: DraftHeadInput,
  proposal: RunEvent,
  admittedRunIds: ReadonlySet<RunId>,
): RunEvent | undefined => {
  const intents = input.events.filter(
    (event) =>
      event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
      event.event.proposalEventId === proposal.id &&
      admittedRunIds.has(event.runId) &&
      ("members" in event.event || (event.runId === proposal.runId && event.sequence > proposal.sequence)),
  );
  if (intents.length > 1) throw new TypeError("proposal has duplicate adoption intent");
  return intents[0];
};

/** The single decision phase derived from the one canonical current head.
 * Superseded CREATEDs remain immutable inspection history: they are neither
 * pending proposals nor rejections. Only the head plus its exact durable
 * publication intent determines NONE / PENDING / ADOPTION_IN_PROGRESS. */
export const deriveProposalDecision = (input: DraftHeadInput): ProposalDecision => {
  const head = currentUnacceptedDraftHead(input);
  if (head === null) return { tag: "NONE" };
  const chain = admittedDraftChain(input);
  const admittedRunIds = new Set(chain.map((run) => run.id));
  const disposed = new Set(
    input.events
      .filter((event) => event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && admittedRunIds.has(event.runId))
      .map(
        (event) =>
          (event.event as Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_DISPOSITIONED" }>).proposalEventId,
      ),
  );
  for (const created of input.events) {
    if (created.event.tag !== "ARTIFACT_PROPOSAL_CREATED" || !admittedRunIds.has(created.runId)) continue;
    if (created.id === head.proposal.id || disposed.has(created.id)) continue;
    if (adoptionIntentForProposal(input, created, admittedRunIds) !== undefined) {
      throw new TypeError("durable publication intent conflicts with the current draft head");
    }
  }
  return adoptionIntentForProposal(input, head.proposal, admittedRunIds) !== undefined
    ? { tag: "ADOPTION_IN_PROGRESS", proposalEventId: head.proposal.id }
    : { tag: "PENDING", proposalEventId: head.proposal.id };
};

/** P6 §11.1: a replacement is one complete content document against the same
 * proved base, naming the exact current unaccepted head. Durable publication
 * intent is never superseded. */
export const proposalSupersessionIsAdmitted = (input: DraftHeadInput, proposal: WorkingDraft, run: Run): boolean => {
  if (admittedDraftChain(input)[0]?.id !== run.id) return false;
  if (deriveProposalDecision(input).tag === "ADOPTION_IN_PROGRESS") return false;
  const head = currentUnacceptedDraftHead(input);
  if (head === null) return proposal.supersedesProposalEventId === null;
  if (head.proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED") return false;
  if (proposal.supersedesProposalEventId !== head.proposal.id) return false;
  return (
    head.run.workItemId === run.workItemId &&
    head.run.stage === run.stage &&
    head.proposal.event.role === proposal.role &&
    head.proposal.event.authorityLayer === proposal.authorityLayer &&
    head.proposal.event.targetPath === proposal.targetPath &&
    head.proposal.event.baseSha256 === proposal.baseSha256
  );
};
/** P6 §§10/11.1/11: all exact facts one stage decision is admitted over.
 * The caller resolves authority/material effects; this owner decides only
 * whether the typed decision binds the exact current owner, run, outcome and
 * reviewed target. Historical, superseded and foreign targets are refused. */
export type StageDecisionInput = Readonly<{
  workItem: Pick<WorkItem, "id" | "schemaId" | "stage" | "status">;
  run: Run | null;
  runs: readonly Run[];
  events: readonly RunEvent[];
  artifacts: readonly ArtifactRef[];
  /** The exact current producing-stage output resolved by the stage material
   * owner. An ARTIFACT target is admitted only against this identity. */
  currentArtifactRefId?: ArtifactRefId | null;
  completion: StageCompletion | null;
  expectedRunEventSequence: number;
  draftInput: DraftHeadInput;
  /** Actual reached-stage evidence from the canonical pure derivation. A
   * RETURN is never admitted without it. */
  reachedStages: ReadonlySet<WorkStage> | readonly WorkStage[];
  decisions?: readonly WorkItemDecision[];
}>;

export const latestHumanStageDecision = (workItemId: WorkItemId, decisions: readonly WorkItemDecision[]) =>
  decisions.findLast((receipt) => receipt.workItemId === workItemId && receipt.event.tag === "STAGE_DECISION_RECORDED");

export const humanStageDestination = (receipt: WorkItemDecision): WorkStage | null => {
  if (receipt.event.tag !== "STAGE_DECISION_RECORDED") return null;
  const selected = receipt.event.decision;
  return selected.tag === "START_RESEARCH"
    ? "R1"
    : selected.tag === "RETURN"
      ? selected.returnTo
      : stageCompletionDestination(selected.completion);
};

export const stageRunBelongsToHumanDecision = (
  run: Run,
  events: readonly RunEvent[],
  decisions: readonly WorkItemDecision[],
): boolean => {
  const human = latestHumanStageDecision(run.workItemId, decisions);
  if (human === undefined) return !decisions.some((receipt) => receipt.workItemId === run.workItemId);
  if (humanStageDestination(human) !== run.stage) return false;
  const started = events.find((event) => event.runId === run.id && event.event.tag === "STAGE_STARTED");
  return (
    started?.event.tag === "STAGE_STARTED" &&
    "humanDecisionId" in started.event &&
    started.event.humanDecisionId === human.id
  );
};

export const currentHumanStageRun = (
  workItem: Pick<WorkItem, "id" | "stage">,
  runs: readonly Run[],
  events: readonly RunEvent[],
  decisions: readonly WorkItemDecision[],
): Run | null =>
  latestCurrentStageRun(
    workItem,
    runs.filter((run) => stageRunBelongsToHumanDecision(run, events, decisions)),
  );

/** One canonical decision input across current Workbench consumers. The same
 * current Run, event stream, artifact identity and reached set determine
 * review, attention and command eligibility; no browser decision copy. */
export const stageDecisionInputForCurrent = (
  workItem: WorkItem,
  run: Run | null,
  runs: readonly Run[],
  events: readonly RunEvent[],
  artifacts: readonly ArtifactRef[],
  currentArtifactRefId: ArtifactRefId | null,
  reachedStages: ReadonlySet<WorkStage> | readonly WorkStage[],
  decisions: readonly WorkItemDecision[] = [],
): StageDecisionInput | null => {
  const stage =
    workItem.stage === "AWAITING_SIGNOFF" || workItem.stage === "EXECUTION" || workItem.stage === "AWAITING_ACCEPTANCE"
      ? "R3"
      : workItem.stage === "IDEA"
        ? "R1"
        : workItem.stage;
  if (stage !== "R1" && stage !== "R2" && stage !== "DESIGN" && stage !== "PLAN" && stage !== "R3") return null;
  const own =
    run === null
      ? []
      : orderedEvents(
          run,
          events.filter((event) => event.runId === run.id),
        );
  const proposed = own.findLast((event) => event.event.tag === "STAGE_OUTCOME_PROPOSED");
  const decision = own.findLast((event) => event.event.tag === "STAGE_DECISION_RECORDED");
  return {
    workItem,
    run,
    runs,
    events,
    artifacts,
    currentArtifactRefId,
    completion:
      proposed?.event.tag === "STAGE_OUTCOME_PROPOSED" &&
      (decision === undefined || proposed.sequence > decision.sequence)
        ? proposed.event.completion
        : null,
    expectedRunEventSequence: own.at(-1)?.sequence ?? 0,
    draftInput: {
      decisions,
      workItemId: workItem.id,
      stage,
      runs: runs.filter((member) => stageRunBelongsToHumanDecision(member, events, decisions)),
      events: events.filter((event) =>
        runs.some((member) => member.id === event.runId && stageRunBelongsToHumanDecision(member, events, decisions)),
      ),
    },
    reachedStages,
    decisions,
  };
};

const owningStageRun = (input: StageDecisionInput): boolean => {
  if (input.run === null) {
    if (input.runs.some((run) => run.workItemId === input.workItem.id && activeLifecycleRun(run))) return false;
    const current = currentHumanStageRun(input.workItem, input.runs, input.events, input.decisions ?? []);
    if (current === null) return true;
    // A settled repair leaves a retry predecessor but no live review to bind.
    const receipt = input.decisions?.findLast((entry) => entry.workItemId === input.workItem.id);
    return (
      current.stage === "R3" &&
      current.status === "CANCELLED" &&
      receipt?.event.tag === "READINESS_REPAIR_RECORDED" &&
      input.events.some(
        (entry) =>
          entry.runId === current.id &&
          entry.event.tag === "CONFORMANCE_PASSED" &&
          entry.event.repairReceiptEventId === receipt.id,
      )
    );
  }
  if (input.run.role !== "STAGE" || input.run.workItemId !== input.workItem.id) return false;
  const stage = input.workItem.stage === "AWAITING_SIGNOFF" ? "R3" : input.workItem.stage;
  return (
    input.run.stage === stage &&
    currentHumanStageRun({ ...input.workItem, stage }, input.runs, input.events, input.decisions ?? [])?.id ===
      input.run.id
  );
};

/** RunEvent.sequence is scoped to its owning Run. Never compare a sequence
 * from a predecessor or a sibling against the decision Run's sequence. */
const runEventsOf = (events: readonly RunEvent[], runId: RunId): readonly RunEvent[] =>
  events.filter((event) => event.runId === runId);
const latestRunSequence = (events: readonly RunEvent[], runId: RunId): number =>
  runEventsOf(events, runId).reduce((latest, event) => Math.max(latest, event.sequence), 0);
const exactLatestSequence = (input: StageDecisionInput): boolean =>
  input.run === null
    ? input.expectedRunEventSequence === 0
    : latestRunSequence(input.events, input.run.id) === input.expectedRunEventSequence;

/** Cross-Run applicability is proved only by admitted STAGE_STARTED.continuedFromRunId
 * continuation, never by numeric sequence, timestamp or array position. */
const linkedSuccessorRuns = (events: readonly RunEvent[], fromRunId: RunId): ReadonlySet<RunId> => {
  const successors = new Set<RunId>();
  let frontier: readonly RunId[] = [fromRunId];
  while (frontier.length > 0) {
    const next: RunId[] = [];
    for (const event of events) {
      if (event.event.tag !== "STAGE_STARTED") continue;
      const continued = event.event.continuedFromRunId;
      if (continued === undefined || !frontier.includes(continued)) continue;
      if (event.runId === fromRunId || successors.has(event.runId)) continue;
      successors.add(event.runId);
      next.push(event.runId);
    }
    frontier = next;
  }
  return successors;
};
const startForRun = (events: readonly RunEvent[], runId: RunId): RunEvent | undefined =>
  events.find((event) => event.runId === runId && event.event.tag === "STAGE_STARTED");
const competingOutcomeTags = new Set<RunEventPayload["tag"]>([
  "ARTIFACT_PROPOSAL_CREATED",
  "HUMAN_INPUT_REQUESTED",
  "STAGE_DECISION_RECORDED",
  "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
]);
/** A later mutation invalidates reviewed consent only inside its own Run after
 * the reviewed boundary, or inside an admitted linked successor after that
 * successor's linking STAGE_STARTED. The ACCEPT's own publication intent is
 * bound to the exact decision and is not a competing decision. */
const competingAfterBoundary = (events: readonly RunEvent[], boundary: RunEvent, owningRunId: RunId): boolean => {
  const successors = linkedSuccessorRuns(events, owningRunId);
  return events.some((event) => {
    if (!competingOutcomeTags.has(event.event.tag)) return false;
    const payload = event.event;
    // A required question discharged by its exact non-null answer is not a
    // competing mutation. An unrelated or null answer leaves it unresolved and
    // therefore still controlling.
    if (payload.tag === "HUMAN_INPUT_REQUESTED") {
      const answered = events.some(
        (response) =>
          response.runId === event.runId &&
          response.sequence > event.sequence &&
          response.event.tag === "HUMAN_INPUT_RECEIVED" &&
          response.event.requestEventId === event.id,
      );
      if (answered) return false;
    }
    if (
      payload.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
      "stageDecisionEventId" in payload &&
      payload.stageDecisionEventId === boundary.id
    )
      return false;
    if (event.runId === owningRunId) return event.sequence > boundary.sequence;
    if (!successors.has(event.runId)) return false;
    const start = startForRun(events, event.runId);
    return start !== undefined && event.sequence > start.sequence;
  });
};

const decisionTargetIsCurrent = (
  input: StageDecisionInput,
  target: Extract<StageDecision, { tag: "ACCEPT" }>["target"],
): boolean => {
  const draftInput = input.draftInput;
  if (deriveProposalDecision(draftInput).tag === "ADOPTION_IN_PROGRESS") return false;
  const head = currentUnacceptedDraftHead(draftInput);
  switch (target.tag) {
    case "PROPOSAL":
      return (
        head !== null &&
        head.proposal.id === target.proposalEventId &&
        (input.workItem.stage !== "R3" || readinessAssessmentIsCurrent(input.draftInput, head.proposal, "ADVANCE")) &&
        head.proposal.event.tag === "ARTIFACT_PROPOSAL_CREATED" &&
        head.proposal.event.role === input.workItem.stage &&
        head.proposal.event.authorityLayer === null
      );
    case "ARTIFACT": {
      // A retained review file cannot stand in for a current assessment.
      if (input.workItem.stage === "R3") return false;
      // Resolve the reviewed target through the existing stage material owner,
      // not through a WorkItem-wide artifact scan. A historical same-stage
      // ArtifactRef, changed bytes or mismatched owner cannot be reviewed again.
      const artifact = currentLifecycleOutput(input.workItem.id, input.workItem.stage, input.artifacts);
      return (
        artifact !== null &&
        target.artifactRefId === input.currentArtifactRefId &&
        artifact.id === target.artifactRefId &&
        artifact.workItemId === input.workItem.id &&
        artifact.role === input.workItem.stage &&
        head === null
      );
    }
  }
};

/** Only the exact current owning stage and Run may decide. A required question
 * is discharged only by the exact non-null request identity. */
export const humanStageCompletionOptions = (
  workItem: Pick<WorkItem, "stage" | "schemaId">,
): readonly StageCompletion[] => {
  switch (workItem.stage) {
    case "R1":
      return prospectiveR1CompletionsForSchema(workItem.schemaId).map((outcome) =>
        StageCompletionSchema.parse({ stage: "R1", outcome }),
      );
    case "R2":
    case "DESIGN":
    case "PLAN":
      return [{ stage: workItem.stage, outcome: "ACCEPTED" }];
    case "R3":
      return [{ stage: "R3", outcome: "READY_FOR_SIGNOFF" }];
    default:
      return [];
  }
};

export const stageDecisionIsAdmitted = (
  input: StageDecisionInput,
  decision: StageDecision | StageDecisionCommand["decision"],
): boolean => {
  if (decision.tag === "RETURN") return stageReturnIsAdmitted(input, decision);
  if (unsettledHumanStagePublications(input.decisions ?? [], input.events).length !== 0) return false;
  if (!owningStageRun(input) || !exactLatestSequence(input)) return false;
  if (decision.tag === "START_RESEARCH") return input.workItem.stage === "IDEA" && input.workItem.status === "ACTIVE";
  if (input.workItem.status !== "ACTIVE" && input.workItem.status !== "BLOCKED") return false;
  if (unresolvedStageSaveRequest(input.events) !== null) return false;
  switch (decision.tag) {
    case "ACCEPT": {
      if (input.workItem.stage === "AWAITING_SIGNOFF" || !("completion" in decision)) return false;
      return (
        humanStageCompletionOptions(input.workItem).some(
          (completion) => canonicalJson(completion) === canonicalJson(decision.completion),
        ) && decisionTargetIsCurrent(input, decision.target)
      );
    }
  }
};

/** One actionable stage outcome is the exact current, human-acceptable
 * proposition plus its single current reviewed target—not a bare draft. */
export const currentProposedStageDecision = (
  input: StageDecisionInput,
  completion?: StageCompletion,
): Extract<StageDecisionCommand["decision"], { tag: "ACCEPT" }> | null => {
  const selected = completion ?? input.completion;
  if (selected === null || selected === undefined) return null;
  const head = currentUnacceptedDraftHead(input.draftInput);
  const currentOutput =
    head === null ? currentLifecycleOutput(input.workItem.id, input.workItem.stage, input.artifacts) : null;
  const target: Extract<StageDecision, { tag: "ACCEPT" }>["target"] | null =
    head !== null &&
    head.proposal.event.tag === "ARTIFACT_PROPOSAL_CREATED" &&
    head.proposal.event.role === input.workItem.stage &&
    head.proposal.event.authorityLayer === null
      ? { tag: "PROPOSAL", proposalEventId: head.proposal.id }
      : head === null && currentOutput !== null && currentOutput.id === input.currentArtifactRefId
        ? { tag: "ARTIFACT", artifactRefId: currentOutput.id }
        : null;
  if (target === null) return null;
  const result = { tag: "ACCEPT" as const, completion: selected, target };
  return stageDecisionIsAdmitted(input, result) ? result : null;
};

/** RETURN binds the actual reached pre-signoff owner, ordered by the canonical
 * stageRank, never an arbitrary jump or an inferred authority edit. */
export const stageReturnIsAdmitted = (
  input: StageDecisionInput,
  decision: Extract<StageDecision, { tag: "RETURN" }>,
): boolean => {
  if (unsettledHumanStagePublications(input.decisions ?? [], input.events).length !== 0) return false;
  if (!owningStageRun(input) || !exactLatestSequence(input)) return false;
  if (input.workItem.status !== "ACTIVE" && input.workItem.status !== "BLOCKED") return false;
  if (stageRank(decision.returnTo) >= stageRank(input.workItem.stage)) return false;
  if (![...input.reachedStages].includes(decision.returnTo)) return false;
  if (decision.reason.trim().length === 0) return false;
  if (unresolvedStageSaveRequest(input.events) !== null) return false;
  if (deriveProposalDecision(input.draftInput).tag === "ADOPTION_IN_PROGRESS") return false;
  return input.workItem.stage !== "IDEA" && input.workItem.stage !== "COMPLETE";
};

/** Historical RunEvent encoding. No promotion without an exact, still-current human ACCEPT of the typed
 * outcome proposal. A later draft, question or competing decision invalidates
 * earlier consent; the entitled conformance turn itself does not. */
export const stageAcceptanceIsCurrent = (events: readonly RunEvent[], completion: StageCompletion): boolean => {
  const accept = events.findLast(
    (event) => event.event.tag === "STAGE_DECISION_RECORDED" && event.event.decision.tag === "ACCEPT",
  );
  if (accept === undefined || accept.event.tag !== "STAGE_DECISION_RECORDED" || accept.event.decision.tag !== "ACCEPT")
    return false;
  const outcomeEventId = accept.event.decision.outcomeEventId;
  const outcome = events.find((event) => event.id === outcomeEventId);
  if (outcome?.event.tag !== "STAGE_OUTCOME_PROPOSED" || outcome.runId !== accept.runId) return false;
  if (canonicalJson(outcome.event.completion) !== canonicalJson(completion)) return false;
  // Numeric sequence ordering is confined to the decision's owning Run. A
  // historical predecessor may have larger local sequences without bearing on
  // consent; only an admitted linked successor can carry a later mutation.
  return !competingAfterBoundary(events, accept, accept.runId);
};
const draftInputForRun = (run: Run, events: readonly RunEvent[]): DraftHeadInput => ({
  workItemId: run.workItemId,
  stage: run.stage as AdmittedDraftStage,
  runs: [run],
  decisions: [],
  events,
});

/** One deterministic STAGE input decision; callers retain their own external proofs. */
export const stageRunInputRefusal = (
  run: Run,
  events: readonly RunEvent[],
  requestEventId: RunEventId | null,
  draftInput?: DraftHeadInput,
): string | null => {
  if (run.role !== "STAGE" || !["R1", "R2", "DESIGN", "PLAN", "R3"].includes(run.stage))
    return "human input is valid only for pre-signoff STAGE Runs";
  const history = runEventsOf(events, run.id);
  const interaction = stageRunInteraction(run, history);
  if (interaction.tag === "CLOSED") return "Run is not accepting human input";
  // CL-SD02: an unaccepted working draft is material, not a turn-owning lock.
  // Questions, answers and revisions remain admitted while it is pending; only
  // a durable publication intent fences new input until it is reconciled.
  const lineage = draftInput ?? draftInputForRun(run, events);
  const decision = deriveProposalDecision(lineage);
  if (decision.tag === "ADOPTION_IN_PROGRESS")
    return "human input is unavailable while a publication intent owns the draft";
  if (unfinishedAcceptedStageDecision(lineage) !== null) return "accepted stage conformance owns this interaction";
  const refusal = "human input is not admitted by the current STAGE interaction";
  if (!stageInputIsAdmitted(interaction, requestEventId)) return refusal;
  if (interaction.tag !== "OPEN") return null;
  const trigger = history.findLast((event) => isProviderTurnTrigger(run, event, history));
  return trigger !== undefined &&
    history.some(
      (event) =>
        event.sequence > trigger.sequence &&
        event.event.tag === "AGENT_MESSAGE_FINAL" &&
        event.event.text.trim().length > 0,
    )
    ? null
    : refusal;
};
export const stageRunInputIsAdmitted = (
  run: Run,
  events: readonly RunEvent[],
  requestEventId: RunEventId | null,
  draftInput?: DraftHeadInput,
): boolean => stageRunInputRefusal(run, events, requestEventId, draftInput) === null;
export const stageProposalDecisionIsCurrent = (
  workItem: Pick<WorkItem, "status">,
  runId: RunId,
  currentRunId: RunId | null,
  interaction: StageRunInteraction | null,
  decision: ProposalDecision,
  proposalEventId: RunEventId,
): boolean =>
  workItem.status === "ACTIVE" &&
  runId === currentRunId &&
  interaction?.tag === "OPEN" &&
  decision.tag !== "NONE" &&
  decision.proposalEventId === proposalEventId;
export const proposalDecisionMatchesPhase = (
  decision: ProposalDecision,
  proposalEventId: RunEventId,
  phase: "PENDING" | "ADOPTION_IN_PROGRESS",
): boolean => decision.tag === phase && decision.proposalEventId === proposalEventId;
export const manifestPath = "pontivus-order.toml";
export const publicationRegistration = (proposal: ArtifactProposalCreatedContent, operation: "REVIEW" | "REPAIR") =>
  proposal.role === (operation === "REPAIR" ? "R3" : "R2") ? proposal.registration : undefined;
export const publicationPaths = (proposal: ArtifactProposalCreatedContent, operation: "REVIEW" | "REPAIR") => {
  const paths =
    operation === "REPAIR" && proposal.assessment
      ? proposal.assessment.edits.map((e) => e.targetPath)
      : [proposal.targetPath];
  const registration = publicationRegistration(proposal, operation);
  if (registration) paths.push(manifestPath, ...registration.additions.map((a) => a.source));
  return [...new Set(paths)].sort();
};

export const proposalEligibilityMatchesCreated = (
  created: RunEvent | undefined,
  observed: RunEvent | undefined,
): boolean =>
  created?.event.tag === "ARTIFACT_PROPOSAL_CREATED" &&
  observed?.event.tag === "ARTIFACT_PROPOSAL_CREATED" &&
  canonicalJson(created) === canonicalJson(observed);
export const stageRunCancellationIsAdmitted = (
  run: Run,
  events: readonly RunEvent[],
  draftInput?: DraftHeadInput,
): boolean => {
  if (run.role !== "STAGE" || (run.status !== "RUNNING" && run.status !== "WAITING_FOR_INPUT")) {
    return false;
  }
  const interaction = stageRunInteraction(run, events);
  if (interaction.tag === "CLOSED") return false;
  // Accepted conformance remains protected after publication disposes its draft.
  const lineage = draftInput ?? draftInputForRun(run, orderedEvents(run, runEventsOf(events, run.id)));
  return (
    unfinishedAcceptedStageDecision(lineage) === null && deriveProposalDecision(lineage).tag !== "ADOPTION_IN_PROGRESS"
  );
};
export const stageProviderBatchRejectionCode = (
  run: Run,
  priorEvents: readonly RunEvent[],
  payloads: readonly RunEventPayload[],
  permanentAuthorityProposalIsAdmitted: PermanentAuthorityProposalAdmission = () => false,
  admittedProposalTuples?: readonly AdmittedArtifactProposalTuple[],
  draftInput?: DraftHeadInput,
): StageProviderBatchRejectionCode | null => {
  if (payloads.length === 0) return "EMPTY_BATCH";
  if (payloads.some((payload) => !providerTagsForRole("STAGE").includes(payload.tag))) return "ROLE_FORBIDDEN_EVENT";

  const messages = payloads.filter((payload) => payload.tag === "AGENT_MESSAGE_FINAL");
  const input = payloads.filter((payload) => payload.tag === "HUMAN_INPUT_REQUESTED");
  const completed = payloads.filter((payload) => payload.tag === "STAGE_COMPLETED");
  const outcomes = payloads.filter((payload) => payload.tag === "STAGE_OUTCOME_PROPOSED");
  const proposals = payloads.filter((payload) => artifactProposalPayload(run, payload));

  if (messages.length > 1) return "MULTIPLE_AGENT_MESSAGES";
  if (input.length > 1) return "MULTIPLE_REQUIRED_INPUT";
  if (completed.length > 1) return "MULTIPLE_STAGE_COMPLETION";
  if (outcomes.length > 1) return "MULTIPLE_STAGE_OUTCOMES";

  // P6 §10/§11.1: question, proposed outcome and completion are mutually
  // exclusive controlling events. A working draft is material, not a control;
  // it may accompany a question or a proposed outcome, but never a terminal
  // completion. Supersession replaces an unaccepted head rather than
  // blocking the turn on it.
  const controlling = Number(input.length > 0) + Number(outcomes.length > 0) + Number(completed.length > 0);
  if (controlling > 1) return "MULTIPLE_CONTROLS";
  if (proposals.length > 1) return "MULTIPLE_LIFECYCLE_PROPOSALS";
  if (proposals.length === 1 && completed.length > 0) {
    return "PROPOSAL_WITH_CONTROL";
  }
  // An accepted conformance turn cannot become ordinary dialogue or another
  // proposal/outcome. It must complete the accepted decision; no further
  // human input is entitled.
  const conformance = priorEvents.some(
    (event) =>
      event.runId === run.id &&
      event.event.tag === "STAGE_STARTED" &&
      "acceptedDecisionEventId" in event.event &&
      typeof event.event.acceptedDecisionEventId === "string",
  );
  if (conformance && completed.length === 0) return "ACCEPTED_CONFORMANCE_REQUIRES_TERMINAL_CONTROL";

  const proposal = proposals[0];
  if (proposal?.tag === "ARTIFACT_PROPOSAL_CREATED") {
    const lifecycleProposal = proposal.role === run.stage;
    const permanentAuthorityProposal = permanentAuthorityProposalIsAdmitted(proposal);
    if (!lifecycleProposal && !permanentAuthorityProposal) return "PROPOSAL_ROLE_MISMATCH";
    if (proposal.role === "R3" && controlling !== 0) return "PROPOSAL_WITH_CONTROL";
    const input = draftInput ?? draftInputForRun(run, priorEvents);
    if (!proposalSupersessionIsAdmitted(input, proposal, run)) {
      return "STALE_DRAFT_SUPERSESSION";
    }
    // P6 §25: role/layer/path/base are one correlated identity computed from
    // current authority by the owning stage. A valid-shaped proposal with a
    // foreign tuple is an admission failure, never a format-repair opportunity.
    if (
      admittedProposalTuples !== undefined &&
      !artifactProposalMatchesAdmittedTuple(proposal, admittedProposalTuples)
    ) {
      return "PROPOSAL_IDENTITY_MISMATCH";
    }
  }

  const completion = completed[0];
  if (completion?.tag === "STAGE_COMPLETED" && completion.completion.stage !== run.stage) {
    return "COMPLETION_STAGE_MISMATCH";
  }
  const outcome = outcomes[0];
  if (outcome?.tag === "STAGE_OUTCOME_PROPOSED" && outcome.completion.stage !== run.stage) {
    return "COMPLETION_STAGE_MISMATCH";
  }

  if ((controlling === 0 || outcomes.length > 0) && (messages.length !== 1 || !messages[0].text.trim())) {
    return "OPEN_REQUIRES_AGENT_MESSAGE";
  }

  return null;
};
export const stageProviderBatchRejectionMessage = (code: StageProviderBatchRejectionCode): string => {
  switch (code) {
    case "EMPTY_BATCH":
      return "STAGE provider result must be non-empty";
    case "ROLE_FORBIDDEN_EVENT":
      return "provider event tag is not admitted for a current STAGE turn";
    case "MULTIPLE_AGENT_MESSAGES":
      return "STAGE provider turn contains multiple agent messages";
    case "MULTIPLE_REQUIRED_INPUT":
    case "MULTIPLE_STAGE_BLOCK":
    case "MULTIPLE_STAGE_COMPLETION":
    case "MULTIPLE_STAGE_OUTCOMES":
      return "STAGE provider turn contains duplicate controlling events";
    case "MULTIPLE_CONTROLS":
      return "STAGE provider turn contains contradictory controlling events";
    case "MULTIPLE_LIFECYCLE_PROPOSALS":
      return "STAGE provider turn contains multiple lifecycle proposals";
    case "PROPOSAL_WITH_CONTROL":
      return "lifecycle proposal cannot coexist with a controlling event";
    case "UNRESOLVED_LIFECYCLE_PROPOSAL":
      return "Run already has an unresolved lifecycle proposal";
    case "ACCEPTED_CONFORMANCE_REQUIRES_TERMINAL_CONTROL":
      return "accepted stage conformance must complete its existing decision";
    case "PROPOSAL_ROLE_MISMATCH":
      return "lifecycle proposal role must equal owning Run stage or be an admitted permanent authority target";
    case "STALE_DRAFT_SUPERSESSION":
      return "draft replacement must supersede the exact current unaccepted head";
    case "PROPOSAL_IDENTITY_MISMATCH":
      return "proposal role/layer/path/base must match an exact admitted correlated tuple";
    case "COMPLETION_STAGE_MISMATCH":
      return "STAGE_COMPLETED stage must equal owning Run stage";
    case "BLOCK_STAGE_MISMATCH":
      return "STAGE_BLOCKED owner must equal owning Run stage";
    case "OPEN_REQUIRES_AGENT_MESSAGE":
      return "OPEN STAGE provider turn requires exactly one non-blank agent message";
  }
};
export const isDurableDecisionRequest = (
  event: RunEventPayload,
): event is Extract<RunEventPayload, { tag: "HUMAN_INPUT_REQUESTED" }> =>
  event.tag === "HUMAN_INPUT_REQUESTED" &&
  (event.category === "STAGE_CHOICE" ||
    event.category === "AUTHORITY_DECISION" ||
    event.category === "AUTHORITY_CONFLICT");
const linkedStageRunIds = (events: readonly RunEvent[]): ReadonlySet<RunId> =>
  new Set(
    events.flatMap((event) =>
      event.event.tag === "STAGE_STARTED" && event.event.continuedFromRunId !== undefined
        ? [event.event.continuedFromRunId]
        : [],
    ),
  );
const durableDecisionRequestsForRuns = (
  events: readonly RunEvent[],
  runIds: ReadonlySet<RunId>,
): ReadonlyMap<RunEventId, RunEvent> => {
  const requests = new Map<RunEventId, RunEvent>();
  for (const event of events) {
    if (isDurableDecisionRequest(event.event) && runIds.has(event.runId)) {
      requests.set(event.id, event);
    }
  }
  return requests;
};
const latestDurableDecisionAnswer = (
  events: readonly RunEvent[],
  requests: ReadonlyMap<RunEventId, RunEvent>,
  currentRunId: RunId,
  linkedRunIds: ReadonlySet<RunId>,
): RunEvent | undefined =>
  events.findLast((event) => {
    if (event.event.tag !== "HUMAN_INPUT_RECEIVED" || event.event.requestEventId === null) {
      return false;
    }
    const request = requests.get(event.event.requestEventId);
    return (
      request !== undefined &&
      (request.runId === event.runId || (event.runId === currentRunId && linkedRunIds.has(request.runId)))
    );
  });
export const durableDecisionCompletionIsAdmitted = (
  run: Run,
  events: readonly RunEvent[],
  historicalDecisionEvidence: readonly RunEvent[] = [],
): boolean => {
  const currentHistory = orderedEvents(
    run,
    events.filter((event) => event.runId === run.id),
  );
  const linkedRunIds = linkedStageRunIds(currentHistory);
  const relevantRunIds = new Set<RunId>([run.id, ...linkedRunIds]);
  const history = [...historicalDecisionEvidence, ...currentHistory];
  const durableRequests = durableDecisionRequestsForRuns(history, relevantRunIds);
  if (durableRequests.size === 0) return true;

  const currentAnswer = latestDurableDecisionAnswer(currentHistory, durableRequests, run.id, linkedRunIds);
  const historicalAnswer = latestDurableDecisionAnswer(
    historicalDecisionEvidence,
    durableRequests,
    run.id,
    linkedRunIds,
  );
  const answeredInput = currentAnswer ?? historicalAnswer;
  if (answeredInput === undefined) return false;

  // P6 §§10/37.3: the rationale must be the final message of the controlling
  // turn that carries the exact selected durable input, not an arbitrary later
  // message. Bind it to the input's own Run or to the exact linked successor
  // through STAGE_STARTED; no adoption chronology or duplicate feedback carrier.
  const rationale = currentHistory.findLast(
    (event) => event.event.tag === "AGENT_MESSAGE_FINAL" && event.event.text.trim().length > 0,
  );
  if (rationale === undefined) return false;
  if (answeredInput.runId === run.id) {
    return rationale.runId === run.id && rationale.sequence > answeredInput.sequence;
  }
  const linkedStart = currentHistory.find(
    (event) => event.event.tag === "STAGE_STARTED" && event.event.continuedFromRunId === answeredInput.runId,
  );
  // The rationale must be the final message of the linked successor's own
  // controlling turn; a numerically larger message in the predecessor Run
  // cannot discharge the answer.
  return linkedStart !== undefined && rationale.runId === run.id && rationale.sequence > linkedStart.sequence;
};

// Match by title only when unambiguous. Position comes from the parsed
// heading, since the same cited text can occur in unrelated sections.
const uniqueSections = (text: string) => {
  const sections = new Map<string, { from: number; to: number } | null>();
  for (const { title, from, to } of markdownSections(text))
    sections.set(title, sections.has(title) ? null : { from, to });
  return sections;
};

type ScopeCitations = NonNullable<ArtifactProposalCreatedContent["scopeEvidence"]>["deviations"];

const citedReplacementRequired = (
  base: string,
  edit: ReadinessEdit | undefined,
  citations: ScopeCitations,
): boolean => {
  for (const { start, end } of citations) {
    if (start < 0 || start >= end || end > base.length || !base.slice(start, end).trim())
      throw new TypeError("scope deviation requires a nonblank range in its exact base");
  }
  if (!edit || edit.revalidate || edit.content === base) return true;
  const { content } = edit;
  const after = uniqueSections(content);
  for (const [title, section] of uniqueSections(base)) {
    const current = after.get(title);
    if (!section || !current) continue;
    if (!citations.some(({ start, end }) => start >= section.from && end <= section.to)) continue;
    if (base.slice(section.from, section.to) === content.slice(current.from, current.to)) return true;
  }
  return false;
};

// Invalid identities and ranges always fail admission. Only missing material
// in a well-formed FINDINGS proposal can enter §25 correction.
export const scopeEvidenceGaps = (
  source: Pick<WorkItemSourceSnapshot, "sha256">,
  event: Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" | "HUMAN_INPUT_REQUESTED" }>,
  planTaskIds: readonly string[] = [],
  bases: ReadonlyMap<string, string> = new Map(),
): readonly ReadinessGap[] => {
  const evidence = event.scopeEvidence;
  if (!evidence || evidence.sourceSha256 !== source.sha256)
    throw new TypeError("scope evidence must identify the current Work request");
  const { question, deviations } = evidence;
  const proposal = event.tag === "ARTIFACT_PROPOSAL_CREATED" ? event : null;
  if (
    question &&
    (proposal || !question.taskId.trim() || planTaskIds.filter((id) => id === question.taskId).length !== 1)
  )
    throw new TypeError("scope prerequisite must name one current PLAN task on an input request");
  const gaps: ReadinessGap[] = [];
  for (const owner of new Set(deviations.map((d) => d.owner))) {
    const base = bases.get(owner);
    const edit = proposal?.assessment?.edits.find((member) => member.owner === owner);
    if (proposal?.role !== "R3" || proposal.assessment?.result !== "FINDINGS" || base === undefined)
      throw new TypeError("scope deviation requires the cited owner and a changed replacement");
    if (
      citedReplacementRequired(
        base,
        edit,
        deviations.filter((d) => d.owner === owner),
      )
    )
      gaps.push({ owner, code: "REPLACEMENT_REQUIRED" });
  }
  return gaps;
};

export const requireScopeEvidence = (...args: Parameters<typeof scopeEvidenceGaps>): void => {
  if (scopeEvidenceGaps(...args).length)
    throw new TypeError("scope deviation leaves the cited section unchanged or missing a replacement");
};

// §25. The caller proves the prior submission and, for a correction, the
// successful batch and material rejection. A correction is always terminal.
export const providerFollowUpAllowed = (
  run: Pick<Run, "role" | "stage">,
  prior: ProviderPreparedRequest["kind"],
  next: Exclude<ProviderPreparedRequest["kind"], "PRODUCTIVE">,
): boolean =>
  next === "FORMAT_REPAIR"
    ? prior === "PRODUCTIVE"
    : run.role === "STAGE" && run.stage === "R3" && prior !== "R3_CORRECTION";

// Call only after the ordinary complete-batch checks. An observation, input
// request or other extra event precludes automatic correction.
export const readinessCorrectionProposal = (
  events: readonly RunEventPayload[],
): ArtifactProposalCreatedContent | null => {
  if (events.length !== 2 || !events.some((event) => event.tag === "AGENT_MESSAGE_FINAL" && event.text.trim()))
    return null;
  const proposal = events.find((event) => event.tag === "ARTIFACT_PROPOSAL_CREATED");
  return proposal?.role === "R3" && proposal.assessment ? proposal : null;
};

const missingReplacementCoverage = (
  replacement: ArtifactProposalCreatedContent,
  gaps: readonly ReadinessGap[],
): ReadinessGap[] => {
  const edits = replacement.assessment?.edits ?? [];
  const owners = new Set(edits.filter((edit) => !edit.revalidate).map((edit) => edit.owner));
  const r2 = edits.find((edit) => edit.owner === "R2");
  const keys = r2 && new Set(projectRequirementOwners(r2.content));
  const missing: ReadinessGap[] = [];
  for (const gap of gaps) {
    if (
      gap.code === "BINDING_REQUIRED"
        ? !replacement.registrationRequest?.some((a) => a.key === gap.key)
        : !owners.has(gap.owner)
    )
      missing.push(gap);
    // Never satisfy coverage by shrinking the ledger used as the new baseline.
    if (keys && gap.key && !keys.has(gap.key)) missing.push({ owner: "R2", code: "ROW_REQUIRED", key: gap.key });
  }
  return missing;
};

export const replacementGaps = (
  original: ArtifactProposalCreatedContent,
  replacement: ArtifactProposalCreatedContent,
  gaps: readonly ReadinessGap[],
): readonly ReadinessGap[] => {
  if (
    replacement.role !== "R3" ||
    replacement.assessment?.result !== "FINDINGS" ||
    replacement.supersedesProposalEventId !== original.supersedesProposalEventId
  )
    throw new TypeError("Readiness correction must supply FINDINGS against the same draft");
  const originals = original.assessment?.edits ?? [];
  const missing = missingReplacementCoverage(replacement, [
    ...gaps,
    ...originals
      .filter((edit) => !edit.revalidate)
      .map(({ owner }) => ({ owner, code: "REPLACEMENT_REQUIRED" as const })),
  ]);
  for (const requested of original.registrationRequest ?? []) {
    const addition = replacement.registrationRequest?.find((a) => a.key === requested.key);
    if (!addition) missing.push({ owner: "R2", code: "BINDING_REQUIRED", key: requested.key });
    else if (addition.source !== requested.source || addition.sourceSha256 !== requested.sourceSha256)
      throw new TypeError("Readiness correction changed a requested registration source");
  }
  for (const citation of original.scopeEvidence?.deviations ?? []) {
    if (
      !replacement.scopeEvidence?.deviations.some(
        (d) => d.owner === citation.owner && d.start === citation.start && d.end === citation.end,
      )
    )
      missing.push({ owner: citation.owner, code: "REPLACEMENT_REQUIRED" });
  }
  return missing;
};

export const validateStageProviderTurn = (
  run: Run,
  priorEvents: readonly RunEvent[],
  payloads: readonly RunEventPayload[],
  permanentAuthorityProposalIsAdmitted: PermanentAuthorityProposalAdmission = () => false,
  historicalDecisionEvidence: readonly RunEvent[] = [],
  admittedProposalTuples?: readonly AdmittedArtifactProposalTuple[],
  draftInput?: DraftHeadInput,
): void => {
  if (run.role !== "STAGE" || run.status !== "RUNNING") {
    throw new TypeError("provider turn requires RUNNING STAGE Run");
  }
  if (stageRunInteraction(run, priorEvents).tag !== "PROCESSING") {
    throw new TypeError("STAGE provider result requires PROCESSING interaction");
  }

  const rejection = stageProviderBatchRejectionCode(
    run,
    priorEvents,
    payloads,
    permanentAuthorityProposalIsAdmitted,
    admittedProposalTuples,
    draftInput,
  );
  if (rejection !== null) {
    throw new TypeError(stageProviderBatchRejectionMessage(rejection));
  }
  // A durable decision is admitted by the exact selected input carried by
  // this provider turn and its non-blank final rationale.  Adoption is a
  // separate publication/intent boundary; chronology alone cannot prove that
  // this turn answered the selected input, so it is deliberately not used as
  // a completion gate here.  Keep the historical evidence argument in the
  // signature for old callers/readers, but do not let it create a second
  // decision carrier or a durable-decision status.
  void historicalDecisionEvidence;
};
// Admission is a same-Run fact, independent of later material freshness.
/** The advisory defective-artifact target belongs to the pure decision owner,
 * not to the browser or the settlement orchestrator. Both consumers reuse it. */
export const admittedReadinessReturnTarget = (
  workItemId: WorkItem["id"],
  run: Run,
  events: readonly RunEvent[],
): ReadinessReturnTarget | null => {
  return run.workItemId === workItemId ? (currentReadinessFinding(run, events)?.target ?? null) : null;
};

export const readinessAssessmentIsCurrent = (
  input: DraftHeadInput,
  proposal: RunEvent,
  action: "REPAIR" | "ADVANCE" = "REPAIR",
): boolean => {
  const chain = admittedDraftChain(input);
  const current = chain[0];
  if (
    current?.stage !== "R3" ||
    !stageRunBelongsToHumanDecision(current, input.events, input.decisions) ||
    proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
    proposal.event.role !== "R3" ||
    !proposal.event.assessment
  )
    return false;
  // An explanation on a retry cannot validate a failed assessment update.
  const producer = chain.findIndex((run) => run.id === proposal.runId);
  if (
    producer < 0 ||
    chain
      .slice(0, producer + 1)
      .some(
        (run) =>
          run.status === "FAILED" &&
          runEventsOf(input.events, run.id).some(
            (e) =>
              e.event.tag === "HUMAN_INPUT_RECEIVED" && (run.id !== proposal.runId || e.sequence > proposal.sequence),
          ),
      )
  )
    return false;
  const history = runEventsOf(input.events, current.id);
  const interaction = stageRunInteraction(current, history);
  if (
    (interaction.tag !== "OPEN" && !(action === "ADVANCE" && interaction.tag === "CLOSED")) ||
    (interaction.tag === "CLOSED" && unresolvedInputRequests(current, history).length > 0) ||
    currentUnacceptedDraftHead(input)?.proposal.id !== proposal.id ||
    deriveProposalDecision(input).tag !== "PENDING"
  )
    return false;
  if (interaction.tag === "OPEN") return true;
  const trigger = history.findLast((e) => isProviderTurnTrigger(current, e, history));
  return (
    !!trigger &&
    history.some((e) => e.sequence > trigger.sequence && e.event.tag === "AGENT_MESSAGE_FINAL" && e.event.text.trim())
  );
};

export const readinessReturnTargetIsAdmitted = (
  target: ReadinessReturnTarget,
  workItemId: WorkItem["id"],
  completion: StageCompletion,
  artifacts: readonly ArtifactRef[],
): boolean => {
  if (completion.stage !== "R3" || !completion.outcome.startsWith("RETURN_TO_")) return false;
  return (
    target.owner === stageCompletionDestination(completion) &&
    readinessTargetMaterialIsCurrent(target, workItemId, artifacts)
  );
};

export const readinessTargetMaterialIsCurrent = (
  target: ReadinessReturnTarget,
  workItemId: WorkItemId,
  artifacts: readonly ArtifactRef[],
): boolean => {
  const artifact = artifacts.find((member) => member.id === target.artifactRefId);
  return (
    target.role === target.owner &&
    target.findingId.trim() !== "" &&
    artifact !== undefined &&
    artifact.orderSource === undefined &&
    artifact.workItemId === workItemId &&
    artifact.role === target.role &&
    artifact.repositoryPath === target.repositoryPath &&
    artifact.sha256 === target.sha256 &&
    artifact.authorityLayer === null
  );
};

/** Admission over the exact pre-consent history, also used for intent recovery. */
export const setReceiptMatchesIntent = (receipt: WorkItemDecision, consent: RunEvent, intent: RunEvent) => {
  const r = receipt.event,
    c = consent.event,
    i = intent.event;
  return (
    r.tag === "READINESS_REPAIR_RECORDED" &&
    c.tag === "READINESS_FINDINGS_ACCEPTED" &&
    i.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
    "members" in i &&
    consent.runId === intent.runId &&
    intent.sequence === consent.sequence + 1 &&
    c.expectedRunEventSequence === consent.sequence - 1 &&
    receipt.sourceSha256 === c.expectedSourceSha256 &&
    receipt.sequence === c.expectedDecisionSequence + 1 &&
    c.revisionSha256 === r.revisionSha256 &&
    r.proposalEventId === i.proposalEventId &&
    c.proposalEventId === r.proposalEventId &&
    i.consentEventId === consent.id &&
    r.consentEventId === consent.id &&
    r.members.length === i.members.length &&
    r.members.every((m, n) => m.owner === i.members[n].owner && m.postimageSha256 === i.members[n].postimageSha256)
  );
};

// Receipt order, never Run-local sequences, controls current human consent.
// Returning to this stage or further upstream reopens its reviewed output.
export const latestStageAuthorityDecision = (
  workItemId: WorkItem["id"],
  owner: AdmittedDraftStage,
  decisions: readonly WorkItemDecision[],
): WorkItemDecision | undefined =>
  decisions.findLast((receipt) => {
    if (receipt.workItemId !== workItemId) return false;
    const event = receipt.event;
    if (event.tag === "READINESS_REPAIR_RECORDED") return event.members.some((m) => m.owner === owner);
    if (event.tag !== "STAGE_DECISION_RECORDED") return false;
    return (
      event.owningStage === owner ||
      (event.decision.tag === "RETURN" && stageRank(event.decision.returnTo) <= stageRank(owner))
    );
  });

/**
 * Pure selection of the repaired artifact for one owning upstream stage. A
 * READINESS_REPAIR_RECORDED receipt is a human decision (never a provider
 * assertion): it selects its exact postimage bytes, role, null layer and null
 * Order source for its owning stage. The last matching receipt wins. The
 * caller still proves current file bytes.
 */
export const readinessRepairReceiptArtifact = (
  workItem: Pick<WorkItem, "id" | "sourceSha256">,
  owner: UpstreamReturnStage,
  decisions: readonly WorkItemDecision[],
  artifacts: readonly ArtifactRef[],
): ArtifactRef | null => {
  const receipt = latestStageAuthorityDecision(workItem.id, owner, decisions);
  if (receipt?.event.tag !== "READINESS_REPAIR_RECORDED" || receipt.sourceSha256 !== workItem.sourceSha256) return null;
  const event = receipt.event.members.find((m) => m.owner === owner);
  if (!event) return null;
  const artifact = artifacts.find((member) => member.id === event.artifactRefId);
  if (
    artifact === undefined ||
    artifact.workItemId !== workItem.id ||
    artifact.role !== owner ||
    artifact.authorityLayer !== null ||
    artifact.orderSource !== undefined ||
    artifact.sha256 !== event.postimageSha256
  )
    return null;
  return artifact;
};

/**
 * The original producing Run retains the reviewed Markdown under both event ids.
 */
export const repairEvidencePath = (
  proposalEventId: RunEventId,
  consentEventId: RunEventId,
  owner: ArtifactRef["role"],
) => `readiness-repair/${proposalEventId}/${consentEventId}/${owner}.md`;

export const repairEvidenceForReceipt = (receipt: WorkItemDecision, artifact: ArtifactRef): readonly EvidenceRef[] => {
  if (
    receipt.event.tag !== "READINESS_REPAIR_RECORDED" ||
    !receipt.event.members.some(
      (m) => m.owner === artifact.role && artifact.id === m.artifactRefId && artifact.sha256 === m.postimageSha256,
    )
  )
    return [];
  return [
    Object.freeze({
      relativePath: repairEvidencePath(receipt.event.proposalEventId, receipt.event.consentEventId, artifact.role),
      sha256: artifact.sha256,
      mediaType: "text/markdown; charset=utf-8",
    }),
  ];
};

/** One causal proof over the original R3 Run. The daemon additionally verifies
 * the proposal content digest, retained bytes and material closure. */
export const repairReceiptHistory = (
  receipt: WorkItemDecision,
  artifact: ArtifactRef,
  run: Run,
  events: readonly RunEvent[],
) => {
  const event = receipt.event;
  if (
    event.tag !== "READINESS_REPAIR_RECORDED" ||
    run.workItemId !== receipt.workItemId ||
    run.role !== "STAGE" ||
    run.stage !== "R3" ||
    run.status !== "CANCELLED"
  )
    return null;
  const history = orderedEvents(run, runEventsOf(events, run.id));
  const proposal = events.find((e) => e.id === event.proposalEventId);
  const consent = history.find((e) => e.id === event.consentEventId);
  const intent = history.find((e) => e.sequence === (consent?.sequence ?? 0) + 1);
  const target =
    proposal?.event.tag === "ARTIFACT_PROPOSAL_CREATED"
      ? proposal.event.assessment?.edits.find((e) => e.owner === artifact.role)
      : undefined;
  const proofs = history.filter(
    (e) =>
      e.event.tag === "CONFORMANCE_PASSED" &&
      e.event.repairReceiptEventId === receipt.id &&
      e.event.stage === artifact.role,
  );
  const proof = proofs[0];
  if (
    !target ||
    target.targetPath !== artifact.repositoryPath ||
    artifact.workItemId !== receipt.workItemId ||
    artifact.authorityLayer !== null ||
    artifact.orderSource !== undefined ||
    !consent ||
    !intent ||
    !setReceiptMatchesIntent(receipt, consent, intent) ||
    proofs.length !== 1 ||
    proof.event.tag !== "CONFORMANCE_PASSED" ||
    proof.sequence <= intent.sequence ||
    !conformanceEventMatchesRepair(proof.event, receipt, artifact, proof.event.contextHash) ||
    canonicalJson(proof.event.evidence) !== canonicalJson(repairEvidenceForReceipt(receipt, artifact))
  )
    return null;
  return { run, target, consent, artifact, conformance: proof.event };
};

export const admittedRepairCompletion = (
  workItemId: WorkItemId,
  run: Run,
  events: readonly RunEvent[],
  decisions: readonly WorkItemDecision[],
  artifacts: readonly ArtifactRef[],
  contextHash: Sha256,
): Extract<RunEventPayload, { tag: "STAGE_COMPLETED" }> | null => {
  const conformance = events.find(
    (member) =>
      member.runId === run.id &&
      member.event.tag === "CONFORMANCE_PASSED" &&
      member.event.contextHash === contextHash &&
      member.event.repairReceiptEventId != null,
  );
  if (conformance?.event.tag !== "CONFORMANCE_PASSED") return null;
  const owner = conformance.event.stage;
  if (owner !== "R1" && owner !== "R2" && owner !== "DESIGN" && owner !== "PLAN") return null;
  const receipt = latestStageAuthorityDecision(workItemId, owner, decisions);
  if (
    !receipt ||
    receipt.id !== conformance.event.repairReceiptEventId ||
    receipt.event.tag !== "READINESS_REPAIR_RECORDED"
  )
    return null;
  const artifactRefId = receipt.event.members.find((m) => m.owner === owner)?.artifactRefId;
  const artifact = artifacts.find((member) => member.id === artifactRefId);
  if (!artifact || repairReceiptHistory(receipt, artifact, run, events)?.conformance.contextHash !== contextHash)
    return null;
  return Object.freeze({
    tag: "STAGE_COMPLETED" as const,
    completion:
      owner === "R1"
        ? ({ stage: "R1", outcome: "CONFIRMED" } as const)
        : ({ stage: owner, outcome: "ACCEPTED" } as const),
    artifactRefIds: [artifact.id],
  });
};

export const admittedStageCompletion = (
  workItemId: WorkItem["id"],
  run: Run,
  events: readonly RunEvent[],
): Extract<RunEventPayload, { tag: "STAGE_COMPLETED" }> | null => {
  if (run.workItemId !== workItemId || run.role !== "STAGE" || run.status !== "COMPLETED") return null;
  const history = events.filter((event) => event.runId === run.id);
  const completions = history.filter((event) => event.event.tag === "STAGE_COMPLETED");
  const conformances = history.filter((event) => event.event.tag === "CONFORMANCE_PASSED");
  const completion = completions[0];
  const conformance = conformances[0];
  if (
    completions.length !== 1 ||
    conformances.length !== 1 ||
    completion?.event.tag !== "STAGE_COMPLETED" ||
    conformance?.event.tag !== "CONFORMANCE_PASSED" ||
    history.some((event) => event.event.tag === "CONFORMANCE_FAILED" || event.event.tag === "STAGE_BLOCKED") ||
    completion.sequence >= conformance.sequence ||
    completion.event.completion.stage !== run.stage ||
    conformance.event.stage !== run.stage ||
    conformance.event.contextHash !== run.contextHash ||
    completion.event.artifactRefIds.length !== 1 ||
    conformance.event.outputArtifactRefIds.length !== 1 ||
    completion.event.artifactRefIds[0] !== conformance.event.outputArtifactRefIds[0]
  )
    return null;
  return completion.event;
};

/**
 * The human ACCEPT decision itself selects the exact reviewed lifecycle output
 * as that stage's completion. The human-directed authoring path records the
 * decision on the WorkItem rather than fabricating STAGE_COMPLETED or
 * CONFORMANCE_PASSED RunEvents. This selector shares the same completion shape
 * and artifact identity proof with provider conformance without binding bytes.
 */
export const humanAcceptedStageCompletion = (
  workItem: Pick<WorkItem, "id" | "sourceSha256">,
  stage: AdmittedDraftStage,
  decisions: readonly WorkItemDecision[],
  events: readonly RunEvent[],
  artifacts: readonly ArtifactRef[],
): Extract<RunEventPayload, { tag: "STAGE_COMPLETED" }> | null => {
  const decision = latestStageAuthorityDecision(workItem.id, stage, decisions);
  if (
    decision?.event.tag !== "STAGE_DECISION_RECORDED" ||
    decision.sourceSha256 !== workItem.sourceSha256 ||
    decision.event.decision.tag !== "ACCEPT" ||
    decision.event.decision.completion.stage !== stage
  )
    return null;
  const artifact = publishedStageOutput(workItem.id, stage, decision, events, artifacts);
  return artifact === null
    ? null
    : Object.freeze({
        tag: "STAGE_COMPLETED" as const,
        completion: decision.event.decision.completion,
        artifactRefIds: [artifact.id],
      });
};

/** Publication identifies document bytes. It does not establish that the
 * decision is current for a different source revision. */
export const publishedStageOutput = (
  workItemId: WorkItem["id"],
  stage: AdmittedDraftStage,
  decision: WorkItemDecision,
  events: readonly RunEvent[],
  artifacts: readonly ArtifactRef[],
): ArtifactRef | null => {
  if (
    decision.workItemId !== workItemId ||
    decision.event.tag !== "STAGE_DECISION_RECORDED" ||
    decision.event.owningStage !== stage ||
    decision.event.decision.tag !== "ACCEPT" ||
    decision.event.decision.completion.stage !== stage
  )
    return null;
  const target = decision.event.decision.target;
  let artifactRefId: ArtifactRefId | null = target.tag === "ARTIFACT" ? target.artifactRefId : null;
  if (target.tag === "PROPOSAL") {
    artifactRefId = publishedHumanProposalArtifact(decision, events);
  }
  if (artifactRefId === null) return null;
  const artifact = artifacts.find((member) => member.id === artifactRefId);
  if (
    artifact === undefined ||
    artifact.workItemId !== workItemId ||
    artifact.role !== stage ||
    artifact.authorityLayer !== null ||
    artifact.orderSource !== undefined
  )
    return null;
  return artifact;
};
/** A committed promotion names its conformance owner even when retained aliases
 * have later attempt numbers. Re-entry leaves the new stage attempt in control. */
export const currentStageConformanceRun = (
  workItem: Pick<WorkItem, "id" | "schemaId">,
  stage: AdmittedDraftStage,
  runs: readonly Run[],
  events: readonly RunEvent[],
): Run | null => {
  let entry = stageEntryHead(workItem, runs, events);
  while (entry?.event.tag === "STAGE_ENTRY_RECORDED") {
    if (entry.event.from === stage && entry.event.cause.tag === "CONFORMANCE") {
      const ownerId = entry.runId;
      return runs.find((run) => run.id === ownerId && run.workItemId === workItem.id && run.stage === stage) ?? null;
    }
    if (entry.event.to === stage) break;
    const previous = entry.event.previousEntryEventId;
    entry = previous === null ? null : (events.find((event) => event.id === previous) ?? null);
  }
  return latestCurrentStageRun({ id: workItem.id, stage }, runs);
};

// Terminal R1 is absorbing. A historical Approval is not evidence against
// a later admitted terminal R1, but two admitted terminal origins are inconsistent.
export const admittedTerminalR1Artifact = (
  workItem: WorkItem,
  runs: readonly Run[],
  events: readonly RunEvent[],
  artifacts: readonly ArtifactRef[],
  allowedR1Completions: readonly StageCompletion["outcome"][],
  decisions: readonly WorkItemDecision[] = [],
): ArtifactRef | null => {
  if (workItem.stage !== "COMPLETE") return null;
  const human = decisions.findLast(
    (receipt) => receipt.workItemId === workItem.id && receipt.event.tag === "STAGE_DECISION_RECORDED",
  );
  if (
    human?.event.tag === "STAGE_DECISION_RECORDED" &&
    human.event.owningStage === "R1" &&
    human.event.decision.tag === "ACCEPT"
  ) {
    const accepted = human.event.decision;
    if (
      accepted.completion.stage !== "R1" ||
      accepted.completion.outcome === "CONFIRMED" ||
      accepted.completion.outcome !== workItem.outcome ||
      !allowedR1Completions.includes(accepted.completion.outcome)
    )
      throw new TypeError("terminal R1 human outcome is inconsistent");
    const proposalId = accepted.target.tag === "PROPOSAL" ? accepted.target.proposalEventId : null;
    const disposition =
      proposalId === null
        ? null
        : events.find(
            (event) =>
              event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
              event.event.proposalEventId === proposalId &&
              event.event.disposition === "ADOPTED",
          );
    const selectedId =
      accepted.target.tag === "ARTIFACT"
        ? accepted.target.artifactRefId
        : disposition?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
          ? disposition.event.adoptedArtifactRefId
          : null;
    return (
      artifacts.find(
        (artifact) => artifact.id === selectedId && artifact.workItemId === workItem.id && artifact.role === "R1",
      ) ?? null
    );
  }
  const terminal = runs.flatMap((run) => {
    const completion = admittedStageCompletion(workItem.id, run, events);
    return completion?.completion.stage === "R1" && completion.completion.outcome !== "CONFIRMED" ? [completion] : [];
  });
  if (terminal.length === 0) return null;
  const completion = terminal[0]!;
  if (
    terminal.length !== 1 ||
    !allowedR1Completions.includes(completion.completion.outcome) ||
    completion.completion.outcome !== workItem.outcome
  ) {
    throw new TypeError("ambiguous or inconsistent terminal R1 completion evidence");
  }
  const matches = artifacts.filter(
    (artifact) =>
      artifact.id === completion.artifactRefIds[0] && artifact.workItemId === workItem.id && artifact.role === "R1",
  );
  if (matches.length !== 1) {
    throw new TypeError("terminal R1 completion lacks its exact output ArtifactRef");
  }
  return matches[0]!;
};
/** Run and event HTTP queries can be from adjacent committed snapshots.
 * A conformance entry may become visible before the corresponding refreshed
 * Run status. Defer the observational reach projection until both agree;
 * the canonical stage-entry validator still rejects genuinely invalid data. */
export const stageEntryProjectionReady = (
  runs: readonly Run[],
  events: readonly RunEvent[],
  approvals: readonly Approval[] = [],
  reviewEvents: readonly CandidateReviewEvent[] = [],
): boolean => {
  const byId = new Map(runs.map((run) => [run.id, run]));
  // Cross-query readiness only; stageEntryHead remains the sole authority
  // validator for complete, classified and same-owner causal evidence.
  return !events.some((event) => {
    if (event.event.tag !== "STAGE_ENTRY_RECORDED") return false;
    const cause = event.event.cause;
    if (cause.tag === "CONFORMANCE")
      return byId.get(event.runId)?.role !== "STAGE" || byId.get(event.runId)?.status !== "COMPLETED";
    if (cause.tag !== "SIGNED_RETURN") return false;
    return (
      !approvals.some((approval) => approval.id === cause.approvalId) ||
      (cause.candidateReviewEventId !== null &&
        !reviewEvents.some((review) => review.id === cause.candidateReviewEventId))
    );
  });
};

/** P6 §10: stage entry identity is a causal chain, never a sort by Run time,
 * attempt, stage, or material hash. Legacy starts cannot consume an entry. */
export const stageEntryHead = (
  workItem: Pick<WorkItem, "id" | "schemaId">,
  runs: readonly Run[],
  events: readonly RunEvent[],
  artifacts?: readonly ArtifactRef[],
  approvals?: readonly Approval[],
  reviewEvents?: readonly CandidateReviewEvent[],
): RunEvent | null => {
  const owned = new Map(runs.filter((run) => run.workItemId === workItem.id).map((run) => [run.id, run]));
  const history = events.filter((event) => owned.has(event.runId));
  if (new Set(history.map((event) => event.id)).size !== history.length)
    throw new TypeError("duplicate canonical RunEvent identity in stage entry history");
  const entries = new Map<RunEventId, RunEvent>();
  const children = new Map<RunEventId, RunEventId>();
  const roots: RunEvent[] = [];
  const consumers = new Set<RunEventId>();
  for (const event of history) {
    const payload = event.event;
    const run = owned.get(event.runId)!;
    if (payload.tag === "STAGE_STARTED" && "entryEventId" in payload) {
      if (run.role !== "STAGE" || run.stage !== payload.stage) throw new TypeError("foreign stage Start binding");
      if (payload.initialEntry && payload.entryEventId === event.id) {
        if (payload.stage !== "R1") throw new TypeError("atomic IDEA entry must start R1");
        entries.set(event.id, event);
        roots.push(event);
      }
    } else if (payload.tag === "STAGE_ENTRY_RECORDED") {
      const cause = payload.cause;
      const prior = (id: RunEventId): RunEvent | undefined =>
        history.find(
          (candidate) => candidate.id === id && candidate.runId === event.runId && candidate.sequence < event.sequence,
        );
      const priorSave = (id: RunEventId | null): StageSaveRequest | null => {
        if (id === null) return null;
        const request = prior(id);
        if (
          request?.event.tag !== "STAGE_SAVE_REQUESTED" ||
          request.event.entryEventId !== payload.previousEntryEventId ||
          request.event.owningStage !== payload.from ||
          request.event.baseSha256 === request.event.postimageSha256 ||
          history.some(
            (candidate) =>
              candidate.runId === event.runId &&
              candidate.sequence > request.sequence &&
              candidate.sequence < event.sequence &&
              (candidate.event.tag === "STAGE_SAVE_ABORTED"
                ? candidate.event.requestEventId === id
                : candidate.event.tag === "STAGE_ENTRY_RECORDED" &&
                  (candidate.event.cause.tag === "SOURCE_CHANGED" ||
                    candidate.event.cause.tag === "ARTIFACT_CHANGED") &&
                  candidate.event.cause.saveRequestEventId === id),
          )
        )
          throw new TypeError("stage entry lacks its exact unsettled Save request");
        return request as StageSaveRequest;
      };
      if (cause.tag === "CONFORMANCE") {
        const completion = prior(cause.completionEventId);
        const proof = prior(cause.conformanceEventId);
        if (
          completion?.event.tag !== "STAGE_COMPLETED" ||
          proof?.event.tag !== "CONFORMANCE_PASSED" ||
          run.role !== "STAGE" ||
          run.stage !== payload.from ||
          completion.event.completion.stage !== payload.from ||
          proof.event.stage !== payload.from ||
          proof.sequence <= completion.sequence ||
          proof.event.contextHash !== run.contextHash ||
          completion.event.artifactRefIds.length !== 1 ||
          proof.event.outputArtifactRefIds.length !== 1 ||
          completion.event.artifactRefIds[0] !== proof.event.outputArtifactRefIds[0] ||
          admittedStageCompletion(workItem.id, run, history) === null
        )
          throw new TypeError("stage entry lacks its exact controlling completion and conformance");
        const expected = evaluateStageCompletion(
          { stage: payload.from, schemaId: workItem.schemaId },
          completion.event.completion,
          allowedR1CompletionsForSchema(workItem.schemaId),
        ).stage;
        if (expected !== payload.to)
          throw new TypeError("stage entry target does not follow the controlling completion");
      } else if (cause.tag === "CONFORMANCE_RETURN") {
        const failure = prior(cause.failureEventId);
        if (
          failure?.event.tag !== "CONFORMANCE_FAILED" ||
          failure.event.stage !== payload.from ||
          run.role !== "STAGE" ||
          run.stage !== payload.from ||
          cause.evidence.length === 0 ||
          stageRank(payload.to) >= stageRank(payload.from) ||
          (failure.event.defectiveLayer !== null &&
            artifactReturnOwner({ role: "VERIFICATION_MATERIAL", authorityLayer: failure.event.defectiveLayer }) !==
              payload.to) ||
          !cause.evidence.every(
            (ref) =>
              failure.event.tag === "CONFORMANCE_FAILED" &&
              failure.event.evidence.some(
                (recorded) => recorded.relativePath === ref.relativePath && recorded.sha256 === ref.sha256,
              ),
          )
        )
          throw new TypeError("stage entry lacks its controlling upstream conformance failure");
      } else if (cause.tag === "SOURCE_CHANGED") {
        const request = priorSave(cause.saveRequestEventId);
        if (
          payload.to !== "R1" ||
          cause.priorSourceSha256 === cause.sourceSha256 ||
          (request !== null &&
            (request.event.tag !== "STAGE_SAVE_REQUESTED" ||
              request.event.target.tag !== "SOURCE" ||
              request.event.baseSha256 !== cause.priorSourceSha256 ||
              request.event.postimageSha256 !== cause.sourceSha256))
        )
          throw new TypeError("source entry lacks distinct changed source and exact Save custody");
      } else if (cause.tag === "ARTIFACT_CHANGED") {
        const request = priorSave(cause.saveRequestEventId);
        if (
          payload.to === "R3" ||
          stageRank(payload.to) > stageRank(payload.from) ||
          cause.priorArtifactRefId === cause.artifactRefId ||
          (request !== null &&
            (request.event.tag !== "STAGE_SAVE_REQUESTED" ||
              request.event.target.tag !== "ARTIFACT" ||
              request.event.target.artifactRefId !== cause.priorArtifactRefId))
        )
          throw new TypeError("artifact entry lacks distinct editable identity and exact Save custody");
        if (artifacts !== undefined) {
          const priorArtifact = artifacts.find((artifact) => artifact.id === cause.priorArtifactRefId);
          const updatedArtifact = artifacts.find((artifact) => artifact.id === cause.artifactRefId);
          if (
            priorArtifact === undefined ||
            updatedArtifact === undefined ||
            priorArtifact.workItemId !== workItem.id ||
            updatedArtifact.workItemId !== workItem.id ||
            priorArtifact.role !== updatedArtifact.role ||
            priorArtifact.repositoryPath !== updatedArtifact.repositoryPath ||
            priorArtifact.authorityLayer !== updatedArtifact.authorityLayer ||
            priorArtifact.sha256 === updatedArtifact.sha256 ||
            artifactReturnOwner(priorArtifact) !== payload.to ||
            !artifactDirectEditIsAllowed({ stage: payload.from, status: "ACTIVE" }, priorArtifact) ||
            (request !== null &&
              (request.event.baseSha256 !== priorArtifact.sha256 ||
                request.event.postimageSha256 !== updatedArtifact.sha256))
          )
            throw new TypeError("artifact entry lacks exact role, path, owner and distinct snapshot proof");
          if (request === null) {
            const anchorlessStart = history.some(
              (member) =>
                member.runId === event.runId &&
                member.event.tag === "STAGE_STARTED" &&
                "initialEntry" in member.event &&
                member.event.initialEntry &&
                "entryEventId" in member.event &&
                member.event.entryEventId === event.id &&
                member.event.stage === payload.to,
            );
            if (
              payload.previousEntryEventId !== null ||
              run.role !== "STAGE" ||
              run.stage !== payload.to ||
              !anchorlessStart
            )
              throw new TypeError("artifact entry without Save request requires atomic anchorless admission");
          }
        }
      } else if (cause.tag === "AUTHORITY_CHANGED") {
        if (cause.evidence.length === 0 || stageRank(payload.to) > stageRank(payload.from))
          throw new TypeError("authority entry requires immutable earlier or same-owner evidence");
        if (cause.dispositionEventId !== null) {
          const disposition = history.find((candidate) => candidate.id === cause.dispositionEventId);
          const proposalId =
            disposition?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" ? disposition.event.proposalEventId : null;
          const created =
            proposalId === null || disposition === undefined
              ? undefined
              : history.find(
                  (candidate) =>
                    candidate.id === proposalId &&
                    candidate.runId === disposition.runId &&
                    candidate.sequence < disposition.sequence &&
                    candidate.event.tag === "ARTIFACT_PROPOSAL_CREATED",
                );
          if (
            disposition?.event.tag !== "ARTIFACT_PROPOSAL_DISPOSITIONED" ||
            disposition.event.disposition !== "ADOPTED" ||
            disposition.event.adoptedArtifactRefId === null ||
            created === undefined
          )
            throw new TypeError("authority entry requires exact same-WorkItem adoption disposition");
        }
      } else if (cause.tag === "RETURN") {
        const decision = prior(cause.decisionEventId);
        if (
          decision?.event.tag !== "STAGE_DECISION_RECORDED" ||
          decision.event.decision.tag !== "RETURN" ||
          decision.event.owningStage !== payload.from ||
          decision.event.decision.returnTo !== payload.to ||
          stageRank(payload.to) >= stageRank(payload.from)
        )
          throw new TypeError("stage entry does not bind the exact earlier human Return");
      } else if (cause.tag === "SIGNED_RETURN") {
        const planReason =
          cause.reason === "SPEC_INVALID" ||
          cause.reason === "SCOPE_BREACH" ||
          cause.reason === "EXHAUSTED_ENTITLEMENT" ||
          cause.reason === "CANDIDATE_PROOF_UNAVAILABLE" ||
          cause.reason === "NO_OP_CHALLENGE";
        const controlling =
          cause.controllingRunEventId === null
            ? null
            : history.find((candidate) => candidate.id === cause.controllingRunEventId);
        if (
          (payload.from !== "EXECUTION" && payload.from !== "AWAITING_ACCEPTANCE") ||
          stageRank(payload.to) >= stageRank("AWAITING_SIGNOFF") ||
          (planReason && payload.to !== "PLAN") ||
          (cause.reason === "GOVERNANCE_BREACH" && payload.to !== "DESIGN") ||
          (cause.reason === "SOURCE_AUTHORITY_CHANGED" && payload.to !== "R1") ||
          (cause.controllingRunEventId !== null && controlling === undefined) ||
          (controlling === null && cause.candidateReviewEventId === null && cause.evidence.length === 0)
        )
          throw new TypeError("signed entry lacks exact classified owner and controlling evidence");
        if (
          approvals !== undefined &&
          !approvals.some((approval) => approval.id === cause.approvalId && approval.workItemId === workItem.id)
        )
          throw new TypeError("signed entry references a foreign or missing Approval");
        if (reviewEvents !== undefined && cause.candidateReviewEventId !== null) {
          const review = reviewEvents.find((member) => member.id === cause.candidateReviewEventId);
          if (
            review === undefined ||
            review.approvalId !== cause.approvalId ||
            review.event.tag !== "REANALYSIS_REQUESTED" ||
            review.event.reason !== cause.reason
          )
            throw new TypeError("signed entry lacks the exact controlling QA review event");
        }
      }
      if (entries.has(event.id)) throw new TypeError("duplicate stage entry identity");
      entries.set(event.id, event);
      if (payload.previousEntryEventId === null) roots.push(event);
      else {
        if (children.has(payload.previousEntryEventId)) throw new TypeError("forked stage entry chain");
        children.set(payload.previousEntryEventId, event.id);
      }
    }
  }
  // Check links only after collecting all entries; Run enumeration order is
  // not causal order. Signed return may bridge sign-off/execution/Acceptance,
  // whereas pre-signoff transitions must follow the prior entry's stage.
  for (const entry of entries.values()) {
    if (entry.event.tag !== "STAGE_ENTRY_RECORDED" || entry.event.previousEntryEventId === null) continue;
    const preceding = entries.get(entry.event.previousEntryEventId);
    if (preceding === undefined || !["R1", "R2", "DESIGN", "PLAN", "R3"].includes(entry.event.from)) continue;
    const previousStage =
      preceding.event.tag === "STAGE_ENTRY_RECORDED"
        ? preceding.event.to
        : preceding.event.tag === "STAGE_STARTED"
          ? preceding.event.stage
          : null;
    if (previousStage !== entry.event.from) throw new TypeError("discontinuous pre-signoff stage entry");
  }
  if (entries.size === 0) {
    if (
      history.some(
        (event) =>
          event.event.tag === "STAGE_STARTED" && "entryEventId" in event.event && event.event.entryEventId !== null,
      )
    )
      throw new TypeError("missing stage entry binding");
    return null;
  }
  if (roots.length !== 1) throw new TypeError("stage entry requires one causal root");
  let head = roots[0]!;
  const visited = new Set<RunEventId>();
  for (;;) {
    if (visited.has(head.id)) throw new TypeError("cyclic stage entry chain");
    visited.add(head.id);
    const childId = children.get(head.id);
    if (childId === undefined) break;
    const child = entries.get(childId);
    if (child === undefined) throw new TypeError("missing stage entry link");
    head = child;
  }
  if (visited.size !== entries.size) throw new TypeError("disconnected stage entry chain");
  for (const event of history) {
    const payload = event.event;
    if (payload.tag !== "STAGE_STARTED" || !("entryEventId" in payload)) continue;
    if ("humanDecisionId" in payload) {
      if (payload.entryEventId !== null) throw new TypeError("human stage Start cannot consume a historical entry");
      continue;
    }
    if (payload.entryEventId === null) {
      if (payload.initialEntry) throw new TypeError("initial entry requires identity");
      continue;
    }
    const entry = entries.get(payload.entryEventId);
    if (entry === undefined) throw new TypeError("unknown stage entry binding");
    const target =
      entry.event.tag === "STAGE_ENTRY_RECORDED"
        ? entry.event.to
        : entry.event.tag === "STAGE_STARTED"
          ? entry.event.stage
          : null;
    if (target !== payload.stage) throw new TypeError("wrong stage entry target");
    if (payload.initialEntry) {
      if (consumers.has(entry.id)) throw new TypeError("stage entry consumed twice");
      consumers.add(entry.id);
    }
  }
  return head;
};

export const stageEntryIsConsumed = (events: readonly RunEvent[], entryEventId: RunEventId): boolean =>
  events.some(
    (event) =>
      event.event.tag === "STAGE_STARTED" &&
      "entryEventId" in event.event &&
      event.event.entryEventId === entryEventId &&
      event.event.initialEntry,
  );

export type StageContinuationHold = RunEvent & { event: Extract<RunEventPayload, { tag: "STAGE_CONTINUATION_HELD" }> };
export type StageContinuationOperation = StageContinuationHold["event"]["operation"];

/** The controlling operation is not the most recent observational annotation. */
export const stageContinuationControlEvent = (events: readonly RunEvent[]): RunEvent | null =>
  events.findLast(
    ({ event }) =>
      event.tag !== "STAGE_CONTINUATION_HELD" &&
      event.tag !== "STAGE_CONTINUATION_RESUMED" &&
      event.tag !== "PROVIDER_DIAGNOSTICS_RECORDED" &&
      event.tag !== "AGENT_ACTIVITY_RECORDED" &&
      event.tag !== "STAGE_SAVE_REQUESTED" &&
      event.tag !== "STAGE_SAVE_ABORTED",
  ) ?? null;

/** Retained hold fold. Supersession is proved by the current entry/owner,
 * not by ordering events belonging to different Runs. */
export const currentStageContinuationHold = (
  workItem: Pick<WorkItem, "id" | "stage" | "schemaId">,
  runs: readonly Run[],
  events: readonly RunEvent[],
  resumed = false,
): StageContinuationHold | null => {
  const owned = runs.filter((run) => run.workItemId === workItem.id);
  const byId = new Map(owned.map((run) => [run.id, run]));
  const own = events.filter((event) => byId.has(event.runId));
  const head = stageEntryHead(workItem, owned, own);
  const stage = workItem.stage;
  const custody =
    stage === "R1" || stage === "R2" || stage === "DESIGN" || stage === "PLAN" || stage === "R3"
      ? unfinishedAcceptedStageCustody({ workItemId: workItem.id, stage, runs: owned, events: own })
      : null;
  const latest = custody?.[1] ?? latestCurrentStageRun(workItem, owned);
  const holds = own.filter((event): event is StageContinuationHold => event.event.tag === "STAGE_CONTINUATION_HELD");
  const consumed = new Set<RunEventId>();
  for (const event of own) {
    if (event.event.tag !== "STAGE_CONTINUATION_RESUMED") continue;
    const holdId = event.event.holdEventId;
    const hold = holds.find((candidate) => candidate.id === holdId);
    if (!hold || hold.runId !== event.runId || hold.sequence >= event.sequence || consumed.has(holdId))
      throw new TypeError("invalid stage continuation Resume lineage");
    consumed.add(holdId);
  }
  const current = holds.filter((hold) => {
    const operation = hold.event.operation;
    if (operation.tag === "ENTRY") {
      if (head === null || operation.entryEventId !== head.id) return false;
      if (hold.runId !== head.runId) throw new TypeError("foreign entry hold anchor");
      return (
        !stageEntryIsConsumed(own, head.id) &&
        head.event.tag === "STAGE_ENTRY_RECORDED" &&
        head.event.to === workItem.stage
      );
    }
    if (latest?.id !== hold.runId) return false;
    const started = own.find((event) => event.runId === hold.runId && event.event.tag === "STAGE_STARTED");
    if (
      started?.event.tag === "STAGE_STARTED" &&
      ("entryEventId" in started.event ? started.event.entryEventId : null) !== (head?.id ?? null)
    )
      return false;
    const prior = own.filter((event) => event.runId === hold.runId && event.sequence < hold.sequence);
    if (operation.tag === "ACCEPT") {
      if (
        !prior.some(
          (event) =>
            event.id === operation.decisionEventId &&
            event.event.tag === "STAGE_DECISION_RECORDED" &&
            event.event.decision.tag === "ACCEPT",
        )
      )
        throw new TypeError("invalid accepted continuation hold anchor");
    } else if (
      operation.predecessorRunId !== hold.runId ||
      stageContinuationControlEvent(prior)?.id !== operation.predecessorEventId
    )
      throw new TypeError("invalid linked continuation hold anchor");
    return true;
  });
  const unresolved = current.filter((hold) => !consumed.has(hold.id));
  if (unresolved.length > 1) throw new TypeError("multiple current continuation holds");
  if (!resumed) return unresolved[0] ?? null;
  if (unresolved.length > 0) return null;
  // For a current operation all holds share its exact anchor. A later hold
  // supersedes earlier resolved attempts; a successor or entry consumes them.
  return current.sort((left, right) => right.sequence - left.sequence)[0] ?? null;
};

export type StageSaveRequest = RunEvent & { event: Extract<RunEventPayload, { tag: "STAGE_SAVE_REQUESTED" }> };

export const stageSaveSettlementRequestId = (payload: RunEventPayload): RunEventId | null => {
  if (payload.tag === "STAGE_SAVE_ABORTED") return payload.requestEventId;
  if (payload.tag === "STAGE_SAVE_COMPLETED") return payload.requestEventId;
  if (
    payload.tag === "STAGE_ENTRY_RECORDED" &&
    (payload.cause.tag === "SOURCE_CHANGED" || payload.cause.tag === "ARTIFACT_CHANGED")
  )
    return payload.cause.saveRequestEventId;
  return null;
};

const publishedHumanProposalArtifact = (
  receipt: WorkItemDecision,
  events: readonly RunEvent[],
): ArtifactRefId | null => {
  if (receipt.event.tag !== "STAGE_DECISION_RECORDED") return null;
  const decision = receipt.event.decision;
  if (decision.tag !== "ACCEPT" || decision.target.tag !== "PROPOSAL") return null;
  const proposalId = decision.target.proposalEventId;
  const proposal = events.find((event) => event.id === proposalId && event.event.tag === "ARTIFACT_PROPOSAL_CREATED");
  if (
    proposal?.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
    proposal.event.role !== receipt.event.owningStage ||
    proposal.event.authorityLayer !== null
  )
    return null;
  const request = events.find(
    (event) =>
      event.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
      event.runId === proposal.runId &&
      event.sequence > proposal.sequence &&
      event.event.proposalEventId === proposalId &&
      "stageDecisionEventId" in event.event &&
      event.event.stageDecisionEventId === receipt.id,
  );
  if (request === undefined) return null;
  const disposition = events.find(
    (event) =>
      event.runId === request.runId &&
      event.sequence > request.sequence &&
      event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
      event.event.proposalEventId === proposalId &&
      event.event.disposition === "ADOPTED",
  );
  return disposition?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" ? disposition.event.adoptedArtifactRefId : null;
};

export const unsettledHumanStagePublications = (
  decisions: readonly WorkItemDecision[],
  events: readonly RunEvent[],
): readonly WorkItemDecision[] =>
  decisions.filter(
    (receipt) =>
      receipt.event.tag === "STAGE_DECISION_RECORDED" &&
      receipt.event.decision.tag === "ACCEPT" &&
      receipt.event.decision.target.tag === "PROPOSAL" &&
      publishedHumanProposalArtifact(receipt, events) === null,
  );

/** Save custody is retained in the exact WorkItem's Run history. */
export const unresolvedStageSaveRequest = (events: readonly RunEvent[]): StageSaveRequest | null => {
  const requests = events.filter((event): event is StageSaveRequest => event.event.tag === "STAGE_SAVE_REQUESTED");
  const settled = new Set<RunEventId>();
  for (const event of events) {
    const id = stageSaveSettlementRequestId(event.event);
    if (id === null) continue;
    const request = requests.find((candidate) => candidate.id === id);
    if (!request || request.runId !== event.runId || request.sequence >= event.sequence || settled.has(id))
      throw new TypeError("invalid stage Save settlement lineage");
    if (event.event.tag === "STAGE_ENTRY_RECORDED") {
      const cause = event.event.cause;
      if (
        event.event.previousEntryEventId !== request.event.entryEventId ||
        event.event.from !== request.event.owningStage ||
        (cause.tag === "SOURCE_CHANGED" &&
          (request.event.target.tag !== "SOURCE" ||
            cause.priorSourceSha256 !== request.event.baseSha256 ||
            cause.sourceSha256 !== request.event.postimageSha256)) ||
        (cause.tag === "ARTIFACT_CHANGED" &&
          (request.event.target.tag !== "ARTIFACT" || cause.priorArtifactRefId !== request.event.target.artifactRefId))
      )
        throw new TypeError("stage Save settlement differs from admitted request");
    }
    settled.add(id);
  }
  const pending = requests.filter((request) => !settled.has(request.id));
  if (pending.length > 1) throw new TypeError("multiple unresolved stage Save requests");
  const request = pending[0];
  if (request && events.some((event) => event.runId === request.runId && event.sequence > request.sequence))
    throw new TypeError("unresolved stage Save lost its exact event fence");
  return request ?? null;
};

export type SettledStageWriteFence = Readonly<{
  expectedStage: UpstreamReturnStage;
  expectedRunId: RunId;
  expectedRunEventSequence: number;
  discardProposalEventId: RunEventId | null;
}>;

export const currentSettledStageWriteFence = (
  workItem: Pick<WorkItem, "id" | "stage" | "status">,
  runs: readonly Run[],
  events: readonly RunEvent[],
): SettledStageWriteFence | null => {
  if (workItem.stage !== "R1" && workItem.stage !== "R2" && workItem.stage !== "DESIGN" && workItem.stage !== "PLAN")
    return null;
  const run = latestCurrentStageRun(workItem, runs);
  if (run === null) return null;
  const decision = deriveProposalDecision({
    workItemId: workItem.id,
    stage: workItem.stage,
    runs,
    events,
    decisions: [],
  });
  const fence: SettledStageWriteFence = {
    expectedStage: workItem.stage,
    expectedRunId: run.id,
    expectedRunEventSequence: events.filter((event) => event.runId === run.id).at(-1)?.sequence ?? 0,
    discardProposalEventId: decision.tag === "PENDING" ? decision.proposalEventId : null,
  };
  return settledStageWriteFenceIsAdmitted(workItem, runs, events, fence) ? fence : null;
};

export const settledStageWriteFenceIsAdmitted = (
  workItem: Pick<WorkItem, "id" | "stage" | "status">,
  runs: readonly Run[],
  events: readonly RunEvent[],
  fence: SettledStageWriteFence,
): boolean => {
  if (workItem.status !== "ACTIVE" || workItem.stage !== fence.expectedStage || fence.expectedStage === "R3")
    return false;
  const run = latestCurrentStageRun(workItem, runs);
  if (!run || run.id !== fence.expectedRunId || runs.some((other) => other.id !== run.id && activeLifecycleRun(other)))
    return false;
  try {
    const own = orderedEvents(
      run,
      events.filter((event) => event.runId === run.id),
    );
    if (!activeLifecycleRun(run)) return false;
    if ((own.at(-1)?.sequence ?? 0) !== fence.expectedRunEventSequence || stageRunInteraction(run, own).tag !== "OPEN")
      return false;
    const draft = { workItemId: workItem.id, stage: fence.expectedStage, runs, events, decisions: [] };
    const decision = deriveProposalDecision(draft);
    if (
      decision.tag === "ADOPTION_IN_PROGRESS" ||
      (decision.tag === "PENDING" ? decision.proposalEventId : null) !== fence.discardProposalEventId
    )
      return false;
    if (unfinishedAcceptedStageDecision(draft) !== null) return false;
    const trigger = own.findLast((event) => isProviderTurnTrigger(run, event, own));
    return (
      trigger !== undefined &&
      own.some(
        (event) =>
          event.sequence > trigger.sequence &&
          event.event.tag === "AGENT_MESSAGE_FINAL" &&
          event.event.text.trim().length > 0,
      )
    );
  } catch {
    return false;
  }
};

const activeLifecycleRun = (run: Run): boolean => run.status === "RUNNING" || run.status === "WAITING_FOR_INPUT";
export const stageStartOwnerIsAdmitted = (workItem: Pick<WorkItem, "stage" | "status">): boolean =>
  workItem.status === "ACTIVE" &&
  (workItem.stage === "IDEA" ||
    workItem.stage === "R1" ||
    workItem.stage === "R2" ||
    workItem.stage === "DESIGN" ||
    workItem.stage === "PLAN" ||
    workItem.stage === "R3");
export const ordinaryStageStartIsAdmitted = (
  workItem: Pick<WorkItem, "id" | "stage" | "status">,
  _runs: readonly Run[],
  events: readonly RunEvent[] = [],
  decisions: readonly WorkItemDecision[] = [],
): boolean => {
  const current = latestHumanStageDecision(workItem.id, decisions);
  if (!current || workItem.status !== "ACTIVE") return false;
  const destination = humanStageDestination(current);
  return (
    destination === workItem.stage &&
    (destination === "R1" ||
      destination === "R2" ||
      destination === "DESIGN" ||
      destination === "PLAN" ||
      destination === "R3") &&
    !events.some(
      (event) =>
        event.event.tag === "STAGE_STARTED" &&
        "humanDecisionId" in event.event &&
        event.event.humanDecisionId === current.id,
    )
  );
};
export const stagePredecessorInteractionIsAdmitted = (
  run: Run,
  interaction: StageRunInteraction,
  linked: boolean,
): boolean =>
  linked
    ? (interaction.tag === "CLOSED" && (run.status === "FAILED" || run.status === "BLOCKED")) ||
      ((interaction.tag === "OPEN" || interaction.tag === "REQUIRED_INPUT") && activeLifecycleRun(run))
    : interaction.tag === "CLOSED" && ["FAILED", "BLOCKED", "CANCELLED"].includes(run.status);
export const stageRecoveryStartIsAdmitted = (
  workItem: WorkItem,
  runs: readonly Run[],
  interaction: StageRunInteraction | null,
  proposal: ProposalDecision,
  recovery: RecoveryDisposition,
  currentness: MaterialCurrentness,
  events: readonly RunEvent[],
): boolean => {
  if (!stageStartOwnerIsAdmitted(workItem) || currentness.tag !== "CURRENT" || interaction === null) return false;
  const predecessor = latestCurrentStageRun(workItem, runs);
  if (
    predecessor === null ||
    runs.some((run) => run.workItemId === workItem.id && run.id !== predecessor.id && activeLifecycleRun(run))
  )
    return false;
  const accepted = unfinishedAcceptedDecisionForWorkItem(workItem, runs, events);
  // A failed revision leaves the prior assessment inspectable. Only a linked
  // retry may continue that conversation while the proposal is pending.
  if (proposal.tag !== "NONE")
    return (
      accepted === null &&
      workItem.stage === "R3" &&
      proposal.tag === "PENDING" &&
      recovery.tag === "RETRY_CURRENT_STAGE" &&
      predecessor.status === "FAILED" &&
      stagePredecessorInteractionIsAdmitted(predecessor, interaction, true)
    );
  if (accepted !== null) {
    const stage = workItem.stage;
    if (stage !== "R1" && stage !== "R2" && stage !== "DESIGN" && stage !== "PLAN" && stage !== "R3") return false;
    const custody = unfinishedAcceptedStageCustody({
      workItemId: workItem.id,
      stage,
      runs,
      events,
    });
    // Retained older-leaf recovery belongs to the internal coordinator only.
    if (custody?.[1].id !== predecessor.id) return false;
    return (
      recovery.tag === "RETRY_CURRENT_STAGE" &&
      interaction.tag === "CLOSED" &&
      (predecessor.status === "FAILED" || predecessor.status === "BLOCKED" || predecessor.status === "CANCELLED")
    );
  }
  if (recovery.tag === "START_NEW_STAGE_ATTEMPT")
    return stagePredecessorInteractionIsAdmitted(predecessor, interaction, false);
  if (recovery.tag === "RETRY_CURRENT_STAGE")
    return stagePredecessorInteractionIsAdmitted(predecessor, interaction, true);
  return false;
};
export const nonExecutionResumeIsAdmitted = (
  workItem: Pick<WorkItem, "id" | "stage" | "status" | "schemaId">,
  runs: readonly Run[],
  events?: readonly RunEvent[],
): boolean => {
  const hold = events === undefined ? null : currentStageContinuationHold(workItem, runs, events);
  if (!preSignoffResumeOwnerIsAdmitted(workItem) && !(workItem.status === "ACTIVE" && hold !== null)) return false;
  // Durable active status is permitted only for the exact held predecessor.
  // Physical drainage and resolution remain native Resume admission checks.
  return !runs.some((run) => run.workItemId === workItem.id && activeLifecycleRun(run) && run.id !== hold?.runId);
};
export const authorityReturnIsAdmitted = (
  workItem: Pick<WorkItem, "id" | "stage">,
  runs: readonly Run[],
  proposal: ProposalDecision,
  interaction: StageRunInteraction | null,
  sourceReconciliation: boolean,
  draftInput: DraftHeadInput | null,
): boolean => {
  if (sourceReconciliation || proposal.tag === "ADOPTION_IN_PROGRESS") return false;
  // A pre-signoff stale-authority return cannot be classified from Run status:
  // exact causal history is required to prove that no ACCEPT or Save owns it.
  if (
    ["R1", "R2", "DESIGN", "PLAN", "R3"].includes(workItem.stage) &&
    (draftInput === null || draftInput.workItemId !== workItem.id || draftInput.stage !== workItem.stage)
  )
    return false;
  if (draftInput !== null) {
    try {
      if (
        unfinishedAcceptedStageDecision(draftInput) !== null ||
        unresolvedStageSaveRequest(draftInput.events) !== null ||
        canonicalJson(deriveProposalDecision(draftInput)) !== canonicalJson(proposal)
      )
        return false;
    } catch {
      return false;
    }
  }
  if (proposal.tag === "PENDING" && draftInput === null) return false;
  if (proposal.tag !== "NONE" && proposal.tag !== "PENDING") return false;
  return (
    !runs.some((run) => run.workItemId === workItem.id && activeLifecycleRun(run)) ||
    (["R1", "R2", "DESIGN", "PLAN", "R3"].includes(workItem.stage) &&
      (interaction?.tag === "OPEN" || interaction?.tag === "REQUIRED_INPUT"))
  );
};

/** Pure browser-command selection: the one admitted Start command. Mirrors the
 * browser Start factory as a decision over already-admitted facts; the browser
 * renders and dispatches this value without re-deriving business eligibility. */
export const selectAdmittedStartCommand = (
  input: Readonly<{
    workItem: WorkItem;
    runs: readonly Run[];
    events: readonly RunEvent[];
    recovery: RecoveryDisposition;
    interaction: StageRunInteraction | null;
    proposal: ProposalDecision;
    currentness: MaterialCurrentness;
    independentPredecessor: Run["id"] | null;
    decisions?: readonly WorkItemDecision[];
  }>,
): StartWorkItemRun | null => {
  if (
    input.independentPredecessor === null &&
    ordinaryStageStartIsAdmitted(input.workItem, input.runs, input.events, input.decisions ?? [])
  )
    return { mode: "INTERACTIVE" };
  const accepted =
    (input.decisions?.length ?? 0) > 0
      ? null
      : unfinishedAcceptedDecisionForWorkItem(input.workItem, input.runs, input.events);
  const independent = input.independentPredecessor;
  if (independent !== null) {
    if (accepted !== null || input.proposal.tag !== "NONE") return null;
    if (
      input.recovery.tag === "RETRY_CURRENT_STAGE" &&
      independent === latestCurrentStageRun(input.workItem, input.runs)?.id &&
      stageRecoveryStartIsAdmitted(
        input.workItem,
        input.runs,
        input.interaction,
        input.proposal,
        input.recovery,
        input.currentness,
        input.events,
      )
    )
      return { mode: "INTERACTIVE", expectedTerminalRunId: independent };
    return null;
  }
  if (
    !stageRecoveryStartIsAdmitted(
      input.workItem,
      input.runs,
      input.interaction,
      input.proposal,
      input.recovery,
      input.currentness,
      input.events,
    )
  )
    return null;
  const predecessor = latestCurrentStageRun(input.workItem, input.runs);
  if (predecessor === null) return null;
  if (accepted === null && (input.recovery.tag === "START_NEW_STAGE_ATTEMPT" || predecessor.status === "CANCELLED"))
    return { mode: "INTERACTIVE", expectedTerminalRunId: predecessor.id };
  if (input.recovery.tag === "RETRY_CURRENT_STAGE") {
    const target =
      accepted?.event.tag === "STAGE_DECISION_RECORDED" && accepted.event.decision.tag === "ACCEPT"
        ? accepted.event.decision.target
        : null;
    const adopted = input.events.findLast(
      (event) =>
        event.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
        event.event.disposition === "ADOPTED" &&
        (target?.tag === "PROPOSAL"
          ? event.event.proposalEventId === target.proposalEventId
          : event.runId === predecessor.id),
    );
    return {
      mode: "INTERACTIVE",
      continueFromRunId: predecessor.id,
      expectedAdoptedArtifactRefId:
        target?.tag === "ARTIFACT"
          ? target.artifactRefId
          : adopted?.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED"
            ? adopted.event.adoptedArtifactRefId
            : null,
    };
  }
  return null;
};

/** Pure browser-command selection: the non-execution Resume command only. QA /
 * execution Resume belongs to a distinct owner and is never selected here. */
export const selectAdmittedResumeCommand = (
  input: Readonly<{
    workItem: Pick<WorkItem, "id" | "stage" | "status" | "schemaId">;
    runs: readonly Run[];
    events: readonly RunEvent[];
  }>,
): ResumeWorkItem | null => (nonExecutionResumeIsAdmitted(input.workItem, input.runs, input.events) ? {} : null);

/** Select the existing source-reconciliation command, prioritizing an exact pending Save.
 * Never widen an unresolved Save request into project-wide source reconciliation. */
export const selectAdmittedSourceReconciliation = (
  workItemId: WorkItemId,
  pendingSaveRequestId: RunEventId | null,
  sourceReconciliationRequired: boolean,
): ReconcileWorkItemSourcesCommand | null =>
  pendingSaveRequestId !== null
    ? { workItemId, expectedSaveRequestEventId: pendingSaveRequestId }
    : sourceReconciliationRequired
      ? {}
      : null;

/** Pure browser-command selection: the one admitted authority-reconciliation
 * command. Mirrors the browser reconciliation factory as a decision over the
 * already-admitted observed facts, with no effect and no re-derived eligibility. */
export const selectAdmittedAuthorityReconciliation = (
  input: Readonly<{
    workItem: WorkItem;
    recoveryReady: boolean;
    observedStaleOwner: UpstreamReturnStage | null;
    packageStaleOwner: UpstreamReturnStage | null;
    currentApproval: Approval | null | undefined;
    currentStageRun: Run | null;
    runs: readonly Run[];
    proposal: ProposalDecision;
    interaction: StageRunInteraction | null;
    sourceReconciliation: boolean;
    draftInput: DraftHeadInput | null;
    unresolvedSave?: boolean;
  }>,
): ReconcileWorkItemAuthority | null => {
  if (
    input.observedStaleOwner !== null &&
    !input.unresolvedSave &&
    input.recoveryReady &&
    authorityReturnIsAdmitted(
      input.workItem,
      input.runs,
      input.proposal,
      input.interaction,
      input.sourceReconciliation,
      input.draftInput,
    )
  ) {
    if (
      ["R1", "R2", "DESIGN", "PLAN", "R3"].includes(input.workItem.stage) &&
      stageRank(input.observedStaleOwner) >= stageRank(input.workItem.stage)
    )
      return null;
    if (input.workItem.stage === "EXECUTION" && input.currentApproval != null)
      return {
        expectedOwner: input.observedStaleOwner,
        expectedApprovalId: input.currentApproval.id,
      };
    if (
      input.workItem.stage === "R1" ||
      input.workItem.stage === "R2" ||
      input.workItem.stage === "DESIGN" ||
      input.workItem.stage === "PLAN" ||
      input.workItem.stage === "R3"
    )
      return {
        expectedOwner: input.observedStaleOwner,
        expectedStage: input.workItem.stage,
        expectedRunId: input.currentStageRun?.id ?? null,
      };
    return null;
  }
  if (input.packageStaleOwner !== null) return { expectedOwner: input.packageStaleOwner };
  return null;
};
