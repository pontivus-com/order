// Certification identities, not substitutes for their actual assertion bodies.
export const mandatorySuite = "tests/productive-certification.test.ts";
export const mandatoryTitle = "Order required certification";

// OC-60 binds the entire independently maintained OpenCode integration suite.
// Explicit names make removed, filtered, skipped and renamed tests fail closed.
export const openCodeIntegrationSuite = "tests/opencode.test.ts";
export const openCodeIntegrationTitle = "OpenCode shell";
export const requiredOpenCodeCaseNames = [
  "builds a private provider environment and preserves slash-bearing model ids",
  "fails closed on system config, unresolved AGENTS authority, and signed instruction mutation",
  "requires exact ArtifactRef bytes for every admitted AGENTS.md",
  "creates a signed-scope edit envelope with immutable-path hard denies",
  "derives exact pinned MCP namespaces and trusted integration permissions",
  "lists only enabled exact models from the private V2 catalog",
  "waits for account integration registration before reading saved accounts",
  "projects an empty account set through the real pinned OpenCode account-control process",
  "runs exact OpenCode 2.4.4 through Order production admission with Drive deterministic simulation",
  "projects and mutates saved accounts only through safe integration state",
  "grants external-directory access only to STAGE reference roots",
  "exercises the productive-turn contract through the fake OpenCode fixture",
  "uses exactly one deny-all format repair and restores productive permissions",
  "redacts and bounds provider stderr while recording invalid-output diagnostics",
  "executes guided login without preselecting a provider",
  "completes guided setup and reuses a valid persisted configuration",
  "deterministically migrates current v3 configuration to v4 without prompting",
  "retains an exact v1 target and provisions its missing manifest without prompting",
  "upgrades broad v1 target roots from persisted WorkItem repository evidence",
  "executes provider login through exact standalone argv in the private namespace",
  "U2-P06",
].map((title) => openCodeIntegrationTitle + " " + title);
export const installerSuite = "tests/installer.test.ts";
export const requiredInstallerCaseNames = [
  "commits only after fresh canonical readiness; established incomplete update retains choices",
  "fresh blocker rolls back actual activated paths without publishing a marker",
  "interrupted first installation has no admission marker and must pass fresh readiness on retry",
].map((title) => "actual IA25 installer transaction " + title);

// Migration is an explicit required identity, not only an ordinary-suite case.
// PV-MIGRATION covers the productive installer custody/upgrade proof; these two
// identities additionally bind the predecessor cutover suite itself.
export const migrationSuite = "tests/order-migration.test.ts";
export const migrationTitle = "Order predecessor cutover boundary";
export const requiredMigrationCaseNames = [
  "migrates, rolls back and retires the immediately preceding default footprint under Bun",
  "blocks a legacy target manifest without silently creating current authority",
].map((title) => migrationTitle + " " + title);

// F06 identities are certification cases, not a task taxonomy. Each one owns
// one D06 proposition and is independently selectable under the existing
// required runner. No omnibus case or filtered invocation is introduced.
export const f06CaseIds = [
  "F06-SELECT",
  "F06-RETAIN",
  "F06-ADMIT",
  "F06-EVIDENCE",
  "F06-READONLY",
  "F06-CONCURRENT",
] as const;

export const matchedControlCaseIds = [
  "PV-CONTEXT",
  "PV-METHODS",
  "PV-CAPACITY",
  "PV-QUALIFICATION",
] as const;

export const additionalCaseIds = [
  "PV-BOOT",
  "PV-AUTH",
  "PV-SETTINGS",
  "PV-ACCOUNT",
  "PV-INTAKE",
  "PV-SOURCE",
  "PV-GIT",
  "PV-APPROVAL",
  "PV-QA",
  "PV-TASK",
  "PV-STAGE",
  "PV-RUN",
  "PV-PROPOSAL",
  "PV-EXECUTION",
  "PV-MIGRATION",
  "PV-UI",
  "PV-RUNNER",
  "PV-V0",
  "PV-V1",
  "PV-V2",
  "PV-V3",
  "PV-V4",
  "PV-V5",
  "PV-V6",
  "PV-V7",
  ...matchedControlCaseIds,
  ...f06CaseIds,
] as const;

// A case executes only the scenario steps causally necessary for its
// proposition. The scope is declared once here and consumed by both the
// productive certification suite and the stage scenario owner. "full" is used
// only by propositions that genuinely span the complete lifecycle chain;
// matched-control cases stop after their paired-arm evidence is emitted.
export type RequiredCaseScope =
  | "auth"
  | "provider"
  | "stage"
  | "git"
  | "active"
  | "execution"
  | "migration"
  | "model"
  | "matched-control"
  | "full";

export const caseEvidenceScope: Readonly<Record<string, RequiredCaseScope>> = {
  "PV-BOOT": "auth",
  "PV-AUTH": "auth",
  "PV-ACCOUNT": "full",
  "OC-41": "provider",
  "OC-42": "provider",
  "OC-43": "provider",
  "OC-44": "provider",
  "OC-45": "provider",
  "OC-10": "stage",
  "OC-28": "stage",
  "OC-29": "stage",
  "OC-30": "stage",
  "OC-31": "stage",
  "OC-32": "stage",
  "OC-50": "stage",
  "PV-GIT": "git",
  "OC-37": "active",
  "OC-38": "active",
  "OC-39": "active",
  "OC-48": "active",
  "OC-49": "active",
  "OC-40": "active",
  "OC-46": "active",
  "OC-51": "active",
  "OC-53": "active",
  "OC-54": "active",
  "OC-55": "active",
  "OC-69": "active",
  "OC-71": "active",
  "PV-SETTINGS": "active",
  "PV-SOURCE": "active",
  "PV-APPROVAL": "git",
  "PV-V0": "execution",
  "PV-V1": "execution",
  "PV-V2": "execution",
  "PV-V3": "execution",
  "PV-V4": "execution",
  "PV-V5": "execution",
  "PV-V6": "execution",
  "PV-V7": "execution",
  "PV-EXECUTION": "execution",
  "PV-MIGRATION": "migration",
  // Each F06 case stops at its own model-selection evidence point; no case
  // inherits another case's provider session, retained chain or report.
  "F06-SELECT": "model",
  "F06-RETAIN": "model",
  "F06-ADMIT": "model",
  "F06-EVIDENCE": "model",
  "F06-READONLY": "model",
  "F06-CONCURRENT": "model",
  "PV-INTAKE": "full",
  "PV-QA": "execution",
  "PV-TASK": "full",
  "PV-STAGE": "full",
  "PV-RUN": "full",
  "PV-PROPOSAL": "stage",
  "PV-UI": "full",
  "PV-CONTEXT": "matched-control",
  "PV-METHODS": "matched-control",
  "PV-CAPACITY": "matched-control",
  "PV-QUALIFICATION": "matched-control",
};
const additionalIds = new Set<string>(additionalCaseIds);
if (additionalIds.size !== additionalCaseIds.length) {
  throw new Error("Duplicate additional required certification identity");
}
export function scopeForCase(id: string): RequiredCaseScope {
  const scope = caseEvidenceScope[id];
  if (scope === undefined)
    throw new Error("Unregistered stage evidence scope: " + id);
  return scope;
}

const baseEvidenceFields = [
  "candidate",
  "readiness",
  "setupExit",
  "ignoredStillExists",
] as const;
const gitEvidenceFields = [
  ...baseEvidenceFields,
  "stageResults",
  "sourceProof",
  "gitProof",
  "signoff",
  "approval",
  "approvalProof",
  "tasks",
  "currentDocuments",
  "allDocuments",
] as const;
const activeEvidenceFields = [
  ...gitEvidenceFields,
  "settingsProof",
  "activeMutationProof",
  "failureCases",
  "account",
  "restart",
  "accountWorkspacePaths",
  "missingAuthorityStatus",
  "work",
] as const;
export const evidenceScopeFields: Readonly<
  Record<RequiredCaseScope, readonly string[]>
> = {
  auth: [...baseEvidenceFields, "auth"],
  provider: [...baseEvidenceFields, "providerFailures"],
  stage: [...baseEvidenceFields, "stageResults"],
  git: gitEvidenceFields,
  active: activeEvidenceFields,
  execution: [...gitEvidenceFields, "execution", "staleQaObservation"],
  migration: [...baseEvidenceFields, "migrationProof"],
  model: [
    ...baseEvidenceFields,
    "modelSelectionProof",
    "modelRetentionProof",
    "modelAdmissionProof",
    "modelEvidenceProof",
    "modelReadinessProof",
    "modelConcurrencyProof",
  ],
  "matched-control": ["matchedControl"],
  full: [
    ...activeEvidenceFields,
    "providerFailures",
    "terminalProof",
    "execution",
    "staleQaObservation",
    "browserProof",
    "ingressProof",
  ],
};

// These identities use their own exact evidence projection rather than the
// scope's omnibus payload. No other case's evidence can satisfy that selection.
export const caseEvidenceFields: Readonly<Record<string, readonly string[]>> = {
  "PV-PROPOSAL": [...baseEvidenceFields, "browserProposal"],
  "PV-APPROVAL": [...baseEvidenceFields, "approval", "approvalProof"],
  "PV-QA": [...baseEvidenceFields, "execution"],
  "F06-SELECT": [...baseEvidenceFields, "modelSelectionProof"],
  "F06-RETAIN": [...baseEvidenceFields, "modelRetentionProof"],
  "F06-ADMIT": [...baseEvidenceFields, "modelAdmissionProof"],
  "F06-EVIDENCE": [...baseEvidenceFields, "modelEvidenceProof"],
  "F06-READONLY": [...baseEvidenceFields, "modelReadinessProof"],
  "F06-CONCURRENT": [...baseEvidenceFields, "modelConcurrencyProof"],
  "PV-CONTEXT": evidenceScopeFields["matched-control"],
  "PV-METHODS": evidenceScopeFields["matched-control"],
  "PV-CAPACITY": evidenceScopeFields["matched-control"],
  "PV-QUALIFICATION": evidenceScopeFields["matched-control"],
};
for (const [id, fields] of Object.entries(caseEvidenceFields)) {
  if (
    new Set(fields).size !== fields.length ||
    fields.length !== (scopeForCase(id) === "matched-control" ? 1 :
      baseEvidenceFields.length + (id === "PV-APPROVAL" ? 2 : 1))
  ) {
    throw new Error("Invalid case-local evidence declaration: " + id);
  }
}

export function caseEvidenceFieldsFor(id: string): readonly string[] {
  const fields = caseEvidenceFields[id];
  if (fields === undefined)
    throw new Error("Unregistered case-local evidence identity: " + id);
  return fields;
}

export type RequiredCasePrerequisite = "provider" | "drive" | "browser";

export interface StandaloneCaseSelection {
  readonly suite: string;
  readonly fullName: string;
  readonly identity: string;
  readonly prerequisites: readonly RequiredCasePrerequisite[];
  readonly reportDestination: string;
  // Exact invocation for this identity. The runner accepts no filters, so the
  // command is recorded per case rather than inferred at execution time.
  readonly invocation: string;
}

// Case-local tooling derived from the canonical inventory. No required
// identity is invented, renamed or dropped here. Elapsed time is not a pass
// condition: a case proves its proposition or it fails.
const nonProviderMandatoryIds = new Set([
  "OC-03",
  "OC-04",
  "OC-05",
  "OC-06",
  "OC-07",
  "OC-08",
  "OC-09",
  "OC-23",
  "OC-24",
  "OC-25",
  "OC-26",
  "OC-47",
  "OC-52",
  "OC-56",
  "OC-57",
  "OC-58",
  "OC-59",
  "OC-62",
  "OC-63",
  "OC-64",
  "PV-RUNNER",
]);
const browserMandatoryIds = new Set(["PV-UI", "PV-PROPOSAL", "PV-APPROVAL", "PV-QA"]);
function mandatoryPrerequisites(
  id: string,
): readonly RequiredCasePrerequisite[] {
  if (nonProviderMandatoryIds.has(id)) return [];
  return browserMandatoryIds.has(id)
    ? ["provider", "drive", "browser"]
    : ["provider", "drive"];
}
function shellQuote(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'";
}
// The standalone entry point is the existing required runner. No alternate
// certification path, filter or substring selection is permitted.
export const standaloneCommand = (suite: string, fullName: string): string =>
  "bun tests/run-required-verification.ts --case " +
  shellQuote(suite) +
  " " +
  shellQuote(fullName);
function caseSelection(
  suite: string,
  fullName: string,
  prerequisites: readonly RequiredCasePrerequisite[],
): StandaloneCaseSelection {
  if (suite.length === 0 || fullName.length === 0)
    throw new Error("Required case identity must not be empty");
  return {
    suite,
    fullName,
    identity: suite + "::" + fullName,
    prerequisites,
    reportDestination: "vitest.json",
    invocation: standaloneCommand(suite, fullName),
  };
}

export function standaloneCaseInventory(
  authority: string,
): readonly StandaloneCaseSelection[] {
  const cases: StandaloneCaseSelection[] = [
    ...requiredCaseNames(authority).map((fullName) => {
      const id = fullName.slice(mandatoryTitle.length + 1);
      return caseSelection(
        mandatorySuite,
        fullName,
        mandatoryPrerequisites(id),
      );
    }),
    ...requiredOpenCodeCaseNames.map((fullName) =>
      caseSelection(openCodeIntegrationSuite, fullName, ["provider", "drive"]),
    ),
    ...requiredInstallerCaseNames.map((fullName) =>
      caseSelection(installerSuite, fullName, []),
    ),
    ...requiredMigrationCaseNames.map((fullName) =>
      caseSelection(migrationSuite, fullName, []),
    ),
  ];
  const seen = new Set<string>();
  for (const entry of cases) {
    if (entry.identity !== entry.suite + "::" + entry.fullName)
      throw new Error("Required case identity is not canonically bound");
    if (entry.invocation !== standaloneCommand(entry.suite, entry.fullName))
      throw new Error("Required case invocation is not canonically bound");
    if (seen.has(entry.identity))
      throw new Error("Duplicate required case identity: " + entry.identity);
    seen.add(entry.identity);
  }
  return cases;
}

export function resolveStandaloneCase(
  authority: string,
  suite: string,
  fullName: string,
): StandaloneCaseSelection {
  const matches = standaloneCaseInventory(authority).filter(
    (entry) => entry.suite === suite && entry.fullName === fullName,
  );
  if (matches.length === 0)
    throw new Error(
      "Unknown required case selection: " + suite + "::" + fullName,
    );
  if (matches.length !== 1)
    throw new Error(
      "Ambiguous required case selection: " + suite + "::" + fullName,
    );
  return matches[0]!;
}

export function parseStandaloneCaseArgument(
  authority: string,
  argv: readonly string[],
): StandaloneCaseSelection | null {
  if (argv.length === 0) return null;
  if (argv[0] !== "--case" || argv.length !== 3 || !argv[1] || !argv[2]) {
    throw new Error("Required certification accepts no filters or arguments");
  }
  return resolveStandaloneCase(authority, argv[1]!, argv[2]!);
}

export function requiredCaseNames(authority: string): readonly string[] {
  const heading = "### 14.4 Required permanent test matrix";
  const start = authority.indexOf(heading);
  if (start < 0 || authority.indexOf(heading, start + heading.length) >= 0) {
    throw new Error(
      "Missing or ambiguous canonical OpenCode certification matrix",
    );
  }
  const section = authority
    .slice(start + heading.length)
    .split(/^#{1,3} /m)[0]!;
  const numbers = Array.from(section.matchAll(/^(\d+)\. .+$/gm), (match) =>
    Number(match[1]),
  );
  if (
    numbers.length !== 73 ||
    numbers.some((number, index) => number !== index + 1)
  ) {
    throw new Error(
      "Canonical OpenCode certification matrix differs from OC-01..OC-73",
    );
  }
  return [
    ...numbers.map((number) => "OC-" + String(number).padStart(2, "0")),
    ...additionalCaseIds,
  ].map((id) => mandatoryTitle + " " + id);
}
