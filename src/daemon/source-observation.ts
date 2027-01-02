import { canonicalJson } from "../core/canonical.ts";
import type { WorkItem, WorkItemId } from "../core/contracts.ts";
import { type SourceContent, SourceContentSchema } from "../core/lifecycle-content.ts";
import { linkedRemediationIsAllowed, unresolvedConcernIdsForProject } from "../core/work-item-source.ts";
import { selectedLifecycleRevision } from "../shell/lifecycle-revisions.ts";
import { type ConfiguredProject, readProjectManifestSnapshot, resolveConfiguredProject } from "../shell/project.ts";
import { loadWorkItem, loadWorkItems } from "../shell/sqlite.ts";
import type { CoordinatorRuntime } from "./runtime.ts";

const SOURCE_BOUNDARY_FAILURE = "WORK_ITEM_SOURCE_BOUNDARY";
const sourceFailure = (item: WorkItem, detail: string) =>
  Object.assign(new TypeError(detail), { orderCode: SOURCE_BOUNDARY_FAILURE, workItemId: item.id });
export const isSourceBoundaryFailure = (error: unknown): error is TypeError =>
  error instanceof TypeError && "orderCode" in error && error.orderCode === SOURCE_BOUNDARY_FAILURE;
export const requireSelectedProjectManifest = (
  runtime: CoordinatorRuntime,
  repositoryRoot: string,
  expectedManifestSha256?: string,
) => {
  if (!runtime.config.repositoryRoots.includes(repositoryRoot))
    throw new TypeError("configured repository does not exist");
  const snapshot = readProjectManifestSnapshot(repositoryRoot);
  if (expectedManifestSha256 !== undefined && snapshot.sha256 !== expectedManifestSha256)
    throw new TypeError("selected repository manifest changed");
  for (const item of loadWorkItems(runtime.database)) {
    if (item.repositoryRoot === repositoryRoot && item.projectId !== snapshot.manifest.projectId)
      throw sourceFailure(item, "selected manifest and WorkItem Project disagree");
  }
  return snapshot;
};

export const resolveSourceProject = async (
  runtime: CoordinatorRuntime,
  source: SourceContent,
): Promise<ConfiguredProject> => {
  const matches: ConfiguredProject[] = [];
  for (const root of runtime.config.repositoryRoots) {
    try {
      matches.push(await resolveConfiguredProject([root], source.projectId));
    } catch {
      // An unavailable unrelated Project is reported by Settings.
    }
  }
  if (matches.length !== 1) throw new TypeError("SOURCE must identify one configured Project");
  return matches[0]!;
};

export const requireSourceContext = (
  runtime: CoordinatorRuntime,
  project: ConfiguredProject,
  source: SourceContent,
) => {
  const { manifest } = requireSelectedProjectManifest(runtime, project.repositoryRoot);
  if (source.projectId !== manifest.projectId || canonicalJson(manifest) !== canonicalJson(project.manifest))
    throw new TypeError("SOURCE Project changed during admission");
  const unresolved = unresolvedConcernIdsForProject(source.concernIds, manifest);
  if (unresolved.length > 0) throw new TypeError(`unresolved concern id: ${unresolved[0]}`);
  if (source.derivedFromWorkItemId !== undefined) {
    const parent = loadWorkItem(runtime.database, source.derivedFromWorkItemId);
    if (
      parent.repositoryRoot !== project.repositoryRoot ||
      !linkedRemediationIsAllowed(parent, source.projectId, source.schemaId)
    )
      throw new TypeError("Invalid linked remediation SOURCE");
  }
};

export const selectedSource = (runtime: CoordinatorRuntime, item: WorkItem) => {
  const revision = selectedLifecycleRevision(runtime.database, item.id, "SOURCE");
  if (!revision || revision.ref.id !== item.sourceRevisionId)
    throw sourceFailure(item, "WorkItem SOURCE selection changed");
  return { artifactRef: revision.ref, content: SourceContentSchema.parse(revision.content) };
};

export const inspectWorkItemSource = async (runtime: CoordinatorRuntime, workItemId: WorkItemId) => {
  const workItem = loadWorkItem(runtime.database, workItemId);
  const source = selectedSource(runtime, workItem);
  const project = await resolveSourceProject(runtime, source.content);
  if (
    project.repositoryRoot !== workItem.repositoryRoot ||
    canonicalJson(loadWorkItem(runtime.database, workItemId)) !== canonicalJson(workItem)
  )
    throw sourceFailure(workItem, "WorkItem or Project changed during SOURCE observation");
  requireSourceContext(runtime, project, source.content);
  return { workItem, source };
};
