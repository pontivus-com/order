// Offline only. Stop Order and repository writers, then run from the matching release:
// bun scripts/convert-work-items.ts --state-root /absolute/state [--repository /absolute/repo] [--active-only] [--prepare|--apply]
// --active-only keeps archived requests as archived-work-request.md beside their
// original documents. The recovery set retains the full pre-conversion database.
// Preview is read-only. --prepare saves the validated recovery set. --apply prepares or resumes it.
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { canonicalJson, classifyStageInput } from "../src/core/canonical.ts";
import {
  type ArtifactRef,
  type EvidenceRef,
  EvidenceRefSchema,
  ArtifactRefIdSchema,
  EvidencePathSchema,
  type RepositoryPath,
  RepositoryPathSchema,
  type RunId,
  RunIdSchema,
  RunEventPayloadSchema,
  type Sha256,
  Sha256Schema,
  WorkItemIdSchema,
  WorkItemSchemaIdSchema,
  WorkItemSourceMetadataSchema,
  type WorkItemSchemaId,
  WorkItemSourcePathSchema,
  type WorkItemId,
  WorkItemDecisionSchema,
} from "../src/core/contracts.ts";
import {
  admitSignedTaskBlockForSchema,
  parseSignedTaskBlockFromPlan,
  signedOperationCarrierIsAdmitted,
} from "../src/core/execution.ts";
import {
  requireProjectP3AuthorityRefs,
  resolveProjectAuthority,
  resolveSourceAwareAuthorityRefs,
} from "../src/core/governance.ts";
import { markdownSections, pinnedMarkdownBlocks } from "../src/core/markdown-blocks.ts";
import {
  repairReceiptHistory,
  unresolvedStageSaveRequest,
  unsettledHumanStagePublications,
} from "../src/core/stage-admission.ts";
import {
  authorityDispositionOwnerRefs,
  parseWorkItemSourceMarkdown,
  stageDocumentAuthorityRefs,
  stageTemplateForSchema,
  validateStageDocumentStructure,
  workItemDocumentPath,
  workItemSourcePathForId,
  workItemArchiveMarkerPath,
} from "../src/core/work-item-source.ts";
import { readOrderConfigForUpgrade } from "../src/installer/legacy-conversion.ts";
import { readCurrentOrderAuthorityCatalog } from "../src/shell/authority-catalog.ts";
import { readOrderConfig } from "../src/shell/config.ts";
import {
  createRegularFileExclusive,
  fsyncParent,
  removeRegularFileExpectedHash,
  replaceRegularFileExpectedHash,
} from "../src/shell/file-write.ts";
import { readOrderV2MigrationStateForInstall } from "../src/shell/installer-database.ts";
import { acquireDescriptorLock } from "../src/shell/process.ts";
import {
  type ConfiguredProject,
  loadConfiguredProjects,
  resolveAuthoritySources,
  validateProjectManifestResolution,
} from "../src/shell/project.ts";
import { patchPaths } from "../src/shell/proposal-patch.ts";
import {
  createWorkingTreeFileExclusive,
  readCommittedFileIfPresent,
  readWorkingTreeFile,
  runGit,
} from "../src/shell/repository.ts";
import { byteEqual, observeRunEvidenceBytes, sha256, statePaths, writeRunEvidenceBytes } from "../src/shell/runtime.ts";
import {
  recordRow,
  loadWorkItemDecisions,
  loadWorkItems,
  loadRunsForWorkItem,
  loadRunEvents,
  loadApprovalsForWorkItem,
  loadArtifact,
  loadTaskStatesForApproval,
  loadArtifactsForWorkItem,
  requireOrderDatabaseIntegrity,
  userVersion,
} from "../src/shell/sqlite.ts";
import { readWorkItemArchived, scanWorkItemSources } from "../src/shell/work-item-source.ts";

const roles = ["R1", "R2", "DESIGN", "PLAN", "R3"] as const;
type Role = (typeof roles)[number];
const retired = new Map<string, WorkItemSchemaId>([
  ["change-v1", "change-v3"],
  ["change-v2", "change-v3"],
  ["defect-v1", "defect-v3"],
  ["defect-v2", "defect-v3"],
  ["audit-v1", "audit-v2"],
  ["investigation-v1", "investigation-v2"],
]);
const encode = (value: string) => new TextEncoder().encode(value);
const decode = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
const refuse = (reason: string): never => {
  throw new TypeError(reason);
};
const exists = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;
const assertDirectory = (path: string) => {
  if (realpathSync(path) !== path || !lstatSync(path).isDirectory()) refuse("Expected canonical directory: " + path);
};
const snapshot = (path: string) => {
  assertDirectory(dirname(path));
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd, { bigint: true });
    if (!stat.isFile() || stat.nlink !== 1n || (stat.mode & 0o7000n) !== 0n)
      refuse("Expected regular unaliased file: " + path);
    const bytes = readFileSync(fd);
    const after = fstatSync(fd, { bigint: true });
    if (stat.ctimeNs !== after.ctimeNs || stat.mtimeNs !== after.mtimeNs || stat.size !== after.size)
      refuse("File changed while reading: " + path);
    return { bytes, hash: sha256(bytes), mode: Number(stat.mode & 0o7777n), key: stat.dev + ":" + stat.ino };
  } finally {
    closeSync(fd);
  }
};

const convertIntake = (path: string, markdown: string) => {
  const boundary = markdown.indexOf("\n---\n", 4);
  if (!markdown.startsWith("---\n") || boundary < 4) refuse("Invalid source metadata: " + path);
  const header = markdown.slice(4, boundary);
  const { schemaId, concernIds } = z
    .object({ schemaId: z.string(), concernIds: z.array(z.string()) })
    .parse(JSON.parse(header));
  const current = retired.get(schemaId) ?? WorkItemSchemaIdSchema.parse(schemaId);
  const pins = [...header.matchAll(/"schemaId"\s*:\s*"([^"]+)"/g)];
  if (pins.length !== 1 || pins[0]![1] !== schemaId) refuse("Ambiguous schema pin: " + path);
  const body = markdown.slice(boundary);
  const kind = schemaId.split("-")[0];
  const rewritten = schemaId.endsWith("-v1")
    ? body.replace(
        new RegExp(
          "^(\\n---\\n\\s*# [^\\n]+\\n\\s*<!-- Order template: " +
            kind +
            "-intake-)v1; authority: GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V1,",
        ),
        "$1v2; authority: GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V2,",
      )
    : body;
  let convertedHeader = header.replace(pins[0]![0], pins[0]![0].replace(schemaId, current));
  if (retired.has(schemaId)) {
    const arrays = [...header.matchAll(/"concernIds"\s*:\s*(\[[^\]]*\])/g)];
    if (arrays.length !== 1) return refuse("Ambiguous concernIds: " + path);
    const array = arrays[0]![1]!;
    const sorted = WorkItemSourceMetadataSchema.shape.concernIds.parse([...concernIds].sort());
    if (canonicalJson(JSON.parse(array)) !== canonicalJson(concernIds)) refuse("Ambiguous concernIds: " + path);
    if (concernIds.some((id, i) => id !== sorted[i])) {
      let index = 0;
      convertedHeader = convertedHeader.replace(
        array,
        array.replace(/"(?:\\.|[^"\\])*"/g, () => JSON.stringify(sorted[index++])),
      );
    }
  }
  const text = "---\n" + convertedHeader + rewritten;
  const bytes = encode(text);
  const source = parseWorkItemSourceMarkdown(WorkItemSourcePathSchema.parse(path), sha256(bytes), text);
  if (source.metadata.schemaId !== current) refuse("Ambiguous metadata: " + path);
  return { source, bytes, previous: schemaId };
};

// Only a top-level numbered list in the verdict can be moved automatically.
// Indented examples, fenced text and the concurrency table remain byte-exact.
const convertReview = (text: string) => {
  const blocks = pinnedMarkdownBlocks(text);
  const headings = blocks.filter((b) => /^ATXHeading[12]$|^SetextHeading[12]$/.test(b.type));
  const heading = (name: string) => headings.filter((b) => text.slice(b.from, b.to).trim() === "## " + name);
  const verdict = heading("Readiness verdict");
  if (verdict.length !== 1) refuse("Expected exactly one Readiness verdict");
  if (heading("Findings").length) return text;
  const start = verdict[0]!.to;
  const end = headings.find((b) => b.from >= start)?.from ?? text.length;
  const lists = blocks.filter((b) => b.type === "OrderedList" && b.from >= start && b.to <= end);
  if (lists.length > 1) refuse("Ambiguous finding lists under Readiness verdict");
  const list = lists[0];
  if (!list) {
    if (!/^(?:\*\*)?(?:ready|no (?:current )?findings)\.?(?:\*\*)?\.?$/i.test(text.slice(start, end).trim()))
      refuse("No unambiguous Findings section. Resolve the review before conversion.");
    return text.slice(0, end) + "## Findings\n\nNo current findings.\n\n" + text.slice(end);
  }
  if (!text.slice(start, list.from).trim()) refuse("Verdict text missing before findings");
  return (
    text.slice(0, list.from) +
    text.slice(list.to, end) +
    "## Findings\n\n" +
    text.slice(list.from, list.to) +
    "\n\n" +
    text.slice(end)
  );
};

const stageText = (pin: WorkItemSchemaId, role: Role, previous: string, text: string) => {
  const template = stageTemplateForSchema(pin, role) ?? refuse("Stage unavailable for " + pin);
  if (previous === pin) return text;
  const required = template.split("\n", 1)[0]!;
  const existing = text.split("\n", 1)[0]!;
  const oldHeader = /^<!-- Order template: ([^;]+); authority: (.+) -->$/.exec(existing);
  const newHeader = /^<!-- Order template: ([^;]+); authority: (.+) -->$/.exec(required)!;
  // Some predecessor drafts carried the role solely in the deterministic
  // filename. Supply the pinned header only for an exact section match.
  if (!oldHeader && existing.startsWith("# ") && !text.includes("<!-- Order template:")) {
    const titles = (document: string) => markdownSections(document).map((section) => section.title);
    if (canonicalJson(titles(text)) === canonicalJson(titles(template))) return required + "\n\n" + text;
  }
  if (!oldHeader) return refuse("Missing original template identity");
  const expected =
    role === "R1"
      ? previous.replace("-v", "-r1-v")
      : role === "R3"
        ? "delivery-r3-" + previous.split("-")[1]
        : previous.endsWith("-v1")
          ? "delivery-" + role.toLowerCase() + "-v1"
          : newHeader[1];
  if (oldHeader[1] !== expected) refuse("Unexpected predecessor template " + oldHeader[1]);
  const refs = [...new Set([...newHeader[2]!.split(", "), ...oldHeader[2]!.split(", ")])];
  const next =
    "<!-- Order template: " + newHeader[1] + "; authority: " + refs.join(", ") + " -->" + text.slice(existing.length);
  return role === "R3" ? convertReview(next) : next;
};

// A compiled PLAN can pin its authoring inputs by Git blob id. Neither a
// stale compilation nor a changed module may silently acquire a current pin.
const verifyPlanModules = (target: string, text: string, original: (path: string) => Uint8Array) => {
  const manifest = markdownSections(text).filter((s) => s.title === "Exact modular source manifest");
  if (!manifest.length) return;
  const rows = manifest[0]!.body.trim().split("\n");
  if (manifest.length !== 1 || rows[0] !== "| Source component | Git blob |" || rows[1] !== "|---|---|")
    refuse("Ambiguous modular PLAN manifest");
  const components = new Set<string>();
  const stale: string[] = [];
  for (const line of rows.slice(2)) {
    if (!line.trim()) break;
    const match = /^\| `(implementation-plan\/[^/`]+\.md)` \| `([a-f0-9]{40})` \|$/.exec(line);
    if (!match || components.has(match[1]!)) return refuse("Invalid modular PLAN reference: " + line);
    const path = RepositoryPathSchema.parse(match[1]);
    components.add(path);
    const bytes = original(join(dirname(target), path));
    const actual = createHash("sha1")
      .update("blob " + bytes.length + "\0")
      .update(bytes)
      .digest("hex");
    if (actual !== match[2]) stale.push(path);
  }
  if (!components.size || stale.length) refuse("Recompile modular PLAN before conversion: " + stale.join(", "));
};

type Project = ConfiguredProject & {
  authority: ReturnType<typeof resolveProjectAuthority>;
  catalog: readonly string[];
};
const validateDocument = (project: Project, pin: WorkItemSchemaId, role: Role, text: string) => {
  const { authority, catalog, manifest } = project;
  validateStageDocumentStructure(pin, role, text);
  const required = stageDocumentAuthorityRefs(pin, role, stageTemplateForSchema(pin, role)!);
  const explicit = stageDocumentAuthorityRefs(pin, role, text).filter((ref) => !required.includes(ref));
  const owners = authorityDispositionOwnerRefs(pin, role, text);
  requireProjectP3AuthorityRefs(authority, owners);
  if (role === "PLAN") {
    const block = admitSignedTaskBlockForSchema(pin, parseSignedTaskBlockFromPlan(encode(text)));
    const operations = new Map(Object.entries(manifest.operations));
    for (const task of block.tasks) {
      signedOperationCarrierIsAdmitted(task, new Set(operations.keys()), operations, "PLAN");
      requireProjectP3AuthorityRefs(authority, task.acceptanceRefs);
      for (const id of task.gateIds) if (!Object.hasOwn(manifest.verification, id)) refuse("Unresolved gate " + id);
      for (const id of task.concernIds) if (!Object.hasOwn(manifest.concerns, id)) refuse("Unresolved concern " + id);
      explicit.push(...task.authorityRefs, ...task.acceptanceRefs);
    }
  }
  resolveSourceAwareAuthorityRefs(
    authority,
    catalog,
    manifest.refDependencies,
    required,
    [...explicit, ...(manifest.stageAuthorityRefs[role] ?? [])],
    owners,
  );
};
// Generate exact Git path spellings, including core.quotePath=true/false.
// Comparing with the admitted path avoids ambiguous splitting of spaces in a
// diff --git header and never interprets a path supplied by the patch as a target.
const gitPathSpellings = (path: string): readonly string[] => {
  const escapes: Readonly<Record<number, string>> = {
    7: "\\a",
    8: "\\b",
    9: "\\t",
    10: "\\n",
    11: "\\v",
    12: "\\f",
    13: "\\r",
    34: '\\"',
    92: "\\\\",
  };
  const quoted = (quoteHigh: boolean): string => {
    const parts: number[] = [];
    for (const byte of encode(path)) {
      const escape =
        escapes[byte] ??
        (byte < 32 || byte === 127 || (quoteHigh && byte >= 128) ? `\\${byte.toString(8).padStart(3, "0")}` : null);
      parts.push(...(escape === null ? [byte] : encode(escape)));
    }
    return `"${decode(Uint8Array.from(parts))}"`;
  };
  return [...new Set([...(/[\x00-\x1f\x7f"\\]/.test(path) ? [] : [path]), quoted(true), quoted(false)])];
};

const lineIndex = (start: number, count: number): number => {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(count) ||
    start < 0 ||
    count < 0 ||
    (start === 0 && count !== 0)
  ) {
    return refuse("invalid hunk range");
  }
  return count === 0 ? start : start - 1;
};

// The caller proves base identity/absence. This function is the sole exact
// text interpretation, not a replacement for independent Git effect checks.
const interpretMarkdownProposal = (
  targetPath: RepositoryPath,
  baseSha256: Sha256 | null,
  base: Uint8Array | null,
  unifiedDiff: string,
): Uint8Array => {
  if (!RepositoryPathSchema.safeParse(targetPath).success || !/\.md$/i.test(targetPath))
    return refuse("proposal target must be canonical Markdown");
  if ((baseSha256 === null) !== (base === null)) return refuse("base identity and presence disagree");
  const original = base === null ? "" : decode(base);
  if (
    original.includes("\0") ||
    unifiedDiff.includes("\0") ||
    decode(encode(unifiedDiff)) !== unifiedDiff ||
    !unifiedDiff.endsWith("\n")
  )
    return refuse("invalid UTF-8 text patch");
  const source = original.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const patch = unifiedDiff.slice(0, -1).split("\n");
  const before = gitPathSpellings(`a/${targetPath}`);
  const after = gitPathSpellings(`b/${targetPath}`);
  let cursor = 0;
  let gitHeader = false;
  let newFile = false;
  if (patch[cursor]?.startsWith("diff --git ")) {
    gitHeader = true;
    if (!before.some((a) => after.some((b) => patch[cursor] === `diff --git ${a} ${b}`)))
      return refuse("unexpected diff target");
    cursor++;
    if (patch[cursor]?.startsWith("new file mode ")) {
      if (base !== null || patch[cursor] !== "new file mode 100644") return refuse("unsupported new file mode");
      newFile = true;
      cursor++;
    }
    if (patch[cursor]?.startsWith("index ")) {
      const index = /^index ([0-9a-f]{4,64})\.\.([0-9a-f]{4,64})(?: (100644|100755))?$/.exec(patch[cursor]!);
      if (
        index === null ||
        /^0+$/.test(index[1]!) !== newFile ||
        /^0+$/.test(index[2]!) ||
        (newFile && index[3] !== undefined && index[3] !== "100644")
      )
        return refuse("unsupported index metadata");
      cursor++;
      // Git represents a newly created empty regular file without hunks.
      if (
        newFile &&
        cursor === patch.length &&
        ("e69de29bb2d1d6434b8b29ae775ad8c2e48c5391".startsWith(index[2]!) ||
          "473a0f4c3be8a93681a267e3b1e9a7dcda1185436fe141f7749120a303721813".startsWith(index[2]!))
      )
        return encode("");
    }
  }
  const matches = (line: string | undefined, prefix: string, spellings: readonly string[]): boolean =>
    spellings.some((path) => line === prefix + path || line === `${prefix + path}\t`);
  if (gitHeader && newFile !== (base === null)) return refuse("new file metadata disagrees with base");
  if (
    !matches(patch[cursor++], "--- ", base === null ? ["/dev/null"] : before) ||
    !matches(patch[cursor++], "+++ ", after)
  )
    return refuse("unexpected patch paths or metadata");
  const result: string[] = [];
  let oldPosition = 0;
  let targetTerminated = true;
  let changed = false;
  const append = (text: string): void => {
    if (!targetTerminated) refuse("target lines follow unterminated EOF");
    result.push(text);
    targetTerminated = text.endsWith("\n");
  };
  while (cursor < patch.length) {
    const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/.exec(patch[cursor++]!);
    if (hunk === null) return refuse("expected a single-target text hunk");
    let oldRemaining = Number(hunk[2] ?? "1");
    let newRemaining = Number(hunk[4] ?? "1");
    const start = lineIndex(Number(hunk[1]), oldRemaining);
    const newStart = lineIndex(Number(hunk[3]), newRemaining);
    // Git line coordinates describe LF-delimited lines, not Unicode
    // code points or normalized Markdown. Do not relocate either side.
    if (
      start < oldPosition ||
      start > source.length ||
      oldRemaining > source.length - start ||
      (oldRemaining === 0 && newRemaining === 0)
    )
      return refuse("invalid or overlapping old hunk range");
    while (oldPosition < start) append(source[oldPosition++]!);
    if (newStart !== result.length) return refuse("new hunk coordinate disagrees with reconstructed target");
    while (oldRemaining > 0 || newRemaining > 0) {
      const line = patch[cursor++];
      if (line === undefined) return refuse("truncated hunk");
      const marker = line[0];
      if (marker !== " " && marker !== "+" && marker !== "-") return refuse("invalid hunk line");
      const noLF = patch[cursor] === "\\ No newline at end of file";
      if (noLF) cursor++;
      const text = line.slice(1) + (noLF ? "" : "\n");
      if (marker !== "+") {
        if (oldRemaining-- <= 0 || source[oldPosition++] !== text)
          return refuse("old hunk content or count disagrees with base");
      }
      if (marker !== "-" && newRemaining-- <= 0) return refuse("new hunk count exceeded");
      if (marker !== " ") changed = true;
      if (marker !== "-") append(text);
    }
  }
  if (!changed) return refuse("patch has no text change");
  while (oldPosition < source.length) append(source[oldPosition++]!);
  return encode(result.join(""));
};

// Never apply a retained patch to a project. Reconstruct it only on its exact
// original base in a disposable directory and compare with Git's own result.
const inspectPatch = async (
  root: string,
  commit: string,
  event: Record<string, unknown>,
  original: (path: string) => Uint8Array,
) => {
  const path = RepositoryPathSchema.parse(event.targetPath);
  const baseHash = Sha256Schema.nullable().parse(event.baseSha256);
  const diff = z.string().parse(event.unifiedDiff);
  let base: Uint8Array | null = null;
  if (baseHash !== null) {
    const current = exists(join(root, path)) ? original(join(root, path)) : null;
    base = current && sha256(current) === baseHash ? current : await readCommittedFileIfPresent(root, commit, path);
    if (!base || sha256(base) !== baseHash) refuse("Cannot verify historical proposal base: " + path);
  }
  const result = interpretMarkdownProposal(path, baseHash, base, diff);
  const scratch = mkdtempSync(join(tmpdir(), "order-offline-patch-"));
  try {
    const patch = encode(diff);
    const paths = await patchPaths(scratch, patch);
    if (paths.length !== 1 || paths[0] !== path) refuse("Historical patch affects unexpected paths");
    if (base) createWorkingTreeFileExclusive(scratch, path, base);
    await runGit(scratch, ["apply", "--check", "--binary", "-"], patch);
    await runGit(scratch, ["apply", "--binary", "-"], patch);
    if (!byteEqual(result, readWorkingTreeFile(scratch, path))) refuse("Git disagrees with retained proposal bytes");
    return result;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
};
type StoredEvidence = { runId: RunId; ref: EvidenceRef; bytes: Uint8Array };
const preserve = (stored: StoredEvidence[], runId: RunId, key: string, bytes: Uint8Array, ext = "json") => {
  const ref = {
    relativePath: EvidencePathSchema.parse("conversion/" + key + "." + ext),
    sha256: sha256(bytes),
    mediaType: ext === "json" ? "application/json" : "text/markdown",
  };
  stored.push({ runId, ref, bytes });
  return ref;
};
const eventRow = z.object({
  id: z.string(),
  runId: RunIdSchema,
  eventJson: z.string(),
  stage: z.string(),
  baselineCommit: z.string(),
});
const decodeEvent = (value: string) => z.record(z.string(), z.unknown()).parse(JSON.parse(value));
// Admit the exact retired shape before dropping its redundant scope index.
// The current RunEvent schema still owns every surviving field.
const retiredRange = z.strictObject({ start: z.number().int().nonnegative(), end: z.number().int().positive() });
const retiredScope = z.strictObject({
  sourceSha256: Sha256Schema,
  outcomes: z.array(retiredRange.extend({ delegated: z.boolean() })),
  exclusions: z.array(retiredRange),
  tasks: z.array(z.strictObject({ taskId: z.string().min(1), outcome: z.number().int().nonnegative() })),
  deviations: z.array(z.unknown()),
  question: z.union([z.enum(["CLARIFICATION", "DECISION"]), z.strictObject({ taskId: z.string().min(1) })]).optional(),
});
const convertScope = (event: Record<string, unknown>) => {
  const { sourceSha256, deviations, question, outcomes, exclusions, tasks } = retiredScope.parse(event.scopeEvidence);
  const input = event.tag === "HUMAN_INPUT_REQUESTED";
  if (
    input !== (question !== undefined) ||
    (input && deviations.length) ||
    [...outcomes, ...exclusions].some(({ start, end }) => start >= end) ||
    tasks.some(({ outcome }) => !outcomes[outcome]?.delegated) ||
    (typeof question === "object" && !tasks.some(({ taskId }) => taskId === question.taskId))
  )
    refuse("Inconsistent predecessor scope evidence");
  const scopeEvidence = { sourceSha256, deviations, ...(typeof question === "object" ? { question } : {}) };
  return RunEventPayloadSchema.parse({ ...event, scopeEvidence });
};
const retainHistory = async (
  db: Database,
  id: WorkItemId,
  root: string,
  evidenceRoot: string,
  original: (path: string) => Uint8Array,
  stored: StoredEvidence[],
) => {
  const history = db
    .query(
      "SELECT e.id,e.runId,e.eventJson,r.stage,r.baselineCommit FROM runEvents e JOIN runs r ON r.id=e.runId WHERE r.workItemId=? ORDER BY r.startedAt,r.id,e.sequence",
    )
    .all(id)
    .map((raw) => {
      const row = eventRow.parse(raw);
      return { ...row, event: decodeEvent(row.eventJson) };
    });
  const events = new Map(history.map((row) => [row.id, row]));
  const proveEvidence = (runId: RunId, raw: unknown) => {
    const ref = EvidenceRefSchema.parse(raw);
    const bytes = original(join(evidenceRoot, runId, ref.relativePath));
    if (sha256(bytes) !== ref.sha256) refuse(id + ": damaged historical evidence " + ref.relativePath);
    return ref;
  };
  for (const row of history) {
    // A linked repair records proof on the consent Run and stores evidence
    // on the proposal Run. Resolve these after validating its exact receipt.
    if (row.event.tag === "CONFORMANCE_PASSED" && row.event.repairReceiptEventId != null) continue;
    if (Array.isArray(row.event.evidence)) for (const ref of row.event.evidence) proveEvidence(row.runId, ref);
  }
  const closed = new Set(
    history
      .filter(({ event: e }) => e.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED")
      .map(({ event: e }) => e.proposalEventId),
  );
  // Move the whole retired proposal lineage into inspection. A surviving
  // disposition would look like an orphan and a surviving intent could replay.
  const inert = new Set<string>();
  for (const { id: key, stage, event: e } of history) {
    if (
      e.tag === "ARTIFACT_PROPOSAL_CREATED" &&
      ((stage === "R3" && !e.assessment) ||
        typeof e.unifiedDiff === "string" ||
        (typeof e.supersedesProposalEventId === "string" && inert.has(e.supersedesProposalEventId)))
    )
      inert.add(key);
    if (e.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" && !("stageDecisionEventId" in e))
      inert.add(String(e.proposalEventId));
  }
  const keep = (runId: RunId, key: string, bytes: Uint8Array, ext = "json") => preserve(stored, runId, key, bytes, ext);
  const revisions = new Map<string, { before: Sha256; after: Sha256 }>();
  const changed = new Set<string>();
  for (const row of history) {
    const e = row.event;
    if (
      (e.tag !== "HUMAN_INPUT_REQUESTED" && e.tag !== "ARTIFACT_PROPOSAL_CREATED") ||
      e.scopeEvidence === undefined ||
      RunEventPayloadSchema.safeParse(e).success
    )
      continue;
    if (inert.has(row.id)) refuse(id + ": ambiguous predecessor proposal");
    const current = convertScope(e);
    if (current.tag === "ARTIFACT_PROPOSAL_CREATED") {
      const prior = current.supersedesProposalEventId;
      if (prior && (prior === row.id || inert.has(prior) || events.get(prior)?.event.tag !== current.tag))
        refuse(id + ": broken proposal lineage");
      revisions.set(row.id, {
        before: sha256(encode(canonicalJson(e))),
        after: sha256(encode(canonicalJson(current))),
      });
    }
    keep(row.runId, row.id, encode(row.eventJson));
    db.run("UPDATE runEvents SET eventJson=? WHERE id=?", [canonicalJson(current), row.id]);
    changed.add(row.id);
  }
  const receipts = new Set<unknown>();
  if (userVersion(db) >= 7) {
    for (const row of db
      .query("SELECT id,eventJson FROM workItemDecisions WHERE workItemId=? ORDER BY sequence")
      .all(id)) {
      const { id: key, eventJson } = z.object({ id: z.string(), eventJson: z.string() }).parse(row);
      const event = decodeEvent(eventJson);
      const parsed = WorkItemDecisionSchema.shape.event.safeParse(event);
      if (parsed.success && parsed.data.tag === "HISTORICAL_EVIDENCE") {
        for (const ref of parsed.data.evidence) proveEvidence(parsed.data.runId, ref);
        continue;
      }
      if (parsed.success && parsed.data.tag === "STAGE_DECISION_RECORDED") {
        const decision = parsed.data.decision;
        if (
          decision.tag === "ACCEPT" &&
          decision.target.tag === "PROPOSAL" &&
          inert.has(decision.target.proposalEventId)
        ) {
          const proposal = events.get(decision.target.proposalEventId);
          if (!proposal || !closed.has(proposal.id)) return refuse(id + ": incomplete predecessor stage acceptance");
          const retained = {
            tag: "HISTORICAL_EVIDENCE",
            runId: proposal.runId,
            evidence: [keep(proposal.runId, key, encode(eventJson))],
          };
          db.run("UPDATE workItemDecisions SET eventJson=? WHERE id=?", [canonicalJson(retained), key]);
        }
        continue;
      }
      if (event.tag !== "READINESS_REPAIR_RECORDED") continue;
      receipts.add(event.proposalEventId);
      if (parsed.success && parsed.data.tag === "READINESS_REPAIR_RECORDED") {
        const receipt = parsed.data;
        const revision = revisions.get(receipt.proposalEventId);
        if (!revision) continue;
        // Rebind only an already proved consent/receipt pair in the staged
        // copy. The recovery set retains all three original records.
        const consent = events.get(receipt.consentEventId);
        if (
          consent?.event.tag !== "READINESS_FINDINGS_ACCEPTED" ||
          consent.event.proposalEventId !== receipt.proposalEventId ||
          changed.has(consent.id) ||
          consent.event.revisionSha256 !== revision.before ||
          receipt.revisionSha256 !== revision.before
        )
          return refuse(id + ": unproved predecessor revision");
        keep(consent.runId, consent.id, encode(consent.eventJson));
        keep(consent.runId, key, encode(eventJson));
        db.run("UPDATE runEvents SET eventJson=? WHERE id=?", [
          canonicalJson({ ...consent.event, revisionSha256: revision.after }),
          consent.id,
        ]);
        db.run("UPDATE workItemDecisions SET eventJson=? WHERE id=?", [
          canonicalJson({ ...receipt, revisionSha256: revision.after }),
          key,
        ]);
        changed.add(consent.id);
        continue;
      }
      const consent = events.get(String(event.consentEventId));
      const proposal = events.get(String(event.proposalEventId));
      const artifact = loadArtifact(db, ArtifactRefIdSchema.parse(event.artifactRefId));
      if (
        proposal?.event.tag !== "ARTIFACT_PROPOSAL_CREATED" ||
        proposal.stage !== "R3" ||
        proposal.event.role !== event.owner ||
        proposal.event.targetPath !== artifact.repositoryPath ||
        typeof proposal.event.content !== "string" ||
        sha256(encode(proposal.event.content)) !== artifact.sha256 ||
        artifact.workItemId !== id ||
        artifact.role !== event.owner ||
        artifact.sha256 !== event.postimageSha256 ||
        consent?.event.tag !== "HUMAN_INPUT_RECEIVED" ||
        consent.runId !== proposal.runId ||
        consent.event.requestEventId !== event.proposalEventId ||
        consent.event.text !== event.justification
      )
        return refuse(id + ": unprovable historical consent");
      const runId = consent.runId;
      const proof = history.find(
        (row) =>
          row.runId === runId && row.event.tag === "CONFORMANCE_PASSED" && row.event.repairReceiptEventId === key,
      );
      const adoption = history.find(
        (row) =>
          row.runId === runId &&
          row.event.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED" &&
          row.event.proposalEventId === proposal.id,
      );
      const ref = proveEvidence(runId, {
        relativePath: "readiness-repair/" + proposal.id + "/" + consent.id + ".md",
        sha256: artifact.sha256,
        mediaType: "text/markdown; charset=utf-8",
      });
      if (
        !proof ||
        adoption?.event.disposition !== "ADOPTED" ||
        adoption.event.adoptedArtifactRefId !== artifact.id ||
        canonicalJson(proof.event.evidence) !== canonicalJson([ref])
      )
        return refuse(id + ": missing historical repair proof");
      inert.add(proof.id);
      const retained = { tag: "HISTORICAL_EVIDENCE", runId, evidence: [keep(runId, key, encode(eventJson)), ref] };
      db.run("UPDATE workItemDecisions SET eventJson=? WHERE id=?", [canonicalJson(retained), key]);
    }
  }
  for (const row of history) {
    const e = row.event;
    if (changed.has(row.id)) continue;
    if (e.tag === "READINESS_FINDINGS_ACCEPTED" && revisions.has(String(e.proposalEventId)))
      refuse(id + ": unmatched predecessor consent");
    if (
      e.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" &&
      !closed.has(e.proposalEventId) &&
      !receipts.has(e.proposalEventId)
    )
      refuse(id + ": settle pending writes in the stopped predecessor first");
    const retiredControl =
      (e.tag === "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" || e.tag === "ARTIFACT_PROPOSAL_DISPOSITIONED") &&
      inert.has(String(e.proposalEventId));
    if (!retiredControl && !inert.has(row.id) && RunEventPayloadSchema.safeParse(e).success) continue;
    if (
      ![
        "ARTIFACT_PROPOSAL_CREATED",
        "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
        "ARTIFACT_PROPOSAL_DISPOSITIONED",
        "STAGE_OUTCOME_PROPOSED",
        "CONFORMANCE_PASSED",
      ].includes(String(e.tag))
    )
      refuse(id + ": unrepresentable event " + row.id);
    const evidence = [keep(row.runId, row.id, encode(row.eventJson))];
    if (e.tag === "ARTIFACT_PROPOSAL_CREATED" && typeof e.unifiedDiff === "string")
      evidence.push(keep(row.runId, row.id, await inspectPatch(root, row.baselineCommit, e, original), "md"));
    db.run("UPDATE runEvents SET eventJson=? WHERE id=?", [
      canonicalJson({ tag: "HISTORICAL_EVIDENCE", evidence }),
      row.id,
    ]);
  }
  return changed;
};

type Member = {
  id: WorkItemId;
  projectId: string;
  root: string;
  path: string;
  previous: string;
  schemaId: WorkItemSchemaId;
  archived: boolean;
  concernIds: readonly string[];
  before: Sha256;
  after: Sha256;
};
const databaseImage = (bytes: Uint8Array) => {
  // SQLite's in-memory deserialize interface requires rollback-journal format.
  // The caller rejects a non-empty WAL before touching these snapshot bytes.
  const copy = Uint8Array.from(bytes);
  if (copy[18] === 2 && copy[19] === 2) copy[18] = copy[19] = 1;
  return Database.deserialize(copy, { strict: true });
};
// Use the installer's exact relocation selection on the staged image, never
// opening the stopped installation through a writable SQLite connection.
const relocationState = (db: Database) => {
  const root = mkdtempSync(join(tmpdir(), "order-relocation-"));
  try {
    createRegularFileExclusive(statePaths(root).database, db.serialize());
    return readOrderV2MigrationStateForInstall(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};
const convertExternalStages = (
  db: Database,
  stored: StoredEvidence[],
  convert: (artifact: ArtifactRef) => Uint8Array | null,
) => {
  const changed = new Set<string>();
  for (const [item, artifacts] of relocationState(db)) {
    const stages = new Set<string>();
    for (const artifact of artifacts) {
      if (stages.has(artifact.role)) refuse(item.id + ": ambiguous relocation for " + artifact.role);
      stages.add(artifact.role);
      const original = convert(artifact);
      if (!original) continue;
      // A changed draft has no conformance. Keep the exact old event and its
      // material as evidence, leaving signed references and approvals intact.
      const rows = db
        .query(
          "SELECT e.id,e.runId,e.eventJson,r.stage,r.baselineCommit FROM runEvents e JOIN runs r ON r.id=e.runId WHERE r.workItemId=? AND r.stage=? AND r.role='STAGE' AND json_extract(e.eventJson,'$.tag')='CONFORMANCE_PASSED'",
        )
        .all(item.id, artifact.role)
        .map((value) => eventRow.parse(value))
        .filter((row) => {
          const event = RunEventPayloadSchema.parse(decodeEvent(row.eventJson));
          return event.tag === "CONFORMANCE_PASSED" && event.outputArtifactRefIds.includes(artifact.id);
        });
      if (rows.length !== 1) refuse("Ambiguous original conformance: " + artifact.id);
      const row = rows[0]!;
      const evidence = [
        preserve(stored, row.runId, row.id, encode(row.eventJson)),
        preserve(stored, row.runId, row.id, original, "md"),
      ];
      db.run("UPDATE runEvents SET eventJson=? WHERE id=?", [
        canonicalJson({ tag: "HISTORICAL_EVIDENCE", evidence }),
        row.id,
      ]);
      changed.add(item.id + "/" + artifact.role);
    }
  }
  if (changed.size)
    for (const [item, artifacts] of relocationState(db))
      for (const artifact of artifacts)
        if (changed.has(item.id + "/" + artifact.role))
          refuse(item.id + ": earlier conformance would override the converted draft");
};
type ArchivedSource = { id: WorkItemId; projectId: string; root: string; path: string; hash: Sha256 };

// Only the deserialized replacement image is filtered. The journal retains
// the exact original database, including all archived history and approvals.
const isolateArchivedRows = (db: Database, archived: Map<WorkItemId, ArchivedSource>) => {
  if (userVersion(db) !== 7) refuse("Active-only conversion requires the current SQLite layout");
  for (const raw of db
    .query(`SELECT w.id,w.projectId,w.repositoryRoot,s.sourcePath,s.sourceSha256
    FROM workItems w LEFT JOIN workItemSources s ON s.workItemId=w.id WHERE w.archived=1`)
    .all()) {
    const row = recordRow(raw);
    const saved = archived.get(WorkItemIdSchema.parse(row.id));
    if (
      !saved ||
      saved.projectId !== row.projectId ||
      saved.root !== row.repositoryRoot ||
      saved.path !== row.sourcePath ||
      saved.hash !== row.sourceSha256
    )
      refuse("Archived database record does not match its marked source: " + row.id);
  }
  for (const item of archived.values()) {
    if (db.query("SELECT id FROM workItems WHERE id=? AND archived=0").get(item.id))
      refuse("Archive marker disagrees with active record: " + item.id);
  }
  db.exec(`
    BEGIN;
    PRAGMA defer_foreign_keys=ON;
    DELETE FROM candidateReviewEvents WHERE approvalId IN (SELECT id FROM approvals WHERE workItemId IN (SELECT id FROM workItems WHERE archived=1));
    DELETE FROM executionTasks WHERE approvalId IN (SELECT id FROM approvals WHERE workItemId IN (SELECT id FROM workItems WHERE archived=1));
    DELETE FROM approvals WHERE workItemId IN (SELECT id FROM workItems WHERE archived=1);
    DELETE FROM runEvents WHERE runId IN (SELECT id FROM runs WHERE workItemId IN (SELECT id FROM workItems WHERE archived=1));
    DELETE FROM runs WHERE workItemId IN (SELECT id FROM workItems WHERE archived=1);
    DELETE FROM workItemDecisions WHERE workItemId IN (SELECT id FROM workItems WHERE archived=1);
    DELETE FROM artifactDependencies WHERE artifactRefId IN (SELECT id FROM artifactRefs WHERE workItemId IN (SELECT id FROM workItems WHERE archived=1));
    DELETE FROM artifactRefs WHERE workItemId IN (SELECT id FROM workItems WHERE archived=1);
    DELETE FROM workItemSources WHERE workItemId IN (SELECT id FROM workItems WHERE archived=1);
    DELETE FROM workItems WHERE archived=1;
    COMMIT;
  `);
  requireOrderDatabaseIntegrity(db);
};
const stagedDatabase = async (
  bytes: Uint8Array,
  members: Map<string, Member>,
  evidenceRoot: string,
  original: (path: string) => Uint8Array,
  stored: StoredEvidence[],
  convertExternal: ((artifact: ArtifactRef) => Uint8Array | null) | null,
  archived?: Map<WorkItemId, ArchivedSource>,
) => {
  const db = databaseImage(bytes);
  try {
    const version = userVersion(db);
    if ((version === 2) !== !!convertExternal) refuse("Mismatched external WorkItem layout and database version");
    if (version < 2 || version > 7) refuse("Unsupported stopped database. Finish the predecessor upgrade first.");
    requireOrderDatabaseIntegrity(db);
    if (
      db
        .query(
          "SELECT id FROM runs WHERE status IN ('RUNNING','WAITING_FOR_INPUT') UNION SELECT id FROM workItems WHERE stage IN ('EXECUTION','AWAITING_ACCEPTANCE') UNION SELECT id FROM executionTasks WHERE state='RUNNING'",
        )
        .get()
    )
      refuse("Resolve active Runs and signed execution before conversion");
    if (archived) isolateArchivedRows(db, archived);
    const inputs = db
      .query(
        "SELECT w.id,w.projectId,w.repositoryRoot,w.concernIdsJson,s.schemaId,s.sourcePath,s.sourceSha256 FROM workItems w LEFT JOIN workItemSources s ON w.id=s.workItemId ORDER BY w.id",
      )
      .all();
    const converted = new Map<string, Set<string>>();
    for (const input of inputs) {
      const row = z
        .object({
          id: WorkItemIdSchema,
          projectId: z.string(),
          repositoryRoot: z.string(),
          concernIdsJson: z.string(),
          schemaId: z.string(),
          sourcePath: z.string(),
          sourceSha256: Sha256Schema,
        })
        .parse(input);
      const m = members.get(row.id);
      if (
        !m ||
        m.projectId !== row.projectId ||
        m.root !== row.repositoryRoot ||
        m.path !== row.sourcePath ||
        m.previous !== row.schemaId ||
        m.before !== row.sourceSha256
      )
        return refuse(row.id + ": stored source does not match the verified inventory");
      const ids = z.array(z.string()).parse(JSON.parse(row.concernIdsJson));
      if (canonicalJson(ids) !== canonicalJson(m.concernIds)) {
        if (!retired.has(m.previous) || canonicalJson([...ids].sort()) !== canonicalJson(m.concernIds))
          refuse(m.id + ": stored concerns differ from verified source");
        db.run("UPDATE workItems SET concernIdsJson=? WHERE id=?", [canonicalJson(m.concernIds), m.id]);
      }
      if (m.before !== m.after)
        db.run("UPDATE workItemSources SET schemaId=?,sourceSha256=? WHERE workItemId=?", [m.schemaId, m.after, m.id]);
      converted.set(m.id, await retainHistory(db, m.id, m.root, evidenceRoot, original, stored));
    }
    if (convertExternal) convertExternalStages(db, stored, convertExternal);
    if (version >= 3) {
      for (const item of loadWorkItems(db)) {
        if (item.archived !== members.get(item.id)?.archived) refuse(item.id + ": archive marker mismatch");
        const decisions = version >= 7 ? loadWorkItemDecisions(db, item.id) : [];
        if (version >= 5) loadArtifactsForWorkItem(db, item.id);
        for (const approval of loadApprovalsForWorkItem(db, item.id)) loadTaskStatesForApproval(db, approval.id);
        const runs = loadRunsForWorkItem(db, item.id);
        const events = runs.flatMap((run) => loadRunEvents(db, run.id));
        const changed = converted.get(item.id);
        if (changed?.size) {
          for (const row of events) {
            if (row.event.tag !== "HUMAN_INPUT_RECEIVED" || !row.event.requestEventId) continue;
            const run = runs.find((r) => r.id === row.runId);
            if (run?.role === "STAGE" && run.stage === "R3" && !classifyStageInput(run, row, events))
              refuse(item.id + ": unproved input link");
          }
          for (const { id, event } of decisions) {
            if (event.tag !== "READINESS_REPAIR_RECORDED" || !changed.has(event.proposalEventId)) continue;
            const proved = new Set(
              events.flatMap(({ event: proof }) =>
                proof.tag === "CONFORMANCE_PASSED" && proof.repairReceiptEventId === id ? [proof.stage] : [],
              ),
            );
            if (event.members.some((member) => !proved.has(member.owner)))
              refuse(item.id + ": missing converted repair proof");
          }
        }
        for (const { runId, event } of events) {
          if (event.tag !== "CONFORMANCE_PASSED" || event.repairReceiptEventId == null) continue;
          const receipt = decisions.find((d) => d.id === event.repairReceiptEventId);
          if (receipt?.event.tag !== "READINESS_REPAIR_RECORDED") return refuse(item.id + ": missing repair receipt");
          const { proposalEventId } = receipt.event;
          const proposal = events.find((e) => e.id === proposalEventId);
          const run = runs.find((r) => r.id === runId);
          const artifact = loadArtifact(db, event.outputArtifactRefIds[0]!);
          const proof = run && repairReceiptHistory(receipt, artifact, run, events);
          if (!proposal || !proof || sha256(encode(proof.target.content)) !== artifact.sha256)
            return refuse(item.id + ": unproved repair history");
          for (const ref of event.evidence)
            if (sha256(original(join(evidenceRoot, proposal.runId, ref.relativePath))) !== ref.sha256)
              refuse(item.id + ": damaged repair evidence " + ref.relativePath);
        }
        if (unresolvedStageSaveRequest(events) || unsettledHumanStagePublications(decisions, events).length)
          refuse(item.id + ": settle pending Save or acceptance with the predecessor before converting");
      }
    }
    requireOrderDatabaseIntegrity(db);
    if (!db.query("SELECT 1 WHERE total_changes()>0").get()) return bytes;
    const image = Uint8Array.from(db.serialize());
    image[18] = bytes[18]!;
    image[19] = bytes[19]!;
    const verify = databaseImage(image);
    try {
      requireOrderDatabaseIntegrity(verify);
    } finally {
      verify.close();
    }
    return image;
  } finally {
    db.close();
  }
};

const entrySchema = z.strictObject({
  path: z.string(),
  archiveTo: z.string().optional(),
  key: z.string(),
  mode: z.number().int(),
  before: Sha256Schema,
  after: Sha256Schema,
});
type Entry = z.infer<typeof entrySchema>;
const draftSchema = z.strictObject({
  root: z.string(),
  path: RepositoryPathSchema,
  before: z.null(),
  after: Sha256Schema,
  mode: z.literal(0o600),
});
type Draft = z.infer<typeof draftSchema>;
const draftPresent = (draft: Draft, resume: boolean) => {
  const target = join(draft.root, draft.path);
  if (!exists(target)) return false;
  const file = snapshot(target);
  if (!resume || file.hash !== draft.after || file.mode !== draft.mode)
    refuse("Foreign draft during conversion: " + target);
  return true;
};
type Options = {
  stateRoot: string;
  repositories?: readonly string[];
  activeOnly?: boolean;
  mode?: "preview" | "prepare" | "apply";
};

const checkStoppedDatabase = (path: string) => {
  for (const name of ["-wal", "-journal", "-shm"]) {
    const stat = lstatSync(path + name, { throwIfNoEntry: false });
    if (stat && (!stat.isFile() || stat.size > 0))
      refuse("Stop Order and cleanly close SQLite before conversion: " + path + name);
  }
};
const stoppedDatabase = (root: string) => {
  const database = statePaths(root).database;
  const previous = join(root, "gateweft.sqlite3");
  checkStoppedDatabase(database);
  checkStoppedDatabase(previous);
  if (exists(database) && exists(previous)) refuse("Multiple database namespaces under " + root);
  return exists(previous) ? previous : database;
};
const verifyEntry = (file: Entry, complete = false) => {
  if (file.archiveTo) {
    if (file.archiveTo !== join(dirname(file.path), "archived-work-request.md")) refuse("Invalid archive destination");
    if (exists(file.archiveTo)) {
      const copy = snapshot(file.archiveTo);
      if (copy.mode !== file.mode || copy.hash !== file.before) refuse("Foreign archive: " + file.archiveTo);
      if (!exists(file.path)) return copy;
    }
    if (complete) refuse("Archive relocation incomplete: " + file.path);
  }
  const current = snapshot(file.path);
  if (
    current.mode !== file.mode ||
    (file.archiveTo && current.key !== file.key) ||
    (current.hash !== file.after && (complete || current.hash !== file.before || current.key !== file.key))
  )
    refuse("Foreign change during conversion: " + file.path);
  return current;
};
const blob = (root: string, digest: Sha256) => join(root, digest.slice(7));
const verifiedBlob = (root: string, digest: Sha256) => {
  const file = snapshot(blob(root, digest));
  if (file.hash !== digest) refuse("Damaged conversion snapshot: " + digest);
  return file.bytes;
};
const externalSources = (root: string): string[] => {
  assertDirectory(root);
  return readdirSync(root, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(root, entry.name);
      if (entry.isSymbolicLink()) refuse("Ambiguous source symlink: " + path);
      if (entry.isDirectory()) return externalSources(path);
      return entry.name.endsWith(".md") ? [path] : [];
    })
    .sort();
};

const planConversion = async ({ stateRoot, repositories = [], activeOnly = false }: Options, pending: string) => {
  const paths = statePaths(stateRoot);
  const resume = exists(pending);
  const journal = join(pending, "inventory.json");
  if (resume) assertDirectory(pending);
  const saved = resume ? snapshot(journal) : null;
  const priorInventory = saved
    ? z.object({ files: z.array(entrySchema), drafts: z.array(draftSchema) }).parse(JSON.parse(decode(saved.bytes)))
    : null;
  const drafts: Draft[] = [];
  const previous = new Map((priorInventory?.files ?? []).map((f) => [f.path, f]));
  const files = new Map<string, Entry>();
  const blobs = new Map<Sha256, Uint8Array>();
  const inventory = new Map<string, Member>();
  const archived = new Map<WorkItemId, ArchivedSource>();
  const stored: StoredEvidence[] = [];
  const original = (path: string) => {
    const prior = previous.get(path);
    const actual = prior ? verifyEntry(prior) : snapshot(path);
    if (!files.has(path))
      files.set(
        path,
        prior
          ? { ...prior, after: prior.before }
          : { path, key: actual.key, mode: actual.mode, before: actual.hash, after: actual.hash },
      );
    const hash = prior?.before ?? actual.hash;
    const bytes = prior ? verifiedBlob(pending, hash) : actual.bytes;
    if (!prior && !blobs.has(hash)) blobs.set(hash, bytes);
    return bytes;
  };
  const replace = (path: string, bytes: Uint8Array) => {
    const file = files.get(path) ?? refuse("Unobserved conversion target: " + path);
    file.after = sha256(bytes);
    blobs.set(file.after, bytes);
  };
  const configBytes = exists(paths.config) ? original(paths.config) : null;
  const config =
    configBytes === null
      ? null
      : JSON.parse(decode(configBytes)).version === 5
        ? readOrderConfig(stateRoot)
        : readOrderConfigForUpgrade(stateRoot, configBytes);
  const roots = [...new Set([...(config?.repositoryRoots ?? []), ...repositories])].sort();
  if (!roots.length) refuse("Supply at least one repository or a configured state root");
  for (const root of roots) {
    if (root === stateRoot || root.startsWith(stateRoot + sep) || stateRoot.startsWith(root + sep))
      refuse("Repository and state roots overlap");
    original(join(root, "pontivus-order.toml"));
  }
  const configured = await loadConfiguredProjects(roots);
  const catalog = (await readCurrentOrderAuthorityCatalog()).entries.map((e) => e.orderSource.ref);
  const projects = new Map<string, Project>();
  for (const p of configured) {
    await validateProjectManifestResolution(p.repositoryRoot, p.manifest);
    const authority = resolveProjectAuthority(
      p.manifest,
      await resolveAuthoritySources(p.repositoryRoot, p.manifest),
      catalog,
    );
    projects.set(p.manifest.projectId, { ...p, authority, catalog });
  }
  const blockers: string[] = [];
  const external = config?.version === 2 ? config.workItemRoot : null;
  if (activeOnly && external) refuse("Active-only conversion requires repository-backed WorkItems");
  const inspect = (path: string, check: () => void) => {
    try {
      check();
    } catch (error) {
      blockers.push(path + ": " + String(error));
    }
  };
  const add = (sourceRoot: string, path: string, project?: Project, expectedId?: string) => {
    const absolute = join(sourceRoot, path);
    const converted = convertIntake(path, decode(original(absolute)));
    const { id, projectId, schemaId } = converted.source.metadata;
    const owner = project ?? projects.get(projectId) ?? refuse(id + ": unknown project " + projectId);
    const { repositoryRoot: root, manifest } = owner;
    if (projectId !== manifest.projectId || (expectedId && id !== expectedId) || inventory.has(id))
      refuse("Duplicate or misplaced WorkItem: " + id);
    for (const concern of converted.source.metadata.concernIds)
      if (!Object.hasOwn(manifest.concerns, concern)) refuse(id + ": unknown concern " + concern);
    const archived = readWorkItemArchived(root, manifest.workItems.root, id);
    if (archived) original(join(root, workItemArchiveMarkerPath(manifest.workItems.root, id)));
    inventory.set(id, {
      id,
      projectId,
      root,
      path,
      archived,
      concernIds: converted.source.metadata.concernIds,
      previous: converted.previous,
      schemaId,
      before: files.get(absolute)!.before,
      after: converted.source.sha256,
    });
    for (const role of roles) {
      const target = join(root, workItemDocumentPath(manifest.workItems.root, id, role));
      if (!exists(target) || priorInventory?.drafts.some((d) => join(d.root, d.path) === target)) continue;
      inspect(target, () => {
        const text = stageText(schemaId, role, converted.previous, decode(original(target)));
        if (role === "PLAN") verifyPlanModules(target, text, original);
        validateDocument(owner, schemaId, role, text);
        replace(target, encode(text));
      });
    }
    replace(absolute, converted.bytes);
  };
  if (external)
    for (const path of externalSources(external)) inspect(path, () => add(external, relative(external, path)));
  for (const project of projects.values()) {
    const { repositoryRoot, manifest } = project;
    const dir = join(repositoryRoot, manifest.workItems.root);
    if (!exists(dir)) continue;
    assertDirectory(dir);
    for (const name of readdirSync(dir).sort()) {
      const id = WorkItemIdSchema.safeParse(name);
      if (!id.success) continue;
      const path = workItemSourcePathForId(manifest.workItems.root, id.data);
      inspect(join(repositoryRoot, path), () => {
        assertDirectory(join(dir, name));
        const source = join(repositoryRoot, path);
        const destination = join(dir, name, "archived-work-request.md");
        if (
          readWorkItemArchived(repositoryRoot, manifest.workItems.root, id.data) &&
          (activeOnly || exists(destination))
        ) {
          if (!exists(source) && exists(destination) && !previous.has(source)) {
            snapshot(destination);
            return;
          }
          if (!activeOnly || (exists(destination) && previous.get(source)?.archiveTo !== destination))
            refuse("Archive destination already occupied: " + destination);
          if (
            project.authority.authorityRefs.some(([, ref]) => ref === path) ||
            Object.values(manifest.concerns).some((concern) => concern.authority.includes(path))
          )
            refuse("Archived intake is a project authority: " + path);
          if (archived.has(id.data) || inventory.has(id.data)) refuse("Duplicate archived identity: " + id.data);
          original(join(repositoryRoot, workItemArchiveMarkerPath(manifest.workItems.root, id.data)));
          const hash = sha256(original(source));
          files.get(source)!.archiveTo = destination;
          archived.set(id.data, { id: id.data, projectId: manifest.projectId, root: repositoryRoot, path, hash });
          return;
        }
        if (archived.has(id.data)) refuse("Duplicate WorkItem: " + id.data);
        if (!exists(join(repositoryRoot, path))) {
          if (external && inventory.get(id.data)?.root === repositoryRoot) return;
          // A scoped copy may retain another item's authority documents.
          // Guard those inputs without treating them as conversion targets.
          const files = readdirSync(join(dir, name)).map(
            (file) => manifest.workItems.root + "/" + id.data + "/" + file,
          );
          if (!files.length) return;
          const authority = new Set([
            ...project.authority.authorityRefs.map(([, ref]) => ref),
            ...Object.values(manifest.concerns).flatMap((concern) => concern.authority),
          ]);
          if (
            files.length &&
            files.every((file) => authority.has(file)) &&
            !readWorkItemArchived(repositoryRoot, manifest.workItems.root, id.data)
          ) {
            for (const file of files) original(join(repositoryRoot, file));
            return;
          }
        }
        add(repositoryRoot, path, project, id.data);
      });
    }
  }
  if (blockers.length) refuse("Resolve these WorkItem inputs before conversion:\n" + blockers.join("\n"));
  const convertExternal = (artifact: ArtifactRef) => {
    const member = inventory.get(artifact.workItemId) ?? refuse("Unmatched v2 artifact: " + artifact.id);
    const project = projects.get(member.projectId)!;
    const role = roles.find((r) => r === artifact.role) ?? refuse("Unexpected v2 stage: " + artifact.role);
    const source = join(member.root, artifact.repositoryPath);
    const bytes = original(source);
    if (sha256(bytes) !== artifact.sha256 || artifact.authorityLayer !== null)
      refuse("Unproved v2 lifecycle artifact: " + source);
    const path = workItemDocumentPath(project.manifest.workItems.root, member.id, role);
    const target = join(member.root, path);
    const text = stageText(member.schemaId, role, member.previous, decode(bytes));
    if (role === "PLAN") verifyPlanModules(target, text, original);
    validateDocument(project, member.schemaId, role, text);
    const output = encode(text),
      after = sha256(output);
    const selected = files.get(target);
    if (selected && selected.after !== after) refuse("Conflicting v2 relocation destination: " + target);
    if (after === artifact.sha256) return null;
    if (!selected) {
      const draft: Draft = { root: member.root, path, before: null, after, mode: 0o600 };
      draftPresent(draft, resume);
      drafts.push(draft);
      blobs.set(after, output);
    }
    return bytes;
  };
  const database = stoppedDatabase(stateRoot);
  if (exists(database))
    replace(
      database,
      await stagedDatabase(
        original(database),
        inventory,
        paths.evidence,
        original,
        stored,
        external ? convertExternal : null,
        activeOnly ? archived : undefined,
      ),
    );
  const members = [...inventory.values()];
  const record = {
    stateRoot,
    ...(activeOnly ? { activeOnly: true } : {}),
    members,
    drafts,
    files: [...files.values()].sort((a, b) => a.path.localeCompare(b.path)),
    evidence: stored.map(({ runId, ref }) => ({ runId, ref })),
  };
  for (const { runId, ref } of stored) {
    const previous = observeRunEvidenceBytes(stateRoot, runId, ref.relativePath);
    if (previous && sha256(previous) !== ref.sha256) refuse("Evidence conflict: " + runId + "/" + ref.relativePath);
  }
  const bytes = encode(canonicalJson(record));
  if (saved && !byteEqual(saved.bytes, bytes))
    refuse("Inventory changed. Preserve the recovery set and reconcile the stopped installation.");
  const changed = record.files.filter((file) => file.before !== file.after);
  return { record, changed, bytes, blobs, stored, configured, external, resume, database };
};

const publish = async (options: Options) => {
  const { stateRoot, mode = "preview" } = options;
  const pending = join(stateRoot, "work-item-conversion.pending");
  const { record, changed, bytes, blobs, stored, configured, external, resume, database } = await planConversion(
    options,
    pending,
  );
  const report = {
    mode,
    items: record.members,
    archivedRequests: record.files.flatMap((file) => (file.archiveTo ? [file.archiveTo] : [])),
    changes: [...changed.map((f) => f.path), ...record.drafts.map((d) => join(d.root, d.path))],
  };
  if (mode === "preview" || (!changed.length && !report.archivedRequests.length)) return report;
  if (!resume) {
    const stage = mkdtempSync(join(stateRoot, ".work-item-conversion-"));
    for (const [digest, content] of blobs) {
      if (createRegularFileExclusive(blob(stage, digest), content, 0o400) !== digest)
        refuse("Unable to stage " + digest);
    }
    createRegularFileExclusive(join(stage, "inventory.json"), bytes, 0o400);
    renameSync(stage, pending);
    fsyncParent(pending);
  }
  for (const file of record.files) {
    verifyEntry(file);
    verifiedBlob(pending, file.before);
    verifiedBlob(pending, file.after);
  }
  for (const draft of record.drafts) {
    verifiedBlob(pending, draft.after);
    draftPresent(draft, resume);
  }
  if (mode === "prepare") return report;
  const write = (file: Entry) => {
    if (verifyEntry(file).hash !== file.after) {
      const result = replaceRegularFileExpectedHash(file.path, file.before, verifiedBlob(pending, file.after));
      if (result.tag !== "UPDATED") refuse("Source changed: " + file.path);
    }
    verifyEntry(file, true);
  };
  for (const e of stored)
    if (writeRunEvidenceBytes(stateRoot, e.runId, e.ref.relativePath, e.bytes) !== e.ref.sha256)
      refuse("Evidence publication failed");
  for (const file of changed) if (file.path !== database) write(file);
  for (const file of record.files) {
    if (!file.archiveTo) continue;
    verifyEntry(file);
    if (!exists(file.archiveTo))
      createRegularFileExclusive(file.archiveTo, verifiedBlob(pending, file.before), file.mode);
    verifyEntry(file);
    if (exists(file.path) && removeRegularFileExpectedHash(file.path, file.before).tag !== "REMOVED")
      refuse("Archive source changed: " + file.path);
    verifyEntry(file, true);
  }
  for (const draft of record.drafts)
    if (!draftPresent(draft, resume))
      createWorkingTreeFileExclusive(draft.root, draft.path, verifiedBlob(pending, draft.after));
  const observed = new Set<string>();
  for (const project of configured) {
    const { repositoryRoot, manifest } = project;
    const scan = scanWorkItemSources(repositoryRoot, manifest.projectId, manifest.workItems.root);
    if (scan.diagnostics.length) refuse("Current discovery failed: " + JSON.stringify(scan.diagnostics));
    for (const source of scan.sources) {
      const member = record.members.find((m) => m.id === source.metadata.id);
      if (!member || source.sha256 !== member.after || member.root !== repositoryRoot || member.path !== source.path)
        refuse("Discovery changed: " + source.path);
      observed.add(source.metadata.id);
    }
  }
  if (external)
    for (const path of externalSources(external)) {
      const actual = snapshot(path);
      const source = parseWorkItemSourceMarkdown(
        WorkItemSourcePathSchema.parse(relative(external, path)),
        actual.hash,
        decode(actual.bytes),
      );
      if (
        !record.members.some((m) => m.id === source.metadata.id && m.after === source.sha256 && m.path === source.path)
      )
        refuse("Unexpected external source: " + path);
      observed.add(source.metadata.id);
    }
  if (observed.size !== record.members.length) refuse("Incomplete discovery before database switch");
  for (const file of record.files) if (file.path !== database) verifyEntry(file, true);
  for (const draft of record.drafts) if (!draftPresent(draft, true)) refuse("Missing converted draft: " + draft.path);
  if (stoppedDatabase(stateRoot) !== database) refuse("Database namespace changed during conversion");
  const db = record.files.find((file) => file.path === database);
  if (db) write(db);
  else if (exists(database)) refuse("Database appeared during conversion");
  const archive = join(stateRoot, "work-item-conversion." + crypto.randomUUID());
  renameSync(pending, archive);
  fsyncParent(archive);
  return { ...report, archive };
};

export const convertWorkItems = async (options: Options) => {
  assertDirectory(options.stateRoot);
  if (!options.mode || options.mode === "preview") return publish(options);
  const lock = statePaths(options.stateRoot).lock;
  const fd = openSync(lock, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW, 0o600);
  try {
    acquireDescriptorLock(fd);
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || lstatSync(lock).ino !== stat.ino) refuse("Unstable state lock");
    return await publish(options);
  } finally {
    closeSync(fd);
  }
};

if (import.meta.main) {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      "state-root": { type: "string" },
      repository: { type: "string", multiple: true },
      "active-only": { type: "boolean" },
      prepare: { type: "boolean" },
      apply: { type: "boolean" },
    },
  });
  if (!values["state-root"] || (values.prepare && values.apply))
    refuse("Expected --state-root DIR [--repository REPO] [--active-only] [--prepare|--apply]");
  console.log(
    JSON.stringify(
      await convertWorkItems({
        stateRoot: resolve(values["state-root"]!),
        activeOnly: values["active-only"],
        repositories: values.repository?.map((root) => resolve(root)),
        mode: values.prepare ? "prepare" : values.apply ? "apply" : "preview",
      }),
      null,
      2,
    ),
  );
}
