import { renderInstructionMethod } from "../core/agent-instructions.ts";
import { canonicalJson } from "../core/canonical.ts";
import {
  type AdmittedArtifactProposalTuple,
  type ArtifactRef,
  type InstructionMethodV3,
  type RunEvent,
  SignedTaskBlockJsonSchemaText,
  type StageCompletion,
  type WorkItem,
} from "../core/contracts.ts";
import type { PreSignoffStage } from "../core/governance.ts";
import {
  prospectiveR1CompletionsForSchema,
  stageTemplateForSchema,
  workItemDocumentPath,
} from "../core/work-item-source.ts";
import { loadValidatedProjectManifest } from "../shell/project.ts";
import type { ResolvedContext } from "./authority.ts";
import { renderArtifacts } from "./run-evidence";
import { renderStageFeedbackEvidence } from "./stage-feedback";

export const stagePrompt = async (
  workItem: WorkItem,
  stage: PreSignoffStage,
  context: ResolvedContext,
  currentStageDrafts: readonly ArtifactRef[],
  referenceRoots: readonly string[],
  causalFeedback: readonly RunEvent[] = [],
  completionArtifacts: readonly ArtifactRef[] = currentStageDrafts,
  decisionEvidence: readonly RunEvent[] = [],
  adoptedDecisionArtifacts: readonly ArtifactRef[] = [],
  stateRoot?: string,
  method: InstructionMethodV3 | null = null,
  admittedProposals: readonly AdmittedProposalTuple[] = [],
): Promise<string> => {
  const manifest = await loadValidatedProjectManifest(workItem.repositoryRoot);
  const expectedOutputPath = workItemDocumentPath(manifest.workItems.root, workItem.id, stage);
  // Current output material can be unchanged from an earlier adoption.
  // Render exact bound bytes as well as changed drafts; IDs alone cannot
  // support the owning-stage decision-coverage question.
  const reviewArtifacts = [
    ...new Map(
      [...currentStageDrafts, ...completionArtifacts].map((artifact) => [artifact.id, artifact] as const),
    ).values(),
  ];
  const completionBindings = completionArtifacts.map((artifact) => ({
    id: artifact.id,
    repositoryPath: artifact.repositoryPath,
    role: artifact.role,
    sha256: artifact.sha256,
  }));
  const prompt = [
    `Order lifecycle stage: ${stage}`,
    stageDecisionText[stage],
    `Canonical output path for this stage: ${expectedOutputPath}. Any ARTIFACT_PROPOSAL_CREATED for role ${stage} must target exactly this path.`,
    admittedProposals.length === 0
      ? "Admitted artifact proposal tuples: none are currently resolvable; do not emit ARTIFACT_PROPOSAL_CREATED."
      : [
          "Admitted artifact proposal tuples (exact role, layer, target and current base hash or absence; a null layer is distinct from an empty-file hash):",
          ...admittedProposals.map((tuple) => `- ${canonicalJson(tuple)}`),
          "An ARTIFACT_PROPOSAL_CREATED must match one tuple exactly in every field. A valid-shaped but different role, layer, target or base is inadmissible and is not a format-repair opportunity. Every tuple is re-resolved immediately before adoption; late drift refuses.",
        ].join("\n"),
    `WorkItem: ${canonicalJson(workItem)}`,
    [
      "Resolved project authority projection:",
      "Only each precedence list is semantic same-layer precedence; remaining source ordering is deterministic processing order only.",
      canonicalJson(context.authority),
    ].join("\n"),
    stage === "R1" || stage === "R2" ? `Canonical WorkItem source Markdown:\n${context.source.markdown}` : "",
    `Canonical stage template:\n${stageTemplateForSchema(workItem.schemaId, stage) ?? "(no later stage is authorized for this WorkItem schema)"}`,
    stage === "R1"
      ? `Allowed successful R1 completion outcomes for new decisions under schema ${workItem.schemaId}: ${prospectiveR1CompletionsForSchema(workItem.schemaId).join(", ")}`
      : "",
    stage === "R1" && prospectiveR1CompletionsForSchema(workItem.schemaId).includes("CONFIRMED")
      ? "For Change/Defect, report contrary, duplicate, or already-satisfied evidence accurately in the research findings. Do not propose those assessments as terminal WorkItem outcomes or decide whether the work should cease; the operator alone directs continuation, revision, return, or explicit archive. The only newly admissible successful R1 completion is CONFIRMED after operator review."
      : "",
    signedTaskBlockPromptContract(stage, workItem.schemaId),
    [
      "Advisory review questions for the human-selected phase:",
      ...stageConformanceQuestions[stage].map((question) => `- ${question}`),
      "- Explain the selected inputs, current bytes and any missing coverage. Recommend edits or ask questions when needed. Your assessment is advice: only the human advances, returns, closes or approves the WorkItem; no model verdict is required for that decision.",
      ...(workItem.schemaId.endsWith("-v2")
        ? [
            "- Does the exact pinned first-line authority declaration include every materially governing ref, encoded canonically, plus all required refs? Structured R2/PLAN references are also governing inputs. Never rely on prose mentions.",
            "- Identify any governing input missing from the supplied context and explain its effect on your advice.",
          ]
        : []),
    ].join("\n"),
    reviewArtifacts.length === 0
      ? [
          "No current stage output ArtifactRef is supplied yet.",
          "Help the human draft the current document. Publication and phase selection require their explicit decision.",
        ].join("\n")
      : [
          "Current stage draft for review (own-stage output, not higher authority):",
          await renderArtifacts(workItem, reviewArtifacts, stateRoot),
          `Exact current output identities for advice: ${canonicalJson(completionBindings)}`,
          completionBindings.length === 0
            ? "No exact current output identity is supplied."
            : "Use only the supplied exact output identities in any advisory completion assessment. This does not authorize a phase change.",
        ].join("\n"),
    causalFeedback.length === 0 && decisionEvidence.length === 0
      ? ""
      : [
          renderStageFeedbackEvidence(causalFeedback, decisionEvidence),
          "Historical adoption identities do not prove current bytes or semantic coverage.",
          "Exact historical adopted ArtifactRefs:",
          canonicalJson(adoptedDecisionArtifacts),
          "Current canonical material identities for coverage:",
          canonicalJson([...context.artifacts, ...reviewArtifacts]),
          stage === "R1" || stage === "R2"
            ? ""
            : "Current canonical WorkItem source for decision coverage (evidence only, not additional stage authority):\n" +
              context.source.markdown,
          "Use the current source and artifact bytes below/above to evaluate coverage, including explicit canonical Save followed by a fresh Run. INFORMATION/EVIDENCE replies are not durable decisions.",
        ].join("\n"),
    stage === "R3" && context.upstreamConformance !== undefined
      ? [
          "Compact admitted upstream conformance/input projection (review evidence, not new authority):",
          canonicalJson(context.upstreamConformance),
          "Review the current R3 output and explain upstream deficiencies. Recommend corrections; the human alone decides whether to return or proceed to final approval.",
        ].join("\n")
      : "",
    referenceRoots.length === 0
      ? ""
      : [
          "Configured external reference roots (read-only, non-authoritative):",
          ...referenceRoots,
          "These locations may be inspected only as evidence. They are not project authority unless adopted through the governed artifact/authority flow.",
        ].join("\n"),
    "Resolved canonical sources:",
    await renderArtifacts(workItem, context.promptArtifacts ?? context.artifacts, stateRoot),
  ]
    .filter((value) => value.length > 0)
    .join("\n\n");
  if (method === null) return prompt;
  // Render the exact bytes of the immutable bound Project-qualified method.
  // No global or markdown-default text is substituted for the selection
  // recorded at Run binding, and no predecessor grammar is reachable here.
  return `${prompt}\n\n${renderInstructionMethod({
    kind: method.kind,
    stage: method.stage,
    role: method.role,
    qa: method.qa,
    prompt: method.prompt,
    skills: method.skills,
  })}`;
};
export const stageDecisionText: Record<PreSignoffStage, string> = {
  R1: "Help the human establish facts/root cause. Do not invent product behavior, architecture, or implementation.",
  R2: "Help the human draft product intent/functional requirements and reconcile them to canonical P3 authority. Do not create a shadow specification or decide architecture/implementation.",
  DESIGN:
    "Help the human draft architecture/decisions/contracts within higher authority. Explain traceability to functional authority; do not change product intent.",
  PLAN: "Help the human define the minimum repository transition and task traceability. Do not invent requirements or architecture.",
  R3: "Advise the human on readiness, canonical ownership and P1-P7 traceability. State missing evidence; the human owns progression and final approval. Do not rewrite requirements, design, or plan.",
};
const signedTaskBlockPromptContract = (stage: PreSignoffStage, schemaId: WorkItem["schemaId"]): string => {
  const currentV2NonVacuity =
    schemaId === "change-v2" || schemaId === "defect-v2"
      ? [
          "Current v2 Change/Defect task admission also requires at least one task.",
          "Every task id and objective must be trimmed and non-empty.",
          "Every task must have non-empty scope, acceptanceRefs, changeSurface, gateIds, authorityRefs and concernIds; dependsOn and exclusions may be empty.",
        ].join("\n")
      : "";

  return stage === "PLAN"
    ? [
        "PLAN machine-readable contract:",
        "The PLAN artifact must contain exactly one fenced block opened by ```order-tasks.",
        "The fence body must be one JSON object satisfying the canonical SignedTaskBlock JSON Schema below.",
        "Do not rename fields or replace the outer object with a bare task array.",
        currentV2NonVacuity,
        `Canonical SignedTaskBlock JSON Schema: ${SignedTaskBlockJsonSchemaText}`,
      ]
        .filter((value) => value.length > 0)
        .join("\n")
    : stage === "R3"
      ? [
          "R3 task-contract check:",
          "Advise whether PLAN contains exactly one ```order-tasks fenced JSON object satisfying the canonical SignedTaskBlock JSON Schema below. Actual final approval independently validates this executable contract.",
          currentV2NonVacuity,
          `Canonical SignedTaskBlock JSON Schema: ${SignedTaskBlockJsonSchemaText}`,
        ]
          .filter((value) => value.length > 0)
          .join("\n")
      : "";
};
const generatedConformanceQuestion = (key: string, text: string): string => `[${key}] ${text}`;
const planConcurrencyQuestionKeys = Object.freeze({
  independentBaselineExecution: "PLAN-TASK-INDEPENDENT-EXECUTION",
  taskLocalAuthorityScope: "PLAN-TASK-LOCAL-AUTHORITY-SCOPE",
  orderingOnlyDependencies: "PLAN-TASK-ORDERING-ONLY-DEPENDENCIES",
  physicalForecastOwnerBoundary: "PLAN-TASK-PHYSICAL-FORECAST-OWNER-BOUNDARY",
  independentValidationOverlap: "PLAN-TASK-INDEPENDENT-VALIDATION-OVERLAP",
} as const);
const r3ConcurrencyQuestionKeys = Object.freeze({
  concurrentPairIsolation: "R3-CONCURRENT-PAIR-ISOLATION",
  dependencyPrerequisiteNoByteTransfer: "R3-DEPENDENCY-PREREQUISITE-NO-BYTE-TRANSFER",
  cohesiveNotFragmented: "R3-COHESIVE-NOT-FRAGMENTED",
  returnNotRepair: "R3-RETURN-NOT-REPAIR",
} as const);
export const stageCompletionOutcomes = (
  stage: PreSignoffStage,
  schemaId: WorkItem["schemaId"],
): readonly StageCompletion["outcome"][] => {
  switch (stage) {
    case "R1":
      return prospectiveR1CompletionsForSchema(schemaId);
    case "R2":
    case "DESIGN":
    case "PLAN":
      return ["ACCEPTED"];
    case "R3":
      return [
        "READY_FOR_SIGNOFF",
        "RETURN_TO_RESEARCH",
        "RETURN_TO_REQUIREMENTS",
        "RETURN_TO_DESIGN",
        "RETURN_TO_PLAN",
      ];
  }
};
const stageConformanceQuestions: Record<PreSignoffStage, readonly string[]> = {
  R1: [
    "Are factual claims evidence-backed and are unresolved facts explicit?",
    "Does the output avoid product, architecture and implementation decisions?",
  ],
  R2: [
    "Is missing or ambiguous P2 intent reported for human clarification without inferring behavior or blocking the human-selected phase?",
    "Does every material functional requirement identify its relationship to existing canonical P3 authority as REFERENCE, DELTA or LOCAL?",
    "Does any LOCAL requirement duplicate an existing canonical concern or any DELTA silently weaken an existing owner?",
    "Are acceptance, failure/negative behavior, scope/exclusions and open product/authority questions closed?",
  ],
  DESIGN: [
    "Does every material design decision trace to accepted P3 authority?",
    "Are canonical owners/boundaries explicit without weakening product requirements?",
    "Are preservation, downstream and validation obligations closed?",
  ],
  PLAN: [
    "Does every task trace upward to resolved requirement/design authority?",
    "Does every required outcome trace downward to a task or explicit no-code disposition?",
    "Does every task close its objective/dependencies, module ownership/decomposition constraints, required architecture-feedback checkpoints, expected production and test/validation surface, required deletions/replacements, and completion evidence?",
    "Does the PLAN contain the complete minimum-change forecast and logical verification contract required by S9-S10?",
    "Does no task delegate a material P1-P6 decision to implementation?",
    generatedConformanceQuestion(
      planConcurrencyQuestionKeys.independentBaselineExecution,
      "For every proposed planTaskId, answer from the immutable Approval.baselineCommit alone whether that task is independently executable, with no reliance on a sibling task's candidate bytes or a joint correctness claim, and cite the supporting PLAN evidence.",
    ),
    generatedConformanceQuestion(
      planConcurrencyQuestionKeys.taskLocalAuthorityScope,
      "For every proposed planTaskId, give its task-local requirement/design/acceptance refs (acceptanceRefs and authorityRefs), its concernIds and concern scope, and show they close the task without delegating a material P1-P6 decision to implementation.",
    ),
    generatedConformanceQuestion(
      planConcurrencyQuestionKeys.orderingOnlyDependencies,
      "For every proposed planTaskId, list only necessary ordering-only dependsOn edges with a rationale for each, and show that no edge merely serializes independent work or transfers candidate bytes between tasks.",
    ),
    generatedConformanceQuestion(
      planConcurrencyQuestionKeys.physicalForecastOwnerBoundary,
      "For every proposed planTaskId, state the physical changeSurface forecast within scope/exclusions and its semantic owner and effect boundary, and show that no sibling task shares that mutation, contract or effect boundary.",
    ),
    generatedConformanceQuestion(
      planConcurrencyQuestionKeys.independentValidationOverlap,
      "For every proposed planTaskId, identify the required gateIds/validation that can be proven independently of sibling tasks and show how overlap with siblings is safe rather than duplicative or verification-coupled.",
    ),
  ],
  R3: [
    "Is there exactly one canonical owner for every material governed concern and no shadow specification?",
    "Is P1-P7 traceability complete in both directions?",
    "Is the lifecycle document package complete/current and are blocking questions/conflicts zero?",
    "Is READY_FOR_SIGNOFF supported by current evidence rather than earlier completion claims?",
    "For each signed acceptanceRef, does the PLAN task specify gates and review capable of proving its observable obligation? Identify missing proof and human-only criteria as findings for the human's final approval.",
    generatedConformanceQuestion(
      r3ConcurrencyQuestionKeys.concurrentPairIsolation,
      "For every pair of planTaskIds proposed for concurrent execution, independently prove there is no shared mutation, contract, effect boundary or verification coupling; any unproven overlap defeats that concurrency.",
    ),
    generatedConformanceQuestion(
      r3ConcurrencyQuestionKeys.dependencyPrerequisiteNoByteTransfer,
      "For every dependsOn edge in the current signed PLAN task block, prove a real prerequisite exists, that no candidate-byte transfer is assumed, and that the edge is not unused or merely serializing independent work.",
    ),
    generatedConformanceQuestion(
      r3ConcurrencyQuestionKeys.cohesiveNotFragmented,
      "Prove that no task is unsafe or artificially fragmented to simulate concurrency, that change requiring another task's code or joint proof remains one task with ordered internal steps, and that repeated context/verification is not substituted for cohesive ownership.",
    ),
    generatedConformanceQuestion(
      r3ConcurrencyQuestionKeys.returnNotRepair,
      "On a concurrency defect, recommend PLAN or DESIGN correction with the exact defective layer. Only the human chooses a Return; R3 advice must not repair those artifacts in place.",
    ),
  ],
};
export type AdmittedProposalTuple = AdmittedArtifactProposalTuple;
