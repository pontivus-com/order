import { lstatSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  mandatoryOrderInstallationRefs,
  orderAuthoritySelectors,
  selectOrderAuthorityRanges,
} from "../core/authority-selection.ts";
import { canonicalJson } from "../core/canonical.ts";
import {
  type GitCommit,
  GitCommitSchema,
  type OrderAuthorityCatalog,
  OrderAuthorityCatalogSchema,
  type RepositoryPath,
} from "../core/contracts.ts";
import { pinnedOrderAuthoringRefs } from "../core/work-item-source.ts";
import { createRegularFileExclusive } from "./file-write.ts";
import { parseProjectManifestText, repositoryPatternMatches } from "./project.ts";
import { proveRepositoryRoot, readCommittedFile, readWorkingTreeFile, resolveHeadCommit } from "./repository.ts";
import { byteEqual, sha256 } from "./runtime.ts";

export const orderCatalogFilename = "ORDER_AUTHORITY.json";
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const appRoot = resolve(import.meta.dir, "../..");

const deriveCatalog = async (
  commit: GitCommit,
  read: (path: RepositoryPath) => Promise<Uint8Array>,
): Promise<OrderAuthorityCatalog> => {
  const manifest = parseProjectManifestText(decoder.decode(await read("pontivus-order.toml")));
  for (const ref of [...mandatoryOrderInstallationRefs(), ...pinnedOrderAuthoringRefs()]) {
    if (!Object.hasOwn(orderAuthoritySelectors, ref))
      throw new TypeError(`Missing mandatory Order authority selector: ${ref}`);
  }
  const bytesByPath = new Map<RepositoryPath, Uint8Array>();
  const entries: OrderAuthorityCatalog["entries"][number][] = [];
  for (const ref of Object.keys(orderAuthoritySelectors).sort()) {
    const selection = orderAuthoritySelectors[ref]!;
    const path = manifest.refs[ref];
    const ownerPath = manifest.refs[selection.ownerVersion];
    if (path === undefined || path !== ownerPath)
      throw new TypeError(`Order ref/version mapping missing or inconsistent: ${ref}`);
    const sources = manifest.authority[selection.authorityLayer.toLowerCase() as "p1" | "p3" | "p4" | "p6"];
    if (!sources.some((pattern) => repositoryPatternMatches(pattern, path)))
      throw new TypeError(`Order catalog source is outside declared authority layer: ${ref}`);
    let bytes = bytesByPath.get(path);
    if (bytes === undefined) {
      bytes = await read(path);
      bytesByPath.set(path, bytes);
    }
    const projection = selectOrderAuthorityRanges(ref, bytes);
    entries.push({
      repositoryPath: path,
      authorityLayer: selection.authorityLayer,
      sha256: sha256(bytes),
      orderSource: { ref, ownerVersion: selection.ownerVersion, ranges: projection.ranges },
      conditional: projection.conditional,
    });
  }
  return OrderAuthorityCatalogSchema.parse({ version: 1, gitCommit: commit, entries });
};

export const committedCatalog = async (root: string, commit: GitCommit): Promise<OrderAuthorityCatalog> => {
  if ((await proveRepositoryRoot(root)) !== root) throw new TypeError("Order checkout is not exact Git root");
  return deriveCatalog(commit, (path) => readCommittedFile(root, commit, path));
};
const extractedCatalog = async (root: string, commit: GitCommit): Promise<OrderAuthorityCatalog> =>
  deriveCatalog(commit, async (path) => readWorkingTreeFile(root, path));

export const generateOrderAuthorityCatalog = async (
  sourceRoot: string,
  outputRoot: string,
  commit: GitCommit,
): Promise<void> => {
  const exact = GitCommitSchema.parse(commit);
  const committed = await committedCatalog(sourceRoot, exact);
  // The packaged/archived copy must contain the exact same committed material.
  const extracted = await extractedCatalog(outputRoot, exact);
  if (
    canonicalJson(committed) !== canonicalJson(extracted) ||
    !byteEqual(
      await readCommittedFile(sourceRoot, exact, "pontivus-order.toml"),
      readWorkingTreeFile(outputRoot, "pontivus-order.toml"),
    )
  )
    throw new TypeError("Order distribution authority does not match committed source");
  createRegularFileExclusive(
    join(outputRoot, orderCatalogFilename),
    new TextEncoder().encode(canonicalJson(committed)),
  );
};

export const verifyOrderAuthorityCatalog = async (
  root: string,
  expectedCommit?: GitCommit,
): Promise<OrderAuthorityCatalog> => {
  const encoded = decoder.decode(readWorkingTreeFile(root, orderCatalogFilename));
  const catalog = OrderAuthorityCatalogSchema.parse(JSON.parse(encoded));
  if (canonicalJson(catalog) !== encoded || (expectedCommit !== undefined && catalog.gitCommit !== expectedCommit))
    throw new TypeError("noncanonical or mismatched Order distribution catalog");
  const derived = await extractedCatalog(root, catalog.gitCommit);
  if (canonicalJson(derived) !== encoded)
    throw new TypeError("Order distribution catalog does not match admitted source bytes");
  return catalog;
};

export const readCurrentOrderAuthorityCatalog = async (): Promise<OrderAuthorityCatalog> => {
  const root = realpathSync(appRoot);
  if (root !== appRoot) throw new TypeError("Order application root is not canonical");
  if (lstatSync(join(root, orderCatalogFilename), { throwIfNoEntry: false }) !== undefined)
    return verifyOrderAuthorityCatalog(root);
  // Only the actual running source checkout may derive a development catalog.
  if ((await proveRepositoryRoot(root)) !== root) throw new TypeError("Order distribution catalog is unavailable");
  return committedCatalog(root, await resolveHeadCommit(root));
};

export const readCurrentOrderAuthoritySource = async (
  catalog: OrderAuthorityCatalog,
  path: RepositoryPath,
): Promise<Uint8Array> => {
  const root = realpathSync(appRoot);
  if (lstatSync(join(root, orderCatalogFilename), { throwIfNoEntry: false }) !== undefined) {
    if (decoder.decode(readWorkingTreeFile(root, orderCatalogFilename)) !== canonicalJson(catalog))
      throw new TypeError("Order authority catalog changed");
    return readWorkingTreeFile(root, path);
  }
  if ((await resolveHeadCommit(root)) !== catalog.gitCommit)
    throw new TypeError("Order source commit changed during resolution");
  return readCommittedFile(root, catalog.gitCommit, path);
};
