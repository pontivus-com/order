import { z } from "zod";
export const driveScenarioSchema = z.strictObject({
  prompt: z.string().min(1),
  forbiddenContext: z.array(z.string().min(1)),
  steps: z.array(z.strictObject({
    tool: z.enum(["read","glob","grep","edit"]),
    input: z.record(z.string(),z.unknown()),
    required: z.array(z.string().min(1)).min(1),
    forbidden: z.array(z.string().min(1)),
  })),
});
export type DriveScenario = z.infer<typeof driveScenarioSchema>;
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
