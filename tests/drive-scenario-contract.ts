import { z } from "zod";
import { ApprovalIdSchema, ArtifactRefIdSchema, ExecutionTaskIdSchema, ExecutionTaskSchema, OpenCodeModelRefSchema, RepositoryPathSchema, RunEventIdSchema, RunEventPayloadSchema, RunIdSchema, RunRoleSchema, Sha256Schema, StageCompletionSchema, WorkItemIdSchema, WorkItemSchema, SignoffPackageSchema, RunSchema, type ApprovalId, type Run } from "../src/core/contracts.ts";
import { isAbsolute } from "node:path";

const absolutePathSchema = z.string().min(1).refine(isAbsolute, "path must be absolute");
export const driveModelSchema = OpenCodeModelRefSchema;
export type DriveModel = z.infer<typeof driveModelSchema>;

export const driveLineageSchema = z.strictObject({
  runId: RunIdSchema,
  workItemId: WorkItemIdSchema,
  approvalId: ApprovalIdSchema.nullable(),
  executionTaskId: ExecutionTaskIdSchema.nullable(),
  role: RunRoleSchema,
  triggerEventId: RunEventIdSchema.nullable(),
  attempt: z.number().int().positive(),
  workspacePath: absolutePathSchema,
});
export type DriveLineage = z.infer<typeof driveLineageSchema>;
export const driveLineageFromRun = (run: Run, approvalId: ApprovalId | null, workspacePath: string): DriveLineage =>
  driveLineageSchema.parse({
    runId: run.id,
    workItemId: run.workItemId,
    approvalId,
    executionTaskId: run.executionTaskId,
    role: run.role,
    triggerEventId: run.triggerEventId,
    attempt: run.attempt,
    workspacePath,
  });

export const driveClaimSchema = z.strictObject({
  version: z.literal(1),
  processId: z.number().int().positive(),
  cwd: absolutePathSchema,
  registryRoot: absolutePathSchema,
  claimPath: absolutePathSchema,
  observedAt: z.string().datetime({ offset: true }),
});
export type DriveClaim = z.infer<typeof driveClaimSchema>;

export const driveRegistrationSchema = z.strictObject({
  version: z.literal(1),
  scenarioRoot: absolutePathSchema,
  expectedModel: driveModelSchema,
  lineage: driveLineageSchema,
  claim: driveClaimSchema,
});
export type DriveRegistration = z.infer<typeof driveRegistrationSchema>;

export const driveSessionReadbackSchema = z.strictObject({
  version: z.literal(1),
  sessionId: z.string().min(1),
  workspacePath: absolutePathSchema,
  lineage: driveLineageSchema,
});
export type DriveSessionReadback = z.infer<typeof driveSessionReadbackSchema>;
export const matchedTaskKeySchema = z.enum(["a1", "a2", "b1", "b2"]);
export const matchedSeedSchema = z.strictObject({
  baseline: z.string().regex(/^[0-9a-f]{40}$/),
  setupExit: z.literal(0),
  items: z.array(z.strictObject({
    work: WorkItemSchema, signoff: SignoffPackageSchema,
    history: z.array(RunSchema).min(1), keys: z.array(matchedTaskKeySchema).length(2),
  })).length(2),
});
export const driveHeldRequestSchema = z.strictObject({
  requestId: z.string().min(1),
  promptSha256: Sha256Schema,
  contextSha256: Sha256Schema,
  model: driveModelSchema,
  observedAt: z.string().datetime({ offset: true }),
});

// Drive owns received-request observations; the packaged daemon separately
// owns persisted Runs and prepared/submitted records.
export const drivePromptObservationSchema = z.object({
  kind: z.literal("request"),
  requestId: z.string().min(1),
  index: z.number().int().nonnegative(),
  receivedModel: driveModelSchema,
  promptSha256: Sha256Schema,
  contextSha256: Sha256Schema,
  requestStartedAt: z.string().datetime({ offset: true }),
  requestSettledAt: z.string().datetime({ offset: true }),
});
export const selectDrivePromptObservation = (
  observations: readonly unknown[], expectedSha256: string, expectedModel: DriveModel,
) => {
  const candidates = observations.flatMap(raw => {
    const row = drivePromptObservationSchema.safeParse(raw);
    return row.success && row.data.index === 0 &&
      row.data.promptSha256 === expectedSha256 ? [row.data] : [];
  });
  if (candidates.length !== 1)
    throw new Error("Missing or ambiguous independently observed initial provider request");
  const observed = candidates[0]!;
  if (observed.receivedModel.providerID !== expectedModel.providerID ||
      observed.receivedModel.id !== expectedModel.id ||
      Date.parse(observed.requestSettledAt) < Date.parse(observed.requestStartedAt))
    throw new Error("Observed provider request model or interval does not match");
  return observed;
};

export const executionIntervalSchema = z.strictObject({
  runId: RunIdSchema,
  workItemId: WorkItemIdSchema,
  taskId: ExecutionTaskIdSchema,
  providerSessionId: z.string().min(1),
  startedAt: z.string().datetime({ offset: true }),
  endedAt: z.string().datetime({ offset: true }),
});
export type ExecutionInterval = z.infer<typeof executionIntervalSchema>;

// Measure half-open observed intervals, never historical task cardinality.
// Successive roles for one task cannot multiply the task count.
export const peakObservedExecutionTasks = (intervals: readonly ExecutionInterval[]): number => {
  const seenRuns = new Set<string>();
  const owners = new Map<string, string>();
  const parsed = intervals.map(row => {
    const interval = executionIntervalSchema.parse(row);
    const start = Date.parse(interval.startedAt), end = Date.parse(interval.endedAt);
    if (seenRuns.has(interval.runId) || end < start ||
        (owners.has(interval.taskId) && owners.get(interval.taskId) !== interval.workItemId))
      throw new Error("Invalid or conflicting execution interval");
    seenRuns.add(interval.runId);
    owners.set(interval.taskId, interval.workItemId);
    return { taskId: interval.taskId, start, end };
  });
  return parsed.reduce((peak, candidate) => Math.max(peak,
    new Set(parsed.filter(row => row.start <= candidate.start && candidate.start < row.end)
      .map(row => row.taskId)).size), 0);
};
export const requireMatchedCapacityWorkload = (intervals: readonly ExecutionInterval[]): number => {
  const peak = peakObservedExecutionTasks(intervals);
  const owners = new Map<string, Set<string>>();
  for (const row of intervals) {
    const tasks = owners.get(row.workItemId) ?? new Set<string>();
    tasks.add(row.taskId);
    owners.set(row.workItemId, tasks);
  }
  if (owners.size !== 2 || [...owners.values()].some(tasks => tasks.size !== 2))
    throw new Error("Matched capacity requires two signed tasks in each of two WorkItems");
  return peak;
};
const stepSchema = z.strictObject({
  tool: z.enum(["read","glob","grep","edit"]),
  input: z.record(z.string(),z.unknown()),
  required: z.array(z.string().min(1)).min(1),
  forbidden: z.array(z.string().min(1)),
});
const defaultEvents = () => [RunEventPayloadSchema.parse({tag:"AGENT_MESSAGE_FINAL",text:"drive-production-admission",evidence:[]})];
const turnShape = {
  prompt: z.string().min(1),
  requiredContext: z.array(z.string().min(1)).default([]),
  forbiddenContext: z.array(z.string().min(1)),
  steps: z.array(stepSchema),
  forbiddenTools: z.array(z.string().min(1)).default([]),
  finalEvents: z.array(RunEventPayloadSchema).min(1).default(defaultEvents),
  rawOutput: z.string().optional(),
  fault: z.enum(["disconnect","stall"]).optional(),
  completion: z.strictObject({
    completion: StageCompletionSchema,
    path: RepositoryPathSchema,
    sha256: Sha256Schema,
  }).optional(),
};
const turnSchema=z.strictObject(turnShape).refine(turn=>!(turn.rawOutput!==undefined&&turn.completion!==undefined),
  "raw output and completion binding are mutually exclusive");
export const driveScenarioSchema = z.strictObject({
  ...turnShape,
  continuations:z.array(turnSchema).default([]),
  autoSettle:z.boolean().default(false),
  role: RunRoleSchema.default("STAGE"),
  task: ExecutionTaskSchema.nullable().default(null),
  protectedPaths: z.array(RepositoryPathSchema).default([]),
  instructionPaths: z.array(RepositoryPathSchema).default(["AGENTS.md","nested/AGENTS.md"]),
  expectedModel: driveModelSchema.default({ providerID: "simulation", id: "order-sim-model" }),
  expectedLineage: driveLineageSchema.optional(),
}).refine(scenario=>(scenario.role==="STAGE")===(scenario.task===null),"Scenario role/task mismatch")
  .refine(turn=>!(turn.rawOutput!==undefined&&turn.completion!==undefined),"raw output and completion binding are mutually exclusive")
  .refine(scenario=>scenario.fault===undefined ? scenario.continuations.every(turn=>turn.fault===undefined) :
    scenario.steps.length===0&&scenario.continuations.length===0&&scenario.completion===undefined&&scenario.rawOutput===undefined&&!scenario.autoSettle,
    "fault scenario must be one independently matched non-settling request");
export type DriveScenario = z.infer<typeof driveScenarioSchema>;
export type DriveTurn = z.infer<typeof turnSchema>;
export const completionOutput = (turn:DriveTurn,userText:string):string => {
  if(turn.rawOutput!==undefined)return turn.rawOutput;
  if(turn.completion===undefined)return JSON.stringify(turn.finalEvents);
  const matches=[...userText.matchAll(/^Coordinator-owned completion bindings: (.+)$/gm)];
  if(matches.length!==1)throw new Error("Missing or ambiguous coordinator completion binding");
  const bindings=z.array(z.object({id:ArtifactRefIdSchema,repositoryPath:RepositoryPathSchema,role:z.string(),sha256:Sha256Schema}))
    .parse(JSON.parse(matches[0]![1]!));
  const selection=turn.completion;
  const admitted=bindings.filter(binding=>binding.repositoryPath===selection.path&&
    binding.sha256===selection.sha256&&binding.role===selection.completion.stage);
  if(admitted.length!==1)throw new Error("Expected exact current output ArtifactRef in actual model request");
  return JSON.stringify([...turn.finalEvents, RunEventPayloadSchema.parse({tag:"STAGE_COMPLETED",completion:selection.completion,
    artifactRefIds:[admitted[0]!.id]})]);
};
const messageSchema=z.object({
  role:z.string(),
  content:z.unknown().optional(),
  tool_call_id:z.string().optional(),
});
export const driveRequestSchema=z.object({
  model:z.string().min(1),
  messages:z.array(messageSchema),
  tools:z.array(z.object({type:z.literal("function"),function:z.object({name:z.string()})})).optional(),
  usage:z.unknown().optional(),
});
export type DriveRequest = z.infer<typeof driveRequestSchema>;
export const nativeResult = (messages: z.infer<typeof messageSchema>[], callId:string):string=>{
  const matches=messages.filter(message=>message.role==="tool"&&message.tool_call_id===callId);
  if(matches.length!==1)throw new Error("Missing or duplicate native tool result: "+callId);
  const content=matches[0]!.content;
  if(content===undefined||content===null)throw new Error("Empty native tool result: "+callId);
  return typeof content==="string"?content:JSON.stringify(content);
};
