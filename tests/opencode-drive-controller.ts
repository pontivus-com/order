import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { driveRequestSchema, driveScenarioSchema, nativeResult } from "./drive-scenario-contract.ts";

const driveRoot = process.env.PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT;
const endpoint = process.env.ORDER_SD20_BACKEND_ENDPOINT;
const harness = process.env.ORDER_DRIVE_SCENARIO_ROOT;
if (!driveRoot || !endpoint || !harness) throw new TypeError("Drive scenario environment is incomplete");
const scenario=driveScenarioSchema.parse(JSON.parse(readFileSync(join(harness,"scenario.json"),"utf8")));
const moduleUrl = (path: string): string => pathToFileURL(join(driveRoot, path)).href;
const { Effect, Llm } = await import(moduleUrl("node_modules/opencode-drive/src/index.ts"));
const SimulationConnector = await import(moduleUrl("node_modules/opencode-drive/src/simulation/connector.ts"));
const LlmController = await import(moduleUrl("node_modules/opencode-drive/src/driver/llm-controller.ts"));

let observed=0;
let attached=false;
const ids=new Set<string>();
const deadline=Date.now()+45_000;
const record=(value:unknown):void=>appendFileSync(join(harness,"requests.jsonl"),JSON.stringify(value)+"\n");
const callId=(index:number)=>"order_native_"+String(index);
const response=(request:{id:string;url:string;body:unknown},index:number)=>{
  try {
    if(index!==observed||index>scenario.steps.length||ids.has(request.id))throw new Error("Unexpected or duplicate model exchange");
    if(!request.url.endsWith("/chat/completions"))throw new Error("Unexpected model endpoint");
    const parsed=driveRequestSchema.parse(typeof request.body==="string"?JSON.parse(request.body):request.body);
    if(!parsed.messages.some(message=>message.role==="user"&&JSON.stringify(message.content).includes(scenario.prompt)))
      throw new Error("Model request does not contain the independently selected prompt");
    const context=JSON.stringify(parsed.messages);
    for(const forbidden of scenario.forbiddenContext)if(context.includes(forbidden))throw new Error("Unexpected material in model context");
    ids.add(request.id);
    if(index>0){
      const previous=scenario.steps[index-1]!;
      const result=nativeResult(parsed.messages,callId(index-1));
      for(const required of previous.required)if(!result.includes(required))throw new Error("Native "+previous.tool+" result omitted expected evidence: "+required);
      for(const forbidden of previous.forbidden)if(result.includes(forbidden))throw new Error("Native "+previous.tool+" result exposed forbidden material");
      record({kind:"tool-result",id:callId(index-1),tool:previous.tool,content:result});
    }
    observed++;
    record({kind:"normal",id:request.id,index,model:parsed.model});
    const next=scenario.steps[index];
    if(next!==undefined){
      if(!parsed.tools?.some(tool=>tool.function.name===next.tool))throw new Error("Native tool was not advertised: "+next.tool);
      return LlmController.response(
        Llm.toolCall({index:0,id:callId(index),name:next.tool,input:next.input}),
        Llm.finish("tool-calls"),
      );
    }
    return LlmController.response(
      Llm.text('[{"tag":"AGENT_MESSAGE_FINAL","text":"drive-production-admission","evidence":[]}]'),
      Llm.finish("stop"),
    );
  }catch(error){
    record({kind:"unexpected",id:request.id,index,message:String(error)});
    throw error;
  }
};
const program=Effect.scoped(Effect.gen(function*(){
  while(!attached&&Date.now()<deadline){
    const cycle=Effect.scoped(Effect.gen(function*(){
      const controller=yield* LlmController.make({requestTimeout:60_000,settlementTimeout:60_000});
      yield* controller.title(()=>Effect.succeed("Order certification"));
      yield* controller.serve(response);
      const backend=yield* SimulationConnector.backend(endpoint,{connectTimeout:1_000,requestTimeout:60_000,compatibility:"required"});
      yield* backend.attachTools([]);
      const attachment=yield* controller.attach(backend);
      attached=true;
      yield* Effect.promise(()=>Bun.write(join(harness,"drive-compatible"),"attached\n"));
      const settleDeadline=Date.now()+150_000;
      while(!existsSync(join(harness,"settle"))&&Date.now()<settleDeadline)yield* Effect.sleep("100 millis");
      if(!existsSync(join(harness,"settle")))return yield* Effect.die(new Error("Scenario settlement was not requested"));
      yield* controller.settle();
      if(observed!==scenario.steps.length+1)return yield* Effect.die(new Error("Incomplete native tool scenario"));
      yield* Effect.promise(()=>Bun.write(join(harness,"settled"),"settled\n"));
      yield* attachment.detach();
    }));
    yield* Effect.matchCauseEffect(cycle,{
      onFailure:(cause:unknown)=>attached?Effect.die(cause):Effect.sleep("100 millis"),
      onSuccess:()=>Effect.void,
    });
  }
  if(!attached)return yield* Effect.die(new Error("Drive did not attach before deadline"));
}));
await Effect.runPromise(program);
