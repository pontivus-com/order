import { expect, test } from "bun:test";
import { parseReadinessResponse, providerOutputProjectionForRole } from "../src/shell/opencode-turn.ts";

const promptId = "msg_" + "0123456789abcdef".repeat(4);
const mark = "\n@@0123456789abcdef0123456789abcdef ";
const digest = "sha256:"+"a".repeat(64), external = "sha256:"+"b".repeat(64), sourceRevisionId = "artifact_00000000-0000-4000-8000-000000000010";
const requirements = "## Reqs\r\n  # α\n";
const owners = ["R1", "R2", "DESIGN", "PLAN"] as const;
const editBases = owners.map((owner, n) => ({
  owner, artifactRefId: "artifact_00000000-0000-4000-8000-00000000000" + n,
  baseSha256: digest,
}));
const review = JSON.stringify({formatVersion:2,authorityRefs:[],body:{narrative:"## Findings\n    ```json\n{}\n    ```\n@@other END",
  checks:[{subjects:[{kind:"SCOPE"},{kind:"AUTHORITY"},{kind:"PACKAGE"}],evidence:"The PLAN needs correction.",findingIds:["F1"]}],
  findings:[{id:"F1",owner:"PLAN",explanation:"Clarify scope.",evidence:{kind:"TEXT",locations:[
    {...editBases[3],path:[{field:"body"},{field:"narrative"}],start:4,end:11}]}}]}});
const plan=JSON.stringify({formatVersion:2,authorityRefs:[],body:{narrative:"😀\n\nFix it. aaa",taskBlock:{version:1,tasks:[]},
  coverage:[{kind:"DOCUMENT_ONLY",requirementId:"RQ1",reason:"No execution."}]}});
const target = { role: "R3", expectedBaseRevisionId:null, authorityLayer: null, baseSha256: null } as const;
const context = {
  stageCompletion: { stage: "R3", outcomes: [], offeredArtifactRefIds: [] },
  scopeSourceRevisionId: sourceRevisionId, draftHeadEventId: null,
  admittedProposalTuples: [{ ...target, editBases }],
  readinessBases:new Map([[editBases[3]!.artifactRefId,plan]]),
  readinessSources: new Map([["R2.md", digest], ["policy.md", external]]),
} as const;
const message = { tag: "AGENT_MESSAGE_FINAL", text: "Review.", evidence: [] } as const;
const prompt = { tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question: "Which policy?", scopeEvidence: { deviations: [] } } as const;
const selected = { key: "P-1", source: "policy.md" };
const proposal = { tag: "ARTIFACT_PROPOSAL_CREATED", rationale: "Correct.", scopeEvidence: { deviations: [] } } as const;
const flat = {text:"Review.",evidence:[],tag:proposal.tag,rationale:proposal.rationale,deviations:[]};
const finding = { ...flat, result:"FINDINGS", edits:owners,
  registrationRequest: [selected, { key: "P-2", source: "R2.md" }] };
const bound = { ...proposal, ...target, content: review, supersedesProposalEventId: null, scopeEvidence: { deviations: [], sourceRevisionId } };
const edits = editBases.map((base, n) => ({ ...base, content: ["First", requirements, "Design", "Plan"][n] }));
const expected = { ...bound, assessment: { result: "FINDINGS" as const, edits }, registrationRequest: [
  { ...selected, sourceSha256: external }, { key: "P-2", source: "R2.md", sourceSha256: digest },
] };
const header = JSON.stringify(finding);
const body = mark+"R3\n"+review;
const end = mark+"END";
const full = header+body+mark+"R1\nFirst"+mark+"R2\n"+requirements+mark+"DESIGN\nDesign"+mark+"PLAN\nPlan"+end;
const clear = { result: "CLEAR", edits: [] } as const;
const registration = { ...flat, result:"FINDINGS", edits:[], registrationRequest: [selected] } as const;
const subset = { result: "FINDINGS", edits: ["PLAN"] };
const malformed = [full+"\n", full+"</tool>", full.replace(mark+"PLAN\nPlan",""), full.replace("First",mark+"END"),
  full.replace('"tag":','"ta\\u0067":"foreign","tag":'), full.replace("Design","\ud800"), JSON.stringify([expected,message])];
const forbidden = [full.replace('"PLAN"', '"R1"'), full.replace('"PLAN"', '"R3"'), full.replace("policy.md","other.md"),
  full.replace(mark+"PLAN",mark+"OTHER"), full.replace(mark+"R1",mark+"R2"), full.replace("Plan"+end,"Plan"+mark+"PLAN\nAgain"+end),
  full.replace('"rationale":','"role":"R3","rationale":'), JSON.stringify([expected,message])+body+end,
  full.replace('"key":','"sourceSha256":"'+external+'","key":'), full.replace('"deviations":','"sourceRevisionId":"'+sourceRevisionId+'","deviations":')];
const decode = (text: string) => parseReadinessResponse(text, context, promptId);

test("R3-RESPONSE-ENCODING", () => {
  expect(decode(full)).toEqual([expected, message]);
  expect(decode(JSON.stringify(message)+end)).toEqual([message]);
  expect(decode(JSON.stringify(prompt)+end)).toEqual([{ ...prompt, scopeEvidence: { deviations: [], sourceRevisionId } }]);
  expect(decode(JSON.stringify({...flat,...clear})+body+end)).toEqual([{ ...bound, assessment:clear },message]);
  expect(decode(JSON.stringify(registration)+body+end)).toEqual([
    { ...bound, assessment:{result:"FINDINGS",edits:[]}, registrationRequest:[{ ...selected,sourceSha256:external }] },message]);
  expect(decode(JSON.stringify({...flat,...subset})+body+mark+"PLAN\nPlan"+end)).toEqual([
    { ...bound, assessment:{ result:"FINDINGS",edits:[edits[3]] } },message]);
  for (const text of malformed) expect(() => decode(text)).toThrow(SyntaxError);
  for (const text of forbidden) expect(() => decode(text)).toThrow(TypeError);
  const cite=(passage:string)=>full.replace('"deviations":[]','"deviations":'+JSON.stringify([{owner:"PLAN",passage}]));
  expect(decode(cite("Fix it."))[0]).toMatchObject({scopeEvidence:{deviations:[{owner:"PLAN",start:4,end:11}]}});
  for(const phrase of ["aa","missing"," "]) expect(()=>decode(cite(phrase))).toThrow(TypeError);
  const turn = providerOutputProjectionForRole("STAGE", context);
  expect(turn.tags).toEqual(["AGENT_MESSAGE_FINAL","HUMAN_INPUT_REQUESTED","ARTIFACT_PROPOSAL_CREATED","OBSERVATION_RECORDED"]);
  expect(turn.schemaText).not.toMatch(/"(sourceSha256|baseSha256|artifactRefId|supersedesProposalEventId|targetPath|content|role|authorityLayer)"/);
  expect(turn.parseEvent(expected)).toEqual(expected);
  expect(() => turn.parseEvent({ ...expected, supersedesProposalEventId:"event_00000000-0000-4000-8000-000000000001" })).toThrow();
});
