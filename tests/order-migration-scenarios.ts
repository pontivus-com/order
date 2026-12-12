import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import * as installer from "../src/installer.ts";
import * as processOwner from "../src/shell/process.ts";
import { prepareProjectRootForInstall } from "../src/shell/project.ts";
import * as invocationOwner from "../src/shell/runtime.ts";
import type { ServiceContainmentEffects } from "../src/shell/process.ts";

type ScenarioArgs = readonly string[];

const requireArg = (args: ScenarioArgs, index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};

const predecessorCutover = async (args: ScenarioArgs): Promise<void> => {
  const home = requireArg(args, 0);
  const binDir = requireArg(args, 1);
  const configHome = requireArg(args, 2);
  const fakeBin = requireArg(args, 3);
  const log = requireArg(args, 4);
  const activity = requireArg(args, 5);
  const enablement = requireArg(args, 6);
  const legacyInstall = requireArg(args, 7);
  const legacyState = requireArg(args, 8);
  const legacyLauncher = requireArg(args, 9);
  const legacyUnit = requireArg(args, 10);

  const locations = {
    home,
    installRoot: join(home, ".local", "share", "pontivus-order"),
    binDir,
    stateRoot: join(home, ".local", "state", "pontivus-order"),
    bind: "127.0.0.1:7347",
    userConfigHome: configHome,
  };
  const environment = {
    ...process.env,
    HOME: home,
    PATH: fakeBin + ":" + (process.env.PATH ?? ""),
    SYSTEMCTL_LOG: log,
    SYSTEMCTL_ACTIVITY: activity,
    SYSTEMCTL_ENABLEMENT: enablement,
  };
  const groupRoot = "/user.slice/user-1000.slice/user@1000.service";
  const group = `${groupRoot}/app.slice/gateweft.service`;
  const effects: ServiceContainmentEffects = {
    property: (unit, key) => {
      if (unit === "-.slice") return groupRoot;
      const active = readFileSync(activity, "utf8").trim();
      const values: Readonly<Record<string, string>> = {
        Id: unit,
        FragmentPath: legacyUnit,
        ExecStart: `{ path=${legacyLauncher} ; argv[]=${legacyLauncher} daemon ; }`,
        FinalKillSignal: "9",
        KillMode: "control-group",
        SendSIGKILL: "yes",
        ActiveState: active,
        MainPID: active === "active" ? "2001" : "0",
        InvocationID: active === "active" ? "a".repeat(32) : "",
        ControlGroup: active === "active" ? group : "",
        Slice: "app.slice",
      };
      return values[key] ?? "";
    },
    processGroup: () => group,
    groupMembers: () => (readFileSync(activity, "utf8").trim() === "active" ? [2001] : []),
  };
  const newCustody = (env: NodeJS.ProcessEnv = environment) =>
    installer.createInstallerCustody(home, env, processOwner, invocationOwner, effects);

  const blocked: boolean[] = [];
  for (const mode of ["stuck", "unknown"]) {
    writeFileSync(activity, "active\n");
    try {
      installer.migrateLegacyGateweftInstallation(
        locations,
        { ...environment, SYSTEMCTL_STOP_MODE: mode },
        newCustody({ ...environment, SYSTEMCTL_STOP_MODE: mode }),
      );
      blocked.push(false);
    } catch {
      blocked.push(
        existsSync(legacyInstall) &&
          existsSync(legacyState) &&
          !existsSync(locations.installRoot) &&
          !existsSync(locations.stateRoot) &&
          readFileSync(join(legacyState, "gateweft.sqlite3"), "utf8") === "db",
      );
    }
  }
  writeFileSync(activity, "active\n");
  writeFileSync(join(legacyState, "order.sqlite3-wal"), "conflict");
  let partialMoveRestored = false;
  try {
    installer.migrateLegacyGateweftInstallation(locations, environment, newCustody());
  } catch {
    partialMoveRestored =
      readFileSync(join(legacyState, "gateweft.sqlite3"), "utf8") === "db" &&
      readFileSync(join(legacyState, "gateweft.sqlite3-wal"), "utf8") === "wal" &&
      readFileSync(join(legacyState, "order.sqlite3-wal"), "utf8") === "conflict" &&
      !existsSync(join(legacyState, "order.sqlite3")) &&
      existsSync(legacyInstall) &&
      !existsSync(locations.installRoot) &&
      !existsSync(locations.stateRoot);
  }
  unlinkSync(join(legacyState, "order.sqlite3-wal"));

  const firstEnvironment = { ...environment, SYSTEMCTL_STOP_MODE: "failed-inactive" };
  const firstCustody = newCustody(firstEnvironment);
  const first = installer.migrateLegacyGateweftInstallation(locations, firstEnvironment, firstCustody);
  const inactiveAfterStop = readFileSync(activity, "utf8").trim();
  const migrated = {
    detected: first.detected,
    installMoved: first.installMoved,
    stateMoved: first.stateMoved,
    serviceWasActive: first.serviceWasActive,
    legacyInstallGone: !existsSync(legacyInstall),
    legacyStateGone: !existsSync(legacyState),
    marker: readFileSync(join(locations.installRoot, "marker"), "utf8"),
    db: readFileSync(join(locations.stateRoot, "order.sqlite3"), "utf8"),
    wal: readFileSync(join(locations.stateRoot, "order.sqlite3-wal"), "utf8"),
    launcherRetained: existsSync(legacyLauncher),
    unitRetained: existsSync(legacyUnit),
  };
  installer.rollbackLegacyGateweftMigration(first, locations, firstCustody, environment);
  const rolledBack = {
    orderInstallGone: !existsSync(locations.installRoot),
    orderStateGone: !existsSync(locations.stateRoot),
    marker: readFileSync(join(legacyInstall, "marker"), "utf8"),
    db: readFileSync(join(legacyState, "gateweft.sqlite3"), "utf8"),
  };
  const secondCustody = newCustody();
  const second = installer.migrateLegacyGateweftInstallation(locations, environment, secondCustody);
  secondCustody.release();
  installer.retireLegacyGateweftArtifacts(second, locations, environment);
  const retired = {
    launcherGone: !existsSync(legacyLauncher),
    unitGone: !existsSync(legacyUnit),
    orderInstallExists: existsSync(locations.installRoot),
    orderStateExists: existsSync(locations.stateRoot),
  };
  console.log(
    JSON.stringify({
      blocked,
      partialMoveRestored,
      inactiveAfterStop,
      migrated,
      rolledBack,
      retired,
      activity: readFileSync(activity, "utf8").trim(),
      enablement: readFileSync(enablement, "utf8").trim(),
      log: readFileSync(log, "utf8"),
    }),
  );
};

const legacyManifestRefusal = async (args: ScenarioArgs): Promise<void> => {
  await prepareProjectRootForInstall(requireArg(args, 0), () => {});
};

const run = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "predecessor-cutover":
      return predecessorCutover(args);
    case "legacy-manifest-refusal":
      return legacyManifestRefusal(args);
    default:
      throw new TypeError(`unknown scenario: ${String(name)}`);
  }
};

await run();
