import { expect, test } from "bun:test";
import { expect as browserExpect } from "@playwright/test";
import { repairFixture } from "./stage-readiness-repair.test.ts";
import { submitRunInput } from "../src/daemon/stage.ts";
import { submitReadinessRepair } from "../src/daemon/stage-settlement.ts";
import { loadRunsForWorkItem } from "../src/shell/sqlite.ts";
import { readAgentInstructionsState, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";

const checkReview = (prompt: string) => {
  expect(prompt).toContain("Current Readiness instructions");
  expect(prompt).toContain("Pinned artifact and signed execution evidence only");
  expect(prompt).toContain("Use the return-stage heading to identify affected owners");
  expect(prompt).toContain("Propose complete replacements for affected documents");
  expect(prompt).toContain("Order binds the source hash");
  expect(prompt).toContain("proposal-level registrationRequest: [{key,source}]");
  expect(prompt).not.toContain("emit the existing readiness verdict or exact return");
  expect(prompt).not.toContain("must set supersedesProposalEventId");
  expect(prompt).toContain("one compact JSON object per event");
  expect(prompt).toContain("{owner,passage}");
  expect(prompt).not.toContain("{owner,start,end}");
  expect(prompt).toMatch(/@@[0-9a-f]{32} END/);
};

test("R3-EFFECTIVE-INSTRUCTIONS", async () => {
  const f = await repairFixture(), {runtime,item,run,prompts} = f;
  checkReview(prompts.at(-1)!);
  expect(prompts[0]).not.toContain("Current Readiness instructions");
  const state = readAgentInstructionsState(runtime.stateRoot);
  const marker = "Project-specific reassessment method";
  const projectSettings = state.configuration.projectSettings.map(p=>({...p,promptOverrides:[{id:"r3",markdown:marker}]}));
  expect(writeAgentInstructionsExpected(runtime.stateRoot,state.sha256,{...state.configuration,projectSettings})).not.toBeNull();
  f.replies.explain = true;
  await submitRunInput(runtime,run.id,"Explain",null);
  await runtime.stageTurnTasks.get(run.id);
  while(runtime.operatorMutations.has(item.id)) await Bun.sleep(1);
  checkReview(prompts.at(-1)!);
  expect(prompts.at(-1)).not.toContain(marker);
  f.replies.explain=false; f.replies.count=0;
  await submitReadinessRepair(runtime,item.id,f.commandFor());
  await browserExpect.poll(()=>prompts.at(-1)?.includes(marker),{timeout:15000}).toBe(true);
  const next=loadRunsForWorkItem(runtime.database,item.id).findLast(r=>r.stage==="R3")!;
  expect(next.id).not.toBe(run.id);
  await runtime.stageTurnTasks.get(next.id);
  const defect=await repairFixture(0,false,"defect-v3","Review the documented procedure only.");
  checkReview(defect.prompts.at(-1)!);
  expect(defect.prompts.at(-1)).toContain("Review the documented procedure only.");
}, 90000);
