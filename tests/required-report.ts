import { isAbsolute, relative, resolve, sep } from "node:path";
import {
  mandatorySuite,
  mandatoryTitle,
  additionalCaseIds,
  requiredOpenCodeCaseNames,
  openCodeIntegrationSuite,
  openCodeIntegrationTitle,
  installerSuite,
  requiredInstallerCaseNames,
  migrationSuite,
  requiredMigrationCaseNames,
} from "./required-case-inventory.ts";

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid Vitest report record");
  }
  return value as Record<string, unknown>;
}
function array(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error("Invalid Vitest report array");
  return value;
}
function fileWithin(root: string, name: unknown): string {
  if (typeof name !== "string" || !isAbsolute(name)) {
    throw new Error("Vitest suite filename is not absolute");
  }
  const path = relative(root, resolve(name));
  if (
    !path ||
    path === ".." ||
    path.startsWith(".." + sep) ||
    isAbsolute(path)
  ) {
    throw new Error("Vitest suite outside candidate: " + name);
  }
  return path.split(sep).join("/");
}

const canonicalMandatoryNames = new Set([
  ...Array.from({ length: 73 }, (_, index) =>
    mandatoryTitle + " OC-" + String(index + 1).padStart(2, "0"),
  ),
  ...additionalCaseIds.map((id) => mandatoryTitle + " " + id),
]);
const canonicalRequiredSuite = (fullName: string): string | null => {
  if (canonicalMandatoryNames.has(fullName)) return mandatorySuite;
  if (requiredInstallerCaseNames.includes(fullName)) return installerSuite;
  if (requiredMigrationCaseNames.includes(fullName)) return migrationSuite;
  if (requiredOpenCodeCaseNames.includes(fullName))
    return openCodeIntegrationSuite;
  return null;
};
const validateExpectedNames = (expectedNames: readonly string[]): Set<string> => {
  const expected = new Set(expectedNames);
  if (expected.size === 0 || expected.size !== expectedNames.length)
    throw new Error("Invalid required certification inventory");
  for (const name of expectedNames) {
    if (canonicalRequiredSuite(name) === null)
      throw new Error("Unknown required certification identity: " + name);
  }
  return expected;
};

export function verifyRequiredReport(
  reportValue: unknown,
  root: string,
  expectedNames: readonly string[],
  invocationStartedAt: number,
): readonly string[] {
  const report = record(reportValue);
  if (
    report.success !== true ||
    typeof report.startTime !== "number" ||
    !Number.isFinite(report.startTime) ||
    report.startTime < invocationStartedAt
  ) {
    throw new Error("Vitest report unsuccessful, malformed or stale");
  }
  for (const key of [
    "numFailedTests",
    "numFailedTestSuites",
    "numRuntimeErrorTestSuites",
  ]) {
    if (report[key] !== undefined && report[key] !== 0)
      throw new Error(key + " is not zero");
  }
  const expected = validateExpectedNames(expectedNames);
  const actual = new Set<string>();
  const seenFiles = new Set<string>();
  for (const rawFile of array(report.testResults)) {
    const file = record(rawFile);
    const path = fileWithin(root, file.name);
    if (seenFiles.has(path)) throw new Error("Duplicate suite: " + path);
    seenFiles.add(path);
    if (file.status !== "passed")
      throw new Error("Unsuccessful suite: " + path);
    for (const rawAssertion of array(file.assertionResults)) {
      const assertion = record(rawAssertion);
      if (
        typeof assertion.fullName !== "string" ||
        typeof assertion.status !== "string"
      ) {
        throw new Error("Invalid assertion identity or status");
      }
      if (assertion.status === "failed")
        throw new Error(
          "Report contains a failed assertion: " + assertion.fullName,
        );
      if (
        !["passed", "pending", "skipped", "todo", "disabled"].includes(
          assertion.status,
        )
      ) {
        throw new Error("Unsuccessful assertion: " + assertion.fullName);
      }
      const integrationRequired = expectedNames.some((name) =>
        name.startsWith(openCodeIntegrationTitle + " "),
      );
      const integration =
        integrationRequired &&
        (path === openCodeIntegrationSuite ||
          assertion.fullName.startsWith(openCodeIntegrationTitle + " "));
      const installer =
        requiredInstallerCaseNames.includes(assertion.fullName) &&
        expected.has(assertion.fullName);
      const migration =
        requiredMigrationCaseNames.includes(assertion.fullName) &&
        expected.has(assertion.fullName);
      const mandatory =
        installer ||
        migration ||
        integration ||
        path === mandatorySuite ||
        assertion.fullName.startsWith(mandatoryTitle + " ");
      if (!mandatory) continue;
      const requiredSuite = installer
        ? installerSuite
        : migration
          ? migrationSuite
          : integration
            ? openCodeIntegrationSuite
            : mandatorySuite;
      if (path !== requiredSuite || !expected.has(assertion.fullName)) {
        throw new Error(
          "Unexpected required assertion: " + path + ": " + assertion.fullName,
        );
      }
      if (actual.has(assertion.fullName))
        throw new Error("Duplicate required assertion: " + assertion.fullName);
      if (assertion.status !== "passed")
        throw new Error(
          "Required assertion did not pass: " + assertion.fullName,
        );
      actual.add(assertion.fullName);
    }
  }
  const missing = expectedNames.filter((name) => !actual.has(name));
  if (missing.length)
    throw new Error("Missing required certification: " + missing.join(", "));
  return [...actual].sort();
}

// A standalone selection is satisfied by exactly one passing assertion in
// exactly one suite, attributed to the selected exact identity. Vitest reports
// unmatched cases as skipped or pending, so those non-selected statuses are
// allowed while the selected identity remains the only passing assertion.
// Missing, duplicate, unknown, selected-skipped, stale, failed and mismatched
// results all fail closed here.
export function verifyStandaloneRequiredReport(
  reportValue: unknown,
  root: string,
  selection: { readonly suite: string; readonly fullName: string },
  invocationStartedAt: number,
): readonly string[] {
  if (canonicalRequiredSuite(selection.fullName) !== selection.suite)
    throw new Error("Standalone selection identity is unknown or foreign");
  const report = record(reportValue);
  if (
    report.success !== true ||
    typeof report.startTime !== "number" ||
    !Number.isFinite(report.startTime) ||
    report.startTime < invocationStartedAt
  ) {
    throw new Error(
      "Standalone Vitest report unsuccessful, malformed or stale",
    );
  }
  for (const key of [
    "numFailedTests",
    "numFailedTestSuites",
    "numRuntimeErrorTestSuites",
  ]) {
    if (report[key] !== undefined && report[key] !== 0)
      throw new Error(key + " is not zero");
  }
  const suites = array(report.testResults);
  if (suites.length !== 1)
    throw new Error("Standalone report must contain exactly one suite");
  const file = record(suites[0]);
  const path = fileWithin(root, file.name);
  if (path !== selection.suite)
    throw new Error("Standalone suite identity mismatch: " + path);
  if (file.status !== "passed")
    throw new Error("Unsuccessful standalone suite: " + path);
  let passed = 0;
  let selectedSeen = false;
  let selectedStatus: string | undefined;
  for (const raw of array(file.assertionResults)) {
    const assertion = record(raw);
    if (
      typeof assertion.fullName !== "string" ||
      typeof assertion.status !== "string"
    ) {
      throw new Error("Invalid standalone assertion identity or status");
    }
    if (
      !["passed", "pending", "skipped", "failed"].includes(assertion.status)
    ) {
      throw new Error(
        "Invalid standalone assertion status: " + assertion.status,
      );
    }
    if (assertion.status === "failed") {
      throw new Error(
        "Standalone report contains a failed assertion: " + assertion.fullName,
      );
    }
    if (assertion.status === "passed") {
      passed += 1;
      if (assertion.fullName !== selection.fullName) {
        throw new Error(
          "Standalone report ran an unselected assertion: " +
            assertion.fullName,
        );
      }
    }
    if (assertion.fullName === selection.fullName) {
      if (selectedSeen)
        throw new Error(
          "Duplicate standalone assertion: " + selection.fullName,
        );
      selectedSeen = true;
      selectedStatus = assertion.status;
    }
  }
  if (!selectedSeen)
    throw new Error("Missing standalone assertion: " + selection.fullName);
  if (selectedStatus !== "passed")
    throw new Error("Selected assertion did not pass: " + selection.fullName);
  if (passed !== 1)
    throw new Error("Standalone report passed more than one assertion");
  return [selection.fullName];
}
