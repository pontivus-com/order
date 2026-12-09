import { z } from "zod";

// Canonical fact projections. They are derived schemas, not hand-written
// success summaries: the Node parent validates exact output with these same inferred schemas.
const SourceRefSchema = z.object({ path: z.string(), sha256: z.string() });
const TagSchema = z.object({ tag: z.string() });
const TaggedHashSchema = z.object({ tag: z.string(), sha256: z.string() });
const StaleResultSchema = z.object({ tag: z.string(), currentSha256: z.string().optional() });
const LifecycleSchema = z.object({ stage: z.string(), status: z.string(), outcome: z.string().nullable() });

export const PublicationOutputSchema = z.object({
  created: SourceRefSchema,
  mode: z.number(),
  duplicate: z.string().nullable(),
  stale: StaleResultSchema,
  currentSha256: z.string(),
  bytes: z.string(),
  removal: TagSchema,
  removalAbsent: z.boolean(),
});
export type PublicationOutput = z.infer<typeof PublicationOutputSchema>;

export const SourceShellOutputSchema = z.object({
  created: SourceRefSchema,
  archived: z.boolean(),
  restored: z.boolean(),
  currentSha256: z.string(),
});
export type SourceShellOutput = z.infer<typeof SourceShellOutputSchema>;

export const SettlementOutputSchema = z.object({
  afterFailure: z.object({
    exactDiagnostic: z.boolean(),
    rowsUnchanged: z.boolean(),
    publishedExact: z.boolean(),
    markerExact: z.boolean(),
    notLatched: z.boolean(),
    guardsReleased: z.boolean(),
  }),
  exactRecovery: z.boolean(),
  noDuplicate: z.boolean(),
  noReplay: z.boolean(),
  idempotent: z.boolean(),
  historyPreserved: z.boolean(),
  queueExact: z.boolean(),
  unrelatedUnchanged: z.boolean(),
  guardsReleased: z.boolean(),
});
export type SettlementOutput = z.infer<typeof SettlementOutputSchema>;

export const RootRecoveryOutputSchema = z.object({
  isolated: z.boolean(),
  attention: z.array(z.string()),
  stale: z.string().nullable(),
  foreign: z.string().nullable(),
  surplus: z.boolean(),
  mixed: z.string().nullable(),
  recovered: z.string().nullable(),
  repeated: z.string().nullable(),
  ordinaryRefusal: z.string().nullable(),
  competing: z.string().nullable(),
  claimsReleased: z.boolean(),
  cleared: z.boolean(),
  unchangedSnapshot: z.boolean(),
  unchangedOther: z.boolean(),
  unrelatedBytesRetained: z.boolean(),
});
export type RootRecoveryOutput = z.infer<typeof RootRecoveryOutputSchema>;

export const ReclassificationOutputSchema = z.object({
  codes: z.array(z.string()),
  projectId: z.string(),
  repositoryRoot: z.string(),
  startError: z.string().nullable(),
  runCount: z.number(),
});
export type ReclassificationOutput = z.infer<typeof ReclassificationOutputSchema>;

export const RemediationOutputSchema = z.object({
  childParent: z.string().nullable(),
  childSchema: z.string(),
  invalidChildRejected: z.boolean(),
  selfCodes: z.array(z.string()),
});
export type RemediationOutput = z.infer<typeof RemediationOutputSchema>;

export const MutationConsumersOutputSchema = z.object({
  refused: z.array(z.string().nullable()),
  independent: z.string(),
  committed: z.boolean(),
  title: z.string(),
  archived: z.boolean(),
  claimsReleased: z.boolean(),
});
export type MutationConsumersOutput = z.infer<typeof MutationConsumersOutputSchema>;

const GitStatusSchema = z.object({
  blockers: z.array(z.string()),
  paths: z.array(z.object({ repositoryPath: z.string(), state: z.string() })),
});
export const DocumentationGitOutputSchema = z.object({
  sourceStatus: GitStatusSchema,
  sourceCommit: z.object({ repositoryPaths: z.array(z.string()), gitCommit: z.string() }),
  archiveStatus: GitStatusSchema,
  archiveCommit: z.object({ repositoryPaths: z.array(z.string()) }),
  restoreStatus: GitStatusSchema,
  restoreCommit: z.object({ repositoryPaths: z.array(z.string()) }),
  finalStatus: GitStatusSchema,
});
export type DocumentationGitOutput = z.infer<typeof DocumentationGitOutputSchema>;

export const TitleArchiveOutputSchema = z.object({
  titleWrite: TaggedHashSchema,
  renamed: z.object({ title: z.string() }).merge(LifecycleSchema),
  beforeArchiveLifecycle: LifecycleSchema,
  archived: z.object({ archived: z.boolean() }).merge(LifecycleSchema),
  defaultQueue: z.array(z.string()),
  allQueue: z.array(z.string()),
  marker: z.boolean(),
  restored: z.object({ archived: z.boolean() }).merge(LifecycleSchema),
});
export type TitleArchiveOutput = z.infer<typeof TitleArchiveOutputSchema>;

export const SourceDiscoveryOutputSchema = z.object({
  registered: z.array(z.string()),
  created: SourceRefSchema,
  origin: z.string(),
  schemaId: z.string(),
  sourcePath: z.string(),
  sourceSha256: z.string(),
  beforeSourceSha256: z.string(),
  beforeContextHash: z.string(),
  changed: TaggedHashSchema,
  afterSourceSha256: z.string(),
  afterContextHash: z.string(),
  updatedStage: z.string(),
  updatedTitle: z.string(),
});
export type SourceDiscoveryOutput = z.infer<typeof SourceDiscoveryOutputSchema>;

export const MissingSourceOutputSchema = z.object({
  rejected: z.boolean(),
  stage: z.string(),
  status: z.string(),
  diagnostics: z.array(z.string()),
});
export type MissingSourceOutput = z.infer<typeof MissingSourceOutputSchema>;

export const CompletedSourceOutputSchema = z.object({
  write: TagSchema,
  codes: z.array(z.string()),
  stage: z.string(),
  status: z.string(),
  outcome: z.string().nullable(),
  sourceSha256: z.string(),
  originalSha256: z.string(),
});
export type CompletedSourceOutput = z.infer<typeof CompletedSourceOutputSchema>;

export const IdenticalByteOutputSchema = z.object({
  saved: TaggedHashSchema,
  beforeStage: z.string(),
  afterStage: z.string(),
  beforeSha: z.string(),
  afterSha: z.string(),
});
export type IdenticalByteOutput = z.infer<typeof IdenticalByteOutputSchema>;

export const StaleSaveOutputSchema = z.object({
  external: TaggedHashSchema,
  stale: StaleResultSchema,
  exact: z.string(),
  title: z.string(),
  stage: z.string(),
});
export type StaleSaveOutput = z.infer<typeof StaleSaveOutputSchema>;

export const WaitingRunOutputSchema = z.object({
  rejected: z.boolean(),
  beforeRecovery: z.object({
    workItem: z.object({ stage: z.string(), status: z.string() }),
    runStatus: z.string().nullable(),
    receivedCount: z.number(),
    conformanceFailures: z.number(),
  }),
  afterRecovery: z.object({ stage: z.string(), status: z.string() }),
});
export type WaitingRunOutput = z.infer<typeof WaitingRunOutputSchema>;

export const ResumedStageOutputSchema = z.object({
  status: z.string(),
  classification: z.string().nullable(),
  productiveFailures: z.array(z.object({ classification: z.string(), detail: z.string() })),
  providerFailures: z.number(),
  activeProvider: z.boolean(),
});
export type ResumedStageOutput = z.infer<typeof ResumedStageOutputSchema>;

export const ApprovalStalenessOutputSchema = z.object({
  before: z.object({ fresh: z.boolean(), changedOwners: z.array(z.string()) }),
  write: TagSchema,
  after: z.object({ fresh: z.boolean(), changedOwners: z.array(z.string()) }),
  stage: z.string(),
  status: z.string(),
  taskStates: z.array(z.string()),
});
export type ApprovalStalenessOutput = z.infer<typeof ApprovalStalenessOutputSchema>;

export const RegistrationOutputSchema = z.object({
  createdOrigin: z.string(),
  discoveredOrigin: z.string(),
  sameSemantics: z.boolean(),
  registered: z.array(z.string()),
});
export type RegistrationOutput = z.infer<typeof RegistrationOutputSchema>;

export const ResolutionOutputSchema = z.object({ codes: z.array(z.string()), count: z.number() });
export type ResolutionOutput = z.infer<typeof ResolutionOutputSchema>;

export const DeterministicOutputSchema = z.object({
  rejected: z.boolean(),
  runCount: z.number(),
  sourcePath: z.string(),
  codes: z.array(z.string()),
});
export type DeterministicOutput = z.infer<typeof DeterministicOutputSchema>;

export const DuplicateOutputSchema = z.object({ codes: z.array(z.string()), count: z.number() });
export type DuplicateOutput = z.infer<typeof DuplicateOutputSchema>;

