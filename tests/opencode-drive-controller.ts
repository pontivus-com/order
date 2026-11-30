import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { completionOutput, driveRequestSchema, driveScenarioSchema, nativeResult } from "./drive-scenario-contract.ts";

const driveRoot = process.env.PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT;
const endpoint = process.env.ORDER_SD20_BACKEND_ENDPOINT;
const harness = process.env.ORDER_DRIVE_SCENARIO_ROOT;
if (!driveRoot || !endpoint || !harness) throw new TypeError("Drive scenario environment is incomplete");
const scenario=driveScenarioSchema.parse(JSON.parse(readFileSync(join(harness,"scenario.json"),"utf8")));
const moduleUrl = (path: string): string => pathToFileURL(join(driveRoot, path)).href;
const { Effect, Llm } = await import(moduleUrl("node_modules/opencode-drive/src/index.ts"));
const SimulationConnector = await import(moduleUrl("node_modules/opencode-drive/src/simulation/connector.ts"));
const LlmController = await import(moduleUrl("node_modules/opencode-drive/src/driver/llm-controller.ts"));

const turns=[scenario,...scenario.continuations];
const faultBudget=scenario.fault==="stall"?3_660_000:60_000;
let faultStarted:number|null=null;
const total=turns.reduce((sum,turn)=>sum+turn.steps.length+1,0);
let observed=0;
let turnIndex=0;
let stepIndex=0;
let attached=false;
const ids=new Set<string>();
// Queued execution cases may wait for earlier roles and their real gates.
if(process.env.ORDER_DRIVE_QUEUED==="1"){
  const deadline=Date.now()+240_000;
  while(!existsSync(join(harness,"provider-started"))&&Date.now()<deadline)await Bun.sleep(50);
  if(!existsSync(join(harness,"provider-started")))throw new Error("Queued provider never started");
}
const deadline=Date.now()+45_000;
const record=(value:unknown):void=>appendFileSync(join(harness,"requests.jsonl"),JSON.stringify(value)+"\n");
const callId=(index:number)=>"order_native_"+String(index);
const textContent=(content:unknown):string=>{
  if(typeof content==="string")return content;
  if(Array.isArray(content))return content.flatMap(part=>
    part!==null&&typeof part==="object"&&"text" in part&&typeof part.text==="string"?[part.text]:[]).join("\n");
  return "";
};
const response=(request:{id:string;url:string;body:unknown},index:number)=>{
  try {
    const turn=turns[turnIndex];
    if(turn===undefined||index!==observed||index>=total||ids.has(request.id))
      throw new Error("Unexpected or duplicate model exchange");
    if(!request.url.endsWith("/chat/completions"))throw new Error("Unexpected model endpoint");
    const parsed=driveRequestSchema.parse(typeof request.body==="string"?JSON.parse(request.body):request.body);
    const user=parsed.messages.findLast(message=>message.role==="user");
    const userText=textContent(user?.content);
    if(!userText.includes(turn.prompt))throw new Error("Latest model input does not match the independently selected turn");
    const context=JSON.stringify(parsed.messages);
    for(const required of turn.requiredContext)if(!context.includes(required))
      throw new Error("Required canonical material omitted from model request: "+required);
    for(const forbidden of turn.forbiddenContext)if(context.includes(forbidden))throw new Error("Unexpected material in model context");
    ids.add(request.id);
    if(stepIndex>0){
      const previous=turn.steps[stepIndex-1]!;
      const result=nativeResult(parsed.messages,callId(index-1));
      for(const required of previous.required)if(!result.includes(required))throw new Error("Native "+previous.tool+" result omitted expected evidence: "+required);
      for(const forbidden of previous.forbidden)if(result.includes(forbidden))throw new Error("Native "+previous.tool+" result exposed forbidden material");
      record({kind:"tool-result",id:callId(index-1),tool:previous.tool,content:result});
    }
    observed++;
    record({kind:"normal",id:request.id,index,model:parsed.model});
    const next=turn.steps[stepIndex];
    if(next!==undefined){
      if(!parsed.tools?.some(tool=>tool.function.name===next.tool))throw new Error("Native tool was not advertised: "+next.tool);
      stepIndex++;
      return LlmController.response(
        Llm.toolCall({index:0,id:callId(index),name:next.tool,input:next.input}),
        Llm.finish("tool-calls"),
      );
    }
    if(turn.fault!==undefined){
      faultStarted=Date.now();
      record({kind:"fault-request",fault:turn.fault,id:request.id,startedAt:faultStarted});
      turnIndex++; stepIndex=0;
      return turn.fault==="disconnect" ? LlmController.response(Llm.disconnect()) :
        LlmController.response(Llm.pause(faultBudget),Llm.disconnect());
    }
    const output=completionOutput(turn,userText);
    turnIndex++;
    stepIndex=0;
    return LlmController.response(Llm.text(output),Llm.finish("stop"));
  }catch(error){
    record({kind:"unexpected",id:request.id,index,message:String(error)});
    throw error;
  }
};
const program=Effect.scoped(Effect.gen(function*(){
  while(!attached&&Date.now()<deadline){
    const cycle=Effect.scoped(Effect.gen(function*(){
      const controller=yield* LlmController.make({requestTimeout:faultBudget,settlementTimeout:faultBudget});
      yield* controller.title(()=>Effect.succeed("Order certification"));
      yield* controller.serve(response);
      const backend=yield* SimulationConnector.backend(endpoint,{connectTimeout:1_000,requestTimeout:faultBudget,compatibility:"required"});
      yield* backend.attachTools([]);
      const attachment=yield* controller.attach(backend);
      attached=true;
      yield* Effect.promise(()=>Bun.write(join(harness,"drive-compatible"),"attached\n"));
      const startupSettlementDeadline=Date.now()+150_000;
      const settlementRequested=()=>existsSync(join(harness,"settle"))||(scenario.autoSettle&&observed===total);
      while(!settlementRequested()&&Date.now()<(faultStarted===null?startupSettlementDeadline:faultStarted+faultBudget))yield* Effect.sleep("10 millis");
      if(!settlementRequested())return yield* Effect.die(new Error("Scenario settlement was not requested"));
      if(scenario.fault===undefined){
        yield* controller.settle();
      }else{
        // The real Order failure and provider retirement are observed by the
        // parent before it requests settlement. No model completion is sent.
        if(!existsSync(join(harness,"fault-observed")))return yield* Effect.die(new Error("fault not observed at product boundary"));
        yield* attachment.detach();
        yield* controller.shutdown();
      }
      if(observed!==total||turnIndex!==turns.length)return yield* Effect.die(new Error("Incomplete native tool scenario"));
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
