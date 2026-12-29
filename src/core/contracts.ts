import { z } from "zod";

// The single core boundary to the pinned Zod runtime; provider projection
// reuses the canonical schemas without a second external dependency edge.
export { z };

const uuidV4 = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const projectIdPattern = /^[a-z0-9][a-z0-9._-]*$/;
const gitCommitPattern = /^[0-9a-f]{40}$/;
const sha256Pattern = /^sha256:[0-9a-f]{64}$/;
const isoDateTimePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const envNamePattern = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const defaultRuleIds = [
  "GW-P1-DOD",
  "GW-P1-FCIS",
  "GW-P1-SOC",
  "GW-P1-DRY",
  "GW-P1-STRICT-TYPING",
  "GW-P1-CANONICAL-OWNERSHIP",
  "GW-P1-EXPLICIT-FLOW",
  "GW-P1-MINIMUM-CHANGE",
  "GW-P1-AUTHORITY-BEFORE-INFERENCE",
  "GW-P1-DOC-CANONICALITY",
] as const;

const hasForbiddenPathSegment = (value: string): boolean =>
  value.split("/").some((segment) => segment === ".." || segment === "." || segment === "");

const isRepositoryPath = (value: string): boolean => {
  if (value === ".") return true;
  if (
    value.length === 0 ||
    value.startsWith("/") ||
    value.startsWith("./") ||
    value.endsWith("/") ||
    value.includes("\\") ||
    value.includes("\0") ||
    hasForbiddenPathSegment(value)
  ) {
    return false;
  }
  return !/[?*{}[\]!]/.test(value);
};

const isRepositoryPattern = (value: string): boolean => {
  if (value === ".") return true;
  if (
    value.length === 0 ||
    value.startsWith("/") ||
    value.startsWith("./") ||
    value.endsWith("/") ||
    value.includes("\\") ||
    value.includes("\0") ||
    hasForbiddenPathSegment(value)
  ) {
    return false;
  }
  return true;
};

const isEvidencePath = (value: string): boolean =>
  value !== "." &&
  value.length > 0 &&
  !value.startsWith("/") &&
  !value.startsWith("./") &&
  !value.endsWith("/") &&
  !value.includes("\\") &&
  !value.includes("\0") &&
  !hasForbiddenPathSegment(value);

const isoDateTimeIsCanonical = (value: string): boolean => {
  if (!isoDateTimePattern.test(value) || value.length !== 24) return false;
  const epoch = Date.parse(value);
  return Number.isFinite(epoch) && new Date(epoch).toISOString() === value;
};

const unique = (values: readonly string[]): boolean => new Set(values).size === values.length;

export const ProjectIdSchema = z.string().regex(projectIdPattern);
export const ConcernIdSchema = z.string().regex(projectIdPattern);
export const GateIdSchema = z.string().regex(projectIdPattern);
// §40: operations and effect keys share the GateId grammar; they are distinct
// registries and never substitute for each other or for a gate.
export const OperationIdSchema = z.string().regex(projectIdPattern);
export const EffectKeySchema = z.string().regex(projectIdPattern);
export const AuthorityRefSchema = z.string();
export const RepositoryPathSchema = z.string().refine(isRepositoryPath, "invalid RepositoryPath");
export const repositoryPathNamesAgentInstruction = (value: string): boolean => value.split("/").at(-1) === "AGENTS.md";
const ChangeSurfacePathSchema = RepositoryPathSchema.refine(
  (value) => !repositoryPathNamesAgentInstruction(value),
  "changeSurface must not name AGENTS.md",
);
export const RepositoryPatternSchema = z.string().refine(isRepositoryPattern, "invalid RepositoryPattern");
export const GitCommitSchema = z.string().regex(gitCommitPattern);
export const Sha256Schema = z.string().regex(sha256Pattern);
export const IsoDateTimeSchema = z.string().refine(isoDateTimeIsCanonical, "invalid canonical IsoDateTime");
/** Immutable facts reported by the committed-tree reader. Owned once in core;
 *  shell and daemon consumers import this type instead of redefining it. */
export type CommittedTreeEntry = Readonly<{
  mode: "100644" | "100755" | "120000" | "160000";
  type: "blob" | "commit";
  objectId: string;
  repositoryPath: RepositoryPath;
}>;

export const EvidencePathSchema = z.string().refine(isEvidencePath, "invalid EvidencePath");
const NonEmptyNoNulStringSchema = z
  .string()
  .min(1)
  .refine((value) => !value.includes("\\0"), "value must not contain NUL");
export const AbsoluteDirectoryPathSchema = NonEmptyNoNulStringSchema.refine(
  (value) => value.startsWith("/"),
  "directory root must be absolute",
);
export type AbsoluteDirectoryPath = z.infer<typeof AbsoluteDirectoryPathSchema>;
export const OpenCodeModelRefSchema = z.strictObject({
  providerID: NonEmptyNoNulStringSchema,
  id: NonEmptyNoNulStringSchema,
});

export const OpenCodeAccountIdSchema = z
  .string()
  .min(1)
  .refine((value) => !value.includes("\0"), "account id must not contain NUL");
export const OpenCodeAccountLabelSchema = z
  .string()
  .min(1)
  .max(320)
  .refine((value) => value === value.trim(), "account label must not have outer whitespace")
  .refine((value) => !value.includes("\0"), "account label must not contain NUL")
  .refine((value) => !value.includes("\n") && !value.includes("\r"), "account label must be one line");
export const OpenCodeAccountStatusSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("READY") }),
  z.strictObject({
    status: z.literal("NEEDS_AUTH"),
    message: z.string().min(1),
    url: z.string().url().nullable(),
  }),
]);
export const OpenCodeAccountSchema = z.strictObject({
  id: OpenCodeAccountIdSchema,
  label: OpenCodeAccountLabelSchema,
  active: z.boolean(),
  status: OpenCodeAccountStatusSchema,
});
export const OpenCodeAccountMutationBlockerSchema = z.enum([
  "ACTIVE_RUN",
  "LOGIN_ATTEMPT_ACTIVE",
  "ACCOUNT_MUTATION_ACTIVE",
]);
export const OpenCodeAccountStateSchema = z.strictObject({
  accounts: z.array(OpenCodeAccountSchema).readonly(),
  activeAccountId: OpenCodeAccountIdSchema.nullable(),
  mutationBlockers: z.array(OpenCodeAccountMutationBlockerSchema).readonly(),
});
export const ActivateOpenCodeAccountSchema = z.strictObject({
  expectedActiveAccountId: OpenCodeAccountIdSchema.nullable(),
});
export const RenameOpenCodeAccountSchema = z.strictObject({
  label: OpenCodeAccountLabelSchema,
});
export const RemoveOpenCodeAccountSchema = z.strictObject({
  expectedActiveAccountId: OpenCodeAccountIdSchema.nullable(),
});
export const StartOpenCodeAccountLoginSchema = z.strictObject({
  label: OpenCodeAccountLabelSchema,
});
export const OpenCodeAccountLoginAttemptIdSchema = z.string().uuid();
export const OpenCodeAccountLoginAttemptSchema = z.strictObject({
  id: OpenCodeAccountLoginAttemptIdSchema,
  authorizationUrl: z.string().url(),
  instructions: z.string().min(1),
  expiresAt: IsoDateTimeSchema,
  status: z.enum(["PENDING", "COMPLETED", "FAILED", "EXPIRED", "CANCELLED"]),
  message: z.string().min(1).nullable(),
});
/** One exact Project's external reference grant; the root is an identity fence, not a second registry. */
export const ProjectReferenceSchema = z.strictObject({
  projectId: ProjectIdSchema,
  repositoryRoot: AbsoluteDirectoryPathSchema,
  referenceRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique, "referenceRoots must be unique").readonly(),
});
export type ProjectReference = Readonly<z.infer<typeof ProjectReferenceSchema>>;

/**
 * P6 §35.12 current productive OrderConfig. Strict v5 has repositoryRoots plus
 * exact ProjectId/canonical-Git-root-fenced projectReferences and deliberately
 * has NO installation-global model and NO global referenceRoots.
 */
export const OrderConfigV5Schema = z
  .strictObject({
    version: z.literal(5),
    repositoryRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique, "repositoryRoots must be unique").readonly(),
    projectReferences: z.array(ProjectReferenceSchema).readonly(),
  })
  .superRefine((value, ctx) => {
    const ids = value.projectReferences.map((reference) => reference.projectId);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", message: "projectReferences must be unique by projectId" });
    }
  });
export type OrderConfigV5 = Readonly<z.infer<typeof OrderConfigV5Schema>>;

export const OrderConfigV5StateSchema = z.strictObject({
  config: OrderConfigV5Schema,
  sha256: Sha256Schema,
});
export type OrderConfigV5State = Readonly<z.infer<typeof OrderConfigV5StateSchema>>;

export const RepositoryGitIdentitySchema = z.strictObject({
  authorNameValues: z.array(z.string()).readonly(),
  authorEmailValues: z.array(z.string()).readonly(),
});
export type RepositoryGitIdentity = Readonly<z.infer<typeof RepositoryGitIdentitySchema>>;
export const GitIdentityValueSchema = z
  .string()
  .min(1)
  .refine(
    (value) => value === value.trim() && !/[\u0000-\u001f\u007f-\u009f]/.test(value),
    "Git identity requires a nonempty trimmed value without control characters",
  );
export const gitIdentityValueStatus = (values: readonly string[]): "MISSING" | "VALID" | "INVALID" | "AMBIGUOUS" =>
  values.length > 1
    ? "AMBIGUOUS"
    : values.length === 0
      ? "MISSING"
      : /[\u0000-\u001f\u007f-\u009f]/.test(values[0]!)
        ? "INVALID"
        : values[0]?.trim().length === 0
          ? "MISSING"
          : !GitIdentityValueSchema.safeParse(values[0]?.trim()).success
            ? "INVALID"
            : "VALID";
export const admittedGitIdentityValue = (values: readonly string[]): string | null =>
  gitIdentityValueStatus(values) === "VALID" ? values[0]?.trim() : null;

export const ConnectedRepositoryStateSchema = z.strictObject({
  repositoryRoot: AbsoluteDirectoryPathSchema,
  status: z.enum(["READY", "ATTENTION"]),
  projectId: ProjectIdSchema.nullable(),
  workItemsRoot: RepositoryPathSchema.nullable(),
  manifestSha256: Sha256Schema.nullable(),
  gitIdentity: RepositoryGitIdentitySchema.nullable(),
  bootstrapManifestSha256: Sha256Schema.nullable(),
  attention: z
    .array(
      z.enum([
        "REPOSITORY_UNAVAILABLE",
        "REPOSITORY_IDENTITY_INVALID",
        "PROJECT_MANIFEST_MISSING",
        "PROJECT_MANIFEST_INVALID",
        "WORKITEM_ROOT_INVALID",
      ]),
    )
    .readonly(),
});

export const InstallationReadinessBlockerSchema = z.enum([
  "REPOSITORY_REQUIRED",
  "REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION",
  "ORDER_AUTHORITY_REQUIRED",
  "MODEL_INVALID",
  "OPENCODE_ACCOUNT_REQUIRED",
  "OPENCODE_ACCOUNT_OBSERVATION_FAILED",
  "OPENCODE_MODEL_OBSERVATION_FAILED",
]);

/**
 * P6 §35.3: the per-Project readiness vocabulary. These are deliberately
 * separate from the installation-level blockers: a degraded Project never
 * poisons an unrelated READY Project, and no Project-specific failure is
 * promoted to an installation-global prohibition.
 */
export const ProjectProductiveReadinessBlockerSchema = z.enum([
  "PROJECT_CONFIGURATION_REQUIRED",
  "PROJECT_MODEL_REQUIRED",
  "PROJECT_MODEL_UNAVAILABLE",
  "PROJECT_REFERENCE_ROOT_CONFIGURATION_REQUIRES_ATTENTION",
  "REPOSITORY_CONFIGURATION_REQUIRES_ATTENTION",
  "REPOSITORY_GIT_IDENTITY_REQUIRED",
]);

/** P6 §35.3: one independently classified row per registered READY Project. */
export const ProjectProductiveReadinessSchema = z.strictObject({
  projectId: ProjectIdSchema,
  repositoryRoot: AbsoluteDirectoryPathSchema,
  ready: z.boolean(),
  blockers: z.array(ProjectProductiveReadinessBlockerSchema).readonly(),
});

export const InstallationReadinessSchema = z
  .strictObject({
    ready: z.boolean(),
    blockers: z.array(InstallationReadinessBlockerSchema).readonly(),
    projects: z.array(ProjectProductiveReadinessSchema).readonly(),
  })
  .superRefine((value, ctx) => {
    if (value.ready !== (value.blockers.length === 0)) {
      ctx.addIssue({ code: "custom", message: "ready must equal blockers.length === 0" });
    }
  });

export const ConnectRepositorySchema = z
  .strictObject({
    expectedConfigSha256: Sha256Schema,
    repositoryRoot: AbsoluteDirectoryPathSchema,
    expectedManifestSha256: Sha256Schema.nullable(),
    createManifestSha256: Sha256Schema.nullable(),
    expectedGitIdentity: RepositoryGitIdentitySchema,
    authorName: GitIdentityValueSchema,
    authorEmail: GitIdentityValueSchema,
  })
  .refine(
    (value) => (value.expectedManifestSha256 === null) !== (value.createManifestSha256 === null),
    "connect requires exactly one existing or explicitly consented bootstrap manifest hash",
  );

export const UpdateRepositoryGitIdentitySchema = z.strictObject({
  repositoryRoot: AbsoluteDirectoryPathSchema,
  expectedConfigSha256: Sha256Schema,
  expectedGitIdentity: RepositoryGitIdentitySchema,
  authorName: GitIdentityValueSchema,
  authorEmail: GitIdentityValueSchema,
});
export type UpdateRepositoryGitIdentity = Readonly<z.infer<typeof UpdateRepositoryGitIdentitySchema>>;

export const DisconnectRepositorySchema = z.strictObject({
  expectedConfigSha256: Sha256Schema,
  repositoryRoot: AbsoluteDirectoryPathSchema,
});

export const UpdateConfiguredModelSchema = z.strictObject({
  expectedConfigSha256: Sha256Schema,
  model: OpenCodeModelRefSchema,
});

export const UpdateReferenceRootsSchema = z.strictObject({
  expectedConfigSha256: Sha256Schema,
  referenceRoots: z.array(AbsoluteDirectoryPathSchema).refine(unique, "referenceRoots must be unique").readonly(),
});

export const MigrateWorkItemDocumentRootSchema = z.strictObject({
  repositoryRoot: AbsoluteDirectoryPathSchema,
  expectedManifestSha256: Sha256Schema,
  targetWorkItemsRoot: RepositoryPathSchema,
});
// Current proposals carry the complete desired document text. Its exact UTF-8
// bytes are the postimage against the pinned base/absence: no terminal-LF rule
// and no trim, BOM or line-ending normalization. TextEncoder maps lone
// surrogates to U+FFFD, so a strict encode/decode round trip rejects any string
// that would not reproduce itself exactly.
const proposalContentEncoder = new TextEncoder();
// ignoreBOM keeps a literal leading U+FEFF in the decoded string so the
// round trip is exact; the default decoder would strip it and reject content
// whose bytes must be preserved byte-for-byte.
const proposalContentDecoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
export const proposalContentIsExactUtf8 = (value: string): boolean => {
  try {
    return proposalContentDecoder.decode(proposalContentEncoder.encode(value)) === value;
  } catch {
    return false;
  }
};
export const ProposalContentSchema = z
  .string()
  .refine(proposalContentIsExactUtf8, "content must be exact, lossless UTF-8");

export const WorkItemIdSchema = z.string().regex(new RegExp(`^work_${uuidV4}$`));
export const ArtifactRefIdSchema = z.string().regex(new RegExp(`^artifact_${uuidV4}$`));
export const ApprovalIdSchema = z.string().regex(new RegExp(`^approval_${uuidV4}$`));
export const ExecutionTaskIdSchema = z.string().regex(new RegExp(`^task_${uuidV4}$`));
export const RunIdSchema = z.string().regex(new RegExp(`^run_${uuidV4}$`));
export const RunEventIdSchema = z.string().regex(new RegExp(`^event_${uuidV4}$`));
export const CandidateReviewEventIdSchema = z.string().regex(new RegExp(`^review_${uuidV4}$`));

// §40 canonical additive scalar/nested values. These are immutable value
// shapes, not a second semantic owner, registry or DTO layer.
export const OperationClassificationSchema = z.enum(["READ_ONLY", "MUTATING"]);
export const CriterionProofTargetSchema = z.strictObject({
  kind: z.enum(["GATE", "OPERATION"]),
  id: z.string(),
});
export const CriterionProofBindingSchema = z.strictObject({
  acceptanceRef: AuthorityRefSchema,
  targets: z.array(CriterionProofTargetSchema).readonly(),
});
// §40.4: a REVIEW_PASSED citation list, when present, is a nonempty set of
// exact proof-event ids. Absence stays valid for historical events; extended
// tasks are required to supply it by the provider-turn projection.
export const CriterionProofCitationsSchema = z
  .array(RunEventIdSchema)
  .min(1, "criterion proof citations must be nonempty")
  .refine(unique, "duplicate criterion proof citation")
  .readonly();

export type ProjectId = z.infer<typeof ProjectIdSchema>;
export type ConcernId = z.infer<typeof ConcernIdSchema>;
export type GateId = z.infer<typeof GateIdSchema>;
export type OperationId = z.infer<typeof OperationIdSchema>;
export type EffectKey = z.infer<typeof EffectKeySchema>;
export type OperationClassification = z.infer<typeof OperationClassificationSchema>;
export type CriterionProofTarget = Readonly<z.infer<typeof CriterionProofTargetSchema>>;
export type CriterionProofBinding = Readonly<z.infer<typeof CriterionProofBindingSchema>>;
export type CriterionProofCitations = Readonly<z.infer<typeof CriterionProofCitationsSchema>>;
export type AuthorityRef = z.infer<typeof AuthorityRefSchema>;
export type RepositoryPath = z.infer<typeof RepositoryPathSchema>;
export type RepositoryPattern = z.infer<typeof RepositoryPatternSchema>;
export type GitCommit = z.infer<typeof GitCommitSchema>;
export type Sha256 = z.infer<typeof Sha256Schema>;
export type IsoDateTime = z.infer<typeof IsoDateTimeSchema>;
export type EvidencePath = z.infer<typeof EvidencePathSchema>;
export type OpenCodeModelRef = Readonly<z.infer<typeof OpenCodeModelRefSchema>>;
export type OpenCodeAccountId = z.infer<typeof OpenCodeAccountIdSchema>;
export type OpenCodeAccountLabel = z.infer<typeof OpenCodeAccountLabelSchema>;
export type OpenCodeAccountStatus = Readonly<z.infer<typeof OpenCodeAccountStatusSchema>>;
export type OpenCodeAccount = Readonly<z.infer<typeof OpenCodeAccountSchema>>;
export type OpenCodeAccountMutationBlocker = z.infer<typeof OpenCodeAccountMutationBlockerSchema>;
export type OpenCodeAccountState = Readonly<z.infer<typeof OpenCodeAccountStateSchema>>;
export type ActivateOpenCodeAccount = Readonly<z.infer<typeof ActivateOpenCodeAccountSchema>>;
export type RenameOpenCodeAccount = Readonly<z.infer<typeof RenameOpenCodeAccountSchema>>;
export type RemoveOpenCodeAccount = Readonly<z.infer<typeof RemoveOpenCodeAccountSchema>>;
export type StartOpenCodeAccountLogin = Readonly<z.infer<typeof StartOpenCodeAccountLoginSchema>>;
export type OpenCodeAccountLoginAttemptId = z.infer<typeof OpenCodeAccountLoginAttemptIdSchema>;
export type OpenCodeAccountLoginAttempt = Readonly<z.infer<typeof OpenCodeAccountLoginAttemptSchema>>;
export type ConnectedRepositoryState = Readonly<z.infer<typeof ConnectedRepositoryStateSchema>>;
export type InstallationReadinessBlocker = z.infer<typeof InstallationReadinessBlockerSchema>;
export type ProjectProductiveReadinessBlocker = z.infer<typeof ProjectProductiveReadinessBlockerSchema>;
export type ProjectProductiveReadiness = Readonly<z.infer<typeof ProjectProductiveReadinessSchema>>;
export type InstallationReadiness = Readonly<z.infer<typeof InstallationReadinessSchema>>;
export type ConnectRepository = Readonly<z.infer<typeof ConnectRepositorySchema>>;
export type DisconnectRepository = Readonly<z.infer<typeof DisconnectRepositorySchema>>;
export type UpdateConfiguredModel = Readonly<z.infer<typeof UpdateConfiguredModelSchema>>;
export type UpdateReferenceRoots = Readonly<z.infer<typeof UpdateReferenceRootsSchema>>;
export type MigrateWorkItemDocumentRoot = Readonly<z.infer<typeof MigrateWorkItemDocumentRootSchema>>;
export type WorkItemId = z.infer<typeof WorkItemIdSchema>;
export type ArtifactRefId = z.infer<typeof ArtifactRefIdSchema>;
export type ApprovalId = z.infer<typeof ApprovalIdSchema>;
export type ExecutionTaskId = z.infer<typeof ExecutionTaskIdSchema>;
export type RunId = z.infer<typeof RunIdSchema>;
export type RunEventId = z.infer<typeof RunEventIdSchema>;
export type CandidateReviewEventId = z.infer<typeof CandidateReviewEventIdSchema>;

export const WorkItemKindSchema = z.enum(["CHANGE", "DEFECT", "INVESTIGATION", "AUDIT"]);
export const WorkItemSchemaIdSchema = z.enum(["change-v3", "defect-v3", "investigation-v2", "audit-v2"]);

export const isWorkItemSourcePath = (value: string): boolean => {
  if (
    value.length === 0 ||
    value.startsWith("/") ||
    value.startsWith("./") ||
    value.endsWith("/") ||
    value.includes("\\") ||
    value.includes("\0") ||
    !value.endsWith(".md")
  ) {
    return false;
  }
  return !value.split("/").some((segment) => segment === "" || segment === "." || segment === "..");
};

export const WorkItemSourcePathSchema = z.string().refine(isWorkItemSourcePath, "invalid WorkItemSourcePath");

export const WorkItemTitleSchema = z
  .string()
  .min(1)
  .refine((value) => value === value.trim(), "title must not have outer whitespace")
  .refine((value) => !value.includes("\0"), "title must not contain NUL")
  .refine((value) => !value.includes("\n") && !value.includes("\r"), "title must be one line");

export const MarkdownTextSchema = z
  .string()
  .refine((value) => !value.includes("\0"), "Markdown must not contain NUL")
  .refine((value) => !value.startsWith("\uFEFF"), "Markdown must not contain a BOM")
  .refine((value) => !value.includes("\r"), "Markdown must use LF line endings");

export const WorkItemSourceMetadataSchema = z.strictObject({
  formatVersion: z.literal(1),
  id: WorkItemIdSchema,
  projectId: ProjectIdSchema,
  concernIds: z
    .array(ConcernIdSchema)
    .refine(unique, "duplicate concernIds")
    .refine(
      (values) => values.every((value, index) => index === 0 || values[index - 1]! < value),
      "concernIds must be sorted",
    )
    .readonly(),
  schemaId: WorkItemSchemaIdSchema,
  derivedFromWorkItemId: WorkItemIdSchema.optional(),
});

export const WorkItemSourceSnapshotSchema = z.strictObject({
  path: WorkItemSourcePathSchema,
  sha256: Sha256Schema,
  metadata: WorkItemSourceMetadataSchema,
  markdown: MarkdownTextSchema,
  bodyMarkdown: MarkdownTextSchema,
});

export const ExpectedHashWriteResultSchema = z.discriminatedUnion("tag", [
  z.strictObject({ tag: z.literal("UPDATED"), sha256: Sha256Schema }),
  z.strictObject({ tag: z.literal("STALE"), currentSha256: Sha256Schema }),
]);

export const ExpectedHashMarkdownWriteSchema = z.strictObject({
  expectedSha256: Sha256Schema,
  markdown: MarkdownTextSchema,
});

export const UpdateWorkItemTitleSchema = z.strictObject({
  expectedSourceSha256: Sha256Schema,
  title: WorkItemTitleSchema,
});

export const SetWorkItemArchivedSchema = z.strictObject({
  expectedArchived: z.boolean(),
  archived: z.boolean(),
});

export const WorkItemDocumentGitStateSchema = z.enum([
  "MATCHES_HEAD",
  "MODIFIED",
  "UNTRACKED",
  "DELETED",
  "MISSING",
  "IGNORED",
  "UNMERGED",
]);

export const WorkItemDocumentGitPathStatusSchema = z.strictObject({
  repositoryPath: RepositoryPathSchema,
  workingTreeSha256: Sha256Schema.nullable(),
  headSha256: Sha256Schema.nullable(),
  state: WorkItemDocumentGitStateSchema,
});

export const WorkItemDocumentationGitBlockerSchema = z.enum([
  "LIFECYCLE_INELIGIBLE",
  "ACTIVE_RUN",
  "DETACHED_HEAD",
  "GIT_OPERATION_ACTIVE",
  "MISSING_GIT_IDENTITY",
  "MISSING_DOCUMENT",
  "IGNORED_DOCUMENT",
  "UNMERGED_DOCUMENT",
]);

export const WorkItemDocumentationGitStatusSchema = z.strictObject({
  workItemId: WorkItemIdSchema,
  headCommit: GitCommitSchema,
  branch: z.string().min(1).nullable(),
  authorName: z.string().min(1).nullable(),
  authorEmail: z.string().min(1).nullable(),
  blockers: z.array(WorkItemDocumentationGitBlockerSchema).readonly(),
  paths: z.array(WorkItemDocumentGitPathStatusSchema).min(1).readonly(),
});

export const WorkItemDocumentationExpectedPathSchema = z.strictObject({
  repositoryPath: RepositoryPathSchema,
  sha256: Sha256Schema.nullable(),
});

export const CommitWorkItemDocumentationSchema = z.strictObject({
  expectedHeadCommit: GitCommitSchema,
  expectedPaths: z.array(WorkItemDocumentationExpectedPathSchema).min(1).readonly(),
});

export const WorkItemDocumentationCommitSchema = z.strictObject({
  workItemId: WorkItemIdSchema,
  gitCommit: GitCommitSchema,
  repositoryPaths: z.array(RepositoryPathSchema).min(1).readonly(),
});

export const CreateWorkItemSourceSchema = z.strictObject({
  projectId: ProjectIdSchema,
  schemaId: WorkItemSchemaIdSchema,
  title: WorkItemTitleSchema,
  concernIds: z.array(ConcernIdSchema).refine(unique, "duplicate concernIds").readonly(),
  derivedFromWorkItemId: WorkItemIdSchema.nullable().optional(),
});

export const WorkItemSchemaCatalogEntrySchema = z.strictObject({
  schemaId: WorkItemSchemaIdSchema,
  kind: WorkItemKindSchema,
  authoringDefault: z.boolean(),
});

export const WorkItemSourceDiagnosticCodeSchema = z.enum([
  "INVALID_SOURCE",
  "DUPLICATE_WORK_ITEM_ID",
  "UNSUPPORTED_SCHEMA",
  "UNRESOLVED_PROJECT",
  "UNRESOLVED_CONCERN",
  "SOURCE_RECLASSIFICATION_BLOCKED",
  "MISSING_SOURCE",
  "COMPLETED_SOURCE_CHANGED",
  "COMPLETED_SOURCE_MISSING",
  "SOURCE_SETTLEMENT_REQUIRED",
]);

export const WorkItemSourceDiagnosticSchema = z
  .strictObject({
    projectId: ProjectIdSchema,
    path: WorkItemSourcePathSchema.nullable(),
    workItemId: WorkItemIdSchema.nullable(),
    code: WorkItemSourceDiagnosticCodeSchema,
    detail: z.string().min(1),
  })
  .superRefine((value, ctx) => {
    if (value.code === "SOURCE_SETTLEMENT_REQUIRED" && (value.path === null || value.workItemId === null)) {
      ctx.addIssue({
        code: "custom",
        message: "source settlement requires exact path and WorkItem identity",
      });
    }
  });

export const UpstreamReturnStageSchema = z.enum(["R1", "R2", "DESIGN", "PLAN", "R3"]);

// P6 §§18/35.8: the settled authoring-turn fence travels with the body-only
// source write as one whole strict branch, never as optional keys.
export const settledStageWriteFenceFields = {
  expectedStage: UpstreamReturnStageSchema,
  expectedRunId: RunIdSchema,
  expectedRunEventSequence: z.number().int().nonnegative(),
  discardProposalEventId: RunEventIdSchema.nullable(),
} as const;

const sourceBodyWriteFields = {
  expectedSha256: Sha256Schema,
  bodyMarkdown: MarkdownTextSchema,
} as const;

export const ExpectedHashWorkItemBodyWriteSchema = z.union([
  z.strictObject(sourceBodyWriteFields),
  z.strictObject({ ...sourceBodyWriteFields, ...settledStageWriteFenceFields }),
]);

export const ExpectedHashArtifactWriteSchema = z.union([
  ExpectedHashMarkdownWriteSchema,
  ExpectedHashMarkdownWriteSchema.extend(settledStageWriteFenceFields),
]);
export type ExpectedHashArtifactWrite = Readonly<z.infer<typeof ExpectedHashArtifactWriteSchema>>;

export const ExecutionTaskActionSchema = z.enum(["CONTINUE", "RESUME", "START", "CANCEL", "RETURN_EXHAUSTED"]);
export type ExecutionTaskAction = z.infer<typeof ExecutionTaskActionSchema>;

export const ReconcileWorkItemAuthoritySchema = z.union([
  z.strictObject({ expectedOwner: UpstreamReturnStageSchema }),
  z.strictObject({
    expectedOwner: UpstreamReturnStageSchema,
    expectedApprovalId: ApprovalIdSchema,
    expectedReviewSequence: z.number().int().nonnegative(),
  }),
  z.strictObject({
    expectedOwner: UpstreamReturnStageSchema,
    expectedStage: UpstreamReturnStageSchema,
    expectedRunId: RunIdSchema.nullable(),
  }),
  z.strictObject({
    expectedOwner: UpstreamReturnStageSchema,
    expectedApprovalId: ApprovalIdSchema,
  }),
  z.strictObject({
    reason: z.literal("RECOVERY_BUDGET_EXHAUSTED"),
    expectedApprovalId: ApprovalIdSchema,
    executionTaskId: ExecutionTaskIdSchema,
    expectedRunId: RunIdSchema,
  }),
]);

export const ReconcileWorkItemSourcesCommandSchema = z.union([
  z.strictObject({}),
  z.strictObject({
    workItemId: WorkItemIdSchema,
    expectedSaveRequestEventId: RunEventIdSchema,
  }),
  z.strictObject({
    repositoryRoot: AbsoluteDirectoryPathSchema,
    expectedManifestSha256: Sha256Schema,
  }),
  z.strictObject({
    workItemId: WorkItemIdSchema,
    expectedApprovalId: ApprovalIdSchema,
    expectedReviewSequence: z.number().int().nonnegative(),
  }),
]);

export type ReconcileWorkItemSourcesCommand = Readonly<z.infer<typeof ReconcileWorkItemSourcesCommandSchema>>;

export const StableHttpErrorCodeSchema = z.string().regex(/^[A-Z][A-Z0-9_]*$/);

export const OrderHttpErrorSchema = z
  .strictObject({
    code: StableHttpErrorCodeSchema,
    message: z.string().min(1),
    sourceDiagnostic: WorkItemSourceDiagnosticSchema.nullable(),
    staleAuthorityOwner: UpstreamReturnStageSchema.nullable(),
  })
  .superRefine((value, ctx) => {
    if ((value.code === "STALE_AUTHORITY") !== (value.staleAuthorityOwner !== null)) {
      ctx.addIssue({
        code: "custom",
        message: "STALE_AUTHORITY requires staleAuthorityOwner and other errors forbid it",
      });
    }
    if (value.staleAuthorityOwner !== null && value.sourceDiagnostic !== null) {
      ctx.addIssue({
        code: "custom",
        message: "stale authority and source diagnostic recovery owners are mutually exclusive",
      });
    }
    if ((value.code === "WORK_ITEM_SOURCE_CONFLICT") !== (value.sourceDiagnostic !== null)) {
      ctx.addIssue({
        code: "custom",
        message: "source diagnostics require and only belong to the source-conflict error boundary",
      });
    }
    if (
      value.sourceDiagnostic?.code === "SOURCE_SETTLEMENT_REQUIRED" &&
      (value.code !== "WORK_ITEM_SOURCE_CONFLICT" || value.staleAuthorityOwner !== null)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "source settlement requires the source-conflict error boundary",
      });
    }
  });

export const WorkItemSourceDiagnosticsSchema = z
  .array(WorkItemSourceDiagnosticSchema)
  .readonly()
  .superRefine((values, ctx) => {
    if (values.some((value) => value.code === "SOURCE_SETTLEMENT_REQUIRED")) {
      ctx.addIssue({
        code: "custom",
        message: "source settlement is a command-only diagnostic",
      });
    }
  });

export const WorkItemSourceReconciliationSchema = z.strictObject({
  registered: z.array(WorkItemIdSchema).readonly(),
  updated: z.array(WorkItemIdSchema).readonly(),
  unchanged: z.array(WorkItemIdSchema).readonly(),
  diagnostics: WorkItemSourceDiagnosticsSchema,
});

export type WorkItemKind = z.infer<typeof WorkItemKindSchema>;
export type WorkItemSchemaId = z.infer<typeof WorkItemSchemaIdSchema>;
export type WorkItemSourcePath = z.infer<typeof WorkItemSourcePathSchema>;
export type WorkItemTitle = z.infer<typeof WorkItemTitleSchema>;
export type MarkdownText = z.infer<typeof MarkdownTextSchema>;
export type WorkItemSourceMetadata = Readonly<z.infer<typeof WorkItemSourceMetadataSchema>>;
export type WorkItemSourceSnapshot = Readonly<z.infer<typeof WorkItemSourceSnapshotSchema>>;
export type ExpectedHashWriteResult = Readonly<z.infer<typeof ExpectedHashWriteResultSchema>>;
export type ExpectedHashMarkdownWrite = Readonly<z.infer<typeof ExpectedHashMarkdownWriteSchema>>;
export type ExpectedHashWorkItemBodyWrite = Readonly<z.infer<typeof ExpectedHashWorkItemBodyWriteSchema>>;
export type UpdateWorkItemTitle = Readonly<z.infer<typeof UpdateWorkItemTitleSchema>>;
export type SetWorkItemArchived = Readonly<z.infer<typeof SetWorkItemArchivedSchema>>;
export type UpstreamReturnStage = z.infer<typeof UpstreamReturnStageSchema>;
export type ReconcileWorkItemAuthority = Readonly<z.infer<typeof ReconcileWorkItemAuthoritySchema>>;
export type StartWorkItemRun = Readonly<z.infer<typeof StartWorkItemRunSchema>>;
export type ResumeWorkItem = Readonly<z.infer<typeof ResumeWorkItemSchema>>;
export type StableHttpErrorCode = z.infer<typeof StableHttpErrorCodeSchema>;
export type OrderHttpError = Readonly<z.infer<typeof OrderHttpErrorSchema>>;
export type WorkItemDocumentGitState = z.infer<typeof WorkItemDocumentGitStateSchema>;
export type WorkItemDocumentGitPathStatus = Readonly<z.infer<typeof WorkItemDocumentGitPathStatusSchema>>;
export type WorkItemDocumentationGitBlocker = z.infer<typeof WorkItemDocumentationGitBlockerSchema>;
export type WorkItemDocumentationGitStatus = Readonly<z.infer<typeof WorkItemDocumentationGitStatusSchema>>;
export type WorkItemDocumentationExpectedPath = Readonly<z.infer<typeof WorkItemDocumentationExpectedPathSchema>>;
export type CommitWorkItemDocumentation = Readonly<z.infer<typeof CommitWorkItemDocumentationSchema>>;
export type WorkItemDocumentationCommit = Readonly<z.infer<typeof WorkItemDocumentationCommitSchema>>;
export type CreateWorkItemSource = Readonly<z.infer<typeof CreateWorkItemSourceSchema>>;
export type WorkItemSchemaCatalogEntry = Readonly<z.infer<typeof WorkItemSchemaCatalogEntrySchema>>;
export type WorkItemSourceDiagnosticCode = z.infer<typeof WorkItemSourceDiagnosticCodeSchema>;
export type WorkItemSourceDiagnostic = Readonly<z.infer<typeof WorkItemSourceDiagnosticSchema>>;
export type WorkItemSourceDiagnostics = Readonly<z.infer<typeof WorkItemSourceDiagnosticsSchema>>;
export type WorkItemSourceReconciliation = Readonly<z.infer<typeof WorkItemSourceReconciliationSchema>>;

export const WorkStageSchema = z.enum([
  "IDEA",
  "R1",
  "R2",
  "DESIGN",
  "PLAN",
  "R3",
  "AWAITING_SIGNOFF",
  "EXECUTION",
  "AWAITING_ACCEPTANCE",
  "COMPLETE",
]);
export const WorkStatusSchema = z.enum(["ACTIVE", "BLOCKED", "COMPLETE"]);
export const WorkOutcomeSchema = z.enum([
  "DISPROVEN",
  "DUPLICATE",
  "ALREADY_SATISFIED",
  "INVESTIGATION_COMPLETE",
  "AUDIT_COMPLETE",
  "CANDIDATE_DONE",
]);

export const WorkItemSchema = z
  .strictObject({
    id: WorkItemIdSchema,
    projectId: ProjectIdSchema,
    repositoryRoot: z.string(),
    title: z.string(),
    origin: z.string(),
    schemaId: WorkItemSchemaIdSchema,
    sourcePath: WorkItemSourcePathSchema,
    sourceSha256: Sha256Schema,
    derivedFromWorkItemId: WorkItemIdSchema.nullable(),
    stage: WorkStageSchema,
    status: WorkStatusSchema,
    outcome: WorkOutcomeSchema.nullable(),
    concernIds: z.array(ConcernIdSchema).refine(unique, "duplicate concernIds").readonly(),
    archived: z.boolean().default(false),
    createdAt: IsoDateTimeSchema,
  })
  .superRefine((value, ctx) => {
    if ((value.status === "COMPLETE") !== (value.stage === "COMPLETE")) {
      ctx.addIssue({ code: "custom", message: "COMPLETE status and stage must agree" });
    }
    if (value.outcome !== null && value.stage !== "COMPLETE") {
      ctx.addIssue({ code: "custom", message: "outcome is valid only when work is complete" });
    }
  });

export type WorkStage = z.infer<typeof WorkStageSchema>;
export type WorkStatus = z.infer<typeof WorkStatusSchema>;
export type WorkOutcome = z.infer<typeof WorkOutcomeSchema>;
export type WorkItem = Readonly<z.infer<typeof WorkItemSchema>>;

export const AuthorityLayerSchema = z.enum(["P0", "P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"]);
export const ArtifactRoleSchema = z.enum([
  "R1",
  "R2",
  "DESIGN",
  "PLAN",
  "R3",
  "GOVERNANCE",
  "PROJECT_MANIFEST",
  "VERIFICATION_MATERIAL",
]);

// Immutable installed Order material has a distinct semantic origin but
// remains part of the existing ArtifactRef contract.
export const OrderAuthoritySourceSchema = z.strictObject({
  ref: AuthorityRefSchema.min(1),
  ownerVersion: AuthorityRefSchema.regex(/^GW-DOC-.+-V[1-9]\d*$/),
  ranges: z
    .array(z.tuple([z.number().int().nonnegative(), z.number().int().positive()]).readonly())
    .min(1)
    .readonly()
    .refine(
      (ranges) =>
        ranges.every(
          ([start, end], index) =>
            Number.isSafeInteger(start) &&
            Number.isSafeInteger(end) &&
            start < end &&
            (index === 0 || ranges[index - 1]?.[1] < start),
        ),
      "Order authority ranges must be sorted, nonempty and coalesced",
    ),
});

// Derived distribution catalog; the semantic carrier remains ArtifactRef.
export const OrderAuthorityCatalogSchema = z
  .strictObject({
    version: z.literal(1),
    gitCommit: GitCommitSchema,
    entries: z
      .array(
        z.strictObject({
          repositoryPath: RepositoryPathSchema,
          authorityLayer: z.enum(["P1", "P3", "P4", "P6"]),
          sha256: Sha256Schema,
          orderSource: OrderAuthoritySourceSchema,
          conditional: z
            .array(
              z.strictObject({
                requiresDefaults: z.array(z.enum(defaultRuleIds)).min(1).readonly(),
                ranges: OrderAuthoritySourceSchema.shape.ranges,
              }),
            )
            .readonly(),
        }),
      )
      .min(1)
      .readonly(),
  })
  .refine(
    (catalog) => unique(catalog.entries.map((entry) => entry.orderSource.ref)),
    "duplicate Order catalog reference",
  );
export type OrderAuthorityCatalog = Readonly<z.infer<typeof OrderAuthorityCatalogSchema>>;

export const ArtifactRefSchema = z
  .strictObject({
    id: ArtifactRefIdSchema,
    workItemId: WorkItemIdSchema,
    repositoryPath: RepositoryPathSchema,
    role: ArtifactRoleSchema,
    authorityLayer: AuthorityLayerSchema.nullable(),
    sha256: Sha256Schema,
    gitCommit: GitCommitSchema.nullable(),
    orderSource: OrderAuthoritySourceSchema.optional(),
  })
  .superRefine((artifact, ctx) => {
    if (Object.hasOwn(artifact, "orderSource") && artifact.orderSource === undefined) {
      ctx.addIssue({ code: "custom", message: "absent Order source must be omitted" });
    }
    if (
      artifact.orderSource !== undefined &&
      (artifact.role !== "GOVERNANCE" ||
        artifact.gitCommit === null ||
        artifact.authorityLayer === null ||
        !["P1", "P3", "P4", "P6"].includes(artifact.authorityLayer))
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Order authority requires governance role, source commit and admitted layer",
      });
    }
  });

export type AuthorityLayer = z.infer<typeof AuthorityLayerSchema>;
export type ArtifactRole = z.infer<typeof ArtifactRoleSchema>;
export type ArtifactRef = Readonly<z.infer<typeof ArtifactRefSchema>>;

// P6 §§10-11/25/37.2: provider proposal identity is one correlated tuple, not
// a Cartesian product of independent role/layer/path/base choices. The daemon
// computes the exact admitted tuples from current authority; prompt projection,
// productive/repair schema and pure admission all consume this same contract.
export const AdmittedArtifactProposalTupleSchema = z.strictObject({
  editBases: z
    .array(
      z.strictObject({
        owner: UpstreamReturnStageSchema.exclude(["R3"]),
        artifactRefId: ArtifactRefIdSchema,
        targetPath: RepositoryPathSchema,
        baseSha256: Sha256Schema,
      }),
    )
    .readonly()
    .optional(),
  role: ArtifactRoleSchema,
  authorityLayer: AuthorityLayerSchema.nullable(),
  targetPath: RepositoryPathSchema,
  baseSha256: Sha256Schema.nullable(),
});
export type AdmittedArtifactProposalTuple = Readonly<z.infer<typeof AdmittedArtifactProposalTupleSchema>>;

type ArtifactProposalCreated = Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }>;

const editOwner = UpstreamReturnStageSchema.exclude(["R3"]);
const additions = z
  .array(z.strictObject({ key: AuthorityRefSchema.min(1), source: RepositoryPathSchema, sourceSha256: Sha256Schema }))
  .min(1)
  .readonly();
const registrationSchema = z.strictObject({
  baseSha256: Sha256Schema,
  postimageSha256: Sha256Schema,
  baseContent: z.string(),
  content: z.string(),
  additions,
});
export type Registration = z.infer<typeof registrationSchema>;
const registrationIntent = z.strictObject({ baseGitMode: z.enum(["100644", "100755"]), postimageSha256: Sha256Schema });
const readinessEdit = z.strictObject({
  revalidate: z.literal(true).optional(),
  owner: editOwner,
  artifactRefId: ArtifactRefIdSchema,
  targetPath: RepositoryPathSchema,
  baseSha256: Sha256Schema,
  content: ProposalContentSchema,
});
export type ReadinessEdit = z.infer<typeof readinessEdit>;
const scopeRange = z.strictObject({ start: z.number().int().nonnegative(), end: z.number().int().positive() });
const scopeEvidence = z.strictObject({
  sourceSha256: Sha256Schema,
  outcomes: z.array(scopeRange.extend({ delegated: z.boolean() })).readonly(),
  exclusions: z.array(scopeRange).readonly(),
  tasks: z.array(z.strictObject({ taskId: z.string().min(1), outcome: z.number().int().nonnegative() })).readonly(),
  deviations: z.array(scopeRange.extend({ owner: editOwner })).readonly(),
  question: z.union([z.enum(["CLARIFICATION", "DECISION"]), z.strictObject({ taskId: z.string().min(1) })]).optional(),
});
export type ScopeEvidence = z.infer<typeof scopeEvidence>;
export const readinessAssessmentSchema = z.strictObject({
  result: z.enum(["CLEAR", "FINDINGS"]),
  edits: z.array(readinessEdit).max(4).readonly(),
});
export const ArtifactProposalCreatedContentSchema = z.strictObject({
  tag: z.literal("ARTIFACT_PROPOSAL_CREATED"),
  targetPath: RepositoryPathSchema,
  baseSha256: Sha256Schema.nullable(),
  role: ArtifactRoleSchema,
  authorityLayer: AuthorityLayerSchema.nullable(),
  content: ProposalContentSchema,
  registrationRequest: additions.optional(),
  registration: registrationSchema.optional(),
  scopeEvidence: scopeEvidence.optional(),
  assessment: readinessAssessmentSchema.optional(),
  rationale: z.string(),
  supersedesProposalEventId: RunEventIdSchema.nullable(),
});
export type ArtifactProposalCreatedContent = Readonly<z.infer<typeof ArtifactProposalCreatedContentSchema>>;

/** True only when a proposal's identity is exactly one admitted correlated tuple. */
export const artifactProposalMatchesAdmittedTuple = (
  proposal: ArtifactProposalCreated,
  admitted: readonly AdmittedArtifactProposalTuple[],
): boolean =>
  admitted.some(
    (tuple) =>
      proposal.role === tuple.role &&
      proposal.authorityLayer === tuple.authorityLayer &&
      proposal.targetPath === tuple.targetPath &&
      proposal.baseSha256 === tuple.baseSha256 &&
      (proposal.role === "R3"
        ? !!proposal.assessment &&
          proposal.assessment.edits.every((edit) =>
            tuple.editBases?.some(
              (b) =>
                b.owner === edit.owner &&
                b.artifactRefId === edit.artifactRefId &&
                b.baseSha256 === edit.baseSha256 &&
                b.targetPath === edit.targetPath,
            ),
          )
        : !proposal.assessment),
  );

export const ApprovalSchema = z.strictObject({
  id: ApprovalIdSchema,
  workItemId: WorkItemIdSchema,
  baselineCommit: GitCommitSchema,
  packageHash: Sha256Schema,
  planArtifactRefId: ArtifactRefIdSchema,
  r3ArtifactRefId: ArtifactRefIdSchema,
  sourceSha256: Sha256Schema,
  approvedBy: z
    .string()
    .trim()
    .min(1, "approvedBy must be non-empty")
    .refine((value) => !value.includes("\0"), "approvedBy must not contain NUL"),
  approvedAt: IsoDateTimeSchema,
});

export type Approval = Readonly<z.infer<typeof ApprovalSchema>>;

export const ExecutionTaskStateSchema = z.enum(["TODO", "RUNNING", "CANDIDATE_DONE", "ALREADY_SATISFIED", "BLOCKED"]);

export const ExecutionTaskSchema = z.strictObject({
  id: ExecutionTaskIdSchema,
  approvalId: ApprovalIdSchema,
  planTaskId: z.string(),
  objective: z.string(),
  dependsOn: z.array(ExecutionTaskIdSchema).refine(unique, "duplicate dependencies").readonly(),
  scope: z.array(RepositoryPatternSchema).refine(unique, "duplicate scope patterns").readonly(),
  exclusions: z.array(RepositoryPatternSchema).refine(unique, "duplicate exclusion patterns").readonly(),
  acceptanceRefs: z.array(AuthorityRefSchema).refine(unique, "duplicate acceptance refs").readonly(),
  changeSurface: z.array(ChangeSurfacePathSchema).refine(unique, "duplicate change-surface paths").readonly(),
  gateIds: z.array(GateIdSchema).refine(unique, "duplicate gate ids").readonly(),
  // §40 additive optional carriers; historical tasks omit both and keep their
  // exact §7/§38 meaning and gain no operation capability.
  operationIds: z.array(OperationIdSchema).refine(unique, "duplicate operation ids").readonly().optional(),
  criterionProofs: z
    .array(CriterionProofBindingSchema)
    .refine(
      (bindings) => unique(bindings.map((binding) => binding.acceptanceRef)),
      "duplicate criterion proof acceptance refs",
    )
    .readonly()
    .optional(),
  authorityRefs: z.array(AuthorityRefSchema).refine(unique, "duplicate authority refs").readonly(),
  concernIds: z.array(ConcernIdSchema).refine(unique, "duplicate concern ids").readonly(),
  state: ExecutionTaskStateSchema,
});

export type ExecutionTaskState = z.infer<typeof ExecutionTaskStateSchema>;
export type ExecutionTask = Readonly<z.infer<typeof ExecutionTaskSchema>>;

export const RunModeSchema = z.enum(["INTERACTIVE", "UNATTENDED"]);
export const RunRoleSchema = z.enum(["STAGE", "BUILDER", "REVIEWER", "REMEDIATOR"]);
export const RunStatusSchema = z.enum(["RUNNING", "WAITING_FOR_INPUT", "COMPLETED", "BLOCKED", "FAILED", "CANCELLED"]);
export const ValidationClassificationSchema = z.enum([
  "TEST_FAILURE",
  "REVIEW_FAILURE",
  "SPEC_INVALID",
  "APPROVAL_STALE",
  "SCOPE_BREACH",
  "GOVERNANCE_BREACH",
  "CHANGE_BLOAT",
  "ENVIRONMENT_BLOCKED",
  "PROVIDER_FAILURE",
  "ALREADY_SATISFIED",
]);
export const RunTerminalClassificationSchema = z.union([
  ValidationClassificationSchema,
  z.enum(["PRECONDITION_FAILED", "BLOCKED_FOR_REANALYSIS", "COORDINATOR_INTERRUPTED", "CANDIDATE_DONE"]),
]);

// P6 §18: public Start admits only initial IDEA Start or exact recovery.
// Accepted-decision continuation is internal, not a public command field.
export const StartWorkItemRunSchema = z.union([
  z.strictObject({ mode: z.literal("INTERACTIVE") }),
  z.strictObject({
    mode: z.literal("INTERACTIVE"),
    continueFromRunId: RunIdSchema,
    expectedAdoptedArtifactRefId: ArtifactRefIdSchema.nullable(),
  }),
  z.strictObject({
    mode: z.literal("INTERACTIVE"),
    expectedTerminalRunId: RunIdSchema,
  }),
]);

export const ResumeWorkItemSchema = z.union([
  z.strictObject({}),
  z.strictObject({
    executionTaskId: ExecutionTaskIdSchema,
    expectedApprovalId: ApprovalIdSchema,
    expectedRunId: RunIdSchema,
  }),
]);

export const RunSchema = z
  .strictObject({
    id: RunIdSchema,
    workItemId: WorkItemIdSchema,
    executionTaskId: ExecutionTaskIdSchema.nullable(),
    stage: WorkStageSchema,
    mode: RunModeSchema,
    role: RunRoleSchema,
    triggerEventId: RunEventIdSchema.nullable(),
    status: RunStatusSchema,
    attempt: z.number().int().positive(),
    baselineCommit: GitCommitSchema,
    contextHash: Sha256Schema,
    providerSessionId: z.string().min(1).nullable(),
    terminalClassification: RunTerminalClassificationSchema.nullable(),
    startedAt: IsoDateTimeSchema,
    endedAt: IsoDateTimeSchema.nullable(),
  })
  .superRefine((value, ctx) => {
    const terminal = ["COMPLETED", "BLOCKED", "FAILED", "CANCELLED"].includes(value.status);
    if (terminal !== (value.endedAt !== null)) {
      ctx.addIssue({ code: "custom", message: "terminal run status and endedAt must agree" });
    }
    if (value.status === "WAITING_FOR_INPUT" && !(value.mode === "INTERACTIVE" && value.role === "STAGE")) {
      ctx.addIssue({ code: "custom", message: "WAITING_FOR_INPUT is valid only for INTERACTIVE/STAGE" });
    }
    if (value.role === "STAGE") {
      if (value.executionTaskId !== null || value.triggerEventId !== null || value.mode !== "INTERACTIVE") {
        ctx.addIssue({ code: "custom", message: "STAGE run must be interactive and pre-signoff" });
      }
      if (
        value.stage !== "R1" &&
        value.stage !== "R2" &&
        value.stage !== "DESIGN" &&
        value.stage !== "PLAN" &&
        value.stage !== "R3"
      ) {
        ctx.addIssue({ code: "custom", message: "STAGE run must own an individual pre-signoff lifecycle stage" });
      }
    } else {
      if (value.executionTaskId === null || value.stage !== "EXECUTION" || value.mode !== "UNATTENDED") {
        ctx.addIssue({ code: "custom", message: "post-signoff run must be UNATTENDED EXECUTION with a task" });
      }
      if (value.role === "BUILDER" && value.triggerEventId !== null) {
        ctx.addIssue({ code: "custom", message: "BUILDER triggerEventId must be null" });
      }
      if ((value.role === "REVIEWER" || value.role === "REMEDIATOR") && value.triggerEventId === null) {
        ctx.addIssue({ code: "custom", message: "REVIEWER/REMEDIATOR requires triggerEventId" });
      }
    }
    if (value.terminalClassification !== null && !terminal) {
      ctx.addIssue({ code: "custom", message: "terminalClassification requires a terminal run status" });
    }
  });

export type RunMode = z.infer<typeof RunModeSchema>;
export type RunRole = z.infer<typeof RunRoleSchema>;
export type RunStatus = z.infer<typeof RunStatusSchema>;
export type ValidationClassification = z.infer<typeof ValidationClassificationSchema>;
export type RunTerminalClassification = z.infer<typeof RunTerminalClassificationSchema>;
export type Run = Readonly<z.infer<typeof RunSchema>>;

export const EvidenceRefSchema = z.strictObject({
  relativePath: EvidencePathSchema,
  sha256: Sha256Schema,
  mediaType: z.string(),
});

export type EvidenceRef = Readonly<z.infer<typeof EvidenceRefSchema>>;

// C05-A / P6 §38.3: one browser-safe pure evidence rule owner. These functions
// only classify canonical typed values; they never read bytes, touch the DOM,
// perform I/O or decide workflow authority. Daemon read/hash proof and lineage
// authority stay at their existing owners.
export const canonicalEvidenceMediaTypeIsRenderable = (mediaType: string): boolean =>
  mediaType.startsWith("text/") || mediaType === "application/json";

/** All required refs are canonical, text-renderable and unambiguous by path. */
export const canonicalEvidenceRefsAreRenderable = (refs: readonly EvidenceRef[]): boolean =>
  refs.length > 0 &&
  refs.every(
    (ref) => EvidenceRefSchema.safeParse(ref).success && canonicalEvidenceMediaTypeIsRenderable(ref.mediaType),
  ) &&
  new Set(refs.map((ref) => ref.relativePath)).size ===
    new Set(refs.map((ref) => `${ref.relativePath}\0${ref.sha256}`)).size;

export type CanonicalEvidenceSelectionInput = Readonly<{
  run: Pick<Run, "id">;
  event: Pick<RunEvent, "id" | "runId">;
  refs: readonly EvidenceRef[];
  allowedRunIds: ReadonlySet<Run["id"]>;
}>;

/** Exact event/Run/path/hash refinement: no foreign Run or ambiguous path. */
export const canonicalEvidenceSelectionIsExact = (input: CanonicalEvidenceSelectionInput): boolean =>
  input.event.runId === input.run.id &&
  input.allowedRunIds.has(input.run.id) &&
  canonicalEvidenceRefsAreRenderable(input.refs);

/** Strict UTF-8 decode: malformed bytes fail closed without replacement. */
export const decodeCanonicalEvidenceUtf8 = (bytes: Uint8Array): string | null => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
};

/** Exact media/UTF-8/hash proof of one selected reference's bytes. */
export const canonicalEvidenceBytesAreExact = (
  input: Readonly<{
    ref: EvidenceRef;
    bytes: Uint8Array;
    sha256Text: (text: string) => Sha256;
  }>,
): boolean => {
  const text = decodeCanonicalEvidenceUtf8(input.bytes);
  return (
    text !== null &&
    canonicalEvidenceMediaTypeIsRenderable(input.ref.mediaType) &&
    input.sha256Text(text) === input.ref.sha256
  );
};

// P6 §38: one canonical append-only human/coordinator review stream.
const qaText = z
  .string()
  .refine((value) => value.trim().length > 0 && !value.includes("\0"), "nonblank QA text without NUL required");
const qaActor = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !value.includes("\0"), "actor must not contain NUL");
const qaEvidenceIds = z.array(RunEventIdSchema).refine(unique, "duplicate evidence IDs").readonly();
const qaFindingIds = z.array(CandidateReviewEventIdSchema).min(1).refine(unique, "duplicate finding IDs").readonly();
const qaRefs = z.array(AuthorityRefSchema).refine(unique, "duplicate criteria").readonly();
export const CandidateMemberSchema = z.tuple([ExecutionTaskIdSchema, RunEventIdSchema]).readonly();
export const CandidateMembersSchema = z
  .array(CandidateMemberSchema)
  .min(1)
  .refine(
    (members) =>
      members.every((member, index) => index === 0 || members[index - 1]?.[0] < member[0]) &&
      unique(members.map((member) => member[1])),
    "candidate membership must be task-ID ordered, unique and exact",
  )
  .readonly();
export type CandidateMembers = z.infer<typeof CandidateMembersSchema>;

const reportFields = {
  taskId: ExecutionTaskIdSchema,
  candidateEventId: RunEventIdSchema,
  acceptanceRefs: qaRefs,
  expected: qaText,
  observed: qaText,
  reproduction: qaText,
  impact: qaText,
  evidence: qaEvidenceIds,
};
const retestFailedFields = {
  findingId: CandidateReviewEventIdSchema,
  observed: qaText,
  rationale: qaText,
  evidence: qaEvidenceIds,
};
const dispositionFields = {
  findingId: CandidateReviewEventIdSchema,
  outcome: z.enum(["RESOLVED", "WITHDRAWN"]),
  rationale: qaText,
  followupWorkItemId: WorkItemIdSchema.nullable(),
  withdrawalAttestation: z.literal("NOT_A_KNOWN_UNMET_OBLIGATION").nullable(),
};
const dispositionAttestationAgrees = (value: {
  outcome: "RESOLVED" | "WITHDRAWN";
  withdrawalAttestation: "NOT_A_KNOWN_UNMET_OBLIGATION" | null;
}): boolean => (value.outcome === "WITHDRAWN") === (value.withdrawalAttestation !== null);
const reanalysisFields = { owner: z.literal("PLAN"), rationale: qaText };
const noOpReanalysis = { reason: z.literal("NO_OP_CHALLENGE"), findingIds: qaFindingIds, ...reanalysisFields };
const proofReanalysis = {
  reason: z.literal("CANDIDATE_PROOF_UNAVAILABLE"),
  findingIds: z.tuple([]).readonly(),
  ...reanalysisFields,
};

export const CandidateReviewEventPayloadSchema = z.discriminatedUnion("tag", [
  z.strictObject({ tag: z.literal("OPENED"), candidateHash: Sha256Schema }),
  z.strictObject({ tag: z.literal("REPORT"), candidateHash: Sha256Schema, ...reportFields }),
  z.strictObject({ tag: z.literal("SUBMIT"), candidateHash: Sha256Schema, findingIds: qaFindingIds }),
  z.strictObject({ tag: z.literal("RETEST_FAILED"), candidateHash: Sha256Schema, ...retestFailedFields }),
  z.discriminatedUnion("reason", [
    z.strictObject({ tag: z.literal("REANALYSIS_REQUESTED"), candidateHash: Sha256Schema, ...noOpReanalysis }),
    z.strictObject({ tag: z.literal("REANALYSIS_REQUESTED"), candidateHash: z.null(), ...proofReanalysis }),
  ]),
  z.strictObject({ tag: z.literal("REVIEW_STARTED"), submissionId: CandidateReviewEventIdSchema, runId: RunIdSchema }),
  z.strictObject({
    tag: z.literal("REVIEW_COMPLETED"),
    submissionId: CandidateReviewEventIdSchema,
    candidateHash: Sha256Schema,
    candidateEventId: RunEventIdSchema,
  }),
  z
    .strictObject({ tag: z.literal("DISPOSITION"), candidateHash: Sha256Schema, ...dispositionFields })
    .refine(dispositionAttestationAgrees, "disposition requires its exact attestation"),
  z.strictObject({ tag: z.literal("ACCEPT"), candidateHash: Sha256Schema, candidateMembers: CandidateMembersSchema }),
  // P6 §38: coordinator-only (actor null) current QA settlement stream.
  z.strictObject({
    tag: z.literal("QA_REVIEW_REQUESTED"),
    roundEventId: CandidateReviewEventIdSchema,
    candidateHash: Sha256Schema,
    taskId: ExecutionTaskIdSchema,
    candidateEventId: RunEventIdSchema,
    acceptanceRefs: qaRefs,
    evidence: qaEvidenceIds,
    rationale: qaText,
    findingIds: qaFindingIds.optional(),
  }),
  z.strictObject({
    tag: z.literal("VERIFIED"),
    roundEventId: CandidateReviewEventIdSchema,
    candidateHash: Sha256Schema,
    candidateMembers: CandidateMembersSchema,
    resolvedLegacyFindings: z
      .array(
        z.strictObject({
          findingId: CandidateReviewEventIdSchema,
          assessmentEventId: RunEventIdSchema,
        }),
      )
      .readonly(),
  }),
  z.strictObject({
    tag: z.literal("VERIFICATION_HELD"),
    roundEventId: CandidateReviewEventIdSchema,
    candidateHash: Sha256Schema,
    cause: z.enum(["CANDIDATE_PROOF_UNAVAILABLE", "PRECONDITION_FAILED", "ENVIRONMENT_BLOCKED"]),
    detail: qaText,
  }),
  z.strictObject({
    tag: z.literal("VERIFICATION_RESUMED"),
    roundEventId: CandidateReviewEventIdSchema,
    candidateHash: Sha256Schema,
    holdEventId: CandidateReviewEventIdSchema,
  }),
]);
export type CandidateReviewEventPayload = Readonly<z.infer<typeof CandidateReviewEventPayloadSchema>>;

export const CandidateReviewEventSchema = z
  .strictObject({
    id: CandidateReviewEventIdSchema,
    approvalId: ApprovalIdSchema,
    sequence: z.number().int().positive(),
    occurredAt: IsoDateTimeSchema,
    actor: qaActor.nullable(),
    event: CandidateReviewEventPayloadSchema,
  })
  .superRefine((value, ctx) => {
    const coordinator =
      value.event.tag === "OPENED" ||
      value.event.tag === "REVIEW_STARTED" ||
      value.event.tag === "REVIEW_COMPLETED" ||
      value.event.tag === "QA_REVIEW_REQUESTED" ||
      value.event.tag === "VERIFIED" ||
      value.event.tag === "VERIFICATION_HELD" ||
      value.event.tag === "VERIFICATION_RESUMED";
    if (coordinator !== (value.actor === null)) {
      ctx.addIssue({
        code: "custom",
        message: "QA coordinator events require null actor; human decisions require actor",
      });
    }
  });
export type CandidateReviewEvent = Readonly<z.infer<typeof CandidateReviewEventSchema>>;

const qaExpected = { expectedCandidateHash: Sha256Schema, expectedReviewSequence: z.number().int().nonnegative() };
const qaHuman = { ...qaExpected, actor: qaActor };
export const QaReportCommandSchema = z.strictObject({ ...qaHuman, ...reportFields });
export const QaSubmitCommandSchema = z.strictObject({ ...qaHuman, findingIds: qaFindingIds });
export const QaRetestFailedCommandSchema = z.strictObject({ ...qaHuman, ...retestFailedFields });
export const QaDispositionCommandSchema = z
  .strictObject({ ...qaHuman, ...dispositionFields })
  .refine(dispositionAttestationAgrees, "disposition requires its exact attestation");
export const QaReanalysisCommandSchema = z.union([
  z.strictObject({ ...qaHuman, ...noOpReanalysis }),
  z.strictObject({ ...qaHuman, expectedCandidateHash: z.null(), ...proofReanalysis }),
]);
export const QaAcceptCommandSchema = z.strictObject(qaHuman);
export const QaPrepareTestCopyCommandSchema = z.strictObject({
  ...qaExpected,
  taskId: ExecutionTaskIdSchema,
  candidateEventId: RunEventIdSchema,
});

// P6 §38: coordinator-only current settlement commands. The actor is supplied
// by the daemon owner (never by a human/provider), so these bodies carry no actor.
const qaCoordinator = { ...qaExpected, roundEventId: CandidateReviewEventIdSchema };
export const QaVerifyCommandSchema = z.strictObject({
  ...qaCoordinator,
  candidateMembers: CandidateMembersSchema,
  resolvedLegacyFindings: z
    .array(
      z.strictObject({
        findingId: CandidateReviewEventIdSchema,
        assessmentEventId: RunEventIdSchema,
      }),
    )
    .readonly(),
});
export const QaHoldCommandSchema = z.strictObject({
  ...qaCoordinator,
  candidateHash: Sha256Schema,
  cause: z.enum(["CANDIDATE_PROOF_UNAVAILABLE", "PRECONDITION_FAILED", "ENVIRONMENT_BLOCKED"]),
  detail: qaText,
});
export const QaResumeCommandSchema = z.strictObject({
  ...qaCoordinator,
  holdEventId: CandidateReviewEventIdSchema,
  expectedApprovalId: ApprovalIdSchema,
  expectedRunEventSequence: z.number().int().nonnegative(),
});
export const QaReviewRequestCommandSchema = z.strictObject({
  ...qaCoordinator,
  taskId: ExecutionTaskIdSchema,
  candidateEventId: RunEventIdSchema,
  acceptanceRefs: qaRefs,
  evidence: qaEvidenceIds,
  rationale: qaText,
});

export const QaFindingAssessmentSchema = z.strictObject({
  findingId: CandidateReviewEventIdSchema,
  verdict: z.enum(["SATISFIED", "NOT_REPRODUCED", "FAIL_REPAIRABLE", "UPSTREAM"]),
  rationale: qaText,
  evidence: z.array(EvidenceRefSchema).readonly(),
});
export type QaFindingAssessment = Readonly<z.infer<typeof QaFindingAssessmentSchema>>;
const qaAssessments = z
  .array(QaFindingAssessmentSchema)
  .min(1)
  .refine((values) => unique(values.map((value) => value.findingId)), "duplicate QA finding assessments")
  .readonly();

// P6 §38.3/§10: the exact QA result projection. One shared pure owner is used
// by runtime batch admission and by the contextual provider schema projection;
// it never infers a verdict, classification or human disposition.
export const qaAssessmentsAreAdmitted = (
  payload: Readonly<{ tag: string; qaAssessments?: unknown; classification?: unknown }>,
  submitted: readonly CandidateReviewEventId[] | null,
): boolean => {
  if (payload.tag !== "REVIEW_PASSED" && payload.tag !== "REVIEW_FAILED") return false;
  if (submitted === null) return payload.qaAssessments === undefined;
  const assessments = payload.qaAssessments;
  if (
    submitted.length === 0 ||
    new Set(submitted).size !== submitted.length ||
    !Array.isArray(assessments) ||
    assessments.length !== submitted.length
  )
    return false;
  const ids = assessments.map((value) =>
    value !== null && typeof value === "object" && "findingId" in value ? value.findingId : undefined,
  );
  if (ids.some((id) => typeof id !== "string" || !submitted.includes(id as CandidateReviewEventId))) return false;
  if (new Set(ids).size !== ids.length) return false;
  const verdicts = assessments.map((value) =>
    value !== null && typeof value === "object" && "verdict" in value ? value.verdict : undefined,
  );
  const upstream = verdicts.includes("UPSTREAM");
  const repairable = verdicts.includes("FAIL_REPAIRABLE");
  if (payload.tag === "REVIEW_PASSED") return !upstream && !repairable;
  if (upstream) return payload.classification === "BLOCKED_FOR_REANALYSIS";
  if (repairable) return payload.classification === "REVIEW_FAILURE";
  return true; // ordinary V4 may fail a separate signed obligation
};

export const ProviderTurnOutcomeSchema = z.enum([
  "SUCCEEDED",
  "FAILED",
  "INTERRUPTED",
  "TIMEOUT",
  "TRANSPORT_ERROR",
  "INVALID_OUTPUT",
]);

export const ProviderDiagnosticRecordSchema = z.strictObject({
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  providerSessionId: z.string().min(1),
  promptId: z.string().min(1),
  startedAt: IsoDateTimeSchema,
  endedAt: IsoDateTimeSchema,
  outcome: ProviderTurnOutcomeSchema,
  formatRepairAttempted: z.boolean(),
  formatRepairSucceeded: z.boolean().nullable(),
  failurePhase: z.enum(["ADMISSION", "TRANSPORT", "PROVIDER", "COMPLETION", "PARSE", "FORMAT_REPAIR"]).nullable(),
  exceptionMessage: z.string().min(1).nullable(),
});

export type ProviderTurnOutcome = z.infer<typeof ProviderTurnOutcomeSchema>;
export type ProviderDiagnosticRecord = Readonly<z.infer<typeof ProviderDiagnosticRecordSchema>>;

export const HumanInputCategorySchema = z.enum([
  "INFORMATION",
  "EVIDENCE",
  "STAGE_CHOICE",
  "AUTHORITY_DECISION",
  "AUTHORITY_CONFLICT",
]);
export const ProposalDispositionSchema = z.enum(["ADOPTED", "REJECTED"]);
export const ValidationStageSchema = z.enum(["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7"]);

export const AgentActivityCategorySchema = z.enum([
  "PREPARING_CONTEXT",
  "READING",
  "SEARCHING",
  "EDITING",
  "RUNNING_CHECKS",
  "REVIEWING_RESULTS",
  "RETRYING",
  "WAITING_EXTERNAL",
]);

const AgentActivitySummarySchema = z
  .string()
  .min(1)
  .max(160)
  .refine((value) => !value.includes("\0"), "activity summary must not contain NUL");

const AgentActivityResourceSchema = RepositoryPathSchema.refine(
  (value) => value.length <= 240,
  "activity resource must be at most 240 characters",
).nullable();

export const StageProviderBatchRejectionCodeSchema = z.enum([
  "EMPTY_BATCH",
  "ROLE_FORBIDDEN_EVENT",
  "MULTIPLE_AGENT_MESSAGES",
  "MULTIPLE_REQUIRED_INPUT",
  "MULTIPLE_STAGE_BLOCK",
  "MULTIPLE_STAGE_COMPLETION",
  "MULTIPLE_STAGE_OUTCOMES",
  "MULTIPLE_CONTROLS",
  "MULTIPLE_LIFECYCLE_PROPOSALS",
  "PROPOSAL_WITH_CONTROL",
  "UNRESOLVED_LIFECYCLE_PROPOSAL",
  "ACCEPTED_CONFORMANCE_REQUIRES_TERMINAL_CONTROL",
  "PROPOSAL_ROLE_MISMATCH",
  "STALE_DRAFT_SUPERSESSION",
  "PROPOSAL_IDENTITY_MISMATCH",
  "COMPLETION_STAGE_MISMATCH",
  "BLOCK_STAGE_MISMATCH",
  "OPEN_REQUIRES_AGENT_MESSAGE",
]);

export const StageProviderBatchAdmissionDiagnosticSchema = z.strictObject({
  phase: z.literal("ORDER_STAGE_BATCH_ADMISSION"),
  code: StageProviderBatchRejectionCodeSchema,
  eventTags: z.array(z.string().min(1)).max(32).readonly(),
  truncated: z.boolean(),
});

export const ReadinessReturnTargetSchema = z.strictObject({
  artifactRefId: ArtifactRefIdSchema,
  repositoryPath: RepositoryPathSchema,
  role: z.enum(["R1", "R2", "DESIGN", "PLAN"]),
  sha256: Sha256Schema,
  owner: UpstreamReturnStageSchema,
  findingId: z.string().min(1),
});
export type ReadinessReturnTarget = Readonly<z.infer<typeof ReadinessReturnTargetSchema>>;

export const StageCompletionSchema = z.discriminatedUnion("stage", [
  z.strictObject({
    stage: z.literal("R1"),
    outcome: z.enum([
      "CONFIRMED",
      "DISPROVEN",
      "DUPLICATE",
      "ALREADY_SATISFIED",
      "INVESTIGATION_COMPLETE",
      "AUDIT_COMPLETE",
    ]),
  }),
  z.strictObject({ stage: z.literal("R2"), outcome: z.literal("ACCEPTED") }),
  z.strictObject({ stage: z.literal("DESIGN"), outcome: z.literal("ACCEPTED") }),
  z.strictObject({ stage: z.literal("PLAN"), outcome: z.literal("ACCEPTED") }),
  z.strictObject({
    stage: z.literal("R3"),
    outcome: z.enum([
      "READY_FOR_SIGNOFF",
      "RETURN_TO_RESEARCH",
      "RETURN_TO_REQUIREMENTS",
      "RETURN_TO_DESIGN",
      "RETURN_TO_PLAN",
    ]),
    // Advisory only. The human Return decision remains the sole progression
    // authority; this target only says which exact upstream artifact to correct.
    returnTarget: ReadinessReturnTargetSchema.optional(),
  }),
]);

// P6 §10/§11.1: the one human-owned stage progression decision. A provider
// assertion is never consent; only this typed value authorizes a promotion.
export const StageDecisionSchema = z.discriminatedUnion("tag", [
  z.strictObject({
    tag: z.literal("ACCEPT"),
    outcomeEventId: RunEventIdSchema,
    target: z.union([
      z.strictObject({ tag: z.literal("PROPOSAL"), proposalEventId: RunEventIdSchema }),
      z.strictObject({ tag: z.literal("ARTIFACT"), artifactRefId: ArtifactRefIdSchema }),
    ]),
  }),
  z.strictObject({
    tag: z.literal("RETURN"),
    returnTo: z.enum(["R1", "R2", "DESIGN", "PLAN", "R3"]),
    reason: NonEmptyNoNulStringSchema,
  }),
]);
export type StageDecision = Readonly<z.infer<typeof StageDecisionSchema>>;

const HumanStageDecisionSchema = z.discriminatedUnion("tag", [
  z.strictObject({ tag: z.literal("START_RESEARCH") }),
  z.strictObject({
    tag: z.literal("ACCEPT"),
    completion: StageCompletionSchema,
    target: z.union([
      z.strictObject({ tag: z.literal("PROPOSAL"), proposalEventId: RunEventIdSchema }),
      z.strictObject({ tag: z.literal("ARTIFACT"), artifactRefId: ArtifactRefIdSchema }),
    ]),
  }),
  StageDecisionSchema.options[1],
]);

// P6 §18: the exact owned stage-decision command body. The guard fields bind
// the command to one exact current pre-signoff owner before any effect.
export const StageDecisionCommandBodySchema = z
  .strictObject({
    expectedStage: z.enum([
      "IDEA",
      "R1",
      "R2",
      "DESIGN",
      "PLAN",
      "R3",
      "AWAITING_SIGNOFF",
      "EXECUTION",
      "AWAITING_ACCEPTANCE",
    ]),
    expectedApprovalId: ApprovalIdSchema.nullable().default(null),
    expectedDecisionSequence: z.number().int().nonnegative(),
    expectedSourceSha256: Sha256Schema,
    expectedRunId: RunIdSchema.nullable(),
    expectedRunEventSequence: z.number().int().nonnegative(),
    decision: HumanStageDecisionSchema,
  })
  .refine(
    (command) => command.expectedRunId !== null || command.expectedRunEventSequence === 0,
    "a decision without a Run requires sequence zero",
  )
  .refine(
    (command) =>
      (command.expectedStage !== "EXECUTION" && command.expectedStage !== "AWAITING_ACCEPTANCE") ||
      (command.decision.tag === "RETURN" && command.expectedApprovalId !== null),
    "signed human Return requires its exact Approval identity",
  );
export const StageDecisionCommandSchema = StageDecisionCommandBodySchema;
export type StageDecisionCommand = Readonly<z.infer<typeof StageDecisionCommandBodySchema>>;

export const ReadinessRepairCommandSchema = z.strictObject({
  expectedStage: z.literal("R3"),
  expectedDecisionSequence: z.number().int().nonnegative(),
  expectedSourceSha256: Sha256Schema,
  expectedRunId: RunIdSchema,
  expectedRunEventSequence: z.number().int().positive(),
  proposalEventId: RunEventIdSchema,
  revisionSha256: Sha256Schema,
});
export type ReadinessRepairCommand = Readonly<z.infer<typeof ReadinessRepairCommandSchema>>;

export const WorkItemDecisionSchema = z.strictObject({
  id: RunEventIdSchema,
  workItemId: WorkItemIdSchema,
  sequence: z.number().int().positive(),
  occurredAt: IsoDateTimeSchema,
  sourceSha256: Sha256Schema,
  event: z.discriminatedUnion("tag", [
    z.strictObject({
      tag: z.literal("STAGE_DECISION_RECORDED"),
      owningStage: z.enum([
        "IDEA",
        "R1",
        "R2",
        "DESIGN",
        "PLAN",
        "R3",
        "AWAITING_SIGNOFF",
        "EXECUTION",
        "AWAITING_ACCEPTANCE",
      ]),
      decision: HumanStageDecisionSchema,
      stageRunEntry: z.literal(true).optional(),
    }),
    z.strictObject({
      tag: z.literal("READINESS_REPAIR_RECORDED"),
      proposalEventId: RunEventIdSchema,
      consentEventId: RunEventIdSchema,
      revisionSha256: Sha256Schema,
      members: z
        .array(
          z.strictObject({
            owner: editOwner,
            revalidate: z.literal(true).optional(),
            artifactRefId: ArtifactRefIdSchema,
            postimageSha256: Sha256Schema,
          }),
        )
        .min(1)
        .max(4)
        .readonly(),
    }),
    z.strictObject({
      tag: z.literal("HISTORICAL_EVIDENCE"),
      runId: RunIdSchema,
      evidence: z.array(EvidenceRefSchema).min(1).readonly(),
    }),
  ]),
});
export type WorkItemDecision = Readonly<z.infer<typeof WorkItemDecisionSchema>>;

export const StageDocumentInitCommandSchema = z.strictObject({
  expectedStage: z.enum(["R1", "R2", "DESIGN", "PLAN", "R3"]),
  expectedSourceSha256: Sha256Schema,
  expectedDecisionSequence: z.number().int().nonnegative(),
});
export type StageDocumentInitCommand = Readonly<z.infer<typeof StageDocumentInitCommandSchema>>;

const evidenceArray = z.array(EvidenceRefSchema).readonly();
const ContinuationFailureSummarySchema = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !value.includes("\0"), "continuation summary must not contain NUL");

const StageEntryCauseSchema = z.discriminatedUnion("tag", [
  z.strictObject({
    tag: z.literal("CONFORMANCE"),
    completionEventId: RunEventIdSchema,
    conformanceEventId: RunEventIdSchema,
  }),
  z.strictObject({ tag: z.literal("CONFORMANCE_RETURN"), failureEventId: RunEventIdSchema, evidence: evidenceArray }),
  z.strictObject({ tag: z.literal("RETURN"), decisionEventId: RunEventIdSchema }),
  z.strictObject({
    tag: z.literal("SOURCE_CHANGED"),
    priorSourceSha256: Sha256Schema,
    sourceSha256: Sha256Schema,
    saveRequestEventId: RunEventIdSchema.nullable(),
  }),
  z.strictObject({
    tag: z.literal("ARTIFACT_CHANGED"),
    priorArtifactRefId: ArtifactRefIdSchema,
    artifactRefId: ArtifactRefIdSchema,
    saveRequestEventId: RunEventIdSchema.nullable(),
  }),
  z.strictObject({
    tag: z.literal("AUTHORITY_CHANGED"),
    dispositionEventId: RunEventIdSchema.nullable(),
    evidence: evidenceArray,
  }),
  z.strictObject({
    tag: z.literal("SIGNED_RETURN"),
    approvalId: ApprovalIdSchema,
    reason: z.enum([
      "SPEC_INVALID",
      "SCOPE_BREACH",
      "GOVERNANCE_BREACH",
      "BLOCKED_FOR_REANALYSIS",
      "APPROVAL_STALE",
      "EXHAUSTED_ENTITLEMENT",
      "CANDIDATE_PROOF_UNAVAILABLE",
      "NO_OP_CHALLENGE",
      "SOURCE_AUTHORITY_CHANGED",
    ]),
    controllingRunEventId: RunEventIdSchema.nullable(),
    candidateReviewEventId: CandidateReviewEventIdSchema.nullable(),
    evidence: evidenceArray,
  }),
]);
const StageContinuationOperationSchema = z.discriminatedUnion("tag", [
  z.strictObject({ tag: z.literal("ENTRY"), entryEventId: RunEventIdSchema }),
  z.strictObject({ tag: z.literal("ACCEPT"), decisionEventId: RunEventIdSchema }),
  z.strictObject({ tag: z.literal("LINKED"), predecessorRunId: RunIdSchema, predecessorEventId: RunEventIdSchema }),
]);

// §40.3 additive terminal provider action and its coordinator-only result.
// The result is a union of strict objects rather than a merged loose object so
// each discriminant carries exactly its own fields under the canonical grammar.
const OperationRequestedSchema = z.strictObject({
  tag: z.literal("OPERATION_REQUESTED"),
  operationId: OperationIdSchema,
  operationClass: OperationClassificationSchema,
});
export type OperationRequestedPayload = Readonly<z.infer<typeof OperationRequestedSchema>>;

const operationResultBase = {
  tag: z.literal("OPERATION_RESULT"),
  requestEventId: RunEventIdSchema,
  operationId: OperationIdSchema,
  evidence: evidenceArray,
} as const;

const OperationResultSchema = z.union([
  z.strictObject({ ...operationResultBase, result: z.literal("EXECUTED"), exitCode: z.number() }),
  z.strictObject({
    ...operationResultBase,
    result: z.literal("NOT_EXECUTED"),
    reason: z.enum(["PRECONDITION", "ALREADY_APPLIED"]),
  }),
  z.strictObject({
    ...operationResultBase,
    result: z.literal("NOT_EXECUTED"),
    reason: z.literal("CONFLICT"),
    competingRequestEventId: RunEventIdSchema,
  }),
  z.strictObject({ ...operationResultBase, result: z.literal("INTERRUPTED") }),
]);
export type OperationResultPayload = Readonly<z.infer<typeof OperationResultSchema>>;

const RunEventPayloadBaseSchema = z.union([
  z.strictObject({
    tag: z.literal("STAGE_STARTED"),
    stage: WorkStageSchema,
    mode: RunModeSchema,
    contextHash: Sha256Schema,
    continuedFromRunId: RunIdSchema.optional(),
    acceptedDecisionEventId: RunEventIdSchema.optional(),
    humanDecisionId: RunEventIdSchema.optional(),
    reassessmentReceiptId: RunEventIdSchema.optional(),
    entryEventId: RunEventIdSchema.nullable(),
    initialEntry: z.boolean(),
  }),
  z.strictObject({
    tag: z.literal("STAGE_ENTRY_RECORDED"),
    previousEntryEventId: RunEventIdSchema.nullable(),
    from: WorkStageSchema,
    to: UpstreamReturnStageSchema,
    cause: StageEntryCauseSchema,
  }),
  z.strictObject({
    tag: z.literal("STAGE_SAVE_REQUESTED"),
    entryEventId: RunEventIdSchema.nullable(),
    owningStage: z.enum(["R1", "R2", "DESIGN", "PLAN", "R3", "AWAITING_SIGNOFF"]),
    target: z.discriminatedUnion("tag", [
      z.strictObject({ tag: z.literal("SOURCE") }),
      z.strictObject({ tag: z.literal("ARTIFACT"), artifactRefId: ArtifactRefIdSchema }),
    ]),
    baseSha256: Sha256Schema,
    postimageSha256: Sha256Schema,
    expectedRunId: RunIdSchema.nullable(),
    expectedRunEventSequence: z.number().int().nonnegative(),
    discardProposalEventId: RunEventIdSchema.nullable(),
  }),
  z.strictObject({ tag: z.literal("STAGE_SAVE_ABORTED"), requestEventId: RunEventIdSchema }),
  z.strictObject({ tag: z.literal("STAGE_SAVE_COMPLETED"), requestEventId: RunEventIdSchema }),
  z.strictObject({
    tag: z.literal("STAGE_CONTINUATION_HELD"),
    operation: StageContinuationOperationSchema,
    classification: z.enum(["PRECONDITION_FAILED", "ENVIRONMENT_BLOCKED"]),
    detail: NonEmptyNoNulStringSchema,
    evidence: evidenceArray,
  }),
  z.strictObject({ tag: z.literal("STAGE_CONTINUATION_RESUMED"), holdEventId: RunEventIdSchema }),
  z.strictObject({
    tag: z.literal("STAGE_STARTED"),
    stage: WorkStageSchema,
    mode: RunModeSchema,
    contextHash: Sha256Schema,
    continuedFromRunId: RunIdSchema.optional(),
  }),
  // Current encoding: the internally admitted conformance turn binds the exact
  // human decision it continues. Retained historical STAGE_STARTED omits it.
  z.strictObject({
    tag: z.literal("STAGE_STARTED"),
    stage: WorkStageSchema,
    mode: RunModeSchema,
    contextHash: Sha256Schema,
    continuedFromRunId: RunIdSchema,
    acceptedDecisionEventId: RunEventIdSchema,
  }),
  z.strictObject({ tag: z.literal("AGENT_MESSAGE_FINAL"), text: z.string(), evidence: evidenceArray }),
  z.strictObject({
    tag: z.literal("HUMAN_INPUT_REQUESTED"),
    category: HumanInputCategorySchema,
    question: z.string(),
    scopeEvidence: scopeEvidence.optional(),
  }),
  z.strictObject({
    tag: z.literal("HUMAN_INPUT_RECEIVED"),
    requestEventId: RunEventIdSchema.nullable(),
    text: z.string(),
  }),
  z.strictObject({
    tag: z.literal("AGENT_ACTIVITY_RECORDED"),
    category: AgentActivityCategorySchema,
    summary: AgentActivitySummarySchema,
    resource: AgentActivityResourceSchema,
  }),
  ArtifactProposalCreatedContentSchema,
  z.strictObject({ tag: z.literal("HISTORICAL_EVIDENCE"), evidence: z.array(EvidenceRefSchema).min(1).readonly() }),
  z.strictObject({
    tag: z.literal("READINESS_FINDINGS_ACCEPTED"),
    proposalEventId: RunEventIdSchema,
    revisionSha256: Sha256Schema,
    expectedRunEventSequence: z.number().int().positive(),
    expectedDecisionSequence: z.number().int().nonnegative(),
    expectedSourceSha256: Sha256Schema,
  }),
  z.strictObject({
    tag: z.literal("ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"),
    proposalEventId: RunEventIdSchema,
    consentEventId: RunEventIdSchema,
    registration: registrationIntent.optional(),
    stageDecisionEventId: z.null(),
    members: z
      .array(
        z.strictObject({ owner: editOwner, baseGitMode: z.enum(["100644", "100755"]), postimageSha256: Sha256Schema }),
      )
      .min(1)
      .max(4)
      .readonly(),
  }),
  // Current encoding binds the durable intent to the exact human decision
  // (or null for separately consented GOVERNANCE material).
  z.strictObject({
    tag: z.literal("ARTIFACT_PROPOSAL_ADOPTION_REQUESTED"),
    proposalEventId: RunEventIdSchema,
    registration: registrationIntent.optional(),
    baseGitMode: z.enum(["100644", "100755"]).nullable(),
    postimageSha256: Sha256Schema,
    stageDecisionEventId: RunEventIdSchema.nullable(),
  }),
  z
    .strictObject({
      tag: z.literal("ARTIFACT_PROPOSAL_DISPOSITIONED"),
      proposalEventId: RunEventIdSchema,
      disposition: ProposalDispositionSchema,
      adoptedArtifactRefId: ArtifactRefIdSchema.nullable(),
    })
    .superRefine((value, ctx) => {
      if ((value.disposition === "ADOPTED") !== (value.adoptedArtifactRefId !== null)) {
        ctx.addIssue({ code: "custom", message: "proposal disposition and adoptedArtifactRefId must agree" });
      }
    }),
  z.strictObject({
    tag: z.literal("STAGE_COMPLETED"),
    completion: StageCompletionSchema,
    artifactRefIds: z.array(ArtifactRefIdSchema).readonly(),
  }),
  // Nonterminal typed outcome proposed by the provider before human consent.
  z.strictObject({ tag: z.literal("STAGE_OUTCOME_PROPOSED"), completion: StageCompletionSchema }),
  // Human-command-owned progression decision; never provider-emittable.
  z.strictObject({
    tag: z.literal("STAGE_DECISION_RECORDED"),
    owningStage: z.enum(["R1", "R2", "DESIGN", "PLAN", "R3", "AWAITING_SIGNOFF"]),
    decision: StageDecisionSchema,
  }),
  z.strictObject({ tag: z.literal("STAGE_BLOCKED"), reason: z.string(), owningStage: WorkStageSchema }),
  z.strictObject({ tag: z.literal("TASK_ALREADY_SATISFIED"), summary: z.string().min(1) }),
  z.strictObject({
    tag: z.literal("CONFORMANCE_PASSED"),
    stage: WorkStageSchema,
    outputArtifactRefIds: z.array(ArtifactRefIdSchema).readonly(),
    contextHash: Sha256Schema,
    evidence: evidenceArray,
    // Optional durable link to the in-place readiness repair receipt that
    // produced the conformed output; null/absent for ordinary conformance.
    repairReceiptEventId: RunEventIdSchema.nullable().optional(),
  }),
  z.strictObject({
    tag: z.literal("CONFORMANCE_FAILED"),
    stage: WorkStageSchema,
    defectiveLayer: AuthorityLayerSchema.nullable(),
    summary: z.string(),
    evidence: evidenceArray,
  }),
  z.strictObject({ tag: z.literal("PROVIDER_DIAGNOSTICS_RECORDED"), evidence: evidenceArray }),
  z.strictObject({
    tag: z.literal("PRODUCTIVE_INVOCATION_FAILED"),
    classification: z.enum(["PRECONDITION_FAILED", "ENVIRONMENT_BLOCKED"]),
    detail: NonEmptyNoNulStringSchema,
    evidence: evidenceArray,
  }),
  z
    .strictObject({
      tag: z.literal("EXECUTION_CONTINUATION_FAILED"),
      nextRole: z.enum(["BUILDER", "REVIEWER", "REMEDIATOR"]),
      triggerEventId: RunEventIdSchema.nullable(),
      classification: z.enum(["PRECONDITION_FAILED", "ENVIRONMENT_BLOCKED", "SPEC_INVALID", "APPROVAL_STALE"]),
      returnTo: z.enum(["R1", "R2", "DESIGN", "PLAN", "R3"]).nullable(),
      summary: ContinuationFailureSummarySchema,
      evidence: evidenceArray,
    })
    .superRefine((value, ctx) => {
      if ((value.nextRole === "BUILDER") !== (value.triggerEventId === null)) {
        ctx.addIssue({
          code: "custom",
          message: "BUILDER continuation failure requires a null trigger and later roles require a trigger",
        });
      }
      if (
        (value.classification === "PRECONDITION_FAILED" || value.classification === "ENVIRONMENT_BLOCKED") &&
        value.returnTo !== null
      ) {
        ctx.addIssue({
          code: "custom",
          message: `${value.classification} continuation failure cannot return upstream`,
        });
      }
      if (value.classification === "SPEC_INVALID" && value.returnTo !== "PLAN") {
        ctx.addIssue({
          code: "custom",
          message: "SPEC_INVALID continuation failure must return to PLAN",
        });
      }
      if (value.classification === "APPROVAL_STALE" && value.returnTo === null) {
        ctx.addIssue({
          code: "custom",
          message: "APPROVAL_STALE continuation failure requires a material owner",
        });
      }
    }),
  z.strictObject({ tag: z.literal("PROVIDER_FAILED"), detail: z.string(), evidence: evidenceArray }),
  z.strictObject({ tag: z.literal("GATE_CHECKPOINT_REQUESTED"), gateId: GateIdSchema }),
  OperationRequestedSchema,
  OperationResultSchema,
  z.strictObject({ tag: z.literal("GATE_PASSED"), gateId: GateIdSchema, evidence: evidenceArray }),
  z.strictObject({
    tag: z.literal("GATE_FAILED"),
    gateId: GateIdSchema,
    classification: ValidationClassificationSchema,
    evidence: evidenceArray,
  }),
  z
    .strictObject({
      tag: z.literal("REVIEW_PASSED"),
      minimumChange: z.enum(["MINIMUM_SUFFICIENT", "CHANGE_BLOAT"]).optional(),
      minimumChangeSummary: z.string().min(1).nullable().optional(),
      qaAssessments: qaAssessments.optional(),
      // §40.3 flat exact proof-event citations; historical events omit it.
      criterionProofCitations: CriterionProofCitationsSchema.optional(),
      evidence: evidenceArray,
    })
    .superRefine((value, ctx) => {
      const historical = value.minimumChange === undefined && value.minimumChangeSummary === undefined;
      if (historical) return;
      if (value.minimumChange === undefined || value.minimumChangeSummary === undefined) {
        ctx.addIssue({
          code: "custom",
          message: "REVIEW_PASSED minimum-change fields must be supplied together",
        });
        return;
      }
      if (value.minimumChange === "MINIMUM_SUFFICIENT" && value.minimumChangeSummary !== null) {
        ctx.addIssue({
          code: "custom",
          message: "MINIMUM_SUFFICIENT requires null minimumChangeSummary",
        });
      }
      if (
        value.minimumChange === "CHANGE_BLOAT" &&
        (value.minimumChangeSummary === null || value.minimumChangeSummary.trim().length === 0)
      ) {
        ctx.addIssue({
          code: "custom",
          message: "CHANGE_BLOAT requires a non-empty minimumChangeSummary",
        });
      }
    }),
  z.strictObject({
    tag: z.literal("REVIEW_FAILED"),
    classification: z.literal("REVIEW_FAILURE"),
    summary: z.string(),
    qaAssessments: qaAssessments.optional(),
    evidence: evidenceArray,
  }),
  z.strictObject({
    tag: z.literal("REVIEW_FAILED"),
    classification: z.literal("BLOCKED_FOR_REANALYSIS"),
    returnTo: z.enum(["R1", "R2", "DESIGN", "PLAN"]),
    summary: z.string(),
    qaAssessments: qaAssessments.optional(),
    evidence: evidenceArray,
  }),
  z.strictObject({ tag: z.literal("VALIDATION_PASSED"), stage: ValidationStageSchema, evidence: evidenceArray }),
  z.strictObject({
    tag: z.literal("VALIDATION_FAILED"),
    stage: ValidationStageSchema,
    classification: z.enum([
      "TEST_FAILURE",
      "REVIEW_FAILURE",
      "SPEC_INVALID",
      "PRECONDITION_FAILED",
      "APPROVAL_STALE",
      "SCOPE_BREACH",
      "GOVERNANCE_BREACH",
      "CHANGE_BLOAT",
      "ENVIRONMENT_BLOCKED",
      "PROVIDER_FAILURE",
      "BLOCKED_FOR_REANALYSIS",
    ]),
    summary: z.string(),
    evidence: evidenceArray,
  }),
  z.strictObject({
    tag: z.literal("CANDIDATE_STATE_RECORDED"),
    patch: EvidenceRefSchema,
    changedPaths: z
      .array(RepositoryPathSchema)
      .refine(
        (paths) => unique(paths) && paths.every((path, index) => index === 0 || paths[index - 1]! < path),
        "changedPaths must be unique and canonically sorted",
      )
      .readonly(),
  }),
  z.strictObject({
    tag: z.literal("CANDIDATE_RECORDED"),
    candidateStateEventId: RunEventIdSchema,
    validationEventIds: z
      .array(RunEventIdSchema)
      .length(8)
      .refine(unique, "validationEventIds must be unique")
      .readonly(),
  }),
  z.strictObject({
    tag: z.literal("AUTHORITY_CHANGED"),
    priorArtifactRefId: ArtifactRefIdSchema,
    newArtifactRefId: ArtifactRefIdSchema,
  }),
  z.strictObject({
    tag: z.literal("REPOSITORY_DRIFTED"),
    expectedCommit: GitCommitSchema,
    actualCommit: GitCommitSchema,
  }),
  z.strictObject({
    tag: z.literal("OBSERVATION_RECORDED"),
    title: z.string(),
    detail: z.string(),
    evidence: evidenceArray,
  }),
]);

export const RunEventPayloadSchema = RunEventPayloadBaseSchema.superRefine((value, ctx) => {
  if (value.tag === "ARTIFACT_PROPOSAL_CREATED") {
    const a = value.assessment;
    if (
      ((value.registration || value.registrationRequest) && value.role !== "R2" && value.role !== "R3") ||
      (value.registration && value.registrationRequest) ||
      (value.role === "R3") !== !!a ||
      (a &&
        ((a.result === "CLEAR" && a.edits.length > 0) ||
          (a.result === "CLEAR") !==
            (!a.edits.some((e) => !e.revalidate) && !value.registration && !value.registrationRequest) ||
          new Set(a.edits.map((e) => e.targetPath)).size !== a.edits.length ||
          a.edits.some(
            (edit, n) =>
              n > 0 && editOwner.options.indexOf(edit.owner) <= editOwner.options.indexOf(a.edits[n - 1].owner),
          )))
    )
      ctx.addIssue({
        code: "custom",
        message: "R3 requires one complete assessment with distinct edits in dependency order",
      });
  }
  if (
    value.tag === "STAGE_STARTED" &&
    "reassessmentReceiptId" in value &&
    value.reassessmentReceiptId &&
    (value.stage !== "R3" || value.continuedFromRunId || value.acceptedDecisionEventId || !value.humanDecisionId)
  )
    ctx.addIssue({ code: "custom", message: "invalid independent reassessment" });
  if (value.tag === "STAGE_STARTED" && "entryEventId" in value) {
    if (
      (value.initialEntry &&
        ((value.entryEventId === null && value.humanDecisionId === undefined) ||
          value.continuedFromRunId !== undefined ||
          value.acceptedDecisionEventId !== undefined)) ||
      (value.humanDecisionId !== undefined &&
        (value.entryEventId !== null || value.acceptedDecisionEventId !== undefined)) ||
      (value.acceptedDecisionEventId !== undefined && value.continuedFromRunId === undefined)
    )
      ctx.addIssue({ code: "custom", message: "contradictory stage entry admission" });
  }
  if (
    value.tag === "STAGE_SAVE_REQUESTED" &&
    (value.baseSha256 === value.postimageSha256 ||
      (value.expectedRunId === null && (value.expectedRunEventSequence !== 0 || value.discardProposalEventId !== null)))
  )
    ctx.addIssue({ code: "custom", message: "invalid stage Save custody" });
  if (value.tag === "STAGE_ENTRY_RECORDED") {
    const cause = value.cause;
    if (
      (cause.tag === "SOURCE_CHANGED" && cause.priorSourceSha256 === cause.sourceSha256) ||
      (cause.tag === "ARTIFACT_CHANGED" && cause.priorArtifactRefId === cause.artifactRefId) ||
      ((cause.tag === "AUTHORITY_CHANGED" || cause.tag === "CONFORMANCE_RETURN") && cause.evidence.length === 0) ||
      (cause.tag === "SIGNED_RETURN" &&
        cause.controllingRunEventId === null &&
        cause.candidateReviewEventId === null &&
        cause.evidence.length === 0)
    )
      ctx.addIssue({ code: "custom", message: "stage entry requires positive causal evidence" });
  }
  if (
    value.tag === "VALIDATION_FAILED" &&
    value.classification === "PRECONDITION_FAILED" &&
    value.summary.length === 0
  ) {
    ctx.addIssue({ code: "custom", message: "PRECONDITION_FAILED requires a non-empty summary" });
  }
});

export type RunEventPayloadTag = RunEventPayload["tag"];

export const evidenceRefsInPayload = (event: RunEventPayload): readonly EvidenceRef[] => {
  if (event.tag === "REVIEW_PASSED" || event.tag === "REVIEW_FAILED") {
    return [...event.evidence, ...(event.qaAssessments ?? []).flatMap((assessment) => assessment.evidence)];
  }
  if ("evidence" in event && Array.isArray(event.evidence)) return event.evidence;
  if (event.tag === "STAGE_ENTRY_RECORDED" && "evidence" in event.cause) return event.cause.evidence;
  if (event.tag === "CANDIDATE_STATE_RECORDED") return [event.patch];
  return [];
};

export const RunEventSchema = z.strictObject({
  id: RunEventIdSchema,
  runId: RunIdSchema,
  sequence: z.number().int().positive(),
  occurredAt: IsoDateTimeSchema,
  event: RunEventPayloadSchema,
});

export type HumanInputCategory = z.infer<typeof HumanInputCategorySchema>;
export type ProposalDisposition = z.infer<typeof ProposalDispositionSchema>;
export type ValidationStage = z.infer<typeof ValidationStageSchema>;
export type AgentActivityCategory = z.infer<typeof AgentActivityCategorySchema>;
export type StageProviderBatchRejectionCode = z.infer<typeof StageProviderBatchRejectionCodeSchema>;
export type StageProviderBatchAdmissionDiagnostic = Readonly<
  z.infer<typeof StageProviderBatchAdmissionDiagnosticSchema>
>;
export type StageCompletion = z.infer<typeof StageCompletionSchema>;
export type RunEventPayload = z.infer<typeof RunEventPayloadSchema>;
export type RunEvent = Readonly<z.infer<typeof RunEventSchema>>;

const uniqueStringArray = <T extends z.ZodType<string>>(schema: T) =>
  z.array(schema).refine(unique, "array values must be unique").readonly();

const SignedTaskDefinitionSchema = z.strictObject({
  id: z.string(),
  objective: z.string(),
  dependsOn: uniqueStringArray(z.string()),
  scope: uniqueStringArray(RepositoryPatternSchema),
  exclusions: uniqueStringArray(RepositoryPatternSchema),
  acceptanceRefs: uniqueStringArray(AuthorityRefSchema),
  changeSurface: uniqueStringArray(ChangeSurfacePathSchema),
  gateIds: uniqueStringArray(GateIdSchema),
  // §40 additive signed carriers; absence is preserved end-to-end and keeps
  // the original §38 meaning of a historically signed task.
  operationIds: uniqueStringArray(OperationIdSchema).optional(),
  criterionProofs: z
    .array(CriterionProofBindingSchema)
    .refine(
      (bindings) => unique(bindings.map((binding) => binding.acceptanceRef)),
      "duplicate criterion proof acceptance refs",
    )
    .readonly()
    .optional(),
  authorityRefs: uniqueStringArray(AuthorityRefSchema),
  concernIds: uniqueStringArray(ConcernIdSchema),
});

export const SignedTaskBlockSchema = z
  .strictObject({
    version: z.literal(1),
    tasks: z.array(SignedTaskDefinitionSchema).readonly(),
  })
  .superRefine((value, ctx) => {
    const ids = value.tasks.map((task) => task.id);
    if (!unique(ids)) {
      ctx.addIssue({ code: "custom", message: "task ids must be unique" });
      return;
    }
    const known = new Set(ids);
    for (const task of value.tasks) {
      for (const dependency of task.dependsOn) {
        if (!known.has(dependency)) {
          ctx.addIssue({ code: "custom", message: `task ${task.id} has non-local dependency ${dependency}` });
        }
        if (dependency === task.id) {
          ctx.addIssue({ code: "custom", message: `task ${task.id} depends on itself` });
        }
      }
    }
    const edges = new Map(value.tasks.map((task) => [task.id, task.dependsOn] as const));
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const visit = (id: string): boolean => {
      if (visiting.has(id)) return false;
      if (visited.has(id)) return true;
      visiting.add(id);
      for (const dependency of edges.get(id) ?? []) {
        if (!visit(dependency)) return false;
      }
      visiting.delete(id);
      visited.add(id);
      return true;
    };
    for (const id of ids) {
      if (!visit(id)) {
        ctx.addIssue({ code: "custom", message: "task dependencies must be acyclic" });
        break;
      }
    }
  });

export const SignedTaskBlockJsonSchemaText = JSON.stringify(
  z.toJSONSchema(SignedTaskBlockSchema, { unrepresentable: "any" }),
);

export type SignedTaskDefinition = Readonly<z.infer<typeof SignedTaskDefinitionSchema>>;
export type SignedTaskBlock = Readonly<z.infer<typeof SignedTaskBlockSchema>>;

export const SignoffPackageSchema = z.strictObject({
  baselineCommit: GitCommitSchema,
  packageHash: Sha256Schema,
  sourceSha256: Sha256Schema,
  taskBlock: SignedTaskBlockSchema,
});

export type SignoffPackage = Readonly<z.infer<typeof SignoffPackageSchema>>;

const authorityShape = {
  p1: z.array(RepositoryPatternSchema).readonly(),
  p2: z.array(RepositoryPatternSchema).readonly(),
  p3: z.array(RepositoryPatternSchema).readonly(),
  p4: z.array(RepositoryPatternSchema).readonly(),
  p5: z.array(RepositoryPatternSchema).readonly(),
  p6: z.array(RepositoryPatternSchema).readonly(),
} as const;

const precedenceShape = {
  p1: z.array(RepositoryPathSchema).readonly().optional(),
  p2: z.array(RepositoryPathSchema).readonly().optional(),
  p3: z.array(RepositoryPathSchema).readonly().optional(),
  p4: z.array(RepositoryPathSchema).readonly().optional(),
  p5: z.array(RepositoryPathSchema).readonly().optional(),
  p6: z.array(RepositoryPathSchema).readonly().optional(),
} as const;

export const DefaultRuleIdSchema = z.enum(defaultRuleIds);
export type DefaultRuleId = z.infer<typeof DefaultRuleIdSchema>;

const GovernanceRuleSchema = z.strictObject({
  defaultRuleId: DefaultRuleIdSchema,
  source: RepositoryPathSchema,
  authorityRef: AuthorityRefSchema,
  gates: z.array(GateIdSchema).refine(unique, "duplicate governance gates").readonly(),
});

const GovernanceFitnessSchema = z.partialRecord(
  DefaultRuleIdSchema,
  z.array(GateIdSchema).refine(unique, "duplicate governance fitness gates").readonly(),
);

const ConcernSchema = z.strictObject({
  authority: z.array(RepositoryPatternSchema).readonly(),
  paths: z.array(RepositoryPatternSchema).readonly(),
  gates: z.array(GateIdSchema).refine(unique, "duplicate concern gates").readonly(),
});

const VerificationSchema = z.strictObject({
  argv: z.array(z.string()).min(1).readonly(),
  cwd: RepositoryPathSchema.default("."),
  timeoutSeconds: z.number().int().min(1).max(86400),
  inheritEnv: z
    .array(z.string().regex(envNamePattern))
    .refine(unique, "duplicate inherited environment names")
    .readonly(),
  materialRefs: z.array(RepositoryPatternSchema).readonly(),
});

// §40.1 signed operation declaration. Array-form argv only: no shell,
// command, script or interpolation field exists, and strictObject refuses any
// such unknown field at ingress. Shared/external effects require the paired
// effectKey/observeOperationId and a signed READ_ONLY observer; the
// shared-vs-workspace-resource judgment itself stays in signed admission.
const OperationSchema = z
  .strictObject({
    argv: z.array(z.string().min(1)).min(1).readonly(),
    cwd: RepositoryPathSchema.default("."),
    timeoutSeconds: z.number().int().min(1).max(86400),
    inheritEnv: z
      .array(z.string().regex(envNamePattern))
      .refine(unique, "duplicate inherited environment names")
      .readonly(),
    outputPaths: z.array(RepositoryPathSchema).refine(unique, "duplicate output paths").readonly().optional(),
    materialRefs: z.array(RepositoryPatternSchema).refine(unique, "duplicate material refs").readonly().default([]),
    classification: OperationClassificationSchema,
    effectKey: EffectKeySchema.optional(),
    observeOperationId: OperationIdSchema.optional(),
    rollbackOperationId: OperationIdSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const hasEffectKey = value.effectKey !== undefined;
    const hasObserver = value.observeOperationId !== undefined;
    if (hasEffectKey !== hasObserver) {
      ctx.addIssue({
        code: "custom",
        message: "effectKey and observeOperationId must be declared together or both be absent",
      });
    }
    if (value.classification === "READ_ONLY" && (hasEffectKey || hasObserver)) {
      ctx.addIssue({
        code: "custom",
        message: "READ_ONLY operations cannot declare effectKey or observeOperationId",
      });
    }
  });
export type Operation = Readonly<z.infer<typeof OperationSchema>>;

const ProjectWorkItemsRootSchema = RepositoryPathSchema.refine(
  (value) => value !== "." && value !== ".git" && !value.startsWith(".git/"),
  "workItems.root must be a repository-contained non-Git directory",
);

export const ProjectWorkItemsSchema = z.strictObject({
  root: ProjectWorkItemsRootSchema.default("docs/order/work-items"),
});

const AuthorityRefListSchema = z.array(AuthorityRefSchema).refine(unique, "duplicate authority refs").readonly();

export const ProjectManifestSchema = z
  .strictObject({
    version: z.literal(1),
    projectId: ProjectIdSchema,
    authority: z.strictObject(authorityShape),
    refs: z.record(AuthorityRefSchema, RepositoryPathSchema).optional().default({}),
    stageAuthorityRefs: z
      .strictObject({
        R1: AuthorityRefListSchema.optional(),
        R2: AuthorityRefListSchema.optional(),
        DESIGN: AuthorityRefListSchema.optional(),
        PLAN: AuthorityRefListSchema.optional(),
        R3: AuthorityRefListSchema.optional(),
      })
      .optional()
      .default({}),
    refDependencies: z.record(AuthorityRefSchema, AuthorityRefListSchema).optional().default({}),
    precedence: z.strictObject(precedenceShape).optional().default({}),
    governance: z
      .strictObject({
        overrides: z.array(GovernanceRuleSchema).readonly().optional().default([]),
        extensions: z.array(GovernanceRuleSchema).readonly().optional().default([]),
        fitness: GovernanceFitnessSchema.optional().default({}),
      })
      .optional()
      .default({ overrides: [], extensions: [], fitness: {} }),
    concerns: z.record(ConcernIdSchema, ConcernSchema).optional().default({}),
    verification: z.record(GateIdSchema, VerificationSchema).optional().default({}),
    // §40 additive operation registry; record keys are inherently unique and
    // the empty default keeps every historical manifest byte-compatible.
    operations: z.record(OperationIdSchema, OperationSchema).optional().default({}),
    workItems: ProjectWorkItemsSchema.optional().default({ root: "docs/order/work-items" }),
  })
  .superRefine((value, ctx) => {
    // Existence of stage/dependency refs is resolved against the admitted
    // combined sources at productive admission, never by the structural grammar.
    const overrideIds = value.governance.overrides.map((rule) => rule.defaultRuleId);
    if (!unique(overrideIds)) {
      ctx.addIssue({ code: "custom", message: "duplicate governance override defaultRuleId" });
    }
    for (const [layer, paths] of Object.entries(value.precedence)) {
      if (paths && !unique(paths)) {
        ctx.addIssue({ code: "custom", message: `duplicate precedence path in ${layer}` });
      }
    }
  });

export type ProjectWorkItems = Readonly<z.infer<typeof ProjectWorkItemsSchema>>;
export type ProjectManifest = Readonly<z.infer<typeof ProjectManifestSchema>>;
export type GovernanceRule = Readonly<z.infer<typeof GovernanceRuleSchema>>;
export type Concern = Readonly<z.infer<typeof ConcernSchema>>;
export type Verification = Readonly<z.infer<typeof VerificationSchema>>;

// --- Governed application-wide workflow prompts and discipline skills (F05/D05.3a) ---
// Managed instruction text is methodology, never canonical authority or a provider
// tool/permission grant. It is validated with the same strict P6 discipline as
// canonical contracts and stored as one complete, atomically saved document.

const InstructionMarkdownSchema = z
  .string()
  .min(1)
  .refine(
    (value) => value.trim().length > 0 && !value.includes("\0"),
    "method markdown must be nonblank UTF-8 without NUL",
  );

export const InstructionSkillSchema = z.strictObject({
  id: NonEmptyNoNulStringSchema,
  name: NonEmptyNoNulStringSchema,
  markdown: InstructionMarkdownSchema,
});

// D05.3a: v1 skills are LOCAL by construction; v2 skills carry a closed origin
// referring either to a locally authored resource or to an immutable packaged
// curated source record. No origin bag, vendor object or runtime fetch.
export const InstructionSkillOriginSchema = z.union([
  z.strictObject({ kind: z.literal("LOCAL") }),
  z.strictObject({ kind: z.literal("CURATED"), sourceId: NonEmptyNoNulStringSchema }),
]);
export type InstructionSkillOrigin = Readonly<z.infer<typeof InstructionSkillOriginSchema>>;
export const InstructionSkillV2Schema = InstructionSkillSchema.extend({
  origin: InstructionSkillOriginSchema,
});

export const InstructionPromptSchema = z.strictObject({
  id: NonEmptyNoNulStringSchema,
  name: NonEmptyNoNulStringSchema,
  markdown: InstructionMarkdownSchema,
});

export const InstructionConditionalSchema = z.strictObject({
  skillId: NonEmptyNoNulStringSchema,
  projectId: ProjectIdSchema,
  concernId: ConcernIdSchema,
});

export const InstructionStageSchema = z.enum(["R1", "R2", "DESIGN", "PLAN", "R3", "EXECUTION"]);
export type InstructionStage = z.infer<typeof InstructionStageSchema>;
export const InstructionRoleSchema = RunRoleSchema;

/** Origin of an effective instruction model: centralized default or explicit per-assignment entry. */
export const InstructionModelOriginSchema = z.enum(["INHERITED", "ASSIGNMENT"]);
export type InstructionModelOrigin = z.infer<typeof InstructionModelOriginSchema>;
/**
 * P6 §35.12 Project-scoped productive origins. A new Run binds only the exact
 * Project's assignment model or that same Project's default model.
 */
export const ProjectMethodOriginSchema = z.enum(["PROJECT_ASSIGNMENT", "PROJECT_DEFAULT"]);
export type ProjectMethodOrigin = z.infer<typeof ProjectMethodOriginSchema>;

export const InstructionAssignmentSchema = z.strictObject({
  kind: WorkItemKindSchema,
  stage: InstructionStageSchema,
  role: InstructionRoleSchema,
  qa: z.boolean(),
  promptId: NonEmptyNoNulStringSchema,
  required: z.array(NonEmptyNoNulStringSchema).refine(unique, "duplicate required skill").readonly(),
  conditional: z.array(InstructionConditionalSchema).readonly(),
});

type InstructionKeyTuple = Readonly<{
  kind: z.infer<typeof WorkItemKindSchema>;
  stage: z.infer<typeof InstructionStageSchema>;
  role: z.infer<typeof InstructionRoleSchema>;
  qa: boolean;
}>;

export const instructionAssignmentKey = (a: InstructionKeyTuple): string =>
  `${a.kind}/${a.stage}/${a.role}/${a.qa ? "QA" : "ORDINARY"}`;

/** One optional closed per-assignment model entry; key tuple matches an existing D05.7 assignment. */
export const InstructionAssignmentModelRefSchema = z.strictObject({
  kind: WorkItemKindSchema,
  stage: InstructionStageSchema,
  role: InstructionRoleSchema,
  qa: z.boolean(),
  model: OpenCodeModelRefSchema,
});
export type InstructionAssignmentModelRef = Readonly<z.infer<typeof InstructionAssignmentModelRefSchema>>;

export type InstructionSkill = Readonly<z.infer<typeof InstructionSkillSchema>>;
export type InstructionSkillV2 = Readonly<z.infer<typeof InstructionSkillV2Schema>>;
export type InstructionPrompt = Readonly<z.infer<typeof InstructionPromptSchema>>;
export type InstructionAssignment = Readonly<z.infer<typeof InstructionAssignmentSchema>>;

// P6 §35.12: an exact conditional is either a Project-only pair or a
// manifest-concern triple. Both are part of the current v3 grammar.
export const ProjectOnlyConditionalSchema = z.strictObject({
  skillId: NonEmptyNoNulStringSchema,
  projectId: ProjectIdSchema,
});
export type ProjectOnlyConditional = Readonly<z.infer<typeof ProjectOnlyConditionalSchema>>;
export const InstructionConditionalV3Schema = z.union([InstructionConditionalSchema, ProjectOnlyConditionalSchema]);
export type InstructionConditionalV3 = Readonly<z.infer<typeof InstructionConditionalV3Schema>>;
export const InstructionAssignmentV3Schema = InstructionAssignmentSchema.extend({
  conditional: z.array(InstructionConditionalV3Schema).readonly(),
});
export type InstructionAssignmentV3 = Readonly<z.infer<typeof InstructionAssignmentV3Schema>>;

/** One exact Project's editable Markdown override; the shared definition is never mutated. */
export const InstructionOverrideTextSchema = z.strictObject({
  id: NonEmptyNoNulStringSchema,
  markdown: InstructionMarkdownSchema,
});
export type InstructionOverrideText = Readonly<z.infer<typeof InstructionOverrideTextSchema>>;

/** One exact Project's expected-SHA-protected productive workflow row (§35.12). */
export const ProjectWorkflowSettingsSchema = z.strictObject({
  projectId: ProjectIdSchema,
  repositoryRoot: AbsoluteDirectoryPathSchema,
  defaultModel: OpenCodeModelRefSchema.nullable(),
  assignmentOverrides: z.array(InstructionAssignmentV3Schema).readonly(),
  assignmentModels: z.array(InstructionAssignmentModelRefSchema).readonly(),
  promptOverrides: z.array(InstructionOverrideTextSchema).readonly(),
  skillOverrides: z.array(InstructionOverrideTextSchema).readonly(),
});
export type ProjectWorkflowSettings = Readonly<z.infer<typeof ProjectWorkflowSettingsSchema>>;

const refineProjectInstructionConfig = (
  value: Readonly<{
    skills: readonly z.infer<typeof InstructionSkillV2Schema>[];
    prompts: readonly z.infer<typeof InstructionPromptSchema>[];
    assignments: readonly z.infer<typeof InstructionAssignmentV3Schema>[];
    projectSettings: readonly z.infer<typeof ProjectWorkflowSettingsSchema>[];
  }>,
  ctx: z.RefinementCtx,
): void => {
  const skillIds = new Set(value.skills.map((skill) => skill.id));
  const promptIds = new Set(value.prompts.map((prompt) => prompt.id));
  if (skillIds.size !== value.skills.length) {
    ctx.addIssue({ code: "custom", message: "duplicate instruction skill id" });
  }
  if (promptIds.size !== value.prompts.length) {
    ctx.addIssue({ code: "custom", message: "duplicate instruction prompt id" });
  }
  const admittedKeys = new Set(value.assignments.map(instructionAssignmentKey));
  if (admittedKeys.size !== value.assignments.length) {
    ctx.addIssue({ code: "custom", message: "duplicate instruction assignment key" });
  }
  for (const assignment of value.assignments) {
    if (!promptIds.has(assignment.promptId)) {
      ctx.addIssue({ code: "custom", message: `unresolved step prompt ${assignment.promptId}` });
    }
    for (const id of assignment.required) {
      if (!skillIds.has(id)) ctx.addIssue({ code: "custom", message: `unresolved required skill ${id}` });
    }
  }
  for (const assignment of value.assignments)
    for (const conditional of assignment.conditional)
      if (!skillIds.has(conditional.skillId))
        ctx.addIssue({ code: "custom", message: "unresolved template conditional skill" });
  const projectIds = new Set(value.projectSettings.map((settings) => settings.projectId));
  if (projectIds.size !== value.projectSettings.length) {
    ctx.addIssue({ code: "custom", message: "duplicate projectSettings projectId" });
  }
  for (const settings of value.projectSettings) {
    const overrideKeys = settings.assignmentOverrides.map(instructionAssignmentKey);
    if (new Set(overrideKeys).size !== overrideKeys.length) {
      ctx.addIssue({ code: "custom", message: "duplicate project assignment override key" });
    }
    const modelKeys = settings.assignmentModels.map(instructionAssignmentKey);
    if (new Set(modelKeys).size !== modelKeys.length) {
      ctx.addIssue({ code: "custom", message: "duplicate project assignment model key" });
    }
    if (new Set(settings.promptOverrides.map((entry) => entry.id)).size !== settings.promptOverrides.length) {
      ctx.addIssue({ code: "custom", message: "duplicate project prompt override id" });
    }
    if (new Set(settings.skillOverrides.map((entry) => entry.id)).size !== settings.skillOverrides.length) {
      ctx.addIssue({ code: "custom", message: "duplicate project skill override id" });
    }
    for (const key of [...overrideKeys, ...modelKeys]) {
      if (!admittedKeys.has(key)) {
        ctx.addIssue({ code: "custom", message: `project key has no admitted template: ${key}` });
      }
    }
    for (const override of settings.promptOverrides)
      if (!promptIds.has(override.id)) ctx.addIssue({ code: "custom", message: "unknown Project prompt override" });
    for (const override of settings.skillOverrides)
      if (!skillIds.has(override.id)) ctx.addIssue({ code: "custom", message: "unknown Project skill override" });
    for (const assignment of settings.assignmentOverrides) {
      if (!promptIds.has(assignment.promptId)) {
        ctx.addIssue({ code: "custom", message: `unresolved project step prompt ${assignment.promptId}` });
      }
      for (const id of assignment.required) {
        if (!skillIds.has(id)) {
          ctx.addIssue({ code: "custom", message: `unresolved project required skill ${id}` });
        }
      }
      for (const conditional of assignment.conditional) {
        if (conditional.projectId !== settings.projectId) {
          ctx.addIssue({ code: "custom", message: "conditional projectId must equal the enclosing Project" });
        }
        if (!skillIds.has(conditional.skillId)) {
          ctx.addIssue({ code: "custom", message: `unresolved project conditional skill ${conditional.skillId}` });
        }
      }
    }
  }
};

/** P6 §35.12 current productive saved instruction configuration. */
export const AgentInstructionsConfigV3Schema = z
  .strictObject({
    version: z.literal(3),
    skills: z.array(InstructionSkillV2Schema).readonly(),
    prompts: z.array(InstructionPromptSchema).readonly(),
    assignments: z.array(InstructionAssignmentV3Schema).readonly(),
    projectSettings: z.array(ProjectWorkflowSettingsSchema).readonly(),
  })
  .superRefine(refineProjectInstructionConfig);
export type AgentInstructionsConfigV3 = Readonly<z.infer<typeof AgentInstructionsConfigV3Schema>>;

// D05.7: one immutable packaged source-record catalog. Records carry exact
// provenance (repository/commit/original blob/license/notices) and the exact
// effective Markdown bytes/hash. No remote fetch, arbitrary provenance or
// mutable source record is admitted.
export const CuratedSkillSourceRecordSchema = z.strictObject({
  sourceId: NonEmptyNoNulStringSchema,
  name: NonEmptyNoNulStringSchema,
  purpose: NonEmptyNoNulStringSchema,
  markdown: InstructionMarkdownSchema,
  sha256: Sha256Schema,
  repository: NonEmptyNoNulStringSchema,
  commit: GitCommitSchema,
  originalPath: NonEmptyNoNulStringSchema,
  originalBlob: GitCommitSchema,
  license: NonEmptyNoNulStringSchema,
  notices: z.array(NonEmptyNoNulStringSchema).readonly(),
  includedReferences: z
    .array(
      z.strictObject({
        path: NonEmptyNoNulStringSchema,
        blob: GitCommitSchema,
      }),
    )
    .readonly(),
  omissions: z
    .array(
      z.strictObject({
        path: NonEmptyNoNulStringSchema,
        reason: NonEmptyNoNulStringSchema,
      }),
    )
    .readonly(),
});
export type CuratedSkillSourceRecord = Readonly<z.infer<typeof CuratedSkillSourceRecordSchema>>;

export const SkillLibrarySourceCatalogSchema = z.strictObject({
  version: z.literal(1),
  records: z
    .array(CuratedSkillSourceRecordSchema)
    .min(1)
    .readonly()
    .refine((records) => unique(records.map((record) => record.sourceId)), "duplicate curated source id"),
});
export type SkillLibrarySourceCatalog = Readonly<z.infer<typeof SkillLibrarySourceCatalogSchema>>;

export const InstructionModelReadinessAssignmentSchema = z.strictObject({
  kind: WorkItemKindSchema,
  stage: InstructionStageSchema,
  role: InstructionRoleSchema,
  qa: z.boolean(),
  selectedModel: OpenCodeModelRefSchema.nullable(),
  origin: z.union([InstructionModelOriginSchema, z.literal("MISSING")]),
});

export const InstructionModelReadinessChainSchema = z.strictObject({
  workItemId: WorkItemIdSchema,
  executionTaskId: ExecutionTaskIdSchema.nullable(),
  rootRunId: RunIdSchema,
  status: RunStatusSchema,
  kind: WorkItemKindSchema,
  stage: InstructionStageSchema,
  role: InstructionRoleSchema,
  qa: z.boolean(),
  selectedModel: OpenCodeModelRefSchema.nullable(),
  origin: z.union([InstructionModelOriginSchema, z.literal("NONE")]),
  wouldUseEditedValue: z.boolean(),
});

export const InstructionModelReadinessSchema = z.strictObject({
  configuredDefault: OpenCodeModelRefSchema.nullable(),
  assignments: z.array(InstructionModelReadinessAssignmentSchema).readonly(),
  retainedChains: z.array(InstructionModelReadinessChainSchema).readonly(),
});
export type InstructionModelReadiness = Readonly<z.infer<typeof InstructionModelReadinessSchema>>;

/** The one authenticated PUT owns a whole strict v3 document plus its Settings SHA. */
export const AgentInstructionsV3PutSchema = z.strictObject({
  configuration: AgentInstructionsConfigV3Schema,
  expectedSha256: Sha256Schema,
});
export type AgentInstructionsV3Put = Readonly<z.infer<typeof AgentInstructionsV3PutSchema>>;

export const InstructionMethodSchema = z
  .strictObject({
    kind: WorkItemKindSchema,
    stage: InstructionStageSchema,
    role: InstructionRoleSchema,
    qa: z.boolean(),
    model: OpenCodeModelRefSchema.optional(),
    modelOrigin: ProjectMethodOriginSchema.optional(),
    prompt: z.strictObject({
      id: NonEmptyNoNulStringSchema,
      sha256: Sha256Schema,
      markdown: InstructionMarkdownSchema,
    }),
    skills: z
      .array(
        z.strictObject({
          id: NonEmptyNoNulStringSchema,
          sha256: Sha256Schema,
          markdown: InstructionMarkdownSchema,
          // A shared skill retains the immutable curated identity; a Project override keeps the shared skill's origin.
          origin: InstructionSkillOriginSchema.optional(),
          selection: z.enum(["REQUIRED", "CONDITIONAL"]),
          matches: z
            .array(z.strictObject({ projectId: ProjectIdSchema, concernId: ConcernIdSchema.nullable() }))
            .readonly(),
        }),
      )
      .readonly(),
  })
  .refine(
    (method) => (method.model === undefined) === (method.modelOrigin === undefined),
    "retained model and origin must be present together",
  );
export type InstructionMethod = Readonly<z.infer<typeof InstructionMethodSchema>>;

export const ProviderRequestKindSchema = z.enum(["PRODUCTIVE", "FORMAT_REPAIR"]);

const ProviderPreparedRequestV2Schema = z
  .strictObject({
    version: z.literal(2),
    runId: RunIdSchema,
    triggeringRunEventId: RunEventIdSchema,
    providerSessionId: z.string().min(1),
    promptId: z.string().min(1),
    kind: ProviderRequestKindSchema,
    rootRunId: RunIdSchema,
    bindingSha256: Sha256Schema,
    model: OpenCodeModelRefSchema.optional(),
    modelOrigin: InstructionModelOriginSchema.optional(),
    admittedModel: OpenCodeModelRefSchema,
    request: EvidenceRefSchema,
  })
  .refine(
    (value) => (value.model === undefined) === (value.modelOrigin === undefined),
    "prepared request model and origin must be present together",
  )
  .refine(
    (value) =>
      value.model === undefined ||
      (value.model.providerID === value.admittedModel.providerID && value.model.id === value.admittedModel.id),
    "admitted model must match retained selection",
  );

/** The one current produced provider prepared-request codec (v2 only). */
export const ProviderPreparedRequestSchema = ProviderPreparedRequestV2Schema;
export type ProviderPreparedRequest = Readonly<z.infer<typeof ProviderPreparedRequestSchema>>;

export const ProviderSubmissionStatusSchema = z.enum(["CONFIRMED", "UNCONFIRMED"]);

const ProviderSubmissionV2Schema = z.strictObject({
  version: z.literal(2),
  runId: RunIdSchema,
  promptId: z.string().min(1),
  status: ProviderSubmissionStatusSchema,
  preparedSha256: Sha256Schema,
});

/** The one current produced provider submission codec (v2 only). */
export const ProviderSubmissionSchema = ProviderSubmissionV2Schema;
export type ProviderSubmission = Readonly<z.infer<typeof ProviderSubmissionSchema>>;

// --- P6 §35.12: current strict Project-effective v3 method/model binding ---
// Old binding/reference bytes are protected historical evidence, never decoded
// by an ordinary runtime schema.

/** One retained v3 method bound to the exact registered Project identity. */
export const InstructionMethodV3Schema = z.strictObject({
  kind: WorkItemKindSchema,
  stage: InstructionStageSchema,
  role: InstructionRoleSchema,
  qa: z.boolean(),
  projectId: ProjectIdSchema,
  repositoryRoot: AbsoluteDirectoryPathSchema,
  concerns: z.array(ConcernIdSchema).readonly().nullable(),
  model: OpenCodeModelRefSchema,
  modelOrigin: ProjectMethodOriginSchema,
  prompt: z.strictObject({
    id: NonEmptyNoNulStringSchema,
    sha256: Sha256Schema,
    markdown: InstructionMarkdownSchema,
  }),
  skills: z
    .array(
      z.strictObject({
        id: NonEmptyNoNulStringSchema,
        sha256: Sha256Schema,
        markdown: InstructionMarkdownSchema,
        // v3 retains the immutable curated identity of a shared skill definition.
        origin: InstructionSkillOriginSchema.optional(),
        selection: z.enum(["REQUIRED", "CONDITIONAL"]),
        matches: z
          .array(z.strictObject({ projectId: ProjectIdSchema, concernId: ConcernIdSchema.nullable() }))
          .readonly(),
      }),
    )
    .readonly(),
});
export type InstructionMethodV3 = Readonly<z.infer<typeof InstructionMethodV3Schema>>;

export const InstructionBindingV3Schema = z
  .strictObject({
    version: z.literal(3),
    workItemId: WorkItemIdSchema,
    approvalId: ApprovalIdSchema.nullable(),
    executionTaskId: ExecutionTaskIdSchema.nullable(),
    runId: RunIdSchema,
    baselineCommit: GitCommitSchema,
    configurationSha256: Sha256Schema,
    projectId: ProjectIdSchema,
    repositoryRoot: AbsoluteDirectoryPathSchema,
    origin: z.enum(["NEW_STAGE", "NEW_TASK"]),
    methods: z.array(InstructionMethodV3Schema).min(1).readonly(),
  })
  .superRefine((binding, ctx) => {
    const keys = binding.methods.map(instructionAssignmentKey);
    if (new Set(keys).size !== keys.length) {
      ctx.addIssue({ code: "custom", message: "duplicate retained instruction method key" });
    }
    for (const method of binding.methods) {
      if (method.projectId !== binding.projectId || method.repositoryRoot !== binding.repositoryRoot) {
        ctx.addIssue({ code: "custom", message: "retained method must use the exact binding Project identity" });
      }
    }
  });
export type InstructionBindingV3 = Readonly<z.infer<typeof InstructionBindingV3Schema>>;

export const InstructionBindingReferenceV3Schema = z.strictObject({
  version: z.literal(3),
  runId: RunIdSchema,
  workItemId: WorkItemIdSchema,
  projectId: ProjectIdSchema,
  repositoryRoot: AbsoluteDirectoryPathSchema,
  binding: EvidenceRefSchema,
  kind: WorkItemKindSchema,
  stage: InstructionStageSchema,
  role: InstructionRoleSchema,
  qa: z.boolean(),
  model: OpenCodeModelRefSchema,
  modelOrigin: ProjectMethodOriginSchema,
});
export type InstructionBindingReferenceV3 = Readonly<z.infer<typeof InstructionBindingReferenceV3Schema>>;

/** Per-Project model readiness; a missing selection never borrows another Project's model. */
export const ProjectModelReadinessSchema = z.strictObject({
  projectId: ProjectIdSchema,
  repositoryRoot: AbsoluteDirectoryPathSchema,
  configuredDefault: OpenCodeModelRefSchema.nullable(),
  assignments: z.array(InstructionModelReadinessAssignmentSchema).readonly(),
  missing: z
    .array(
      z.strictObject({
        kind: WorkItemKindSchema,
        stage: InstructionStageSchema,
        role: InstructionRoleSchema,
        qa: z.boolean(),
      }),
    )
    .readonly(),
});
export type ProjectModelReadiness = Readonly<z.infer<typeof ProjectModelReadinessSchema>>;

/** Read-only Run provenance projection for one retained Project-effective method. */
export const RunInstructionProvenanceSchema = z.strictObject({
  runId: RunIdSchema,
  projectId: ProjectIdSchema,
  repositoryRoot: AbsoluteDirectoryPathSchema,
  configurationSha256: Sha256Schema,
  model: OpenCodeModelRefSchema,
  origin: ProjectMethodOriginSchema,
  concerns: z.array(ConcernIdSchema).readonly().nullable(),
  methodDigest: z.string().min(1),
  promptId: NonEmptyNoNulStringSchema,
  skillIds: z.array(NonEmptyNoNulStringSchema).readonly(),
});
export type RunInstructionProvenance = Readonly<z.infer<typeof RunInstructionProvenanceSchema>>;

// --- P6 §35.12: current read-only historical Run inspection carrier ---

export const HISTORICAL_PROVENANCE_PATH = EvidencePathSchema.parse("instructions/historical-provenance.v1.json");

/** Opaque locator of an original persisted EvidenceRef; never an old payload decode. */
export const HistoricalOriginalEvidenceSchema = z.strictObject({
  runId: RunIdSchema,
  kind: z.enum(["ROOT", "REFERENCE", "PREPARED", "SUBMITTED", "SESSION", "REPAIR", "DIAGNOSTIC"]),
  ref: EvidenceRefSchema,
});

export const HistoricalModelProofSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("PROVED"),
    model: OpenCodeModelRefSchema,
    source: z.enum(["PREPARED", "CONFIRMED_SESSION", "CONFIRMED_DIAGNOSTIC"]),
    evidence: z.array(HistoricalOriginalEvidenceSchema).min(1).readonly(),
  }),
  z.strictObject({
    status: z.literal("UNKNOWN"),
    reason: z.enum(["NEVER_RECORDED", "NO_CONFIRMED_SELECTION"]),
  }),
]);

/**
 * The strict current carrier for a verified converted historical Run. This is
 * current vocabulary at the read-only inspection owner, not a runtime grammar
 * for any old binding, provider or instruction payload.
 */
export const HistoricalRunProvenanceV1Schema = z.strictObject({
  kind: z.literal("HISTORICAL_NONPRODUCTIVE"),
  version: z.literal(1),
  runId: RunIdSchema,
  workItemId: WorkItemIdSchema,
  projectId: ProjectIdSchema,
  repositoryRoot: AbsoluteDirectoryPathSchema,
  approvalId: ApprovalIdSchema.nullable(),
  executionTaskId: ExecutionTaskIdSchema.nullable(),
  stage: WorkStageSchema,
  role: RunRoleSchema,
  attempt: z.number().int().positive(),
  baselineCommit: GitCommitSchema,
  triggerEventId: RunEventIdSchema.nullable(),
  rootRunId: RunIdSchema,
  originalRoot: HistoricalOriginalEvidenceSchema,
  originalReference: HistoricalOriginalEvidenceSchema.nullable(),
  providerEvidence: z.array(HistoricalOriginalEvidenceSchema).readonly(),
  modelProof: HistoricalModelProofSchema,
});
export type HistoricalRunProvenanceV1 = Readonly<z.infer<typeof HistoricalRunProvenanceV1Schema>>;

/**
 * The one strict union served by authenticated GET
 * /api/runs/:id/evidence?view=model-selection: exactly one current-v3
 * RunInstructionProvenance object or one anchored HistoricalRunProvenanceV1
 * carrier. Reuses both owners; never an array and never a legacy decode.
 */
export const RunModelSelectionInspectionSchema = z.union([
  RunInstructionProvenanceSchema,
  HistoricalRunProvenanceV1Schema,
]);
export type RunModelSelectionInspection = Readonly<z.infer<typeof RunModelSelectionInspectionSchema>>;
