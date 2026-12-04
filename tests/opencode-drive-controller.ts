import { appendFileSync, existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { completionOutput, driveHeldRequestSchema, driveRegistrationSchema, driveRequestSchema, driveScenarioSchema, driveSessionReadbackSchema, nativeResult, type DriveRegistration, type DriveRequest } from "./drive-scenario-contract.ts";

const driveRoot = process.env.PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT;
const endpoint = process.env.ORDER_SD20_BACKEND_ENDPOINT;
const harness = process.env.ORDER_DRIVE_SCENARIO_ROOT;
if (!driveRoot || !endpoint || !harness) throw new TypeError("Drive scenario environment is incomplete");
const scenario=driveScenarioSchema.parse(JSON.parse(readFileSync(join(harness,"scenario.json"),"utf8")));
const registrationPath=join(harness,"registration.json");
const sessionReadbackPath=join(harness,"session-readback.json");
const observationPath=join(harness,"request-observations.jsonl");

const sameLineage=(left:DriveRegistration["lineage"],right:DriveRegistration["lineage"]):boolean =>
  left.runId===right.runId && left.workItemId===right.workItemId && left.approvalId===right.approvalId &&
  left.executionTaskId===right.executionTaskId && left.role===right.role &&
  left.triggerEventId===right.triggerEventId && left.attempt===right.attempt &&
  left.workspacePath===right.workspacePath;
const waitForRegistration=async():Promise<DriveRegistration> => {
  const deadline=Date.now()+150_000;
  while(!existsSync(registrationPath)&&Date.now()<deadline)await Bun.sleep(10);
  if(!existsSync(registrationPath))throw new Error("Drive registration was not observed");
  const registration=driveRegistrationSchema.parse(JSON.parse(readFileSync(registrationPath,"utf8")));
  if(scenario.expectedLineage===undefined||!sameLineage(registration.lineage,scenario.expectedLineage))
    throw new Error("Drive registration lineage does not match the selected scenario");
  if(JSON.stringify(registration.expectedModel)!==JSON.stringify(scenario.expectedModel))
    throw new Error("Drive registration model does not match the selected scenario");
  if(registration.claim.cwd!==registration.lineage.workspacePath)
    throw new Error("Drive registration claim is not for the expected workspace");
  return registration;
};
const registration=process.env.ORDER_DRIVE_REGISTERED==="1" ? await waitForRegistration() : undefined;
const moduleUrl = (path: string): string => pathToFileURL(join(driveRoot, path)).href;
const { Effect, Llm } = await import(moduleUrl("node_modules/opencode-drive/src/index.ts"));
const SimulationConnector = await import(moduleUrl("node_modules/opencode-drive/src/simulation/connector.ts"));
const LlmController = await import(moduleUrl("node_modules/opencode-drive/src/driver/llm-controller.ts"));

const turns=[scenario,...scenario.continuations];
const faultBudget=scenario.fault==="stall"?3_660_000:60_000;
// OpenCode's bounded provider-retry schedule can exceed one minute before it
// surfaces the transport error, so the disconnect fault keeps answering
// retries for longer than its per-request budget.
const disconnectRetryBudget=180_000;
let faultStarted:number|null=null;
let faultLastRequestAt=0;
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
const recordObservation=(value:unknown):void=>appendFileSync(observationPath,JSON.stringify(value)+"\n");
if(registration!==undefined)recordObservation({kind:"registration",registration});
const recordRequestObservation=(request:{id:string},parsed:DriveRequest,userText:string,index:number,turnIndex:number,stepIndex:number,requestStartedAt:string,extra:Record<string,unknown>):void=>{
  const context=JSON.stringify(parsed.messages);
  recordObservation({kind:"request",requestId:request.id,index,turnIndex,stepIndex,
    expectedModel:scenario.expectedModel,receivedModel:{providerID:scenario.expectedModel.providerID,id:parsed.model},
    promptBytes:new TextEncoder().encode(userText).byteLength,promptSha256:"sha256:"+createHash("sha256").update(userText).digest("hex"),contextBytes:new TextEncoder().encode(context).byteLength,
    contextSha256:"sha256:"+createHash("sha256").update(context).digest("hex"),requestStartedAt,
    ...(parsed.usage===undefined ? {} : {usage:parsed.usage}),...extra});
};
const callId=(index:number)=>"order_native_"+String(index);
const textContent=(content:unknown):string=>{
  if(typeof content==="string")return content;
  if(Array.isArray(content))return content.flatMap(part=>
    part!==null&&typeof part==="object"&&"text" in part&&typeof part.text==="string"?[part.text]:[]).join("\n");
  return "";
};
const response=(request:{id:string;url:string;body:unknown},index:number)=>{
  try {
    const requestStartedAt=new Date().toISOString();
    const turn=turns[turnIndex];
    // A fault request ends this turn. The pinned provider retires that
    // session and may issue a bounded retry against the same controlled
    // backend; it is part of the observed fault, not a new productive turn.
    if(faultStarted!==null&&turn===undefined){
      const fault=turns.at(-1)?.fault??"disconnect";
      record({kind:"fault-retry",id:request.id,index,fault});
      recordObservation({kind:"fault-retry",requestId:request.id,index,fault,observedAt:new Date().toISOString()});
      // Retries are answered while the backend stays attached, so the
      // provider observes an immediate transport error on every attempt.
      faultLastRequestAt=Date.now();
      return fault==="stall"
        ? LlmController.response(Llm.pause(faultBudget),Llm.disconnect())
        : LlmController.response(Llm.disconnect());
    }
    if(turn===undefined||index!==observed||index>=total||ids.has(request.id))
      throw new Error("Unexpected or duplicate model exchange");
    if(!request.url.endsWith("/chat/completions"))throw new Error("Unexpected model endpoint");
    const parsed=driveRequestSchema.parse(typeof request.body==="string"?JSON.parse(request.body):request.body);
    if(parsed.model!==scenario.expectedModel.id){
      recordObservation({kind:"model-mismatch",requestId:request.id,expectedModel:scenario.expectedModel,receivedModel:{providerID:scenario.expectedModel.providerID,id:parsed.model},observedAt:new Date().toISOString()});
      throw new Error("Received model does not match the selected expected model: "+parsed.model);
    }
    // The pinned binary injects admitted repository instructions as real user
    // messages ("Instructions from: ...") between native tool results. The
    // independently selected turn prompt can therefore be earlier than the
    // last user message. Select the most recent user message that actually
    // carries this turn's prompt; the full message array is still checked for
    // required and forbidden canonical material below.
    const userText=parsed.messages.filter(message=>message.role==="user")
      .map(message=>textContent(message.content)).filter(text=>text.includes(turn.prompt)).at(-1);
    if(userText===undefined)throw new Error("Latest model input does not match the independently selected turn");
    const context=JSON.stringify(parsed.messages);
    if(registration!==undefined && index===0){
      const held=driveHeldRequestSchema.parse({
        requestId:request.id,promptSha256:"sha256:"+createHash("sha256").update(userText).digest("hex"),
        contextSha256:"sha256:"+createHash("sha256").update(context).digest("hex"),
        model:{providerID:scenario.expectedModel.providerID,id:parsed.model},observedAt:requestStartedAt,
      });
      const heldPath=join(harness,"request-held.json");
      writeFileSync(heldPath+".tmp",JSON.stringify(held),{flag:"wx"});
      renameSync(heldPath+".tmp",heldPath);
      const releasePath=join(harness,"release-first-request");
      const deadline=Date.now()+faultBudget;
      while(!existsSync(releasePath)&&Date.now()<deadline)Bun.sleepSync(10);
      if(!existsSync(releasePath)||readFileSync(releasePath,"utf8")!=="release\n")
        throw new Error("Registered first request was not released after independent readback");
      const readback=driveSessionReadbackSchema.parse(JSON.parse(readFileSync(sessionReadbackPath,"utf8")));
      if(!sameLineage(readback.lineage,registration.lineage)||readback.workspacePath!==registration.claim.cwd)
        throw new Error("Held request readback belongs to a foreign Run/workspace");
    }
    for(const required of turn.requiredContext)if(!context.includes(required))
      throw new Error("Required canonical material omitted from model request: "+required);
    for(const forbidden of turn.forbiddenContext)if(context.includes(forbidden))throw new Error("Unexpected material in model context");
    // OpenCode 2.4 no longer advertises a tool that the admitted permission
    // profile fully denies. Assert that stronger read-only guarantee directly.
    for(const forbidden of turn.forbiddenTools)
      if(parsed.tools?.some(tool=>tool.function.name===forbidden))
        throw new Error("Forbidden native tool was advertised: "+forbidden);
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
      recordRequestObservation(request,parsed,userText,index,turnIndex,stepIndex,requestStartedAt,{requestSettledAt:new Date().toISOString()});
      return LlmController.response(
        Llm.toolCall({index:0,id:callId(index),name:next.tool,input:next.input}),
        Llm.finish("tool-calls"),
      );
    }
    if(turn.fault!==undefined){
      faultStarted=Date.now();
      faultLastRequestAt=faultStarted;
      record({kind:"fault-request",fault:turn.fault,id:request.id,startedAt:faultStarted});
      recordRequestObservation(request,parsed,userText,index,turnIndex,stepIndex,requestStartedAt,{kind:"fault-request",fault:turn.fault,requestSettledAt:new Date().toISOString()});
      turnIndex++; stepIndex=0;
      return turn.fault==="disconnect" ? LlmController.response(Llm.disconnect()) :
        LlmController.response(Llm.pause(faultBudget),Llm.disconnect());
    }
    const output=completionOutput(turn,userText);
    turnIndex++;
    stepIndex=0;
    recordRequestObservation(request,parsed,userText,index,turnIndex,stepIndex,requestStartedAt,{requestSettledAt:new Date().toISOString()});
    return LlmController.response(Llm.text(output),Llm.finish("stop"));
  }catch(error){
    record({kind:"unexpected",id:request.id,index,message:String(error)});
    console.error("Drive rejected request", request.id, index, error);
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
      if(scenario.fault!==undefined){
        // A fault scenario has no productive settlement: the matched fault
        // request is the whole controlled exchange. For a disconnect, keep the
        // controlled backend attached until the provider stops asking so every
        // retry receives an immediate transport error. Retiring the backend
        // here instead leaves retries waiting on a backend with no client; the
        // provider never reaches its retry limit and the product cannot
        // classify the loss until the harness tears the daemon down. A stall
        // retires immediately so the production timeout is observed without an
        // extended retry cycle.
        const faultDeadline=Date.now()+faultBudget;
        while(faultStarted===null&&Date.now()<faultDeadline)yield* Effect.sleep("10 millis");
        if(faultStarted===null)return yield* Effect.die(new Error("fault request was not observed"));
        if(scenario.fault==="disconnect"){
          // The provider retry schedule is capped at ten seconds between
          // attempts; a longer quiet window proves no retry is still pending.
          const quietMillis=15_000;
          const retryDeadline=Date.now()+disconnectRetryBudget;
          while(Date.now()<retryDeadline&&Date.now()-faultLastRequestAt<quietMillis)
            yield* Effect.sleep("10 millis");
        }
        yield* attachment.detach();
        yield* controller.shutdown();
        yield* Effect.promise(()=>Bun.write(join(harness,"settled"),"settled\n"));
        yield* Effect.promise(()=>Bun.write(join(harness,"settle"),"settle\n"));
        return;
      }
      const startupSettlementDeadline=Date.now()+150_000;
      const settlementRequested=()=>existsSync(join(harness,"settle"))||(scenario.autoSettle&&observed===total);
      while(!settlementRequested()&&Date.now()<startupSettlementDeadline)yield* Effect.sleep("10 millis");
      if(!settlementRequested())return yield* Effect.die(new Error("Scenario settlement was not requested"));
      yield* controller.settle();
      if(observed!==total||turnIndex!==turns.length)return yield* Effect.die(new Error("Incomplete native tool scenario"));
      if(scenario.expectedLineage!==undefined){
        if(!existsSync(sessionReadbackPath))return yield* Effect.die(new Error("Drive session readback was not observed"));
        const readback=driveSessionReadbackSchema.parse(JSON.parse(readFileSync(sessionReadbackPath,"utf8")));
        if(!sameLineage(readback.lineage,scenario.expectedLineage) || readback.workspacePath!==scenario.expectedLineage.workspacePath)
          return yield* Effect.die(new Error("Drive session readback lineage does not match the selected Run"));
        recordObservation({kind:"session-correlation",sessionId:readback.sessionId,workspacePath:readback.workspacePath,lineage:readback.lineage,observedAt:new Date().toISOString()});
      }
      recordObservation({kind:"settlement",observedAt:new Date().toISOString(),observedRequests:observed,observedTurns:turnIndex});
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
