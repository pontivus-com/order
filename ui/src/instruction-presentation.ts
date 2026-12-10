import { type ProjectEffectiveMethodInput, previewProjectEffectiveMethod } from "../../src/core/agent-instructions.ts";
import {
  type EvidencePath,
  type EvidenceRef,
  type InstructionAssignment,
  type InstructionBinding,
  type InstructionBindingReference,
  InstructionBindingReferenceSchema,
  InstructionBindingSchema,
  type InstructionMethod,
  type InstructionModelReadiness,
  type OpenCodeModelRef,
  type ProviderPreparedRequest,
  ProviderPreparedRequestSchema,
  type ProviderSubmission,
  ProviderSubmissionSchema,
  type Run,
  type RunEvent,
  type RunRole,
} from "../../src/core/contracts.ts";

// D05.3a/D05.4a binding and turn evidence is linked only by Order-owned
// PROVIDER_DIAGNOSTICS_RECORDED events. The browser inspects exactly those
// references; it never guesses an evidence path or reads an unlinked file.
export const instructionBindingPath = "instructions/binding.json";
export const instructionBindingReferencePath = "instructions/binding-reference.json";

const providerTurnEvidencePath = /^provider\/([^/]+)\/(prepared|submitted|submission-unconfirmed)\.json$/;
const providerRequestEvidencePath = /^provider\/([^/]+)\/request\.txt$/;
const nativeObservationEvidencePath = /(^|\/)native[^/]*\.json$/;

export type RunInstructionEvidence = Readonly<{
  binding: EvidenceRef | null;
  bindingReference: EvidenceRef | null;
  prepared: readonly EvidenceRef[];
  submitted: readonly EvidenceRef[];
  unconfirmed: readonly EvidenceRef[];
  requests: readonly EvidenceRef[];
  native: readonly EvidenceRef[];
}>;

export const runInstructionEvidence = (events: readonly RunEvent[]): RunInstructionEvidence => {
  const byPath = new Map<EvidencePath, EvidenceRef>();
  for (const event of events) {
    if (event.event.tag !== "PROVIDER_DIAGNOSTICS_RECORDED") continue;
    for (const ref of event.event.evidence) {
      if (!byPath.has(ref.relativePath)) byPath.set(ref.relativePath, ref);
    }
  }
  const refs = [...byPath.values()];
  const turnRefs = (suffix: string): readonly EvidenceRef[] =>
    refs.filter((ref) => providerTurnEvidencePath.test(ref.relativePath) && ref.relativePath.endsWith(`/${suffix}`));
  return {
    binding: refs.find((ref) => ref.relativePath === instructionBindingPath) ?? null,
    bindingReference: refs.find((ref) => ref.relativePath === instructionBindingReferencePath) ?? null,
    prepared: turnRefs("prepared.json"),
    submitted: turnRefs("submitted.json"),
    unconfirmed: turnRefs("submission-unconfirmed.json"),
    requests: refs.filter((ref) => providerRequestEvidencePath.test(ref.relativePath)),
    native: refs.filter((ref) => nativeObservationEvidencePath.test(ref.relativePath)),
  };
};

export const instructionPromptId = (path: EvidencePath): string | null =>
  providerTurnEvidencePath.exec(path)?.[1] ?? providerRequestEvidencePath.exec(path)?.[1] ?? null;

export const instructionPromptIds = (evidence: RunInstructionEvidence): readonly string[] => [
  ...new Set(
    [...evidence.prepared, ...evidence.submitted, ...evidence.unconfirmed, ...evidence.requests]
      .map((ref) => instructionPromptId(ref.relativePath))
      .filter((id): id is string => id !== null),
  ),
];

const parseEvidenceJson = <T>(bytes: Uint8Array, schema: { parse(value: unknown): T }): T | null => {
  try {
    return schema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch {
    return null;
  }
};

export const parseInstructionBindingEvidence = (bytes: Uint8Array): InstructionBinding | null =>
  parseEvidenceJson(bytes, InstructionBindingSchema);

export const parseInstructionBindingReferenceEvidence = (bytes: Uint8Array): InstructionBindingReference | null =>
  parseEvidenceJson(bytes, InstructionBindingReferenceSchema);

export const parsePreparedRequestEvidence = (bytes: Uint8Array): ProviderPreparedRequest | null =>
  parseEvidenceJson(bytes, ProviderPreparedRequestSchema);

export const parseProviderSubmissionEvidence = (bytes: Uint8Array): ProviderSubmission | null =>
  parseEvidenceJson(bytes, ProviderSubmissionSchema);

export const validInstructionBindingReference = (
  reference: InstructionBindingReference,
  run: Pick<Run, "id" | "workItemId" | "executionTaskId">,
): boolean =>
  reference.runId === run.id &&
  reference.rootRunId !== run.id &&
  reference.workItemId === run.workItemId &&
  reference.executionTaskId === run.executionTaskId;

export const validInstructionBindingRoot = (
  binding: InstructionBinding,
  run: Pick<Run, "id" | "workItemId" | "executionTaskId" | "baselineCommit">,
): boolean =>
  binding.runId === run.id &&
  binding.workItemId === run.workItemId &&
  binding.executionTaskId === run.executionTaskId &&
  binding.baselineCommit === run.baselineCommit;

export type BoundInstructionMethodKey = Readonly<{
  kind: string | null;
  stage: string | null;
  role: RunRole | null;
  qa: boolean | null;
}>;

// A null component is genuinely unknown in an observed binding, so it is not
// asserted rather than being guessed from a newer default configuration.
export const boundInstructionMethods = (
  methods: readonly InstructionMethod[],
  key: BoundInstructionMethodKey,
): readonly InstructionMethod[] =>
  methods.filter(
    (method) =>
      (key.kind === null || method.kind === key.kind) &&
      (key.stage === null || method.stage === key.stage) &&
      (key.role === null || method.role === key.role) &&
      (key.qa === null || method.qa === key.qa),
  );

export const boundMethodKeyLabel = (method: InstructionMethod): string =>
  `${method.kind} · ${method.stage} · ${method.role} · ${method.qa ? "QA" : "Ordinary"}`;

export const boundSkillSelectionLabel = (skill: InstructionMethod["skills"][number]): string =>
  skill.selection === "REQUIRED"
    ? "Required"
    : `Conditional · ${skill.matches.map((match) => `${match.projectId}/${match.concernId}`).join(", ") || "no recorded matches"}`;

export const providerSubmissionLabel = (status: ProviderSubmission["status"] | null): string =>
  status === "CONFIRMED" ? "Confirmed" : status === "UNCONFIRMED" ? "Unconfirmed" : "Unrecorded";

// D06.1/D06.4 — bounded per-assignment model reference. These are structural
// views of the frozen configuration/evidence interface; no new query, endpoint
// or schema is introduced here. An absent entry means inherit the centralized
// `OrderConfig.model`; no default document is invented for shipped bytes.
export type AssignmentModelKey = Readonly<Pick<InstructionAssignment, "kind" | "stage" | "role" | "qa">>;
export type AssignmentModelEntry = Readonly<AssignmentModelKey & { readonly model: OpenCodeModelRef }>;
export type ModelSelectionView = Readonly<{
  readonly assignmentModels: readonly AssignmentModelEntry[];
}>;
export type EffectiveModelSelection = Readonly<{
  readonly model: OpenCodeModelRef | null;
  readonly origin: "INHERITED" | "ASSIGNMENT" | "LEGACY_PROVEN" | "LEGACY_DEFAULT" | null;
}>;

export const assignmentModelKeyOf = (key: AssignmentModelKey): string =>
  `${key.kind}/${key.stage}/${key.role}/${key.qa ? "QA" : "ORDINARY"}`;

const sameAssignmentModelKey = (left: AssignmentModelKey, right: AssignmentModelKey): boolean =>
  left.kind === right.kind && left.stage === right.stage && left.role === right.role && left.qa === right.qa;

const sameModelRef = (left: OpenCodeModelRef | null, right: OpenCodeModelRef | null): boolean =>
  left === null || right === null ? left === right : left.providerID === right.providerID && left.id === right.id;

export const modelRefKey = (model: OpenCodeModelRef): string => JSON.stringify([model.providerID, model.id]);

export const modelRefLabel = (model: OpenCodeModelRef | null): string =>
  model === null ? "Not configured" : `${model.providerID} / ${model.id}`;

export const modelOriginLabel = (origin: EffectiveModelSelection["origin"]): string =>
  origin === "ASSIGNMENT"
    ? "Explicit assignment"
    : origin === "INHERITED"
      ? "Inherited · centralized default"
      : origin === "LEGACY_PROVEN"
        ? "Legacy · proven prior model"
        : origin === "LEGACY_DEFAULT"
          ? "Legacy · new role default"
          : "Unresolved";

const assignmentModelEntryFor = (
  view: ModelSelectionView | null | undefined,
  key: AssignmentModelKey,
): AssignmentModelEntry | null =>
  (view?.assignmentModels ?? []).find((entry) => sameAssignmentModelKey(entry, key)) ?? null;

export const resolveAssignmentModel = (
  view: ModelSelectionView | null | undefined,
  defaultModel: OpenCodeModelRef | null,
  key: AssignmentModelKey,
): EffectiveModelSelection => {
  const entry = assignmentModelEntryFor(view, key);
  if (entry !== null) return { model: entry.model, origin: "ASSIGNMENT" };
  return { model: defaultModel, origin: defaultModel === null ? null : "INHERITED" };
};

export type AssignmentModelChange = Readonly<{
  key: string;
  label: string;
  before: EffectiveModelSelection;
  after: EffectiveModelSelection;
}>;

const assignmentModelKeyLabel = (key: AssignmentModelKey): string =>
  `${key.kind} · ${key.stage} · ${key.role} · ${key.qa ? "QA" : "ORDINARY"}`;

// Read-only projection: which assignment keys would resolve to a different
// effective reference under the pending draft. Admitted chains are never
// re-resolved; only future admissions of the listed keys use the new value.
export const assignmentModelChanges = (
  beforeView: ModelSelectionView | null | undefined,
  afterView: ModelSelectionView | null | undefined,
  defaultModel: OpenCodeModelRef | null,
  assignments: readonly AssignmentModelKey[],
): readonly AssignmentModelChange[] =>
  assignments
    .map((assignment) => {
      const before = resolveAssignmentModel(beforeView, defaultModel, assignment);
      const after = resolveAssignmentModel(afterView, defaultModel, assignment);
      return sameModelRef(before.model, after.model)
        ? null
        : {
            key: assignmentModelKeyOf(assignment),
            label: assignmentModelKeyLabel(assignment),
            before,
            after,
          };
    })
    .filter((change): change is AssignmentModelChange => change !== null);

// Retained facts are authoritative for the admitted chain. Only compare its
// exact assignment key to the proposed selection for a future admission.
export const affectedRetainedModelChains = (
  chains: InstructionModelReadiness["retainedChains"],
  assignment: AssignmentModelKey,
  pending?: EffectiveModelSelection,
): InstructionModelReadiness["retainedChains"] =>
  chains.filter(
    (chain) =>
      sameAssignmentModelKey(chain, assignment) &&
      (pending === undefined
        ? chain.wouldUseEditedValue
        : chain.selectedModel !== null &&
          pending.model !== null &&
          (!sameModelRef(chain.selectedModel, pending.model) || chain.origin !== pending.origin)),
  );

// Read only the canonical versioned evidence. Historical unbound records
// carry no selection claim; alternative keys do not establish evidence.
export const readBindingModelSelections = (bytes: Uint8Array): readonly EffectiveModelSelection[] =>
  parseInstructionBindingEvidence(bytes)?.methods.map((method) => ({
    model: method.model ?? null,
    origin: method.modelOrigin ?? null,
  })) ?? [];

export const readTurnModelSelection = (bytes: Uint8Array): EffectiveModelSelection | null => {
  const prepared = parsePreparedRequestEvidence(bytes);
  if (prepared === null) return null;
  if (prepared.version === 2) {
    return {
      model: prepared.admittedModel,
      origin: prepared.modelOrigin ?? null,
    };
  }
  return prepared.model === undefined || prepared.modelOrigin === undefined
    ? null
    : { model: prepared.model, origin: prepared.modelOrigin };
};

/**
 * Settings effective-method preview. This delegates to the one S-01 pure
 * Project-effective selector: no second config matcher, no DTO, no Run effect
 * and no persistence. A Project id is admissible only with its exact canonical
 * root; the selector itself refuses a reused id from a different root.
 */
export const projectEffectiveMethodPreview = (input: ProjectEffectiveMethodInput) =>
  previewProjectEffectiveMethod(input);

/**
 * Retained Run inspection reports only what the canonical bound evidence
 * actually recorded. An absent binding/turn record yields null — it is never
 * back-filled from the pending draft or from a newer global default.
 */
export const retainedRunInspection = (
  bindingBytes: Uint8Array | null,
  turnBytes: Uint8Array | null,
): Readonly<{
  binding: ReturnType<typeof parseInstructionBindingEvidence>;
  turn: EffectiveModelSelection | null;
}> => ({
  binding: bindingBytes === null ? null : parseInstructionBindingEvidence(bindingBytes),
  turn: turnBytes === null ? null : readTurnModelSelection(turnBytes),
});
