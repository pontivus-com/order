import { z } from "zod";

/** One canonical set of executable scenario-result contracts shared by Bun and Node. */
export const WorkItemShape = z.object({ stage: z.string(), status: z.string(), outcome: z.string().nullable() });

export const TerminalRunShape = z.object({
  role: z.string(),
  status: z.string(),
  terminalClassification: z.string().nullable(),
});

export const HistoricalPackageSchema = z.strictObject({
  rejectedSignoff: z.boolean(),
  readRefused: z.boolean(),
  readUnchanged: z.boolean(),
  staleUnchanged: z.boolean(),
  missingUnchanged: z.boolean(),
  returned: z.boolean(),
  oldTaskBlocked: z.boolean(),
  noRun: z.boolean(),
  repeated: z.boolean(),
});
export type HistoricalPackageScenarioOutput = z.infer<typeof HistoricalPackageSchema>;

export const ApprovalMembershipSchema = z.strictObject({
  empty: z.number().int(),
  historical: z.array(z.string()),
  unavailableRejected: z.boolean(),
  unavailableTaskCount: z.number().int(),
  foreignRejected: z.boolean(),
  currentOnly: z.boolean(),
  explicitCurrent: z.boolean(),
  upstream: z.number().int(),
  retained: z.boolean(),
  workItemUnchanged: z.boolean(),
});
export type ApprovalMembershipScenarioOutput = z.infer<typeof ApprovalMembershipSchema>;

export const NoopAcceptedSchema = z.strictObject({
  workItem: WorkItemShape,
  taskState: z.string().nullable(),
  runs: z.array(TerminalRunShape),
});
export type NoopAcceptedScenarioOutput = z.infer<typeof NoopAcceptedSchema>;

export const NoopRejectedSchema = z.strictObject({
  workItem: WorkItemShape,
  taskState: z.string().nullable(),
  failures: z.array(TerminalRunShape.extend({
    diagnosticEvidence: z.array(z.string()),
    failureEvidence: z.array(z.string()),
  })),
});
export type NoopRejectedScenarioOutput = z.infer<typeof NoopRejectedSchema>;

export const ConcurrentAdmissionSchema = z.strictObject({
  beforeRelease: z.strictObject({
    tick: z.object({ result: z.string(), executionTaskId: z.string().nullable(), runId: z.string().nullable() }),
    taskIds: z.array(z.string()),
    taskStates: z.array(z.string()),
    distinctTaskIds: z.number().int(),
    roles: z.array(z.string()),
    statuses: z.array(z.string()),
    activeProviders: z.number().int(),
    drives: z.number().int(),
    tickActive: z.boolean(),
  }),
  afterCompeting: z.strictObject({
    executionTaskId: z.string().nullable(),
    runId: z.string().nullable(),
    result: z.string(),
    runCount: z.number().int(),
    drives: z.number().int(),
    taskStates: z.array(z.string()),
  }),
  after: z.strictObject({
    workItem: WorkItemShape,
    taskStates: z.array(z.string()),
    runResults: z.array(z.object({
      taskId: z.string().nullable(),
      status: z.string(),
      terminalClassification: z.string().nullable(),
    })),
  }),
});
export type ConcurrentAdmissionScenarioOutput = z.infer<typeof ConcurrentAdmissionSchema>;

export const RefillWakeSchema = z.strictObject({
  calls: z.number().int(),
  admittedRuns: z.number().int(),
  paused: z.boolean(),
  stopped: z.boolean(),
  timerCleared: z.boolean(),
});
export type RefillWakeScenarioOutput = z.infer<typeof RefillWakeSchema>;

export const CapacityRefillSchema = z.strictObject({
  afterFirst: z.strictObject({
    result: z.string(),
    taskStates: z.array(z.string()),
    runCount: z.number().int(),
    workItem: z.object({ stage: z.string(), status: z.string() }),
  }),
  afterSecond: z.strictObject({
    result: z.string(),
    taskStates: z.array(z.string()),
    runCount: z.number().int(),
    workItem: WorkItemShape,
  }),
});
export type CapacityRefillScenarioOutput = z.infer<typeof CapacityRefillSchema>;

export const ExactRejectionSchema = z.strictObject({
  ineligibleMessage: z.string(),
  staleMessage: z.string(),
  taskStates: z.array(z.string()),
  runCount: z.number().int(),
});
export type ExactRejectionScenarioOutput = z.infer<typeof ExactRejectionSchema>;

export const QaRepairSchema = z.strictObject({
  roles: z.array(z.string()),
  failed: z.boolean(),
  exactRepair: z.boolean(),
  exactRequest: z.boolean(),
  positive: z.boolean(),
  history: z.array(z.string()),
  final: WorkItemShape,
});
export type QaRepairScenarioOutput = z.infer<typeof QaRepairSchema>;

export const ExecutionV0V7Schema = z.strictObject({
  tick: z.object({ result: z.string() }),
  workItem: WorkItemShape,
  taskState: z.string(),
  roles: z.array(z.string()),
  candidateTrigger: z.string().nullable(),
  recordedCandidate: z.string().nullable(),
  passes: z.array(z.string()),
  reviewPassBeforeV4: z.boolean(),
  architectureGatePasses: z.number().int(),
  providerDiagnostics: z.array(z.object({
    providerId: z.string(),
    modelId: z.string(),
    providerSessionId: z.string(),
    promptId: z.string(),
    outcome: z.string(),
    formatRepairAttempted: z.boolean(),
    formatRepairSucceeded: z.boolean().nullable(),
    failurePhase: z.string().nullable(),
    exceptionMessage: z.string().nullable(),
  })),
  diagnosticsBeforeProviderEvents: z.boolean(),
  remediationCount: z.number().int(),
  acceptance: z.strictObject({
    final: z.string(),
    finalOutcome: z.string(),
    verifiedActor: z.string().nullable(),
    verifiedHash: z.string().nullable(),
    expectedHash: z.string(),
    finalApproval: z.boolean(),
    history: z.array(z.string()),
    noReplay: z.boolean(),
  }),
});
export type ExecutionV0V7ScenarioOutput = z.infer<typeof ExecutionV0V7Schema>;

export const CheckpointSchema = z.strictObject({
  workItem: WorkItemShape,
  builder: z.object({ id: z.string(), status: z.string(), providerSessionId: z.string().nullable() }),
  eventTags: z.array(z.string()),
  checkpointGateIds: z.array(z.string().nullable()),
  diagnosticSessions: z.array(z.string()),
  diagnosticPrompts: z.array(z.string()),
  returnedEvidence: z.array(z.unknown()),
  checkpointEvidence: z.array(z.unknown()),
  evidenceReadback: z.boolean(),
});
export type CheckpointScenarioOutput = z.infer<typeof CheckpointSchema>;

export const MissingEvidenceSchema = z.strictObject({
  results: z.array(z.strictObject({
    id: z.string(),
    status: z.string(),
    classification: z.string(),
    failure: z.object({ tag: z.string(), detail: z.string() }),
    diagnostic: z.unknown(),
    effects: z.array(z.string()),
    verdict: z.unknown(),
  })),
  task: z.string(),
  work: z.object({ stage: z.string(), status: z.string() }),
  active: z.number().int(),
});
export type MissingEvidenceScenarioOutput = z.infer<typeof MissingEvidenceSchema>;

export const LateEvidenceSchema = z.strictObject({
  injected: z.object({ lookup: z.number().int(), kind: z.string(), outcome: z.string(), runId: z.string() }).passthrough(),
  run: z.object({ status: z.string(), terminalClassification: z.string().nullable() }),
  task: z.object({ state: z.string() }),
  work: z.object({ stage: z.string(), status: z.string() }),
  failure: z.object({ tag: z.string(), detail: z.string() }).nullable(),
  active: z.boolean(),
  effects: z.array(z.string()),
  recovery: z.unknown(),
});
export type LateEvidenceScenarioOutput = z.infer<typeof LateEvidenceSchema>;

export const UnsignedCheckpointSchema = z.strictObject({
  run: z.object({ status: z.string(), terminalClassification: z.string().nullable() }),
  tags: z.array(z.string()),
  checkpointResults: z.number().int(),
  providerFailure: z.object({ tag: z.string(), detail: z.string() }).nullable(),
});
export type UnsignedCheckpointScenarioOutput = z.infer<typeof UnsignedCheckpointSchema>;

export const FailedCheckpointSchema = z.strictObject({
  workItem: WorkItemShape,
  builder: z.object({ status: z.string(), terminalClassification: z.string().nullable() }),
  tags: z.array(z.string()),
  sessions: z.array(z.string()),
});
export type FailedCheckpointScenarioOutput = z.infer<typeof FailedCheckpointSchema>;

export const CheckpointScopeSchema = z.strictObject({
  workItem: z.object({ stage: z.string(), status: z.string() }),
  gateResults: z.number().int(),
  v2Failures: z.array(z.object({ tag: z.string(), stage: z.string(), classification: z.string() })),
});
export type CheckpointScopeScenarioOutput = z.infer<typeof CheckpointScopeSchema>;

export const GovernanceBreachSchema = z.strictObject({
  failures: z.array(z.object({ tag: z.string(), stage: z.string(), classification: z.string() })),
});
export type GovernanceBreachScenarioOutput = z.infer<typeof GovernanceBreachSchema>;

export const ChangeBloatSchema = z.strictObject({
  workItem: WorkItemShape,
  task: z.object({ state: z.string() }),
  roles: z.array(z.string()),
  v6Bloat: z.array(z.object({ tag: z.string(), stage: z.string(), classification: z.string(), summary: z.string() })),
  v6Passes: z.number().int(),
});
export type ChangeBloatScenarioOutput = z.infer<typeof ChangeBloatSchema>;

export const RepairExhaustionSchema = z.strictObject({
  workItem: z.object({ stage: z.string(), status: z.string() }),
  taskState: z.string(),
  roles: z.array(z.string()),
  remediators: z.number().int(),
  reviewFailures: z.number().int(),
});
export type RepairExhaustionScenarioOutput = z.infer<typeof RepairExhaustionSchema>;

export const OperationalReplaceSchema = z.strictObject({
  sameActionKey: z.boolean(),
  firstTwoRoles: z.array(z.string()),
  final: z.object({ status: z.string(), stage: z.string() }),
});
export type OperationalReplaceScenarioOutput = z.infer<typeof OperationalReplaceSchema>;

export const OperationalBlockSchema = z.strictObject({
  tick: z.object({ result: z.string() }),
  workItem: z.object({ status: z.string(), stage: z.string() }),
  taskState: z.string(),
  runCount: z.number().int(),
});
export type OperationalBlockScenarioOutput = z.infer<typeof OperationalBlockSchema>;

export const CancelResumeSchema = z.strictObject({
  cancelled: z.object({ status: z.string() }),
  afterCancel: z.strictObject({
    workItem: z.object({ status: z.string() }),
    task: z.object({ state: z.string() }),
  }),
  afterResume: z.strictObject({
    workItem: z.object({ status: z.string() }),
    task: z.object({ state: z.string() }),
    runs: z.array(z.object({ status: z.string() })),
  }),
});
export type CancelResumeScenarioOutput = z.infer<typeof CancelResumeSchema>;

export const CancelIsolationSchema = z.strictObject({
  afterCancel: z.strictObject({
    cancelled: z.string(),
    siblingStatus: z.string(),
    taskStates: z.array(z.string()),
    siblingDrive: z.boolean(),
  }),
  afterDrain: z.strictObject({
    cancelled: z.string(),
    sibling: z.object({ status: z.string(), terminalClassification: z.string().nullable() }),
    taskStates: z.array(z.string()),
    workItem: z.object({ stage: z.string(), status: z.string() }),
  }),
});
export type CancelIsolationScenarioOutput = z.infer<typeof CancelIsolationSchema>;

export const FailureIsolationSchema = z.strictObject({
  tick: z.object({ result: z.string(), executionTaskId: z.string().nullable(), runId: z.string().nullable() }),
  siblingRun: z.string(),
  taskIds: z.array(z.string()),
  taskStates: z.array(z.string()),
  sibling: z.object({ status: z.string(), terminalClassification: z.string().nullable() }),
  siblingRunCount: z.number().int(),
  blockedRunCount: z.number().int(),
});
export type FailureIsolationScenarioOutput = z.infer<typeof FailureIsolationSchema>;

export const RefillOrderSchema = z.strictObject({
  none: z.array(z.string()),
  secondAdmitted: z.array(z.string()),
  mixed: z.array(z.string()),
});
export type RefillOrderScenarioOutput = z.infer<typeof RefillOrderSchema>;

export const SettlementBatchSchema = z.strictObject({
  controlling: z.array(z.string()),
  gates: z.number().int(),
  v4ToV7: z.number().int(),
  failures: z.array(z.object({ classification: z.string(), detail: z.string() })),
  status: z.string(),
  terminal: z.string().nullable(),
  taskState: z.string(),
  attempts: z.array(z.number().int()),
  otherRunsUnchanged: z.boolean(),
  humanDecisionsUnchanged: z.boolean(),
});
export type SettlementBatchScenarioOutput = z.infer<typeof SettlementBatchSchema>;

export const GateFenceSchema = z.strictObject({
  preCancelled: z.boolean(),
  preAbsent: z.boolean(),
  foreignTaskRefused: z.boolean(),
  wrongWorkspaceRefused: z.boolean(),
  beforeEffects: z.boolean(),
  exactCwd: z.boolean(),
  aborted: z.boolean(),
  late: z.unknown(),
  run: z.string(),
  task: z.string(),
  work: z.string(),
  events: z.array(z.string()),
  drained: z.boolean(),
  finished: z.boolean(),
});
export type GateFenceScenarioOutput = z.infer<typeof GateFenceSchema>;

export const GateSettlementSchema = z.strictObject({
  before: z.number().int(),
  afterRollback: z.number().int(),
  rollback: z.boolean(),
  rollbackRun: z.string(),
  status: z.string(),
  classification: z.string().nullable(),
  task: z.string(),
  events: z.array(z.string()),
});
export type GateSettlementScenarioOutput = z.infer<typeof GateSettlementSchema>;

export const RetireSiblingsSchema = z.strictObject({
  owner: z.string(),
  tasks: z.array(z.string()),
  runs: z.array(z.tuple([z.string(), z.string().nullable()])),
  events: z.array(z.array(z.string())),
});
export type RetireSiblingsScenarioOutput = z.infer<typeof RetireSiblingsSchema>;

export const AggregateAtomicSchema = z.strictObject({
  first: z.string(),
  rolledBack: z.string(),
  rollbackTask: z.string(),
  final: z.string(),
});
export type AggregateAtomicScenarioOutput = z.infer<typeof AggregateAtomicSchema>;

export const AtomicSnapshotSchema = z.strictObject({
  work: z.object({ status: z.string(), stage: z.string() }),
  tasks: z.array(z.string()),
  runs: z.array(z.tuple([z.string(), z.string().nullable()])),
  events: z.array(z.array(z.string())),
  activeProviders: z.number().int(),
  activeProviderDrains: z.number().int(),
});

export const AtomicSettlementSchema = z.strictObject({
  before: AtomicSnapshotSchema,
  rolledBack: z.boolean(),
  afterRollback: AtomicSnapshotSchema,
  rollbackUnchanged: z.boolean(),
  settled: AtomicSnapshotSchema,
  lateUnchanged: z.boolean(),
});
export type AtomicSettlementScenarioOutput = z.infer<typeof AtomicSettlementSchema>;

export const ActiveMixedSchema = z.strictObject({
  tick: z.object({ result: z.string(), executionTaskId: z.string().nullable() }),
  afterBlock: z.strictObject({
    workItem: z.object({ stage: z.string(), status: z.string() }),
    taskStates: z.array(z.string()),
  }),
  taskIds: z.array(z.string()),
  afterDrain: z.object({ stage: z.string(), status: z.string() }),
});
export type ActiveMixedScenarioOutput = z.infer<typeof ActiveMixedSchema>;

export const StaleRunningSchema = z.strictObject({
  tick: z.object({ result: z.string() }),
  status: z.string(),
});
export type StaleRunningScenarioOutput = z.infer<typeof StaleRunningSchema>;

export const GenuineContinuationSchema = z.strictObject({ error: z.string().nullable() });
export type GenuineContinuationScenarioOutput = z.infer<typeof GenuineContinuationSchema>;

const ColdReadinessSnapshotSchema = z.strictObject({
  runs: z.array(z.object({ status: z.string(), terminalClassification: z.string().nullable() })),
  task: z.unknown(),
  drives: z.number().int(),
  providers: z.number().int(),
});
export const ColdReadinessSchema = z.strictObject({
  cold: ColdReadinessSnapshotSchema,
  after: ColdReadinessSnapshotSchema,
  unready: z.object({ result: z.string() }),
});
export type ColdReadinessScenarioOutput = z.infer<typeof ColdReadinessSchema>;

export const OrphanCandidateSchema = z.strictObject({
  deferred: z.object({ result: z.string() }),
  preserved: z.object({ status: z.string() }),
  before: z.number().int(),
  resumed: z.object({ result: z.string(), runId: z.string().nullable() }),
  interrupted: z.object({ terminalClassification: z.string().nullable() }),
  original: z.string(),
});
export type OrphanCandidateScenarioOutput = z.infer<typeof OrphanCandidateSchema>;

export const UnresolvedResumeSchema = z.strictObject({
  error: z.string().nullable(),
  status: z.string(),
  taskState: z.string(),
});
export type UnresolvedResumeScenarioOutput = z.infer<typeof UnresolvedResumeSchema>;
