import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { blobLines, gitText, readBlobs, resolveRange, toplevel } from "../format/git.ts";
import { buildManifest, manifestJson } from "../format/manifest.ts";
import { renderDiffText } from "../format/difftext.ts";
import { reviewDirFor } from "../format/review.ts";
import { storyJsonSchema } from "../format/story.ts";

const TEMPLATE = readFileSync(new URL("./prompt.md", import.meta.url), "utf8");

export function prepare(cwd: string, baseRef: string, headRef: string): string {
  const top = toplevel(cwd);
  const g = { cwd: top };
  const { base, head } = resolveRange(g, baseRef, headRef);
  const m = buildManifest(top, base, head);
  const shas = m.files.filter((f) => f.hunks[0]?.kind !== "file").flatMap((f) => [f.oldBlob, f.newBlob]).filter((s): s is string => !!s);
  const blobs = readBlobs(g, shas);
  const dir = reviewDirFor(top, base, head);
  mkdirSync(dir, { recursive: true });

  const adds = m.files.reduce((s, f) => s + f.hunks.reduce((t, h) => t + h.adds, 0), 0);
  const dels = m.files.reduce((s, f) => s + f.hunks.reduce((t, h) => t + h.dels, 0), 0);
  const vars: Record<string, string> = {
    dir, base, head, manifest: m.hash, files: String(m.files.length), adds: String(adds), dels: String(dels),
  };
  writeFileSync(`${dir}/manifest.json`, manifestJson(m));
  writeFileSync(`${dir}/diff.txt`, renderDiffText(m, (sha) => blobLines(sha ? blobs.get(sha) : null)));
  writeFileSync(`${dir}/story.schema.json`, storyJsonSchema());
  writeFileSync(`${dir}/PROMPT.md`, TEMPLATE.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? ""));

  const exclude = resolve(top, gitText(g, ["rev-parse", "--git-path", "info/exclude"]).trim());
  const cur = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
  if (!cur.split("\n").some((l) => l.trim() === ".codestory/")) {
    mkdirSync(dirname(exclude), { recursive: true });
    appendFileSync(exclude, (cur && !cur.endsWith("\n") ? "\n" : "") + ".codestory/\n");
  }
  return dir;
}
