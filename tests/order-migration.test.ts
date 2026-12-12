import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const temporary: string[] = [];

const tempDir = (prefix: string): string => {
  const path = mkdtempSync(join(tmpdir(), prefix));
  temporary.push(path);
  return path;
};

afterEach(() => {
  for (const path of temporary.splice(0)) {
    rmSync(path, { recursive: true, force: true });
  }
});

const runScenario = (
  name: string,
  args: readonly string[],
  options: Readonly<{ allowFailure?: boolean }> = {},
) => {
  const result = spawnSync("bun", ["tests/order-migration-scenarios.ts", name, ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: process.env,
  });
  if (!options.allowFailure && result.status !== 0) {
    throw new Error("migration scenario failed: " + result.stderr);
  }
  return result;
};

describe("Order predecessor cutover boundary", () => {
  it("migrates, rolls back and retires the immediately preceding default footprint under Bun", () => {
    const root = tempDir("order-predecessor-");
    const home = join(root, "home");
    const binDir = join(home, ".local", "bin");
    const configHome = join(home, ".config");
    const fakeBin = join(root, "fake-bin");
    const log = join(root, "systemctl.log");
    for (const path of [binDir, configHome, fakeBin]) mkdirSync(path, { recursive: true });

    const systemctl = join(fakeBin, "systemctl");
    const activity = join(root, "systemctl-activity");
    const enablement = join(root, "systemctl-enablement");
    writeFileSync(activity, "active\n");
    writeFileSync(enablement, "enabled\n");
    writeFileSync(
      systemctl,
      [
        "#!/bin/sh",
        'printf \'%s\\n\' "$*" >> "$SYSTEMCTL_LOG"',
        'case "$2" in',
        '  show) case "$3" in',
        '    --property=ActiveState) cat "$SYSTEMCTL_ACTIVITY" ;;',
        '    --property=UnitFileState) cat "$SYSTEMCTL_ENABLEMENT" ;;',
        '    *) exit 1 ;;',
        '  esac ;;',
        '  stop) case "${SYSTEMCTL_STOP_MODE:-normal}" in',
        '    stuck) exit 1 ;;',
        '    unknown) printf "unknown\\n" > "$SYSTEMCTL_ACTIVITY"; exit 1 ;;',
        '    failed-inactive) printf "inactive\\n" > "$SYSTEMCTL_ACTIVITY"; exit 1 ;;',
        '    normal) printf "inactive\\n" > "$SYSTEMCTL_ACTIVITY" ;;',
        '    *) exit 1 ;;',
        '  esac ;;',
        '  restart) printf "active\\n" > "$SYSTEMCTL_ACTIVITY" ;;',
        '  enable) printf "enabled\\n" > "$SYSTEMCTL_ENABLEMENT" ;;',
        '  disable) printf "disabled\\n" > "$SYSTEMCTL_ENABLEMENT" ;;',
        '  daemon-reload) ;;',
        '  *) exit 1 ;;',
        'esac',
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    chmodSync(systemctl, 0o755);

    const legacyInstall = join(home, ".local", "share", "gateweft");
    const legacyState = join(home, ".local", "state", "gateweft");
    const legacyLauncher = join(binDir, "gateweft");
    const legacyUnit = join(configHome, "systemd", "user", "gateweft.service");
    mkdirSync(legacyInstall, { recursive: true });
    mkdirSync(legacyState, { recursive: true });
    mkdirSync(join(configHome, "systemd", "user"), { recursive: true });
    writeFileSync(join(legacyInstall, "marker"), "old install\n");
    writeFileSync(join(legacyState, "gateweft.sqlite3"), "db");
    writeFileSync(join(legacyState, "gateweft.sqlite3-wal"), "wal");
    writeFileSync(legacyLauncher, "#!/bin/sh\nexport GATEWEFT_STATE_ROOT='" + legacyState + "'\n", { mode: 0o755 });
    writeFileSync(legacyUnit, "[Unit]\n");

    const result = runScenario("predecessor-cutover", [
      home,
      binDir,
      configHome,
      fakeBin,
      log,
      activity,
      enablement,
      legacyInstall,
      legacyState,
      legacyLauncher,
      legacyUnit,
    ]);

    const evidence = result.stdout.trim().split("\n").at(-1);
    if (!evidence) throw new Error("migration proof emitted no JSON evidence");
    const parsed = JSON.parse(evidence);
    expect(parsed.blocked).toEqual([true, true]);
    expect(parsed.partialMoveRestored).toBe(true);
    expect(parsed.inactiveAfterStop).toBe("inactive");
    expect(parsed.activity).toBe("inactive");
    expect(parsed.enablement).toBe("disabled");
    expect(parsed.migrated).toEqual({
      detected: true,
      installMoved: true,
      stateMoved: true,
      serviceWasActive: true,
      legacyInstallGone: true,
      legacyStateGone: true,
      marker: "old install\n",
      db: "db",
      wal: "wal",
      launcherRetained: true,
      unitRetained: true,
    });
    expect(parsed.rolledBack).toEqual({
      orderInstallGone: true,
      orderStateGone: true,
      marker: "old install\n",
      db: "db",
    });
    expect(parsed.retired).toEqual({
      launcherGone: true,
      unitGone: true,
      orderInstallExists: true,
      orderStateExists: true,
    });
    expect(parsed.log).toContain("--user stop gateweft.service");
    expect(parsed.log).toContain("--user show --property=ActiveState --value gateweft.service");
    expect(parsed.log).toContain("--user restart gateweft.service");
    expect(parsed.log).toContain("--user disable gateweft.service");
  });

  it("blocks a legacy target manifest without silently creating current authority", () => {
    const root = tempDir("order-legacy-manifest-");
    writeFileSync(join(root, "AGENTS.md"), "# repository authority\n");
    writeFileSync(join(root, "gateweft.toml"), 'version = 1\nprojectId = "legacy"\n');

    for (const args of [
      ["init", "-q"],
      ["config", "user.name", "Order Test"],
      ["config", "user.email", "order@example.invalid"],
      ["add", "."],
      ["commit", "-qm", "fixture"],
    ] as const) {
      const git = spawnSync("git", [...args], { cwd: root, encoding: "utf8" });
      if (git.status !== 0) throw new Error(git.stderr);
    }

    const result = runScenario("legacy-manifest-refusal", [root], { allowFailure: true });

    expect(result.status).not.toBe(0);
    // The current project owner refuses a conflicting predecessor manifest and
    // names it; the refusal still leaves no current authority behind.
    expect(result.stderr).toContain("conflicting governed project manifest");
    expect(result.stderr).toContain("gateweft.toml");
    expect(existsSync(join(root, "pontivus-order.toml"))).toBe(false);
  });
});
