import { expect, test } from "bun:test";
import {
  ArtifactRefSchema,
  type ReadinessReturnTarget,
  ReadinessReturnTargetSchema,
  RunEventSchema,
  RunSchema,
  type Sha256,
  type WorkItem,
  WorkItemDecisionSchema,
} from "../src/core/contracts.ts";
import {
  admittedReadinessRepairProposal,
  admittedRepairCompletion,
  readinessRepairIsAdmitted,
  repairEvidenceForReceipt,
} from "../src/core/stage-admission.ts";
import { conformanceEventMatchesRepair } from "../src/core/governance.ts";

const WI = "work_11111111-1111-4111-8111-111111111111";
const RUN = "run_22222222-2222-4222-8222-222222222222";
const RUN2 = "run_55555555-5555-4555-8555-555555555555";
const ART = "artifact_33333333-3333-4333-8333-333333333333";
const EVENT = "event_44444444-4444-4444-8444-444444444444";
const PROPOSAL = "event_66666666-6666-4666-8666-666666666666";
const CONSENT = "event_77777777-7777-4777-8777-777777777777";
const PATH = "docs/order/work-items/plan.md";
const TIME = "2026-12-21T00:00:00.000Z";
const COMMIT = "a".repeat(40);
const TARGET_HASH: Sha256 = `sha256:${"a".repeat(64)}`;
const OTHER_HASH: Sha256 = `sha256:${"b".repeat(64)}`;
const CONTENT = "# corrected\n";

type Overrides = Partial<{
  stage: WorkItem["stage"];
  owner: ReadinessReturnTarget["owner"];
  sha256: Sha256;
  advisory: boolean;
  activeRun: boolean;
  packageHash: Sha256 | null;
  consentEventId: string | null;
  postimage: string;
}>;

const makeInput = (o: Overrides = {}) => {
  const target = ReadinessReturnTargetSchema.parse({
    artifactRefId: ART, repositoryPath: PATH, role: "PLAN", sha256: TARGET_HASH,
    owner: o.owner ?? "PLAN", findingId: "F-1",
  });
  const run = RunSchema.parse({
    id: RUN, workItemId: WI, executionTaskId: null, stage: "R3", mode: "INTERACTIVE", role: "STAGE",
    triggerEventId: null, status: "COMPLETED", attempt: 1, baselineCommit: COMMIT, contextHash: TARGET_HASH,
    providerSessionId: null, terminalClassification: null, startedAt: TIME, endedAt: TIME,
  });
  const events = [
    RunEventSchema.parse({
      id: EVENT, runId: RUN, sequence: 1, occurredAt: TIME,
      event: { tag: "STAGE_OUTCOME_PROPOSED", completion: {
        stage: "R3", outcome: "RETURN_TO_PLAN", ...(o.advisory === false ? {} : { returnTarget: target }),
      } },
    }),
    RunEventSchema.parse({
      id: PROPOSAL, runId: RUN, sequence: 2, occurredAt: TIME,
      event: { tag: "ARTIFACT_PROPOSAL_CREATED", targetPath: PATH, baseSha256: TARGET_HASH, role: "PLAN",
        authorityLayer: null, content: CONTENT, rationale: "Closure finding", supersedesProposalEventId: null },
    }),
    RunEventSchema.parse({
      id: CONSENT, runId: RUN, sequence: 3, occurredAt: TIME,
      event: { tag: "HUMAN_INPUT_RECEIVED", requestEventId: o.consentEventId === undefined ? PROPOSAL : o.consentEventId,
        text: "Apply the exact proposal" },
    }),
  ];
  const artifacts = [ArtifactRefSchema.parse({
    id: ART, workItemId: WI, repositoryPath: PATH, role: "PLAN", authorityLayer: null,
    sha256: o.sha256 ?? TARGET_HASH, gitCommit: null,
  })];
  const runs = o.activeRun ? [run, RunSchema.parse({ ...run, id: RUN2, status: "RUNNING", endedAt: null })] : [run];
  const workItem: Pick<WorkItem, "id" | "schemaId" | "stage" | "status"> = {
    id: WI, schemaId: "change-v2", stage: o.stage ?? "R3", status: "ACTIVE",
  };
  return [workItem, target, runs, events, [], artifacts, o.packageHash ?? null,
    PROPOSAL, CONSENT, o.postimage === undefined ? CONTENT : o.postimage] as const;
};

const admitted = (o: Overrides = {}): boolean => readinessRepairIsAdmitted(...makeInput(o));

test("admission binds the exact proposal, consent and postimage", () => {
  expect(admitted()).toBe(true);
  expect(admitted({ stage: "AWAITING_SIGNOFF", packageHash: TARGET_HASH })).toBe(true);
  expect(admitted({ postimage: "# different\n" })).toBe(false);
  expect(admitted({ consentEventId: null })).toBe(false);
  expect(admitted({ consentEventId: EVENT })).toBe(false);
});

test("admission refuses stale, non-upstream, contested and post-signoff cases", () => {
  expect(admitted({ sha256: OTHER_HASH })).toBe(false);
  expect(admitted({ owner: "R3" })).toBe(false);
  expect(admitted({ activeRun: true })).toBe(false);
  expect(admitted({ advisory: false })).toBe(false);
  expect(admitted({ stage: "EXECUTION" })).toBe(false);
  expect(admitted({ stage: "AWAITING_SIGNOFF" })).toBe(false);
});

test("pure selector returns the finding-named proposal only", () => {
  const [wi, , runs, events] = makeInput();
  const selected = admittedReadinessRepairProposal(wi.id, runs[0]!, events);
  expect(selected?.proposal.tag).toBe("ARTIFACT_PROPOSAL_CREATED");
  expect(selected?.target.findingId).toBe("F-1");
  expect(selected?.proposal.role).toBe("PLAN");
  expect(admittedReadinessRepairProposal(wi.id, runs[0]!, makeInput({ advisory: false })[3])).toBe(null);
});

const receipt = WorkItemDecisionSchema.parse({
  id: EVENT, workItemId: WI, sequence: 1, occurredAt: TIME, sourceSha256: TARGET_HASH,
  event: { tag: "READINESS_REPAIR_RECORDED", findingId: "F-1", artifactRefId: ART,
    postimageSha256: TARGET_HASH, proposalEventId: PROPOSAL, consentEventId: CONSENT,
    owner: "PLAN", justification: "Apply exact proposal" },
});
const artifact = ArtifactRefSchema.parse({
  id: ART, workItemId: WI, repositoryPath: PATH, role: "PLAN", authorityLayer: null,
  sha256: TARGET_HASH, gitCommit: null,
});
const evidence = repairEvidenceForReceipt(receipt, artifact);
const conformance = {
  tag: "CONFORMANCE_PASSED" as const, stage: "PLAN" as const, outputArtifactRefIds: [ART],
  contextHash: TARGET_HASH, evidence, repairReceiptEventId: receipt.id,
};

test("repair evidence is non-empty and conformance matches the receipt without a provider run", () => {
  expect(evidence.length).toBe(1);
  expect(evidence[0]?.sha256).toBe(TARGET_HASH);
  expect(conformanceEventMatchesRepair(conformance, receipt, artifact, TARGET_HASH)).toBe(true);
  expect(conformanceEventMatchesRepair({ ...conformance, evidence: [] }, receipt, artifact, TARGET_HASH)).toBe(false);
  expect(conformanceEventMatchesRepair({ ...conformance, stage: "R3" }, receipt, artifact, TARGET_HASH)).toBe(false);
});

test("admittedRepairCompletion derives completion with no STAGE_COMPLETED", () => {
  const [, , runs] = makeInput();
  const events = [RunEventSchema.parse({ id: CONSENT, runId: RUN, sequence: 4, occurredAt: TIME, event: conformance })];
  const completion = admittedRepairCompletion(WI, runs[0]!, events, [receipt], [artifact], TARGET_HASH);
  expect(completion?.tag).toBe("STAGE_COMPLETED");
  expect(completion?.artifactRefIds[0]).toBe(ART);
  expect(admittedRepairCompletion(WI, runs[0]!, events, [], [artifact], TARGET_HASH)).toBe(null);
  expect(admittedRepairCompletion(WI, runs[0]!, events, [receipt], [artifact], OTHER_HASH)).toBe(null);
});
