import { expect, test } from "bun:test";
import { type StageCompletion, type WorkItem, WorkItemSchema, type WorkStage, type WorkStatus, type WorkOutcome } from "../src/core/contracts.ts";
import { transitionWorkItem, type WorkItemTransitionCause } from "../src/core/lifecycle.ts";
import { providerEventSchemaForRole } from "../src/core/provider-contract.ts";

type State = `${WorkStage}/${WorkStatus}`;
type Tuple = readonly [WorkStage, WorkStatus, WorkOutcome | null];
type Variant<C extends WorkItemTransitionCause = WorkItemTransitionCause> = readonly [cause: C, expected: Partial<Record<State, Tuple>>, excluded?: readonly State[]];
const states = [
  "IDEA/ACTIVE", "R1/ACTIVE", "R1/BLOCKED", "R2/ACTIVE", "R2/BLOCKED", "DESIGN/ACTIVE",
  "DESIGN/BLOCKED", "PLAN/ACTIVE", "PLAN/BLOCKED", "R3/ACTIVE", "R3/BLOCKED", "AWAITING_SIGNOFF/ACTIVE",
  "AWAITING_SIGNOFF/BLOCKED", "EXECUTION/ACTIVE", "EXECUTION/BLOCKED", "AWAITING_ACCEPTANCE/ACTIVE", "AWAITING_ACCEPTANCE/BLOCKED", "COMPLETE/COMPLETE",
] as const satisfies readonly State[];
const r1 = ["R1", "ACTIVE", null] as const, r2 = ["R2", "ACTIVE", null] as const;
const design = ["DESIGN", "ACTIVE", null] as const, plan = ["PLAN", "ACTIVE", null] as const, r3 = ["R3", "ACTIVE", null] as const;
const execution = ["EXECUTION", "ACTIVE", null] as const, qa = ["AWAITING_ACCEPTANCE", "ACTIVE", null] as const;
const candidate = ["COMPLETE", "COMPLETE", "CANDIDATE_DONE"] as const, noop = ["COMPLETE", "COMPLETE", "ALREADY_SATISFIED"] as const;
const completions = [
  [{ stage: "R1", outcome: "CONFIRMED" }, "R1/ACTIVE"],
  [{ stage: "R1", outcome: "DISPROVEN" }, "R1/ACTIVE"],
  [{ stage: "R1", outcome: "DUPLICATE" }, "R1/ACTIVE"],
  [{ stage: "R1", outcome: "ALREADY_SATISFIED" }, "R1/ACTIVE"],
  [{ stage: "R1", outcome: "INVESTIGATION_COMPLETE" }, "R1/ACTIVE"],
  [{ stage: "R1", outcome: "AUDIT_COMPLETE" }, "R1/ACTIVE"],
  [{ stage: "R2", outcome: "ACCEPTED" }, "R2/ACTIVE"],
  [{ stage: "DESIGN", outcome: "ACCEPTED" }, "DESIGN/ACTIVE"],
  [{ stage: "PLAN", outcome: "ACCEPTED" }, "PLAN/ACTIVE"],
  [{ stage: "R3", outcome: "READY_FOR_SIGNOFF" }, "R3/ACTIVE"],
  [{ stage: "R3", outcome: "RETURN_TO_RESEARCH" }, "R3/ACTIVE"],
  [{ stage: "R3", outcome: "RETURN_TO_REQUIREMENTS" }, "R3/ACTIVE"],
  [{ stage: "R3", outcome: "RETURN_TO_DESIGN" }, "R3/ACTIVE"],
  [{ stage: "R3", outcome: "RETURN_TO_PLAN" }, "R3/ACTIVE"],
] as const satisfies readonly (readonly [StageCompletion, State])[];
const item = (state: State): WorkItem => {
  const [stage, status] = state.split("/");
  return WorkItemSchema.parse({
    id: "work_00000000-0000-4000-8000-000000000001", projectId: "lifecycle", repositoryRoot: "/tmp/lifecycle", title: "Lifecycle", origin: "CREATED", schemaId: "change-v2",
    sourcePath: "docs/order/work-items/work_00000000-0000-4000-8000-000000000001/work-request.md", sourceSha256: "sha256:" + "0".repeat(64),
    derivedFromWorkItemId: null, stage, status, outcome: status === "COMPLETE" ? "CANDIDATE_DONE" : null, concernIds: [], archived: false, createdAt: "2026-12-16T00:00:00.000Z",
  });
};
const retained = (keys: readonly State[], status?: WorkStatus): Partial<Record<State, Tuple>> => Object.fromEntries(keys.map(key => {
  const [stage, prior] = key.split("/") as [WorkStage, WorkStatus];
  return [key, [stage, status ?? prior, stage === "COMPLETE" ? "CANDIDATE_DONE" : null]];
}));
// Literal expectations from GW-DOC-WORK-LIFECYCLE §2.2 and closure PLAN §10.2.4, LC-D01–D16.
const cases = {
  START_RESEARCH: ["LC-D01 Start Research requires IDEA ACTIVE", [[{ tag: "START_RESEARCH" }, { "IDEA/ACTIVE": r1 }]]],
  STAGE_COMPLETED: ["LC-D02 provider completion preserves phase", completions.map(([completion]) => [{ tag: "STAGE_COMPLETED", completion }, retained(states)] as const)],
  HUMAN_STAGE_ACCEPTED: ["LC-D17 human Advance owns preapproval phase changes", [
    [{ tag: "HUMAN_STAGE_ACCEPTED", completion: { stage: "R1", outcome: "CONFIRMED" } }, { "R1/ACTIVE": r2, "R1/BLOCKED": r2 }],
    [{ tag: "HUMAN_STAGE_ACCEPTED", completion: { stage: "R2", outcome: "ACCEPTED" } }, { "R2/ACTIVE": design, "R2/BLOCKED": design }],
    [{ tag: "HUMAN_STAGE_ACCEPTED", completion: { stage: "DESIGN", outcome: "ACCEPTED" } }, { "DESIGN/ACTIVE": plan, "DESIGN/BLOCKED": plan }],
    [{ tag: "HUMAN_STAGE_ACCEPTED", completion: { stage: "PLAN", outcome: "ACCEPTED" } }, { "PLAN/ACTIVE": r3, "PLAN/BLOCKED": r3 }],
    [{ tag: "HUMAN_STAGE_ACCEPTED", completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" } }, { "R3/ACTIVE": ["AWAITING_SIGNOFF", "ACTIVE", null], "R3/BLOCKED": ["AWAITING_SIGNOFF", "ACTIVE", null] }],
  ]],
  SOURCE_AUTHORITY_CHANGED: ["LC-D03 source changes preserve intake and terminality", [[{ tag: "SOURCE_AUTHORITY_CHANGED" }, {
    ...retained(states.filter(state => !state.startsWith("EXECUTION/") && !state.startsWith("AWAITING_ACCEPTANCE/") && state !== "COMPLETE/COMPLETE"), "ACTIVE"),
    ...retained(["EXECUTION/ACTIVE", "EXECUTION/BLOCKED", "AWAITING_ACCEPTANCE/ACTIVE", "AWAITING_ACCEPTANCE/BLOCKED"], "BLOCKED"),
    "COMPLETE/COMPLETE": candidate,
  }]]],
  LIFECYCLE_ARTIFACT_CHANGED: ["LC-D04 artifact changes retain the admitted editable owner tuple", [
    [{ tag: "LIFECYCLE_ARTIFACT_CHANGED", owner: "R1" }, retained(states.filter(state => /^(R1|R2|DESIGN|PLAN|R3|AWAITING_SIGNOFF)\//.test(state)), "ACTIVE")],
    [{ tag: "LIFECYCLE_ARTIFACT_CHANGED", owner: "R2" }, retained(states.filter(state => /^(R2|DESIGN|PLAN|R3|AWAITING_SIGNOFF)\//.test(state)), "ACTIVE")],
    [{ tag: "LIFECYCLE_ARTIFACT_CHANGED", owner: "DESIGN" }, retained(states.filter(state => /^(DESIGN|PLAN|R3|AWAITING_SIGNOFF)\//.test(state)), "ACTIVE")],
    [{ tag: "LIFECYCLE_ARTIFACT_CHANGED", owner: "PLAN" }, retained(states.filter(state => /^(PLAN|R3|AWAITING_SIGNOFF)\//.test(state)), "ACTIVE")],
  ]],
  STAGE_RETURN: ["LC-D05 human Return requires an earlier reached owner", [
    [{ tag: "STAGE_RETURN", owner: "R1" }, { "R2/ACTIVE": r1, "R2/BLOCKED": r1, "DESIGN/ACTIVE": r1, "DESIGN/BLOCKED": r1, "PLAN/ACTIVE": r1, "PLAN/BLOCKED": r1, "R3/ACTIVE": r1, "R3/BLOCKED": r1, "AWAITING_SIGNOFF/ACTIVE": r1, "AWAITING_SIGNOFF/BLOCKED": r1 }],
    [{ tag: "STAGE_RETURN", owner: "R2" }, { "DESIGN/ACTIVE": r2, "DESIGN/BLOCKED": r2, "PLAN/ACTIVE": r2, "PLAN/BLOCKED": r2, "R3/ACTIVE": r2, "R3/BLOCKED": r2, "AWAITING_SIGNOFF/ACTIVE": r2, "AWAITING_SIGNOFF/BLOCKED": r2 }],
    [{ tag: "STAGE_RETURN", owner: "DESIGN" }, { "PLAN/ACTIVE": design, "PLAN/BLOCKED": design, "R3/ACTIVE": design, "R3/BLOCKED": design, "AWAITING_SIGNOFF/ACTIVE": design, "AWAITING_SIGNOFF/BLOCKED": design }],
    [{ tag: "STAGE_RETURN", owner: "PLAN" }, { "R3/ACTIVE": plan, "R3/BLOCKED": plan, "AWAITING_SIGNOFF/ACTIVE": plan, "AWAITING_SIGNOFF/BLOCKED": plan }],
    [{ tag: "STAGE_RETURN", owner: "R3" }, { "AWAITING_SIGNOFF/ACTIVE": r3, "AWAITING_SIGNOFF/BLOCKED": r3 }],
  ]],
  CONFORMANCE_RETURN: ["LC-D06 conformance return requires an active later stage", [
    [{ tag: "CONFORMANCE_RETURN", owner: "R1" }, retained(["R2/ACTIVE", "DESIGN/ACTIVE", "PLAN/ACTIVE", "R3/ACTIVE"])],
    [{ tag: "CONFORMANCE_RETURN", owner: "R2" }, retained(["DESIGN/ACTIVE", "PLAN/ACTIVE", "R3/ACTIVE"])],
    [{ tag: "CONFORMANCE_RETURN", owner: "DESIGN" }, retained(["PLAN/ACTIVE", "R3/ACTIVE"])],
    [{ tag: "CONFORMANCE_RETURN", owner: "PLAN" }, retained(["R3/ACTIVE"])],
    [{ tag: "CONFORMANCE_RETURN", owner: "R3" }, {}],
  ]],
  BLOCK_CURRENT_OWNER: ["LC-D07 blocking retains the active owner", [[{ tag: "BLOCK_CURRENT_OWNER" }, {
    "R1/ACTIVE": ["R1", "BLOCKED", null], "R2/ACTIVE": ["R2", "BLOCKED", null], "DESIGN/ACTIVE": ["DESIGN", "BLOCKED", null], "PLAN/ACTIVE": ["PLAN", "BLOCKED", null],
    "R3/ACTIVE": ["R3", "BLOCKED", null], "AWAITING_SIGNOFF/ACTIVE": ["AWAITING_SIGNOFF", "BLOCKED", null], "EXECUTION/ACTIVE": ["EXECUTION", "BLOCKED", null], "AWAITING_ACCEPTANCE/ACTIVE": ["AWAITING_ACCEPTANCE", "BLOCKED", null],
  }]]],
  RESUME_CURRENT_OWNER: ["LC-D08 resolved Resume retains its blocked owner", [[{ tag: "RESUME_CURRENT_OWNER" }, {
    "R1/BLOCKED": r1, "R2/BLOCKED": r2, "DESIGN/BLOCKED": design, "PLAN/BLOCKED": plan, "R3/BLOCKED": r3, "AWAITING_SIGNOFF/BLOCKED": ["AWAITING_SIGNOFF", "ACTIVE", null], "EXECUTION/BLOCKED": execution,
  }]]],
  SIGN_OFF: ["LC-D09 signoff changes only the ready owner", [[{ tag: "SIGN_OFF" }, { "AWAITING_SIGNOFF/ACTIVE": execution }]]],
  RECONCILE_AUTHORITY: ["LC-D10 stale reconciliation returns the admitted owner", [
    [{ tag: "RECONCILE_AUTHORITY", owner: "R1" }, { ...retained(["R2/ACTIVE", "R2/BLOCKED", "DESIGN/ACTIVE", "DESIGN/BLOCKED", "PLAN/ACTIVE", "PLAN/BLOCKED", "R3/ACTIVE", "R3/BLOCKED", "AWAITING_SIGNOFF/ACTIVE"], "ACTIVE"), ...retained(["AWAITING_ACCEPTANCE/ACTIVE", "AWAITING_ACCEPTANCE/BLOCKED"], "BLOCKED") }],
    [{ tag: "RECONCILE_AUTHORITY", owner: "R2" }, { ...retained(["DESIGN/ACTIVE", "DESIGN/BLOCKED", "PLAN/ACTIVE", "PLAN/BLOCKED", "R3/ACTIVE", "R3/BLOCKED", "AWAITING_SIGNOFF/ACTIVE"], "ACTIVE"), ...retained(["AWAITING_ACCEPTANCE/ACTIVE", "AWAITING_ACCEPTANCE/BLOCKED"], "BLOCKED") }],
    [{ tag: "RECONCILE_AUTHORITY", owner: "DESIGN" }, { ...retained(["PLAN/ACTIVE", "PLAN/BLOCKED", "R3/ACTIVE", "R3/BLOCKED", "AWAITING_SIGNOFF/ACTIVE"], "ACTIVE"), ...retained(["AWAITING_ACCEPTANCE/ACTIVE", "AWAITING_ACCEPTANCE/BLOCKED"], "BLOCKED") }],
    [{ tag: "RECONCILE_AUTHORITY", owner: "PLAN" }, { ...retained(["R3/ACTIVE", "R3/BLOCKED", "AWAITING_SIGNOFF/ACTIVE"], "ACTIVE"), ...retained(["AWAITING_ACCEPTANCE/ACTIVE", "AWAITING_ACCEPTANCE/BLOCKED"], "BLOCKED") }],
    [{ tag: "RECONCILE_AUTHORITY", owner: "R3" }, { ...retained(["AWAITING_SIGNOFF/ACTIVE"], "ACTIVE"), ...retained(["AWAITING_ACCEPTANCE/ACTIVE", "AWAITING_ACCEPTANCE/BLOCKED"], "BLOCKED") }],
  ]],
  EXECUTION_RETURN: ["LC-D11 execution return retains its classified target", [
    [{ tag: "EXECUTION_RETURN", owner: "R1" }, retained(["EXECUTION/ACTIVE", "EXECUTION/BLOCKED"], "BLOCKED")],
    [{ tag: "EXECUTION_RETURN", owner: "R2" }, retained(["EXECUTION/ACTIVE", "EXECUTION/BLOCKED"], "BLOCKED")],
    [{ tag: "EXECUTION_RETURN", owner: "DESIGN" }, retained(["EXECUTION/ACTIVE", "EXECUTION/BLOCKED"], "BLOCKED")],
    [{ tag: "EXECUTION_RETURN", owner: "PLAN" }, retained(["EXECUTION/ACTIVE", "EXECUTION/BLOCKED", "AWAITING_ACCEPTANCE/ACTIVE", "AWAITING_ACCEPTANCE/BLOCKED"], "BLOCKED")],
    [{ tag: "EXECUTION_RETURN", owner: "R3" }, retained(["EXECUTION/ACTIVE", "EXECUTION/BLOCKED"], "BLOCKED")],
  ]],
  HUMAN_SIGNED_RETURN: ["LC-D18 human signed Return selects earlier authoring owner", [
    [{ tag: "HUMAN_SIGNED_RETURN", owner: "PLAN" }, { "EXECUTION/BLOCKED": plan, "AWAITING_ACCEPTANCE/BLOCKED": plan }],
  ]],
  EXECUTION_COMPLETED: ["LC-D12 execution completion distinguishes candidate and noop", [
    [{ tag: "EXECUTION_COMPLETED", outcome: "CANDIDATE_DONE" }, { "EXECUTION/ACTIVE": qa }],
    [{ tag: "EXECUTION_COMPLETED", outcome: "ALREADY_SATISFIED" }, { "EXECUTION/ACTIVE": noop }],
  ]],
  QA_REVIEW_STARTED: ["LC-D13 QA correction reenters execution", [[{ tag: "QA_REVIEW_STARTED" }, { "AWAITING_ACCEPTANCE/ACTIVE": execution }]]],
  CANDIDATE_VERIFIED: ["LC-D14 verified candidate alone completes QA", [[{ tag: "CANDIDATE_VERIFIED" }, { "AWAITING_ACCEPTANCE/ACTIVE": candidate }]]],
  QA_VERIFICATION_HELD: ["LC-D15 QA hold retains the candidate owner", [[{ tag: "QA_VERIFICATION_HELD" }, { "AWAITING_ACCEPTANCE/ACTIVE": ["AWAITING_ACCEPTANCE", "BLOCKED", null] }]]],
  QA_VERIFICATION_RESUMED: ["LC-D16 QA Resume restores the held owner", [[{ tag: "QA_VERIFICATION_RESUMED" }, { "AWAITING_ACCEPTANCE/BLOCKED": qa }]]],
} satisfies { [K in WorkItemTransitionCause["tag"]]: readonly [string, readonly Variant<Extract<WorkItemTransitionCause, { tag: K }>>[]] };

for (const entry of Object.values(cases)) {
  const [title, variants]: readonly [string, readonly Variant[]] = entry;
  test(title, () => {
    if (title === "LC-D09 signoff changes only the ready owner") {
      expect(providerEventSchemaForRole("STAGE").safeParse({ tag: "SIGN_OFF" }).success).toBe(false);
      expect(transitionWorkItem(item("R3/ACTIVE"), { tag: "STAGE_COMPLETED", completion: { stage: "R3", outcome: "READY_FOR_SIGNOFF" } }).stage).toBe("R3");
    }
    for (const [cause, expected, excluded = []] of variants) for (const state of [...states, ...(cause.tag === "BLOCK_CURRENT_OWNER" ? ["IDEA/BLOCKED"] as const : [])]) {
      if (excluded.includes(state)) continue; // Matching ACTIVE completion successes belong to LC-C01–C14.
      const input = item(state), before = structuredClone(input), result = expected[state];
      const context = `${JSON.stringify(cause)} ${state}`;
      const allowed = cause.tag === "HUMAN_STAGE_ACCEPTED" && cause.completion.stage === "R1" ? ["CONFIRMED"] as const : null;
      if (result === undefined) expect(() => transitionWorkItem(input, cause, allowed), context).toThrow(TypeError);
      else expect(transitionWorkItem(input, cause, allowed), context).toEqual({ stage: result[0], status: result[1], outcome: result[2] });
      expect(input, `${context} preserves input`).toEqual(before);
    }
  });
}
