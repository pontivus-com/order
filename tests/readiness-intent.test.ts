import { expect, test } from "bun:test";
import type { ProviderProposal } from "../src/core/contracts.ts";
import { lifecycleSchemas } from "../src/core/lifecycle-content.ts";
import { requireReviewEvidence } from "../src/core/readiness-evidence.ts";
import { requireScopeEvidence } from "../src/core/stage-admission.ts";
import { operationFreeProjection, providerOutputProjectionForRole } from "../src/shell/opencode-turn.ts";
import { sha256Text } from "../src/shell/runtime.ts";

const source = { artifactRef:{id:"artifact_00000000-0000-4000-8000-000000000001"} };
const review = { sourceRevisionId: source.artifactRef.id, deviations: [] };
const stale = { ...review, sourceRevisionId:"artifact_00000000-0000-4000-8000-000000000002" };
const bound = { ...review, question: { taskId: "purge" } };
const proposal: ProviderProposal = {
  tag: "ARTIFACT_PROPOSAL_CREATED", role: "R2", expectedBaseRevisionId:null,
  authorityLayer: null, baseSha256: null, supersedesProposalEventId: null,
  rationale: "Review the policy", content: JSON.stringify({formatVersion:2,authorityRefs:[],body:{requirements:[
    {id:"R1",statement:"Assess the retention procedure.",disposition:{kind:"LOCAL"}}]}}), scopeEvidence: review,
};

test("R2-INTENT-TRACE", () => {
  const turn = providerOutputProjectionForRole("STAGE", {
    scopeSourceRevisionId: source.artifactRef.id, admittedProposalTuples: [proposal],
    stageCompletion: { stage: "R2", outcomes: ["ACCEPTED"], offeredArtifactRefIds: [] },
  });
  for (const { parseEvent } of [turn, operationFreeProjection(turn)]) {
    expect(parseEvent(proposal)).toEqual(proposal);
    for (const scopeEvidence of [undefined, stale, bound, { ...review, tasks: [] },
      { ...review, outcomes: [{ start: 0, end: 18, delegated: true }] }, { ...review, exclusions: [] }])
      expect(() => parseEvent({ ...proposal, content: "Delete the backups.", scopeEvidence })).toThrow();
  }
  expect(() => requireScopeEvidence(source, { ...proposal, scopeEvidence: bound })).toThrow(/scope/i);
  const defect = {artifactRef:{id:stale.sourceRevisionId}};
  expect(() => requireScopeEvidence(defect, proposal)).toThrow(/scope/i);
  expect(() => requireScopeEvidence(defect, {
    ...proposal, scopeEvidence: { ...review, sourceRevisionId: defect.artifactRef.id },
  })).not.toThrow();
});

test("R3-PREREQUISITE-SCOPE", () => {
  const turn = providerOutputProjectionForRole("STAGE", {
    scopeSourceRevisionId: source.artifactRef.id,
    stageCompletion: { stage: "R3", outcomes: ["READY_FOR_SIGNOFF"], offeredArtifactRefIds: [] },
  });
  const choice = { tag: "HUMAN_INPUT_REQUESTED", category: "AUTHORITY_DECISION",
    question: "Which signed policy governs the document?", scopeEvidence: review } as const;
  const clarification = { ...choice, category: "INFORMATION", question: "Which revision should be reviewed?" } as const;
  for (const { parseEvent } of [turn, operationFreeProjection(turn)]) {
    for (const q of [choice, clarification]) expect(parseEvent(q)).toEqual(q);
    for (const scopeEvidence of [undefined, stale, { ...review, question: "DECISION" },
      { ...review, question: { taskId: " " } }, { ...review, deviations: [{owner:"R2", start:0, end:1}] }])
      expect(() => parseEvent({ ...choice, scopeEvidence })).toThrow();
  }
  for (const q of [choice, clarification]) expect(() => requireScopeEvidence(source, q)).not.toThrow();
  const unsupported = { ...choice, question: "Authorize deletion?", scopeEvidence: bound };
  expect(() => requireScopeEvidence(source, unsupported)).toThrow(/task/i);
  const delivery = { artifactRef:{id:stale.sourceRevisionId} };
  const request = { ...unsupported, scopeEvidence: { ...bound, sourceRevisionId: delivery.artifactRef.id } };
  expect(() => requireScopeEvidence(delivery, request, ["purge"])).not.toThrow();
  for (const ids of [[], ["export"], ["purge", "purge"]])
    expect(() => requireScopeEvidence(delivery, request, ids)).toThrow(/task/i);
});

const base = "## Policy\nPurge backups.\n## Notes\nPurge backups.\n";
const cited = { ...review, deviations: [{ owner: "R2", start: 10, end: 24 }] } as const;
const clear = { ...proposal, role: "R3" as const,
  assessment: { result: "CLEAR" as const, edits: [] } };
const material=(narrative:string)=>lifecycleSchemas.R2.parse({formatVersion:2,authorityRefs:[],body:{narrative,
  requirements:[{id:"R1",statement:"Assess retention.",disposition:{kind:"LOCAL"}}]}});
const ref={role:"R2",id:"artifact_179dfa3a-7275-48e9-931f-385fa6ce1a51",
  workItemId:"work_00000000-0000-4000-8000-000000000001",sha256:sha256Text(JSON.stringify(material(base)))} as const;
const assessment=lifecycleSchemas.R3.parse({formatVersion:2,authorityRefs:[],body:{
  checks:[{subjects:[{kind:"AUTHORITY"},{kind:"PACKAGE"},{kind:"SCOPE"}],evidence:"Policy prohibits purge.",findingIds:["F1"]}],
  findings:[{id:"F1",owner:"R2",explanation:"Remove the purge.",evidence:{kind:"TEXT",locations:[
    {...cited.deviations[0],artifactRefId:ref.id,baseSha256:ref.sha256,path:[{field:"body"},{field:"narrative"}]}]}}]}}).body;
const correct = (content:string)=>requireReviewEvidence(assessment,new Map([["R2",{ref,content:material(base)}]]),
  new Map([["R2",material(content)]]),undefined,cited.deviations);

test("R3-SCOPE-CLEAR", () => {
  expect(() => requireScopeEvidence(source, clear)).not.toThrow();
  expect(() => requireScopeEvidence(source, { ...clear, scopeEvidence: stale })).toThrow(/scope/i);
  expect(() => requireScopeEvidence(source, { ...clear, scopeEvidence: cited })).toThrow(/deviation/i);
  expect(() => correct(base)).toThrow(/unchanged/i);
  expect(() => correct(base.replace("Notes", "Other"))).toThrow(/unchanged/i);
  expect(() => correct(base.replace("Purge", "Review"))).not.toThrow();
  expect(() => correct(base.replace("Purge", "Never purge"))).not.toThrow();
  expect(() => correct(base.replace("Purge backups.", ""))).not.toThrow();
  expect(() => correct(base.replace("Notes", "Policy"))).toThrow(/unchanged/i);
  expect(() => correct("## Notes\nPurge backups.\n## Policy\nPurge backups.\n")).toThrow(/unchanged/i);
});
