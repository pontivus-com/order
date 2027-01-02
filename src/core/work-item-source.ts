import type { SourceContent } from "./lifecycle-content.ts";
import {
  type ConcernId,
  type ProjectId,
  type ProjectManifest,
  type Sha256,
  type StageCompletion,
  type WorkItem,
  type WorkItemKind,
  type WorkItemSchemaCatalogEntry,
  WorkItemSchemaCatalogEntrySchema,
  type WorkItemSchemaId,
  WorkItemSchemaIdSchema,
  type WorkStage,
} from "./contracts.ts";

export const workItemSchemaCatalog: readonly WorkItemSchemaCatalogEntry[] = Object.freeze([
  WorkItemSchemaCatalogEntrySchema.parse({ schemaId: "change-v3", kind: "CHANGE", authoringDefault: true }),
  WorkItemSchemaCatalogEntrySchema.parse({ schemaId: "defect-v3", kind: "DEFECT", authoringDefault: true }),
  WorkItemSchemaCatalogEntrySchema.parse({
    schemaId: "investigation-v2",
    kind: "INVESTIGATION",
    authoringDefault: true,
  }),
  WorkItemSchemaCatalogEntrySchema.parse({ schemaId: "audit-v2", kind: "AUDIT", authoringDefault: true }),
]);

const catalogBySchema = new Map<WorkItemSchemaId, WorkItemSchemaCatalogEntry>(
  workItemSchemaCatalog.map((entry) => [entry.schemaId, entry]),
);

const allowedR1: Readonly<Record<WorkItemSchemaId, readonly StageCompletion["outcome"][]>> = {
  "change-v3": ["CONFIRMED", "DISPROVEN", "DUPLICATE", "ALREADY_SATISFIED"],
  "defect-v3": ["CONFIRMED", "DISPROVEN", "DUPLICATE", "ALREADY_SATISFIED"],
  "investigation-v2": ["INVESTIGATION_COMPLETE", "DUPLICATE", "ALREADY_SATISFIED"],
  "audit-v2": ["AUDIT_COMPLETE", "DUPLICATE", "ALREADY_SATISFIED"],
};

export const isDeliverySchema = (id: WorkItemSchemaId) => {
  const kind = workItemKindForSchema(id);
  return kind === "CHANGE" || kind === "DEFECT";
};
export const stageRequiresScopeEvidence = (id: WorkItemSchemaId, stage: WorkStage) =>
  isDeliverySchema(id) && (stage === "R2" || stage === "DESIGN" || stage === "PLAN" || stage === "R3");
export const requestedOutcome = (source: SourceContent) => ("outcome" in source.body ? source.body.outcome : null);
export const workItemKindForSchema = (schemaId: WorkItemSchemaId): WorkItemKind => {
  const canonical = WorkItemSchemaIdSchema.parse(schemaId);
  const entry = catalogBySchema.get(canonical);
  if (!entry) throw new TypeError(`unsupported WorkItem schema: ${canonical}`);
  return entry.kind;
};

export const defaultSchemaForKind = (kind: WorkItemKind): WorkItemSchemaId => {
  const entry = workItemSchemaCatalog.find((candidate) => candidate.kind === kind && candidate.authoringDefault);
  if (!entry) throw new TypeError(`unsupported WorkItem kind: ${kind}`);
  return entry.schemaId;
};

export const allowedR1CompletionsForSchema = (schemaId: WorkItemSchemaId): readonly StageCompletion["outcome"][] =>
  allowedR1[WorkItemSchemaIdSchema.parse(schemaId)];

/** New R1 workflow admissions obey human-led delivery; the pinned allowedR1
 * collection remains unchanged for exact historical replay and readback. */
export const prospectiveR1CompletionsForSchema = (
  schemaId: WorkItemSchemaId,
): readonly StageCompletion["outcome"][] => {
  const kind = workItemKindForSchema(schemaId);
  return kind === "CHANGE" || kind === "DEFECT" ? ["CONFIRMED"] : allowedR1CompletionsForSchema(schemaId);
};

export const r1CompletionIsAllowedForSchema = (
  schemaId: WorkItemSchemaId,
  outcome: StageCompletion["outcome"],
): boolean => allowedR1CompletionsForSchema(schemaId).includes(outcome);

export const unresolvedConcernIdsForProject = (
  concernIds: readonly ConcernId[],
  project: ProjectManifest,
): readonly ConcernId[] => concernIds.filter((concernId) => project.concerns[concernId] === undefined);

export const linkedRemediationIsAllowed = (
  parent: Pick<WorkItem, "projectId" | "schemaId" | "stage" | "outcome">,
  childProjectId: ProjectId,
  childSchemaId: WorkItemSchemaId,
): boolean => {
  const parentKind = workItemKindForSchema(parent.schemaId);
  const childKind = workItemKindForSchema(childSchemaId);
  return (
    parent.projectId === childProjectId &&
    parent.stage === "COMPLETE" &&
    (parentKind === "INVESTIGATION" || parentKind === "AUDIT") &&
    allowedR1CompletionsForSchema(parent.schemaId).some((outcome) => outcome === parent.outcome) &&
    (childKind === "CHANGE" || childKind === "DEFECT")
  );
};

export type WorkItemSourceDisposition = "UPDATED" | "UNCHANGED";

export type ExistingWorkItemSourceClassification =
  | Readonly<{
      tag: "ACCEPT";
      disposition: WorkItemSourceDisposition;
    }>
  | Readonly<{
      tag: "REJECT";
      code: "INVALID_SOURCE" | "SOURCE_RECLASSIFICATION_BLOCKED" | "COMPLETED_SOURCE_CHANGED";
      detail: string;
    }>;

export const classifyExistingWorkItemSource = (
  existing: Pick<WorkItem, "id" | "projectId" | "schemaId" | "derivedFromWorkItemId" | "stage" | "sourceRevisionId">,
  selected: import("./contracts.ts").LifecycleArtifactRef,
  source: SourceContent,
  digest: Sha256,
  hasStageRun: boolean,
): ExistingWorkItemSourceClassification => {
  if (selected.role !== "SOURCE" || selected.workItemId !== existing.id || selected.id !== existing.sourceRevisionId) {
    return {
      tag: "REJECT",
      code: "INVALID_SOURCE",
      detail: "WorkItem source id no longer matches its persisted projection",
    };
  }
  if ((source.derivedFromWorkItemId ?? null) !== existing.derivedFromWorkItemId) {
    return {
      tag: "REJECT",
      code: "SOURCE_RECLASSIFICATION_BLOCKED",
      detail: "derivedFromWorkItemId is immutable after creation",
    };
  }

  const reclassified = source.schemaId !== existing.schemaId || source.projectId !== existing.projectId;
  if (reclassified && (existing.stage !== "IDEA" || hasStageRun)) {
    return {
      tag: "REJECT",
      code: "SOURCE_RECLASSIFICATION_BLOCKED",
      detail: "schemaId/projectId may change only for an unprogressed IDEA",
    };
  }

  const bytesChanged = digest !== selected.sha256;
  if (existing.stage === "COMPLETE" && bytesChanged) {
    return {
      tag: "REJECT",
      code: "COMPLETED_SOURCE_CHANGED",
      detail: "completed WorkItem source bytes changed; history remains closed",
    };
  }

  return {
    tag: "ACCEPT",
    disposition: bytesChanged ? "UPDATED" : "UNCHANGED",
  };
};
