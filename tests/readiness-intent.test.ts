import { expect, test } from "bun:test";
import type { ArtifactProposalCreatedContent } from "../src/core/contracts.ts";
import { requireScopeEvidence } from "../src/core/stage-admission.ts";
import { operationFreeProjection, providerOutputProjectionForRole } from "../src/shell/opencode-turn.ts";
import { sha256Text } from "../src/shell/runtime.ts";

const source = { sha256: sha256Text("## Requested outcome\nReview the policy.\n## Constraints/non-goals\nNo deletions.") };
const review = { sourceSha256: source.sha256, deviations: [] };
const stale = { ...review, sourceSha256: sha256Text("superseded") };
const bound = { ...review, question: { taskId: "purge" } };
const proposal: ArtifactProposalCreatedContent = {
  tag: "ARTIFACT_PROPOSAL_CREATED", role: "R2", targetPath: "requirements.md",
  authorityLayer: null, baseSha256: null, supersedesProposalEventId: null,
  rationale: "Review the policy", content: "Assess the retention procedure.", scopeEvidence: review,
};

test("R2-INTENT-TRACE", () => {
  const turn = providerOutputProjectionForRole("STAGE", {
    scopeSourceSha256: source.sha256, admittedProposalTuples: [proposal],
    stageCompletion: { stage: "R2", outcomes: ["ACCEPTED"], offeredArtifactRefIds: [] },
  });
  for (const { parseEvent } of [turn, operationFreeProjection(turn)]) {
    expect(parseEvent(proposal)).toEqual(proposal);
    for (const scopeEvidence of [undefined, stale, bound, { ...review, tasks: [] },
      { ...review, outcomes: [{ start: 0, end: 18, delegated: true }] }, { ...review, exclusions: [] }])
      expect(() => parseEvent({ ...proposal, content: "Delete the backups.", scopeEvidence })).toThrow();
  }
  expect(() => requireScopeEvidence(source, { ...proposal, scopeEvidence: bound })).toThrow(/scope/i);
  const defect = sha256Text("## Expected behavior\nShow the policy.\n## Behavior that must remain unchanged\nNo purges.");
  expect(() => requireScopeEvidence({ sha256: defect }, proposal)).toThrow(/scope/i);
  expect(() => requireScopeEvidence({ sha256: defect }, {
    ...proposal, scopeEvidence: { ...review, sourceSha256: defect },
  })).not.toThrow();
});

test("R3-PREREQUISITE-SCOPE", () => {
  const turn = providerOutputProjectionForRole("STAGE", {
    scopeSourceSha256: source.sha256,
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
  const delivery = { sha256: sha256Text("Purge old backups.") };
  const request = { ...unsupported, scopeEvidence: { ...bound, sourceSha256: delivery.sha256 } };
  expect(() => requireScopeEvidence(delivery, request, ["purge"])).not.toThrow();
  for (const ids of [[], ["export"], ["purge", "purge"]])
    expect(() => requireScopeEvidence(delivery, request, ids)).toThrow(/task/i);
});

const base = "## Policy\nPurge backups.\n## Notes\nPurge backups.\n";
const edit = { owner: "R2", targetPath: "requirements.md", baseSha256: sha256Text(base),
  artifactRefId: "artifact_179dfa3a-7275-48e9-931f-385fa6ce1a51" } as const;
const cited = { ...review, deviations: [{ owner: "R2", start: 10, end: 15 }, { owner: "R2", start: 16, end: 23 }] } as const;
const clear = { ...proposal, role: "R3" as const, targetPath: "readiness-review.md",
  assessment: { result: "CLEAR" as const, edits: [] } };
const correct = (content: string) => requireScopeEvidence(source, {
  ...clear, scopeEvidence: cited, assessment: { result: "FINDINGS", edits: [{ ...edit, content }] },
}, [], new Map([["R2", base]]));

test("R3-SCOPE-CLEAR", () => {
  expect(() => requireScopeEvidence(source, clear)).not.toThrow();
  expect(() => requireScopeEvidence(source, { ...clear, scopeEvidence: stale })).toThrow(/scope/i);
  expect(() => requireScopeEvidence(source, { ...clear, scopeEvidence: cited })).toThrow(/deviation/i);
  expect(() => correct(base)).toThrow(/deviation/i);
  expect(() => correct(base.replace("Notes", "Other"))).toThrow(/unchanged/i);
  expect(() => correct(base.replace("Purge", "Review"))).not.toThrow();
  expect(() => correct(base.replace("Purge", "Never purge"))).not.toThrow();
  expect(() => correct(base.replace("Purge backups.", ""))).not.toThrow();
  expect(() => correct(base.replace("Notes", "Policy"))).not.toThrow();
  expect(() => correct("## Notes\nPurge backups.\n## Policy\nPurge backups.\n")).toThrow(/unchanged/i);
});
