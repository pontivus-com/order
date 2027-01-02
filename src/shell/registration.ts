import { canonicalJson } from "../core/canonical.ts";
import type { Registration } from "../core/contracts.ts";
import { parseProjectManifestText } from "./project.ts";
import { sha256, sha256Text } from "./runtime.ts";

/** Generate the only admissible postimage from the observed TOML. Parsing
 * both sides also rules out a header-shaped line inside a multiline value. */
export const prepareRegistration = (base: Uint8Array, additions: Registration["additions"]): Registration => {
  const baseContent = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(base);
  const manifest = parseProjectManifestText(baseContent);
  const seen = new Set<string>();
  const missing = additions.filter(({ key, source }) => {
    if (seen.has(key)) throw new TypeError("Duplicate registration for " + key);
    seen.add(key);
    if (!Object.hasOwn(manifest.refs, key)) return true;
    if (manifest.refs[key] !== source) throw new TypeError("Registration would remap " + key);
    return false;
  });
  const baseSha256 = sha256(base);
  if (!missing.length) return { baseContent, baseSha256, content: baseContent, postimageSha256: baseSha256, additions };
  const newline = baseContent.includes("\r\n") ? "\r\n" : "\n";
  const lines = missing.map(({ key, source }) => JSON.stringify(key) + " = " + JSON.stringify(source)).join(newline);
  const headers = [...baseContent.matchAll(/^[ \t]*\[[ \t]*(?:refs|"refs"|'refs')[ \t]*\][ \t]*(?:#[^\r\n]*)?$/gm)];
  if (headers.length > 1) throw new TypeError("Ambiguous [refs] table in project manifest");
  const header = headers[0];
  const offset = header ? header.index + header[0].length : baseContent.length;
  const content = header
    ? baseContent.slice(0, offset) + newline + lines + baseContent.slice(offset)
    : baseContent + (baseContent.endsWith("\n") ? "" : newline) + "[refs]" + newline + lines + newline;
  const refs = { ...manifest.refs, ...Object.fromEntries(missing.map(({ key, source }) => [key, source])) };
  if (canonicalJson(parseProjectManifestText(content)) !== canonicalJson({ ...manifest, refs }))
    throw new TypeError("Cannot isolate the reviewed [refs] additions in the project manifest");
  return { baseContent, baseSha256, content, postimageSha256: sha256Text(content), additions: missing };
};
