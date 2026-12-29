import { expect, test } from "bun:test";
import type { ArtifactProposalCreatedContent, WorkItemSourceSnapshot } from "../src/core/contracts.ts";
import { requireScopeEvidence } from "../src/core/stage-admission.ts";
import { sha256Text } from "../src/shell/runtime.ts";

const bodyMarkdown = [
  "# Archive policy", "## Requested outcome", "Review the policy.",
  "## Current context", "Purge old backups.", "## Constraints/non-goals",
  "No deletions.", "## Evidence/references", "",
].join("\n");
const source: Pick<WorkItemSourceSnapshot, "sha256" | "bodyMarkdown" | "metadata"> = {
  sha256: sha256Text(bodyMarkdown), bodyMarkdown,
  metadata: { formatVersion: 1, schemaId: "change-v3", projectId: "archive",
    id: "work_179dfa3a-7275-48e9-931f-385fa6ce1a51", concernIds: [] },
};
const review = {
  sourceSha256: source.sha256, outcomes: [{start: 0, end: 18, delegated: false}],
  exclusions: [{start: 0, end: 13}], tasks: [], deviations: [],
};
const task = { taskId: "purge", outcome: 0 };
const proposal: ArtifactProposalCreatedContent = {
  tag: "ARTIFACT_PROPOSAL_CREATED", role: "R2", targetPath: "requirements.md",
  authorityLayer: null, baseSha256: null, supersedesProposalEventId: null,
  rationale: "Review the policy", content: "Assess the retention procedure.", scopeEvidence: review,
};

test("R2-INTENT-TRACE", () => {
  expect(() => requireScopeEvidence(source, proposal)).not.toThrow();
  const expanded = { ...proposal, content: "Delete the backups." };
  expect(() => requireScopeEvidence(source, { ...expanded,
    scopeEvidence: { ...review, tasks: [task] },
  })).toThrow(/scope|task/i);
  expect(() => requireScopeEvidence(source, { ...expanded,
    scopeEvidence: { ...review, outcomes: [{start: 0, end: 40, delegated: true}] },
  })).toThrow(/scope|outcome/i);
  expect(() => requireScopeEvidence(source, { ...expanded,
    scopeEvidence: { ...review, exclusions: [] },
  })).toThrow(/scope|exclusion/i);
});

test("R3-PREREQUISITE-SCOPE", () => {
  const question = { tag: "HUMAN_INPUT_REQUESTED", category: "AUTHORITY_DECISION",
    question: "Authorize deletion of the backups?" } as const;
  expect(() => requireScopeEvidence(source, question, ["purge"])).toThrow(/scope/i);
  expect(() => requireScopeEvidence(source, { ...question,
    scopeEvidence: { ...review, question: {taskId: "purge"}, tasks: [task] },
  }, ["purge"])).toThrow(/scope|task|outcome/i);
  expect(() => requireScopeEvidence(source, { ...question, category: "INFORMATION",
    question: "Which revision of the policy should be reviewed?",
    scopeEvidence: { ...review, question: "CLARIFICATION" },
  })).not.toThrow();
  const deliveryBody = bodyMarkdown.replace("Review the policy.", "Purge old backups.").replace("No deletions.", "No transfers.");
  const delivery = { ...source, bodyMarkdown: deliveryBody, sha256: sha256Text(deliveryBody) };
  const prerequisite = { ...question, scopeEvidence: { ...review, sourceSha256: delivery.sha256,
    outcomes: [{start: 0, end: 18, delegated: true}], question: {taskId: "purge"}, tasks: [task] } };
  expect(() => requireScopeEvidence(delivery, prerequisite, ["purge"])).not.toThrow();
  expect(() => requireScopeEvidence(delivery, prerequisite, ["export"])).toThrow(/scope|task/i);
});

test("R3-SCOPE-CLEAR", () => {
  const clear = { ...proposal, role: "R3" as const, targetPath: "readiness-review.md",
    assessment: { result: "CLEAR" as const, edits: [] } };
  expect(() => requireScopeEvidence(source, clear)).not.toThrow();
  expect(() => requireScopeEvidence(source, { ...clear,
    scopeEvidence: { ...review, deviations: [{owner: "R2", start: 0, end: 18}] },
  }, [], new Map([["R2", "Purge old backups."]]))).toThrow(/scope|deviation|clear/i);
  expect(() => requireScopeEvidence(source, clear, ["purge"])).toThrow(/scope|task/i);
  expect(() => requireScopeEvidence(source, { ...clear,
    scopeEvidence: { ...review, sourceSha256: sha256Text("superseded") },
  })).toThrow(/scope|source/i);
});
