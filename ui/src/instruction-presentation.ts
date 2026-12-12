import { type ProjectEffectiveMethodInput, previewProjectEffectiveMethod } from "../../src/core/agent-instructions.ts";
import {
  type AbsoluteDirectoryPath,
  type EvidencePath,
  type EvidenceRef,
  type HistoricalRunProvenanceV1,
  type InstructionAssignment,
  InstructionBindingReferenceV3Schema,
  type InstructionModelReadiness,
  type OpenCodeModelRef,
  type ProjectId,
  type ProviderPreparedRequest,
  ProviderPreparedRequestSchema,
  type ProviderSubmission,
  ProviderSubmissionSchema,
  type RunEvent,
  type RunId,
  type RunInstructionProvenance,
} from "../../src/core/contracts.ts";

// D05.3a/D05.4a turn evidence is linked only by Order-owned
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

// Current produced provider turn evidence (v2 only). Historical binding,
// reference and provider bytes are never decoded here; they are inspected
// through the one anchored current HistoricalRunProvenanceV1 projection.
export const parseCurrentBindingReference = (bytes: Uint8Array) =>
  parseEvidenceJson(bytes, InstructionBindingReferenceV3Schema);

export const parsePreparedRequestEvidence = (bytes: Uint8Array): ProviderPreparedRequest | null =>
  parseEvidenceJson(bytes, ProviderPreparedRequestSchema);

export const parseProviderSubmissionEvidence = (bytes: Uint8Array): ProviderSubmission | null =>
  parseEvidenceJson(bytes, ProviderSubmissionSchema);

export const providerSubmissionLabel = (status: ProviderSubmission["status"] | null): string =>
  status === "CONFIRMED" ? "Confirmed" : status === "UNCONFIRMED" ? "Unconfirmed" : "Unrecorded";

// D06.1/D06.4 — bounded per-assignment model reference. These are structural
// views of the frozen current v3 configuration/readiness interface; no new
// query, endpoint or schema is introduced here.
export type AssignmentModelKey = Readonly<Pick<InstructionAssignment, "kind" | "stage" | "role" | "qa">>;
export type AssignmentModelEntry = Readonly<AssignmentModelKey & { readonly model: OpenCodeModelRef }>;
export type ModelSelectionView = Readonly<{
  readonly assignmentModels: readonly AssignmentModelEntry[];
}>;
export type EffectiveModelSelection = Readonly<{
  readonly model: OpenCodeModelRef | null;
  readonly origin: "INHERITED" | "ASSIGNMENT" | "PROJECT_ASSIGNMENT" | "PROJECT_DEFAULT" | "NONE" | null;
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

export const modelOriginLabel = (origin: EffectiveModelSelection["origin"]): string => {
  switch (origin) {
    case "ASSIGNMENT":
      return "Explicit assignment";
    case "INHERITED":
      return "Inherited · centralized default";
    case "PROJECT_ASSIGNMENT":
      return "Project assignment";
    case "PROJECT_DEFAULT":
      return "Project default";
    case "NONE":
      return "No selection recorded";
    default:
      return "Unresolved";
  }
};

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

// The one retained turn-model reader: current produced v2 prepared evidence
// only. There is no predecessor provider version case and no UI origin
// compatibility value.
export const readTurnModelSelection = (bytes: Uint8Array): EffectiveModelSelection | null => {
  const prepared = parsePreparedRequestEvidence(bytes);
  if (prepared === null) return null;
  return { model: prepared.admittedModel, origin: prepared.modelOrigin ?? null };
};

/**
 * S-05/LEG-I04: the single authenticated model-selection carrier is either the
 * strict current-v3 RunInstructionProvenance or the anchored current
 * HistoricalRunProvenanceV1 projection. Neither is a runtime grammar for old
 * binding/reference/provider bytes.
 */
export type RunModelSelection = RunInstructionProvenance | HistoricalRunProvenanceV1;

export const isHistoricalRunProvenance = (selection: RunModelSelection): selection is HistoricalRunProvenanceV1 =>
  "kind" in selection && selection.kind === "HISTORICAL_NONPRODUCTIVE";

export type RetainedRunPresentation = Readonly<{
  current: boolean;
  model: OpenCodeModelRef | null;
  originLabel: string;
  statusLabel: string;
  projectId: ProjectId;
  repositoryRoot: AbsoluteDirectoryPath;
  runId: RunId;
  configurationSha256: string | null;
  promptId: string | null;
  skillIds: readonly string[];
  rootRunId: RunId | null;
}>;

/** Present the one admitted provenance object; never infer a current default. */
export const retainedRunPresentation = (selection: RunModelSelection): RetainedRunPresentation => {
  if (!isHistoricalRunProvenance(selection)) {
    return {
      current: true,
      model: selection.model,
      originLabel: modelOriginLabel(selection.origin),
      statusLabel: "Current v3 Project-effective provenance",
      projectId: selection.projectId,
      repositoryRoot: selection.repositoryRoot,
      runId: selection.runId,
      configurationSha256: selection.configurationSha256,
      promptId: selection.promptId,
      skillIds: selection.skillIds,
      // Current provenance identifies the selected Run, which may reference another root.
      rootRunId: null,
    };
  }
  const proof = selection.modelProof;
  return {
    current: false,
    model: proof.status === "PROVED" ? proof.model : null,
    originLabel:
      proof.status === "PROVED"
        ? `Historical · ${proof.source.toLowerCase().replaceAll("_", " ")}`
        : `Historical · ${proof.reason.toLowerCase().replaceAll("_", " ")}`,
    statusLabel: `Historical ${selection.stage.toLowerCase()} · ${selection.role.toLowerCase()} · attempt ${selection.attempt} · ${proof.status.toLowerCase()}`,
    projectId: selection.projectId,
    repositoryRoot: selection.repositoryRoot,
    runId: selection.runId,
    configurationSha256: null,
    promptId: null,
    skillIds: [],
    rootRunId: selection.rootRunId,
  };
};

/**
 * Settings effective-method preview. This delegates to the one S-01 pure
 * Project-effective selector: no second config matcher, no DTO, no Run effect
 * and no persistence. A Project id is admissible only with its exact canonical
 * root; the selector itself refuses a reused id from a different root.
 */
export const projectEffectiveMethodPreview = (input: ProjectEffectiveMethodInput) =>
  previewProjectEffectiveMethod(input);
