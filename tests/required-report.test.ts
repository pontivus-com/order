import { describe, expect, it } from "vitest";
import {
  requiredCaseNames,
  mandatorySuite,
  mandatoryTitle,
  requiredOpenCodeCaseNames,
  openCodeIntegrationSuite,
  requiredInstallerCaseNames,
  installerSuite,
  requiredMigrationCaseNames,
  standaloneCaseInventory,
  scopeForCase,
  caseEvidenceFields,
  caseEvidenceFieldsFor,
  matchedControlCaseIds,
} from "./required-case-inventory.ts";
import {
  command,
  qualificationArmsForCase,
} from "./packaged-candidate.ts";
import {
  verifyRequiredReport,
  verifyStandaloneRequiredReport,
} from "./required-report.ts";
const root = "/candidate";
const name = mandatoryTitle + " OC-01";
const file = (
  assertions: unknown[],
  path = root + "/tests/productive-certification.test.ts",
) => ({ name: path, status: "passed", assertionResults: assertions });
const passed = { fullName: name, status: "passed" };
const report = (testResults: unknown[]) => ({
  success: true,
  startTime: 100,
  testResults,
});

describe("required certification report rejection", () => {
  it("admits only exact successful required assertions", () => {
    expect(
      verifyRequiredReport(report([file([passed])]), root, [name], 100),
    ).toEqual([name]);
  });
  it.each([
    report([]),
    report([file([])]),
    report([file([passed, passed])]),
    report([file([{ ...passed, status: "skipped" }])]),
    report([file([{ ...passed, status: "todo" }])]),
    report([file([{ ...passed, fullName: mandatoryTitle + " OC-99" }])]),
    report([file([passed], "/outside/productive-certification.test.ts")]),
    report([file([passed], root + "/tests/other.test.ts")]),
    { ...report([file([passed])]), success: false },
    { ...report([file([passed])]), startTime: 99 },
    { ...report([file([passed])]), numRuntimeErrorTestSuites: 1 },
    report([{ ...file([passed]), status: "failed" }]),
  ])(
    "rejects incomplete, foreign, duplicate, skipped or unsuccessful reports %#",
    (value) => {
      expect(() => verifyRequiredReport(value, root, [name], 100)).toThrow();
    },
  );
  it("requires every exact OpenCode integration assertion on the same report", () => {
    const expected = [name, ...requiredOpenCodeCaseNames];
    const entries = requiredOpenCodeCaseNames.map((fullName) => ({
      fullName,
      status: "passed",
    }));
    const integration = file(entries, root + "/" + openCodeIntegrationSuite);
    expect(
      verifyRequiredReport(
        report([file([passed]), integration]),
        root,
        expected,
        100,
      ),
    ).toEqual([...expected].sort());
    for (const invalid of [
      file(entries.slice(1), root + "/" + openCodeIntegrationSuite),
      file(
        [{ ...entries[0], status: "skipped" }, ...entries.slice(1)],
        root + "/" + openCodeIntegrationSuite,
      ),
      file(entries, root + "/tests/other.test.ts"),
      file([...entries, entries[0]], root + "/" + openCodeIntegrationSuite),
    ])
      expect(() =>
        verifyRequiredReport(
          report([file([passed]), invalid]),
          root,
          expected,
          100,
        ),
      ).toThrow();
  });
  it("requires exact installer transaction constituents without treating unrelated installer tests as mandatory identities", () => {
    const expected = [name, ...requiredInstallerCaseNames];
    const entries = requiredInstallerCaseNames.map((fullName) => ({
      fullName,
      status: "passed",
    }));
    const installer = file(
      [...entries, { fullName: "unrelated installer test", status: "passed" }],
      root + "/" + installerSuite,
    );
    expect(
      verifyRequiredReport(
        report([file([passed]), installer]),
        root,
        expected,
        100,
      ),
    ).toEqual([...expected].sort());
    for (const invalid of [
      file(entries.slice(1), root + "/" + installerSuite),
      file(
        [{ ...entries[0], status: "skipped" }, ...entries.slice(1)],
        root + "/" + installerSuite,
      ),
      file(entries, root + "/tests/other.test.ts"),
      file([...entries, entries[0]], root + "/" + installerSuite),
    ])
      expect(() =>
        verifyRequiredReport(
          report([file([passed]), invalid]),
          root,
          expected,
          100,
        ),
      ).toThrow();
  });
  it("does not permit shrinking or duplicating the canonical matrix", () => {
    const matrix =
      "### 14.4 Required permanent test matrix\n" +
      Array.from({ length: 73 }, (_, i) => i + 1 + ". proposition").join("\n");
    expect(requiredCaseNames(matrix)).toHaveLength(108);
    expect(requiredOpenCodeCaseNames).toHaveLength(21);
    expect(requiredInstallerCaseNames).toHaveLength(3);
    expect(requiredMigrationCaseNames).toHaveLength(2);
    expect(
      new Set([
        ...requiredCaseNames(matrix),
        ...requiredOpenCodeCaseNames,
        ...requiredInstallerCaseNames,
      ]).size,
    ).toBe(132);
    expect(
      new Set([
        ...requiredCaseNames(matrix),
        ...requiredOpenCodeCaseNames,
        ...requiredInstallerCaseNames,
        ...requiredMigrationCaseNames,
      ]).size,
    ).toBe(134);
    expect(standaloneCaseInventory(matrix)).toHaveLength(134);
    for (const id of [
      "PV-CONTEXT",
      "PV-METHODS",
      "PV-CAPACITY",
      "PV-QUALIFICATION",
    ]) {
      expect(scopeForCase(id)).toBe("matched-control");
      expect(caseEvidenceFields[id]).toEqual([
        "candidate",
        "readiness",
        "setupExit",
        "ignoredStillExists",
        "matchedControl",
      ]);
    }
    expect(caseEvidenceFields["F06-SELECT"]).toEqual([
      "candidate",
      "readiness",
      "setupExit",
      "ignoredStillExists",
      "modelSelectionProof",
    ]);
    expect(caseEvidenceFields["F06-CONCURRENT"]).toEqual([
      "candidate",
      "readiness",
      "setupExit",
      "ignoredStillExists",
      "modelConcurrencyProof",
    ]);
    for (const id of [
      "PV-CONTEXT",
      "PV-METHODS",
      "PV-CAPACITY",
      "PV-QUALIFICATION",
    ]) {
      const selection = standaloneCaseInventory(matrix).find(
        (entry) => entry.fullName === mandatoryTitle + " " + id,
      );
      expect(selection, id).toMatchObject({
        suite: mandatorySuite,
        prerequisites: ["provider", "drive"],
        reportDestination: "vitest.json",
        invocation:
          "bun tests/run-required-verification.ts --case 'tests/productive-certification.test.ts' '" +
          mandatoryTitle +
          " " +
          id +
          "'",
      });
    }
    expect(() =>
      requiredCaseNames(matrix.replace("73. proposition", "")),
    ).toThrow();
    expect(() =>
      requiredCaseNames(matrix.replace("73. proposition", "72. proposition")),
    ).toThrow();
    expect(() => scopeForCase("PV-NOT-REGISTERED")).toThrow();
  });
  it("binds each matched-control identity to exactly its two permitted arms", () => {
    expect(matchedControlCaseIds).toEqual([
      "PV-CONTEXT",
      "PV-METHODS",
      "PV-CAPACITY",
      "PV-QUALIFICATION",
    ]);
    expect(qualificationArmsForCase("PV-CONTEXT").map((arm) => arm.id)).toEqual([
      "A1",
      "S1",
    ]);
    expect(qualificationArmsForCase("PV-METHODS").map((arm) => arm.variant)).toEqual([
      "S1",
      "S1",
    ]);
    expect(qualificationArmsForCase("PV-CAPACITY").map((arm) => arm.variant)).toEqual([
      "S1",
      "S4",
    ]);
    expect(qualificationArmsForCase("PV-QUALIFICATION").map((arm) => arm.id)).toEqual([
      "S4-prior",
      "S4-enriched",
    ]);
    expect(() => qualificationArmsForCase("PV-UNKNOWN")).toThrow(
      "Unknown matched-control case",
    );
    expect(() => caseEvidenceFieldsFor("PV-UNKNOWN")).toThrow(
      "Unregistered case-local evidence identity",
    );
  });
  it("rejects unknown report identities and foreign standalone bindings", () => {
    expect(() =>
      verifyRequiredReport(report([file([passed])]), root, [
        mandatoryTitle + " OC-999",
      ], 100),
    ).toThrow("Unknown required certification identity");
    expect(() =>
      verifyStandaloneRequiredReport(
        report([file([passed])]),
        root,
        {
          suite: openCodeIntegrationSuite,
          fullName: name,
        },
        100,
      ),
    ).toThrow("unknown or foreign");
  });
  it("fails a report when any suite carries a failed assertion", () => {
    expect(() =>
      verifyRequiredReport(
        report([
          file([passed]),
          file(
            [{ fullName: "unrelated provider check", status: "failed" }],
            root + "/tests/opencode.test.ts",
          ),
        ]),
        root,
        [name],
        100,
      ),
    ).toThrow("Report contains a failed assertion");
  });
  it("bounds packaging child processes", () => {
    expect(() =>
      command(process.cwd(), ["node", "-e", "setTimeout(() => {}, 1000)"], {
        timeoutMs: 10,
      }),
    ).toThrow("failed");
  });
  it("rejects an unselected failed assertion even when the selected report claims success", () => {
    const selected = { fullName: name, status: "passed" };
    const unselected = {
      fullName: mandatoryTitle + " OC-02",
      status: "failed",
    };
    const standalone = {
      success: true,
      startTime: 100,
      numFailedTests: 0,
      numFailedTestSuites: 0,
      numRuntimeErrorTestSuites: 0,
      testResults: [file([selected, unselected])],
    };
    expect(() =>
      verifyStandaloneRequiredReport(
        standalone,
        root,
        {
          suite: "tests/productive-certification.test.ts",
          fullName: name,
        },
        100,
      ),
    ).toThrow("failed assertion");
  });
  it("rejects unselected failed assertions in complete reports without relying on counters", () => {
    const failed = { fullName: mandatoryTitle + " OC-02", status: "failed" };
    const value = report([file([passed, failed])]);
    expect(() => verifyRequiredReport(value, root, [name], 100)).toThrow();
    expect(() =>
      verifyStandaloneRequiredReport(
        value,
        root,
        {
          suite: "tests/productive-certification.test.ts",
          fullName: name,
        },
        100,
      ),
    ).toThrow("failed assertion");
  });
  it("rejects non-skipped unselected standalone assertions", () => {
    const selected = { fullName: name, status: "passed" };
    const todo = { fullName: mandatoryTitle + " OC-02", status: "todo" };
    expect(() =>
      verifyStandaloneRequiredReport(
        {
          success: true,
          startTime: 100,
          testResults: [file([selected, todo])],
        },
        root,
        { suite: mandatorySuite, fullName: name },
        100,
      ),
    ).toThrow("Invalid standalone assertion status");
  });
});
