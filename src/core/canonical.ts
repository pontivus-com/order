import {
  type ArtifactRef,
  type EvidencePath,
  EvidencePathSchema,
  type ExecutionTaskId,
  type GitCommit,
  type IsoDateTime,
  IsoDateTimeSchema,
  type RepositoryPath,
  RepositoryPathSchema,
  type RepositoryPattern,
  RepositoryPatternSchema,
  type Run,
  type RunEvent,
  type RunEventId,
  type Sha256,
  type ValidationStage,
  type WorkItem,
  type WorkItemId,
} from "./contracts.ts";
import { stageCompletionDestination } from "./lifecycle.ts";

export type CanonicalJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly CanonicalJsonValue[]
  | { readonly [key: string]: CanonicalJsonValue };

const isPlainObject = (value: object): value is Record<string, unknown> => {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

const canonicalJsonInner = (value: unknown, seen: WeakSet<object>): string => {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    const encoded = JSON.stringify(value);
    if (typeof encoded !== "string") throw new TypeError("value is not JSON-serializable");
    return encoded;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("canonical JSON rejects non-finite numbers");
    const encoded = JSON.stringify(value);
    if (typeof encoded !== "string") throw new TypeError("value is not JSON-serializable");
    return encoded;
  }

  if (typeof value !== "object") {
    throw new TypeError("canonical JSON rejects unsupported values");
  }

  if (seen.has(value)) throw new TypeError("canonical JSON rejects cyclic values");
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      if (Object.getOwnPropertySymbols(value).length > 0) {
        throw new TypeError("canonical JSON rejects symbol-keyed data");
      }
      const entries: string[] = [];
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.hasOwn(value, index)) {
          throw new TypeError("canonical JSON rejects sparse arrays");
        }
        entries.push(canonicalJsonInner(value[index], seen));
      }
      return `[${entries.join(",")}]`;
    }

    if (!isPlainObject(value)) {
      throw new TypeError("canonical JSON accepts plain objects only");
    }

    if (Object.getOwnPropertySymbols(value).length > 0) {
      throw new TypeError("canonical JSON rejects symbol-keyed data");
    }

    const entries = Object.keys(value)
      .sort()
      .map((key) => {
        const encodedKey = JSON.stringify(key);
        if (typeof encodedKey !== "string") throw new TypeError("object key is not serializable");
        return `${encodedKey}:${canonicalJsonInner(value[key], seen)}`;
      });
    return `{${entries.join(",")}}`;
  } finally {
    seen.delete(value);
  }
};

export const canonicalJson = (value: unknown): string => canonicalJsonInner(value, new WeakSet<object>());

const utf8Encoder = new TextEncoder();

export const canonicalUtf8 = (value: unknown): Uint8Array => utf8Encoder.encode(canonicalJson(value));

export const normalizeRepositoryPath = (value: string): RepositoryPath => RepositoryPathSchema.parse(value);

export const normalizeRepositoryPattern = (value: string): RepositoryPattern => RepositoryPatternSchema.parse(value);

export const normalizeEvidencePath = (value: string): EvidencePath => EvidencePathSchema.parse(value);

export const parseIsoDateTime = (value: string): IsoDateTime => IsoDateTimeSchema.parse(value);

export const isIsoDateTime = (value: string): value is IsoDateTime => IsoDateTimeSchema.safeParse(value).success;

export const sortRepositoryPaths = (values: readonly RepositoryPath[]): readonly RepositoryPath[] => [...values].sort();

export const uniqueSortedRepositoryPaths = (values: readonly RepositoryPath[]): readonly RepositoryPath[] => {
  const sorted = [...values].sort();
  return sorted.filter((value, index) => index === 0 || sorted[index - 1] !== value);
};

type SemanticArtifact = Pick<ArtifactRef, "repositoryPath" | "role" | "authorityLayer" | "orderSource">;
type MaterialArtifact = SemanticArtifact & Pick<ArtifactRef, "sha256">;

export const compareArtifactSemanticIdentity = (left: SemanticArtifact, right: SemanticArtifact): number => {
  const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  if ((left.orderSource === undefined) !== (right.orderSource === undefined))
    return left.orderSource === undefined ? -1 : 1;
  const identity = compare(
    left.orderSource?.ref ?? left.repositoryPath,
    right.orderSource?.ref ?? right.repositoryPath,
  );
  if (identity !== 0) return identity;
  const role = compare(left.role, right.role);
  if (role !== 0) return role;
  return compare(left.authorityLayer ?? "", right.authorityLayer ?? "");
};

export type ArtifactIdentityProjection = Readonly<
  Pick<ArtifactRef, "repositoryPath" | "role" | "authorityLayer" | "sha256">
>;

export const projectArtifactIdentity = (artifact: MaterialArtifact): ArtifactIdentityProjection => ({
  repositoryPath: artifact.repositoryPath,
  role: artifact.role,
  authorityLayer: artifact.authorityLayer,
  sha256: artifact.sha256,
});

export const currentArtifactIdentity = (artifact: MaterialArtifact) =>
  artifact.orderSource === undefined
    ? projectArtifactIdentity(artifact)
    : { ...projectArtifactIdentity(artifact), orderSource: artifact.orderSource };

export const signedArtifactIdentity = (artifact: ArtifactRef) =>
  artifact.orderSource === undefined
    ? projectArtifactIdentity(artifact)
    : { ...projectArtifactIdentity(artifact), orderSource: artifact.orderSource, gitCommit: artifact.gitCommit };

export const artifactSemanticIdentityKey = (artifact: SemanticArtifact): string =>
  canonicalJson(
    artifact.orderSource === undefined
      ? [artifact.repositoryPath, artifact.role, artifact.authorityLayer]
      : ["ORDER", artifact.orderSource.ref, artifact.role, artifact.authorityLayer],
  );

export type ApprovalPackageProjection = Readonly<{
  workItemId: WorkItemId;
  baselineCommit: GitCommit;
  sourceSha256: Sha256;
  plan: ArtifactIdentityProjection;
  r3: ArtifactIdentityProjection;
  materialArtifacts: readonly ReturnType<typeof signedArtifactIdentity>[];
}>;

export const buildApprovalPackageProjection = (
  input: Readonly<{
    workItemId: WorkItemId;
    baselineCommit: GitCommit;
    sourceSha256: Sha256;
    plan: ArtifactRef;
    r3: ArtifactRef;
    materialArtifacts: readonly ArtifactRef[];
  }>,
): ApprovalPackageProjection => {
  if (input.plan.orderSource !== undefined || input.r3.orderSource !== undefined)
    throw new TypeError("PLAN and R3 must belong to the project execution baseline");
  const complete = [input.plan, input.r3, ...input.materialArtifacts];
  const identities = complete.map(artifactSemanticIdentityKey);
  if (new Set(identities).size !== identities.length) {
    throw new TypeError("approval package contains duplicate semantic artifact identity");
  }

  const materialArtifacts = [...input.materialArtifacts]
    .sort(compareArtifactSemanticIdentity)
    .map(signedArtifactIdentity);

  return {
    workItemId: input.workItemId,
    baselineCommit: input.baselineCommit,
    sourceSha256: input.sourceSha256,
    plan: projectArtifactIdentity(input.plan),
    r3: projectArtifactIdentity(input.r3),
    materialArtifacts,
  };
};

export const canonicalApprovalPackageJson = (input: Parameters<typeof buildApprovalPackageProjection>[0]): string =>
  canonicalJson(buildApprovalPackageProjection(input));

export const currentReadinessFinding = (run: Run, history: readonly RunEvent[]) => {
  if (run.role !== "STAGE" || run.stage !== "R3") return null;
  const finding = history.findLast((event) => event.runId === run.id && event.event.tag === "STAGE_OUTCOME_PROPOSED");
  if (finding?.event.tag !== "STAGE_OUTCOME_PROPOSED") return null;
  const completion = finding.event.completion;
  if (completion.stage !== "R3") return null;
  const target = completion.returnTarget;
  return target !== undefined &&
    target.findingId.trim() !== "" &&
    target.role === target.owner &&
    stageCompletionDestination(completion) === target.owner
    ? { id: finding.id, target }
    : null;
};

// Classify a committed input at its original turn, even after a later revision.
export const classifyStageInput = (
  run: Run,
  event: RunEvent,
  history: readonly RunEvent[],
): "ANSWER" | "LINKED_ANSWER" | "DISCUSSION" | "REPAIR_REQUEST" | "REPAIR_CONSENT" | null => {
  if (event.runId !== run.id || run.role !== "STAGE" || event.event.tag !== "HUMAN_INPUT_RECEIVED") return null;
  const { requestEventId, text } = event.event;
  if (requestEventId === null) return "DISCUSSION";
  const own = history.filter((member) => member.runId === run.id);
  const index = own.findIndex((member) => member.id === event.id);
  if (index < 0) return null;
  const prior = own.slice(0, index);
  const referenced = prior.find((member) => member.id === requestEventId && member.runId === run.id);
  if (referenced?.event.tag === "HUMAN_INPUT_REQUESTED") return "ANSWER";
  // Retained linked answers require their exact predecessor question.
  if (!referenced) {
    const seen = new Set([run.id]);
    let lineage = prior;
    for (;;) {
      const starts = lineage.filter((member) => member.event.tag === "STAGE_STARTED");
      const start = starts[0]?.event;
      if (
        starts.length !== 1 ||
        start?.tag !== "STAGE_STARTED" ||
        start.stage !== run.stage ||
        !start.continuedFromRunId ||
        seen.has(start.continuedFromRunId)
      )
        return null;
      seen.add(start.continuedFromRunId);
      lineage = history.filter((member) => member.runId === start.continuedFromRunId);
      const request = lineage.find((member) => member.id === requestEventId);
      if (
        request?.event.tag === "HUMAN_INPUT_REQUESTED" &&
        !history.some(
          (member) =>
            member.id !== event.id &&
            member.event.tag === "HUMAN_INPUT_RECEIVED" &&
            member.event.requestEventId === requestEventId,
        )
      )
        return "LINKED_ANSWER";
    }
  }
  if (run.stage !== "R3" || !text.trim() || text.includes("\0")) return null;
  if (currentReadinessFinding(run, prior)?.id === requestEventId) {
    const lastInput = prior.findLastIndex((member) => member.event.tag === "HUMAN_INPUT_RECEIVED");
    const turn = prior.slice(lastInput + 1);
    return turn.some((member) => member.event.tag === "AGENT_MESSAGE_FINAL" && member.event.text.trim()) &&
      !turn.some((member) => member.event.tag === "HUMAN_INPUT_REQUESTED")
      ? "REPAIR_REQUEST"
      : null;
  }
  const intent = own[index + 1];
  const finding = currentReadinessFinding(run, prior);
  if (
    !finding ||
    !referenced ||
    originalRepairFinding(run, prior, referenced)?.id !== finding.id ||
    prior.findLast((member) => member.event.tag === "ARTIFACT_PROPOSAL_CREATED")?.id !== referenced.id ||
    prior.some(
      (member) =>
        member.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" && member.event.proposalEventId === requestEventId,
    ) ||
    history.some(
      (member) =>
        member.id !== event.id &&
        member.event.tag === "HUMAN_INPUT_RECEIVED" &&
        member.event.requestEventId === requestEventId,
    ) ||
    intent?.runId !== run.id ||
    intent.sequence !== event.sequence + 1 ||
    intent.event.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" ||
    !("stageDecisionEventId" in intent.event) ||
    intent.event.stageDecisionEventId !== null ||
    intent.event.proposalEventId !== requestEventId ||
    history.some(
      (member) =>
        member.id !== intent.id &&
        member.event.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
        member.event.proposalEventId === requestEventId,
    )
  )
    return null;
  return "REPAIR_CONSENT";
};

// Prove the original productive request before applying any current-head restrictions.
export const originalRepairFinding = (run: Run, history: readonly RunEvent[], proposal: RunEvent) => {
  if (proposal.runId !== run.id || proposal.event.tag !== "ARTIFACT_PROPOSAL_CREATED" || !("content" in proposal.event))
    return null;
  const prior = history.filter((member) => member.runId === run.id && member.sequence < proposal.sequence);
  const trigger = prior.findLast((member) => member.event.tag === "HUMAN_INPUT_RECEIVED");
  const finding = currentReadinessFinding(run, prior);
  if (
    !finding ||
    trigger?.event.tag !== "HUMAN_INPUT_RECEIVED" ||
    trigger.event.requestEventId !== finding.id ||
    classifyStageInput(run, trigger, prior) !== "REPAIR_REQUEST" ||
    prior.some((member) => member.sequence > trigger.sequence && member.event.tag === "ARTIFACT_PROPOSAL_CREATED")
  )
    return null;
  const { target } = finding;
  return proposal.event.role === target.role &&
    proposal.event.authorityLayer === null &&
    proposal.event.targetPath === target.repositoryPath &&
    proposal.event.baseSha256 === target.sha256
    ? { ...finding, trigger }
    : null;
};
/** Only canonical productive-turn triggers can identify provider evidence. */
export const isProviderTurnTrigger = (run: Run, event: RunEvent, history: readonly RunEvent[]): boolean =>
  event.runId === run.id &&
  (run.role === "STAGE"
    ? event.event.tag === "STAGE_STARTED" ||
      (event.event.tag === "HUMAN_INPUT_RECEIVED" &&
        ["ANSWER", "LINKED_ANSWER", "DISCUSSION", "REPAIR_REQUEST"].includes(
          classifyStageInput(run, event, history) ?? "",
        ))
    : run.role === "REVIEWER"
      ? event.event.tag === "VALIDATION_PASSED" && event.event.stage === "V3"
      : (event.event.tag === "OBSERVATION_RECORDED" && event.event.title === "EXECUTION_CONTEXT_READY") ||
        event.event.tag === "GATE_PASSED" ||
        event.event.tag === "GATE_FAILED");

export const orderedEvents = (run: Pick<Run, "id">, events: readonly RunEvent[]): readonly RunEvent[] => {
  let prior = 0;
  const ids = new Set<RunEventId>();
  for (const event of events) {
    if (event.runId !== run.id) {
      throw new TypeError("RunEvent belongs to another Run");
    }
    if (event.sequence <= prior || ids.has(event.id)) {
      throw new TypeError("RunEvent history is not strictly ordered");
    }
    prior = event.sequence;
    ids.add(event.id);
  }
  return events;
};

// Shared deterministic Run selection used by stage admission and observation.
export const latestCurrentStageRun = (workItem: Pick<WorkItem, "id" | "stage">, runs: readonly Run[]): Run | null =>
  [...runs]
    .filter((run) => run.workItemId === workItem.id && run.role === "STAGE" && run.stage === workItem.stage)
    .sort(
      (left, right) =>
        right.attempt - left.attempt ||
        right.startedAt.localeCompare(left.startedAt) ||
        right.id.localeCompare(left.id),
    )
    .at(0) ?? null;

// Shared deterministic task-Run selection used by candidate membership and observation.
export const executionTaskRuns = (taskId: ExecutionTaskId, runs: readonly Run[]): readonly Run[] =>
  [...runs]
    .filter((run) => run.executionTaskId === taskId && run.stage === "EXECUTION" && run.role !== "STAGE")
    .sort((left, right) => left.attempt - right.attempt || left.id.localeCompare(right.id));

// Shared V0-V7 validation order, owned once for candidate proof and observation.
export const validationOrder: readonly ValidationStage[] = ["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7"];
