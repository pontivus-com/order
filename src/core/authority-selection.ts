import { defaultRuleIds, type AuthorityRef, type ArtifactRef, type OrderAuthorityCatalog } from "./contracts.ts";

type Range = readonly [number,number];
type Selector = Readonly<{ kind:"heading"|"paragraph"; exact:string }>;
type Selection = Readonly<{
  ownerVersion: AuthorityRef;
  authorityLayer: "P1"|"P3"|"P4"|"P6";
  include: readonly Selector[];
  exclude: readonly Selector[];
  conditional: readonly Readonly<{requiresDefaults: readonly (typeof defaultRuleIds)[number][]; include:readonly Selector[]}>[];
}>;
const h = (exact:string):Selector=>({kind:"heading",exact});
const p = (exact:string):Selector=>({kind:"paragraph",exact});
const sections = (...numbers: readonly number[]):readonly Selector[]=>numbers.map(n=>h("## "+n+"."));
const sub = (number:string):Selector=>h("### "+number+" ");

// Exact logical owners, never guessed paths. The committed manifest supplies
// physical paths. Numbered heading anchors include the delimiter and must be
// unique in the pinned source. The exclusions below remove superseded law;
// current runtime refs supply the replacement, not prompt precedence.
const definition = (ownerVersion:AuthorityRef,authorityLayer:Selection["authorityLayer"],
  include:readonly Selector[],exclude:readonly Selector[]=[],conditional:Selection["conditional"]=[]):Selection=>
  ({ownerVersion,authorityLayer,include,exclude,conditional});
const oldLifecycle = p("Authority applicability is deterministic. Every explicit ");
const oldTaskLookup = p("Every \x60acceptanceRefs\x60 and \x60authorityRefs\x60 value must resolve through the same manifest's");
const oldRefLookup = p("- task \x60acceptanceRefs\x60 and \x60authorityRefs\x60 resolve by exact key lookup");
const oldStageRefs = p("- optional \x60stageAuthorityRefs\x60:");
const oldDependencies = p("- optional \x60refDependencies\x60:");
const defaultOwner = "GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1";
const lifecycle = "GW-DOC-LIFECYCLE-CONTEXT";
const technical = "GW-DOC-TECHNICAL-ARCHITECTURE";
const contracts = "GW-DOC-CANONICAL-CONTRACTS";
const documents = "GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM";
const specification = "GW-DOC-SPECIFICATION-STANDARD";
const kernel = definition(defaultOwner,"P1",sections(2,3,12,13,14,15,17,18,19));
const semanticClosure = h("### Semantic lifecycle closure and noninterference");
const defaultPosture = h("### Default object-model posture");
const defaultRules = Object.fromEntries(defaultRuleIds.map((ref,index)=>[ref,
  definition(defaultOwner,"P1",[p(String(index+1)+". **"+ref+" —")],
    [],ref==="GW-P1-CANONICAL-OWNERSHIP"?[
      {requiresDefaults:["GW-P1-CANONICAL-OWNERSHIP","GW-P1-EXPLICIT-FLOW"],include:[semanticClosure]},
    ]:ref==="GW-P1-DOD"?[
      {requiresDefaults:defaultRuleIds.slice(0,7),include:[defaultPosture]},
    ]:ref==="GW-P1-DOC-CANONICALITY"?[]:[])]));
defaultRules["GW-P1-DOC-CANONICALITY"]=definition(defaultOwner,"P1",
  [p("10. **GW-P1-DOC-CANONICALITY —"),h("### Canonical documentation ownership and reference law")]);
const workLifecycle=definition("GW-DOC-WORK-LIFECYCLE-V1","P3",sections(1,2,3,4,5,6));
const workLifecycleCurrent=definition("GW-DOC-WORK-LIFECYCLE-V2","P3",[
  h("### GW-FR-002-REPRODUCIBLE-AUTHORITY"),
]);
const validation=definition("GW-DOC-VALIDATION-STANDARD-V1","P3",sections(1,2,3,4,5,6,7,8,9,10,11,12));
const lifecycleV1=definition(lifecycle+"-V1","P3",sections(1,2,3,4,5,6,7,8,9,10,11,12,13),[oldLifecycle]);
const lifecycleV2=definition(lifecycle+"-V2","P3",sections(1,2,3,4,5,6,7,8,9,10,11,12,13),[oldLifecycle]);
const lifecycleV3=definition(lifecycle+"-V3","P3",[
  p("Authority applicability is deterministic. Mandatory Order kernel"),
  p("Current material comparison uses the source-aware semantic identity"),
]);
const technicalV1=definition(technical+"-V1","P4",sections(9,10,11));
const technicalV2=definition(technical+"-V2","P4",[...sections(9,10,11),sub("35.2"),sub("35.3")]);
const technicalV3=definition(technical+"-V3","P4",[...sections(12),sub("35.1")]);
const contractsV1=definition(contracts+"-V1","P6",sections(7,13,14),[oldTaskLookup,oldRefLookup]);
const contractsV2=definition(contracts+"-V2","P6",sections(7,13,14),[oldTaskLookup,oldRefLookup,oldStageRefs,oldDependencies]);
const contractsV3=definition(contracts+"-V3","P6",[...sections(5,6,7,13,14,36,37,38,39)]);
const documentsV1=definition(documents+"-V1","P3",sections(3,4,5,6,7,9));
const disposition=h("### GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION");
const documentsV2=definition(documents+"-V2","P3",[...sections(3,4,5,6,7,9),disposition]);
const specificationV1=definition(specification+"-V1","P3",sections(1,2,3,4,5));
const topology=h("### GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW");
const specificationV2=definition(specification+"-V2","P3",sections(1,2,3,4,5));

export const orderAuthoritySelectors:Readonly<Record<string,Selection>>={
  ...defaultRules,
  [defaultOwner]:kernel,"GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID":kernel,
  "GW-DOC-WORK-LIFECYCLE":workLifecycleCurrent,"GW-DOC-WORK-LIFECYCLE-V1":workLifecycle,
  "GW-DOC-WORK-LIFECYCLE-V2":workLifecycleCurrent,
  "GW-FR-002-REPRODUCIBLE-AUTHORITY":workLifecycleCurrent,
  "GW-DOC-VALIDATION-STANDARD":validation,"GW-DOC-VALIDATION-STANDARD-V1":validation,
  [lifecycle]:lifecycleV3,[lifecycle+"-V1"]:lifecycleV1,[lifecycle+"-V2"]:lifecycleV2,[lifecycle+"-V3"]:lifecycleV3,
  [technical]:technicalV3,[technical+"-V1"]:technicalV1,[technical+"-V2"]:technicalV2,[technical+"-V3"]:technicalV3,
  [contracts]:contractsV3,[contracts+"-V1"]:contractsV1,[contracts+"-V2"]:contractsV2,[contracts+"-V3"]:contractsV3,
  [documents]:documentsV2,[documents+"-V1"]:documentsV1,[documents+"-V2"]:documentsV2,
  "GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION":definition(documents+"-V2","P3",[disposition]),
  [specification]:specificationV2,[specification+"-V1"]:specificationV1,[specification+"-V2"]:specificationV2,
  "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW":definition(specification+"-V2","P3",[topology]),
};

export const mandatoryOrderRuntimeRefs = [
  defaultOwner,lifecycle+"-V3",technical+"-V3",contracts+"-V3",
  "GW-DOC-WORK-LIFECYCLE-V2","GW-DOC-VALIDATION-STANDARD-V1",
] as const;

export const coalesceAuthorityRanges = (ranges:readonly Range[]):readonly Range[]=>{
  const merged:[number,number][]=[];
  for(const [start,end] of [...ranges].sort((a,b)=>a[0]-b[0]||a[1]-b[1])){
    const last=merged.at(-1);
    if(last!==undefined&&start<=last[1])last[1]=Math.max(last[1],end);
    else merged.push([start,end]);
  }
  return merged;
};

const exactSpan = (text:string,selector:Selector):Range=>{
  const lines=[...text.matchAll(/[^\n]*\n|[^\n]+$/g)];
  const lineText=(line:RegExpMatchArray)=>line[0].replace(/\r?\n$/,"");
  const found=lines.flatMap((line,index)=>{
    const content=lineText(line);
    const match=selector.kind==="heading"
      ? content===selector.exact || (/\.$| $/.test(selector.exact)&&content.startsWith(selector.exact)&&
        (selector.exact.endsWith(" ")||content[selector.exact.length]===" "))
      : content.startsWith(selector.exact);
    return match?[index]:[];
  });
  if(found.length!==1)throw new TypeError("missing or ambiguous Order authority selector: "+selector.exact);
  const index=found[0]!;
  const start=lines[index]!.index!;
  const depth=selector.kind==="heading"?/^#+/.exec(lineText(lines[index]!))![0].length:0;
  const listItem=/^(?:\d+\. |- )/.test(lineText(lines[index]!));
  let cursor=index+1;
  for(;cursor<lines.length;cursor++){
    const content=lineText(lines[cursor]!);
    if(selector.kind==="paragraph"?(content.trim()===""||/^#{1,6} /.test(content)||
       (listItem&&/^(?:\d+\. |- )/.test(content))):
      new RegExp("^#{1,"+depth+"} ").test(content))break;
  }
  const end=lines[cursor]?.index??text.length;
  if(start===end)throw new TypeError("empty Order authority selector");
  const encoder=new TextEncoder();
  return [encoder.encode(text.slice(0,start)).length,encoder.encode(text.slice(0,end)).length];
};

const subtract = (ranges:readonly Range[],excluded:Range):readonly Range[]=>ranges.flatMap(([start,end])=>{
  const [a,b]=excluded;
  if(end<=a||start>=b)return [[start,end] as const];
  return [...(start<a?[[start,a] as const]:[]),...(end>b?[[b,end] as const]:[])];
});

export const selectOrderAuthorityRanges = (ref:AuthorityRef,bytes:Uint8Array):Readonly<{
  ranges:readonly Range[];conditional:OrderAuthorityCatalog["entries"][number]["conditional"];
}>=>{
  const selected=orderAuthoritySelectors[ref];
  if(selected===undefined)throw new TypeError("Order reference is not admitted: "+ref);
  const text=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(bytes);
  const ownerLine="**Versioned concern ID:** \x60"+selected.ownerVersion+"\x60";
  if(text.split(/\r?\n/).filter(line=>line.trimEnd()===ownerLine).length!==1)
    throw new TypeError("Order authority version header does not match "+selected.ownerVersion);
  let ranges=coalesceAuthorityRanges(selected.include.map(selector=>exactSpan(text,selector)));
  for(const exclusion of selected.exclude){
    const range=exactSpan(text,exclusion);
    if(!ranges.some(([start,end])=>range[0]>=start&&range[1]<=end))
      throw new TypeError("Order authority exclusion does not belong to selected material");
    ranges=subtract(ranges,range);
  }
  if(ranges.length===0)throw new TypeError("empty Order authority projection");
  return {ranges,conditional:selected.conditional.map(value=>({requiresDefaults:value.requiresDefaults,
    ranges:coalesceAuthorityRanges(value.include.map(selector=>exactSpan(text,selector)))}))};
};

export const applicableOrderSource = (entry:OrderAuthorityCatalog["entries"][number],
  inherited:readonly (typeof defaultRuleIds)[number][]):NonNullable<ArtifactRef["orderSource"]>=>({
  ...entry.orderSource,
  ranges:coalesceAuthorityRanges([...entry.orderSource.ranges,...entry.conditional
    .filter(value=>value.requiresDefaults.every(id=>inherited.includes(id))).flatMap(value=>value.ranges)]),
});
