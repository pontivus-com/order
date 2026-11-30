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
  "runs exact OpenCode 2.2.6 through Order production admission with Drive deterministic simulation",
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
].map(title => openCodeIntegrationTitle + " " + title);
export const installerSuite = "tests/installer.test.ts";
export const requiredInstallerCaseNames = [
  "commits only after fresh canonical readiness; established incomplete update retains choices",
  "fresh blocker rolls back actual activated paths without publishing a marker",
  "interrupted first installation has no admission marker and must pass fresh readiness on retry",
].map(title => "actual IA25 installer transaction " + title);

export const additionalCaseIds = [
  "PV-BOOT", "PV-AUTH", "PV-SETTINGS", "PV-ACCOUNT", "PV-INTAKE",
  "PV-SOURCE", "PV-GIT", "PV-APPROVAL", "PV-QA", "PV-TASK",
  "PV-STAGE", "PV-RUN", "PV-PROPOSAL", "PV-EXECUTION", "PV-MIGRATION",
  "PV-UI", "PV-RUNNER", "PV-V0", "PV-V1", "PV-V2", "PV-V3",
  "PV-V4", "PV-V5", "PV-V6", "PV-V7",
] as const;

export type RequiredCasePrerequisite = "provider" | "drive" | "browser";

export interface StandaloneCaseSelection {
  readonly suite: string;
  readonly fullName: string;
  readonly identity: string;
  readonly prerequisites: readonly RequiredCasePrerequisite[];
  readonly timeoutMillis: number;
  readonly reportDestination: string;
}

// Case-local tooling and budgets derived from the canonical inventory. No
// required identity is invented, renamed or dropped here.
const nonProviderMandatoryIds = new Set([
  "OC-03", "OC-04", "OC-05", "OC-06", "OC-07", "OC-08", "OC-09",
  "OC-23", "OC-24", "OC-25", "OC-26", "OC-47", "OC-52",
  "OC-56", "OC-57", "OC-58", "OC-59", "OC-62", "OC-63", "OC-64",
  "PV-RUNNER",
]);
const browserMandatoryIds = new Set(["PV-UI", "PV-PROPOSAL"]);
const slowMandatoryIds = new Set([
  "OC-54", "OC-61", "OC-65", "OC-67", "OC-68", "OC-70", "OC-73", "PV-ACCOUNT",
  "PV-MIGRATION", "PV-UI",
]);
function mandatoryPrerequisites(id: string): readonly RequiredCasePrerequisite[] {
  if (nonProviderMandatoryIds.has(id)) return [];
  return browserMandatoryIds.has(id) ? ["provider", "drive", "browser"] : ["provider", "drive"];
}
function mandatoryTimeout(id: string): number {
  if (id === "PV-BOOT") return 2_500_000;
  if (slowMandatoryIds.has(id)) return 2_000_000;
  if (nonProviderMandatoryIds.has(id)) return 300_000;
  return 1_000_000;
}
function caseSelection(
  suite: string, fullName: string, prerequisites: readonly RequiredCasePrerequisite[], timeoutMillis: number,
): StandaloneCaseSelection {
  return { suite, fullName, identity: suite + "::" + fullName, prerequisites, timeoutMillis,
    reportDestination: "vitest.json" };
}

export function standaloneCaseInventory(authority: string): readonly StandaloneCaseSelection[] {
  const cases: StandaloneCaseSelection[] = [
    ...requiredCaseNames(authority).map(fullName => {
      const id = fullName.slice(mandatoryTitle.length + 1);
      return caseSelection(mandatorySuite, fullName, mandatoryPrerequisites(id), mandatoryTimeout(id));
    }),
    ...requiredOpenCodeCaseNames.map(fullName =>
      caseSelection(openCodeIntegrationSuite, fullName, ["provider", "drive"], 1_200_000)),
    ...requiredInstallerCaseNames.map(fullName =>
      caseSelection(installerSuite, fullName, [], 600_000)),
  ];
  const seen = new Set<string>();
  for (const entry of cases) {
    if (seen.has(entry.identity)) throw new Error("Duplicate required case identity: " + entry.identity);
    seen.add(entry.identity);
  }
  return cases;
}

export function resolveStandaloneCase(authority: string, suite: string, fullName: string): StandaloneCaseSelection {
  const matches = standaloneCaseInventory(authority)
    .filter(entry => entry.suite === suite && entry.fullName === fullName);
  if (matches.length === 0) throw new Error("Unknown required case selection: " + suite + "::" + fullName);
  if (matches.length !== 1) throw new Error("Ambiguous required case selection: " + suite + "::" + fullName);
  return matches[0]!;
}

export function parseStandaloneCaseArgument(
  authority: string, argv: readonly string[],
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
    throw new Error("Missing or ambiguous canonical OpenCode certification matrix");
  }
  const section = authority.slice(start + heading.length).split(/^#{1,3} /m)[0]!;
  const numbers = Array.from(section.matchAll(/^(\d+)\. .+$/gm), match => Number(match[1]));
  if (numbers.length !== 73 || numbers.some((number, index) => number !== index + 1)) {
    throw new Error("Canonical OpenCode certification matrix differs from OC-01..OC-73");
  }
  return [
    ...numbers.map(number => "OC-" + String(number).padStart(2, "0")),
    ...additionalCaseIds,
  ].map(id => mandatoryTitle + " " + id);
}
