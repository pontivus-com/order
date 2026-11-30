import { z } from "zod";
import { RunRoleSchema, ExecutionTaskSchema, RepositoryPathSchema, RunEventPayloadSchema, StageCompletionSchema, Sha256Schema, ArtifactRefIdSchema } from "../src/core/contracts.ts";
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
  return JSON.stringify([RunEventPayloadSchema.parse({tag:"STAGE_COMPLETED",completion:selection.completion,
    artifactRefIds:[admitted[0]!.id]})]);
};
const messageSchema=z.object({
  role:z.string(),
  content:z.unknown().optional(),
  tool_call_id:z.string().optional(),
});
export const driveRequestSchema=z.object({
  model:z.literal("order-sim-model"),
  messages:z.array(messageSchema),
  tools:z.array(z.object({type:z.literal("function"),function:z.object({name:z.string()})})).optional(),
});
export const nativeResult = (messages: z.infer<typeof messageSchema>[], callId:string):string=>{
  const matches=messages.filter(message=>message.role==="tool"&&message.tool_call_id===callId);
  if(matches.length!==1)throw new Error("Missing or duplicate native tool result: "+callId);
  const content=matches[0]!.content;
  if(content===undefined||content===null)throw new Error("Empty native tool result: "+callId);
  return typeof content==="string"?content:JSON.stringify(content);
};
