import { expect, test } from "bun:test";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { canonicalJson } from "../src/core/canonical.ts";
import type { AdmittedArtifactProposalTuple, ArtifactProposalCreatedContent } from "../src/core/contracts.ts";
import { submitReadinessRepair } from "../src/daemon/stage-settlement.ts";
import { pauseCoordinatorScheduler } from "../src/daemon/coordinator.ts";
import { createCoordinatorRuntime } from "../src/daemon/runtime.ts";
import { requirementGaps } from "../src/core/governance.ts";
import { stageTemplateForSchema } from "../src/core/work-item-source.ts";
import { sha256Text } from "../src/shell/runtime.ts";
import { loadArtifact, loadArtifactDependencyEdgesForOwners, loadRunEvents, loadWorkItemDecisions } from "../src/shell/sqlite.ts";
import { fixture, journeyReply } from "./workflow-browser-journey.test.ts";
import { reachReadiness } from "./stage-readiness-repair.test.ts";

const source = "docs/functional.md";
const declarations = "# FR-01\nProduce a report.\n# FR-02\nInclude dates.\n# REPORT-7\nInclude totals.\n# PRIVATE-4\nUnrelated.\n";
const registrationRequest = [{ key: "REPORT-7", source, sourceSha256: sha256Text(declarations) }];
const includeTotals = (role: string, text: string) => {
  if (role === "R2") return text.replace("| REFERENCE | FR-01 |", "| REFERENCE | FR-01 |\n| Dates | REFERENCE | FR-02 |\n| Totals | REFERENCE | REPORT-7 |");
  if (role === "DESIGN") return text.replace(" -->", ", FR-02, REPORT-7 -->");
  if (role === "PLAN") return text.replace('"uat-criterion","FR-01"', '"uat-criterion","FR-01","FR-02","REPORT-7"');
  return text;
};

const registrationReview = async (stage: "R2" | "R3") => {
  const f = await fixture(), { item, runtime } = f, db = runtime.database;
  const path = join(item.repositoryRoot, "pontivus-order.toml"), original = readFileSync(path,"utf8").replace("[refs]\n",'[refs]\nFR-02 = "docs/functional.md"\n');
  writeFileSync(path,original); writeFileSync(join(item.repositoryRoot,source), declarations);
  f.installReply((turn, context) => {
    const [p,...rest] = journeyReply(runtime,item,turn,context) as [ArtifactProposalCreatedContent, ...unknown[]];
    if (p.role===stage && readFileSync(path,"utf8")===original) {
      expect(context.prompt).toContain(canonicalJson({key:"FR-02",missingRow:true,missingBinding:false}));
      expect(context.prompt).toContain(canonicalJson({key:"REPORT-7",missingRow:true,missingBinding:true}));
    }
    if (stage === "R2") return [{...p,content:includeTotals(p.role,p.content),...(p.role==="R2"?{registrationRequest}:{})},...rest];
    if (p.role !== "R3" || readFileSync(path,"utf8")!==original) return [p,...rest];
    const tuple = JSON.parse(context.prompt.match(/^- (\{.*"editBases":.*\})$/m)![1]!) as AdmittedArtifactProposalTuple;
    const edits = ["R2","DESIGN","PLAN"].map(role=>tuple.editBases!.find(b=>b.owner===role)!).map(b=>({
      ...b,content:includeTotals(b.owner,readFileSync(join(item.repositoryRoot,b.targetPath),"utf8"))}));
    const content = p.content.replace("No current findings. You can continue the conversation.","Include FR-02 dates and register REPORT-7 for totals.");
    return [{...p,content,registrationRequest,assessment:{result:"FINDINGS",edits}},...rest];
  });
  const run = await reachReadiness(f), events = loadRunEvents(db,run.id), proposal = events.find(e=>e.event.tag==="ARTIFACT_PROPOSAL_CREATED");
  if (!proposal) throw Error("Missing R3 proposal: "+JSON.stringify(events.at(-1)?.event));
  const command = {expectedStage:"R3" as const,expectedRunId:run.id,expectedSourceSha256:item.sourceSha256,
    expectedRunEventSequence:events.at(-1)!.sequence,expectedDecisionSequence:loadWorkItemDecisions(db,item.id).length,
    proposalEventId:proposal.id,revisionSha256:sha256Text(canonicalJson(proposal.event))};
  return {runtime,item,db,path,original,command,proposal};
};

test("R3-REGISTRATION", async () => {
  const template = stageTemplateForSchema("change-v3","R2")!, sources = new Map([["docs/broken.md",{content:template,sha256:sha256Text(template)}],[source,{content:"# REPORT-7",sha256:sha256Text("# REPORT-7")}]]);
  const review = (r2: string, refs = {}) => requirementGaps("change-v3","R2",r2,sources,refs);
  expect(review(template+"malformed")).toHaveProperty("error");
  const ledger = template.replace("|  |  |  |","| Totals | REFERENCE | REPORT-7 |\n| Private | LOCAL | |");
  expect(review(ledger)).toMatchObject({sourceErrors:[{source:"docs/broken.md",error:expect.any(String)}],gaps:[{source,candidates:[{key:"REPORT-7",missingRow:false,missingBinding:true}]}]});
  expect(review(ledger,{"REPORT-7":"docs/other.md"}).gaps?.[0]?.candidates[0]?.boundElsewhere).toBe("docs/other.md");
  const ordinary = await registrationReview("R2"), repaired = await registrationReview("R3");
  const {db,item,command,runtime,path,original} = repaired, expected = original.replace("[refs]\n",'[refs]\n"REPORT-7" = "docs/functional.md"\n');
  expect([readFileSync(ordinary.path,"utf8"),readFileSync(path,"utf8")]).toEqual([expected,original]);
  expect(repaired.proposal.event).toMatchObject({registration:{content:expected,additions:registrationRequest}});
  pauseCoordinatorScheduler(runtime);
  const {event} = await submitReadinessRepair(runtime,item.id,command);
  if (event.tag!=="READINESS_REPAIR_RECORDED") throw Error("no receipt");
  expect(readFileSync(path,"utf8")).toBe(expected);
  expect(event.members.map(m=>[m.owner,!!m.revalidate])).toEqual([["R1",true],["R2",false],["DESIGN",false],["PLAN",false]]);
  for (const member of event.members) {
    const ref = loadArtifact(db,member.artifactRefId), other = ref.repositoryPath.replace(item.id,ordinary.item.id);
    const published = readFileSync(join(item.repositoryRoot,ref.repositoryPath),"utf8");
    expect(published).toBe(readFileSync(join(ordinary.item.repositoryRoot,other),"utf8"));
    if (member.owner!=="R1") for(const key of ["FR-02","REPORT-7"]) expect(published).toContain(key);
    const deps = loadArtifactDependencyEdgesForOwners(db,[ref.id]).map(([,id])=>loadArtifact(db,id));
    expect(deps.filter(d=>d.role==="PROJECT_MANIFEST").map(d=>d.sha256)).toEqual([sha256Text(expected)]);
  }
}, 65000);

test("R3-REGISTRATION-RECOVERY", async () => {
  const {runtime,item,db,path,original,command} = await registrationReview("R3"), foreign = original+"\n# concurrent change\n";
  pauseCoordinatorScheduler(runtime);
  const accept = (owner=runtime) => submitReadinessRepair(owner,item.id,command);
  writeFileSync(path,foreign);
  await expect(accept()).rejects.toThrow();
  expect(readFileSync(path,"utf8")).toBe(foreign);
  expect(loadRunEvents(db,command.expectedRunId)).toHaveLength(command.expectedRunEventSequence);
  writeFileSync(path,original);
  db.exec("CREATE TEMP TRIGGER stop_settlement BEFORE INSERT ON workItemDecisions BEGIN SELECT RAISE(ABORT,'interrupted'); END");
  await expect(accept()).rejects.toThrow("interrupted");
  db.exec("DROP TRIGGER stop_settlement");
  const r2 = join(item.repositoryRoot,dirname(item.sourcePath),"requirements.md"), documentInode=statSync(r2).ino;
  expect(readFileSync(r2,"utf8")).toContain("REPORT-7");
  writeFileSync(path,original); // Reopen the persisted boundary before manifest replacement.
  const restarted = createCoordinatorRuntime(db,runtime.stateRoot,runtime.environment,runtime.config);
  pauseCoordinatorScheduler(restarted);
  expect(loadWorkItemDecisions(db,item.id)).toHaveLength(command.expectedDecisionSequence);
  const receipt = await accept(restarted), inode = statSync(path).ino;
  expect(await accept(restarted)).toEqual(receipt);
  expect(statSync(r2).ino).toBe(documentInode);
  expect(statSync(path).ino).toBe(inode);
  expect(readFileSync(path,"utf8")).toBe(original.replace("[refs]\n",'[refs]\n"REPORT-7" = "docs/functional.md"\n'));
  expect(loadWorkItemDecisions(db,item.id).filter(d=>d.event.tag==="READINESS_REPAIR_RECORDED")).toHaveLength(1);
}, 40000);
