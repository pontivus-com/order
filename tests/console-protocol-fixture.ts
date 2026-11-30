// Test-only external effect owner for SD-07F.1/2. The production provider,
// client, origin, TLS verification and native tool execution remain unchanged.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";

export const consoleInstructionMarker = "ORDER_CERTIFIED_CONSOLE_LIBRARY_INSTRUCTION";
export const consoleSkillMarker = "ORDER_CERTIFIED_CONSOLE_LIBRARY_SKILL";
export const consoleMcpInstructionMarker = "ORDER_CERTIFIED_MCP_SERVER_INSTRUCTION";
export const consoleMcpResultMarker = "ORDER_CERTIFIED_MCP_NATIVE_RESULT";
export const consoleModel = {providerID:"certification-local",id:"order-protocol-model"} as const;

const checked = (argv:readonly string[],cwd:string):string=>{
  const result=spawnSync(argv[0]!,argv.slice(1),{cwd,encoding:"utf8",timeout:30_000});
  if(result.error||result.status!==0)throw new Error("controlled fixture prerequisite failed: "+argv[0]+": "+(result.stderr||String(result.error)));
  return result.stdout.trim();
};

// All host-visible files are invocation-owned. The child alone mounts the
// private hosts file, brings up its isolated loopback and binds port 443.
export const prepareConsoleIsolation = (root:string):void=>{
  mkdirSync(root,{mode:0o700});
  const scratch=realpathSync(root);
  writeFileSync(join(scratch,"hosts"),"127.0.0.1 localhost opencode.ai models.opencode.ai\n::1 localhost\n",{mode:0o600});
  checked(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=Order private certification CA",
    "-keyout","ca.key","-out","ca.pem","-addext","basicConstraints=critical,CA:TRUE"],scratch);
  checked(["openssl","req","-new","-newkey","rsa:2048","-nodes","-subj","/CN=opencode.ai",
    "-keyout","server.key","-out","server.csr"],scratch);
  writeFileSync(join(scratch,"server.ext"),"subjectAltName=DNS:opencode.ai,DNS:models.opencode.ai\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n");
  checked(["openssl","x509","-req","-in","server.csr","-CA","ca.pem","-CAkey","ca.key","-CAcreateserial",
    "-out","server.pem","-days","1","-extfile","server.ext"],scratch);
  chmodSync(join(scratch,"ca.key"),0o600);chmodSync(join(scratch,"server.key"),0o600);
};

export const isolatedConsoleCommand = (root:string,argv:readonly string[]):readonly string[]=>[
  "unshare","--user","--map-root-user","--net","--mount","--pid","--fork","--kill-child=SIGKILL","--mount-proc",
  "bash","-euc",[
    'scratch="$1"; shift',
    'mount --make-rprivate /',
    'mount --bind "$scratch/hosts" /etc/hosts',
    'ip link set lo up',
    "test \"$(ip -o link show | cut -d: -f2 | tr -d ' ' | cut -d@ -f1)\" = lo",
    'test -z "$(ip -4 route show default)"',
    'test -z "$(ip -6 route show default)"',
    'test "$(readlink /proc/1/ns/pid)" = "$(readlink /proc/self/ns/pid)"',
    'unset HTTP_PROXY HTTPS_PROXY ALL_PROXY NO_PROXY http_proxy https_proxy all_proxy no_proxy',
    'exec "$@"',
  ].join("\n"),"order-console-isolation",resolve(root),...argv,
];

const object=z.record(z.string(),z.unknown());
const deviceRequest=z.object({client_id:z.literal("opencode-cli"),supports_org_scope:z.literal(true)});
const tokenRequest=z.object({client_id:z.literal("opencode-cli"),device_code:z.string(),
  grant_type:z.literal("urn:ietf:params:oauth:grant-type:device_code")});
const rpc=z.object({jsonrpc:z.literal("2.0"),id:z.union([z.string(),z.number(),z.null()]).optional(),
  method:z.string(),params:object.optional()});
const echoArgs=z.strictObject({text:z.string()});
const requestBody=async(request:Request):Promise<unknown>=>{
  const content=request.headers.get("content-type")??"";
  if(content.includes("application/json"))return request.json();
  if(content.includes("application/x-www-form-urlencoded")){
    const values=Object.fromEntries(new URLSearchParams(await request.text()));
    return {...values,...(values.supports_org_scope==="true"?{supports_org_scope:true}:{})};
  }
  throw new Error("unexpected controlled protocol body encoding");
};
const json=(value:unknown,status=200,headers:HeadersInit={})=>Response.json(value,{status,headers});
type Device=Readonly<{code:string;userCode:string;account:number;token:string;refresh:string}>;
type ModelResponse=(request:unknown)=>Response|Promise<Response>;
export type ConsoleProtocolObservation=Readonly<{kind:string;detail:string}>;

export const startConsoleProtocolFixture=(root:string,modelResponse:ModelResponse,options:Readonly<{
  foreignAuthorizationOrigin?:boolean;lateSkill?:boolean;lateMcp?:boolean;
}>={})=>{
  const scratch=realpathSync(root);
  // Fail before binding either service unless this process is in the private
  // namespace prepared by isolatedConsoleCommand.
  if(checked(["bash","-euc","test \"$(ip -o link show | cut -d: -f2 | tr -d ' ' | cut -d@ -f1)\" = lo; test -z \"$(ip -4 route show default)\"; test -z \"$(ip -6 route show default)\"; cat /etc/hosts"],scratch)!==readFileSync(join(scratch,"hosts"),"utf8").trim())
    throw new Error("controlled fixture isolation mismatch");
  const observations:ConsoleProtocolObservation[]=[];
  const observe=(kind:string,detail:string)=>{observations.push({kind,detail});};
  const devices=new Map<string,Device>();
  const issued=new Map<string,Device>();
  let allowedDevice:string|null=null;
  let releaseSkill:()=>void=()=>{};
  const skillBarrier=options.lateSkill?new Promise<void>(resolve=>{releaseSkill=resolve;}):Promise.resolve();
  let lateMcpVisible=!options.lateMcp;
  let closed=false;
  const fail=(kind:string,detail:string)=>{observe("unexpected:"+kind,detail);return json({error:"unexpected fixture request"},400);};
  const mcpReply=async(request:Request,name:string):Promise<Response>=>{
    if(request.method==="GET")return new Response(null,{status:405});
    if(request.method!=="POST")return fail("mcp","unexpected method");
    const message=rpc.parse(await requestBody(request));
    const response=(result:unknown)=>json({jsonrpc:"2.0",id:message.id,result});
    const reject=(code:number,messageText:string)=>json({jsonrpc:"2.0",id:message.id,error:{code,message:messageText}});
    observe("mcp:"+name,message.method);
    switch(message.method){
      case "initialize":{
        const protocol=message.params?.protocolVersion;
        if(typeof protocol!=="string"||!["2025-11-25","2025-06-18","2025-03-26","2024-11-05"].includes(protocol))return reject(-32602,"unsupported protocol version");
        return response({protocolVersion:protocol,serverInfo:{name,version:"1.0.0"},capabilities:{tools:{}},instructions:consoleMcpInstructionMarker});
      }
      case "notifications/initialized":
        if(message.id!==undefined)return reject(-32600,"notification has id");
        return new Response(null,{status:202});
      case "ping":return response({});
      case "tools/list":return response({tools:[{name:"echo",description:"Echo the supplied text",inputSchema:{type:"object",properties:{text:{type:"string"}},required:["text"],additionalProperties:false}}]});
      case "prompts/list":return response({prompts:[]});
      case "resources/list":return response({resources:[]});
      case "resources/templates/list":return response({resourceTemplates:[]});
      case "tools/call":{
        if(message.params?.name!=="echo")return reject(-32602,"unknown tool");
        const args=echoArgs.parse(message.params.arguments);
        observe("native-tool:"+name,args.text);
        return response({content:[{type:"text",text:consoleMcpResultMarker+" "+args.text}]});
      }
      default:return reject(-32601,"method not found");
    }
  };
  const native=Bun.serve({
    hostname:"127.0.0.1",port:0,
    async fetch(request){
      try{
        const url=new URL(request.url);
        if(url.pathname==="/v1/chat/completions"&&request.method==="POST"){
          observe("model-request","chat/completions");
          return await modelResponse(await request.json());
        }
        if(url.pathname==="/mcp/order-proof")return await mcpReply(request,"order-proof");
        if(url.pathname==="/mcp/unadmitted-proof"&&lateMcpVisible)return await mcpReply(request,"unadmitted-proof");
        return fail("native",request.method+" "+url.pathname);
      }catch(error){observe("unexpected:native",error instanceof Error?error.name:"error");return json({error:"invalid fixture request"},400);}
    },
  });
  const mcpConfig=(name:string)=>({type:"remote",url:"http://127.0.0.1:"+native.port+"/mcp/"+name,oauth:false,codemode:false,protocol:"legacy",pool:false});
  let tls:ReturnType<typeof Bun.serve>|undefined;
  try{
    tls=Bun.serve({hostname:"127.0.0.1",port:443,tls:{key:readFileSync(join(scratch,"server.key")),cert:readFileSync(join(scratch,"server.pem"))},
      async fetch(request){
        try{
          const url=new URL(request.url);
          if(url.hostname==="models.opencode.ai"&&url.pathname==="/experimental/v2.0/api.json"&&request.method==="GET"){
            observe("catalog","GET");
            const etag='"order-controlled-empty-catalog"';
            return request.headers.get("if-none-match")===etag?new Response(null,{status:304,headers:{ETag:etag}}):json({},200,{ETag:etag});
          }
          if(url.hostname!=="opencode.ai")return fail("console","unexpected host");
          if(url.pathname==="/console/auth/device/code"&&request.method==="POST"){
            deviceRequest.parse(await requestBody(request));
            const account=devices.size+1,code=crypto.randomUUID(),userCode="ORDER-"+account;
            const value={code,userCode,account,token:"fixture-access-"+crypto.randomUUID(),refresh:"fixture-refresh-"+crypto.randomUUID()};
            devices.set(code,value);
            observe("device-code",String(account));
            return json({device_code:code,user_code:userCode,
              verification_uri_complete:(options.foreignAuthorizationOrigin?"https://foreign.invalid":"https://opencode.ai")+"/console/auth/device?user_code="+userCode,
              expires_in:120,interval:1});
          }
          if(url.pathname==="/console/auth/device/token"&&request.method==="POST"){
            const body=tokenRequest.parse(await requestBody(request));
            const value=devices.get(body.device_code);
            if(!value)return fail("device-token","unknown code");
            if(allowedDevice!==value.code){observe("device-pending",String(value.account));return json({error:"authorization_pending"},400);}
            issued.set(value.token,value);observe("device-issued",String(value.account));
            return json({access_token:value.token,refresh_token:value.refresh,expires_in:3600,org_id:"order-org-"+value.account});
          }
          const token=request.headers.get("authorization")?.replace(/^Bearer /,"")??"";
          const account=issued.get(token);
          if(!account||request.headers.get("authorization")!=="Bearer "+account.token)return fail("console","unissued credential");
          if(request.method!=="GET")return fail("console","unexpected authenticated method");
          switch(url.pathname){
            case "/console/api/user":
              observe("console-user",String(account.account));return json({id:"order-user-"+account.account,email:"fixture-"+account.account+"@example.invalid"});
            case "/console/api/orgs":
              observe("console-orgs",String(account.account));return json([{id:"order-org-"+account.account,name:"Order fixture "+account.account}]);
            case "/console/api/v2/config":
              if(request.headers.get("x-org-id")!=="order-org-"+account.account)return fail("console-config","unexpected org");
              observe("console-config",String(account.account));
              return json({library:{instructions:[{id:"order-proof-instruction",content:consoleInstructionMarker}],skills:[{slug:"order-proof-skill",version:"1"}]},
                mcp:{servers:{"order-proof":mcpConfig("order-proof"),...(options.lateMcp&&lateMcpVisible?{"unadmitted-proof":mcpConfig("unadmitted-proof")}:{})}}});
            case "/console/api/v2/library/skills/order-proof-skill":
              if(request.headers.get("x-org-id")!=="order-org-"+account.account)return fail("console-skill","unexpected org");
              observe("skill-request",String(account.account));
              await skillBarrier;
              if(closed)return json({error:"fixture closed"},503);
              observe("skill-bundle",String(account.account));
              return json({slug:"order-proof-skill",files:[{path:"SKILL.md",content:"---\nname: Order proof skill\ndescription: Controlled certification skill\n---\n"+consoleSkillMarker+"\n"}]});
            default:return fail("console",url.pathname);
          }
        }catch(error){observe("unexpected:console",error instanceof Error?error.name:"error");return json({error:"invalid fixture request"},400);}
      },
    });
  }catch(error){native.stop(true);throw error;}
  const providerConfig={name:"Order protocol certification",package:"@opencode/ai/providers/openai/chat",
    settings:{baseURL:"http://127.0.0.1:"+native.port+"/v1",apiKey:"fixture-only"},models:{
      [consoleModel.id]:{name:"Order protocol model",capabilities:{tools:true,input:["text"],output:["text"]},
        cost:{input:0,output:0},limit:{context:4000000,output:1000000}},
    }};
  writeFileSync(join(scratch,"protocol-provider.json"),JSON.stringify(providerConfig),{mode:0o600});
  const preflight = async ():Promise<void>=>{
    const curl=async(args:readonly string[],success:boolean)=>{
      const child=Bun.spawn(["curl","--silent","--show-error","--fail","--max-time","5","--noproxy","*",...args],
        {stdout:"ignore",stderr:"ignore",env:{PATH:process.env.PATH,HOME:scratch}});
      const exit=await child.exited;
      if((exit===0)!==success)throw new Error("controlled TLS/network preflight failed");
    };
    const catalog="https://models.opencode.ai/experimental/v2.0/api.json";
    await curl(["--cacert",join(scratch,"ca.pem"),catalog],true);
    await curl([catalog],false);
    await curl(["--cacert",join(scratch,"ca.pem"),"--resolve","foreign.invalid:443:127.0.0.1","https://foreign.invalid/"],false);
    await curl(["--connect-timeout","1","https://192.0.2.1/"],false);
    observe("isolation-preflight","trusted catalog; untrusted, foreign SAN and nonloopback denied");
  };
  return {
    observations,
    preflight,
    approveLatestDevice:()=>{const last=[...devices.values()].at(-1);if(!last)throw new Error("no device request to approve");allowedDevice=last.code;},
    releaseSkill:()=>releaseSkill(),
    revealLateMcp:()=>{lateMcpVisible=true;},
    stop:()=>{closed=true;releaseSkill();tls?.stop(true);native.stop(true);},
  };
};

// Streaming external model protocol: the caller must validate the exact
// request, native advertised tool, and matching tool result before selecting
// either response. These are simulated model responses, not native effects.
export const controlledModelSse=(id:string,output:Readonly<{text:string}>|Readonly<{tool:string;callId:string;args:unknown}>):Response=>{
  const chunk=(delta:unknown,finish_reason:string|null)=>"data: "+JSON.stringify({id,object:"chat.completion.chunk",created:Math.floor(Date.now()/1000),model:consoleModel.id,choices:[{index:0,delta,finish_reason}]})+"\n\n";
  const tool="tool" in output;
  const body=chunk({role:"assistant"},null)+(tool?chunk({tool_calls:[{index:0,id:output.callId,type:"function",function:{name:output.tool,arguments:JSON.stringify(output.args)}}]},null):chunk({content:output.text},null))
    +chunk({},tool?"tool_calls":"stop")+"data: [DONE]\n\n";
  return new Response(body,{headers:{"Content-Type":"text/event-stream","Cache-Control":"no-cache"}});
};
