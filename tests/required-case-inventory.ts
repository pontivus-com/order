// Certification identities, not substitutes for their actual assertion bodies.
export const mandatorySuite = "tests/productive-certification.test.ts";
export const mandatoryTitle = "Order required certification";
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
