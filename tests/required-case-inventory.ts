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
