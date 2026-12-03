import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { blobLines, type Git, gitText, readBlobs, resolveRange, toplevel } from "../format/git.ts";
import { buildManifest, manifestJson } from "../format/manifest.ts";
import { renderDiffText } from "../format/difftext.ts";
import { reportJsonSchema } from "../format/report.ts";
import { reviewDirFor } from "../format/review.ts";
import { storyJsonSchema } from "../format/story.ts";

const TEMPLATE = readFileSync(new URL("./prompt.md", import.meta.url), "utf8");
const REVIEW_TEMPLATE = readFileSync(new URL("./review.md", import.meta.url), "utf8");

const fill = (text: string, vars: Record<string, string>) => text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? "");

/** Keeps or drops the template text between the `<!-- name -->` and `<!-- /name -->` lines; the marker lines always go. */
const section = (text: string, name: string, keep: boolean) =>
  text.replace(new RegExp(`<!-- ${name} -->\\n([\\s\\S]*?)<!-- /${name} -->\\n`, "g"), keep ? "$1" : "");

/**
 * True when the checkout is a linked git worktree at exactly `head` with nothing modified or untracked:
 * the code under review is already on disk, so checks can run there.
 */
function checkedOutAt(g: Git, head: string): boolean {
  const [gitDir, commonDir] = gitText(g, ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"]).trim().split("\n");
  if (gitDir === commonDir) return false;
  const status = gitText(g, ["status", "--porcelain=v2", "--branch"]).split("\n").filter(Boolean);
  return status.includes(`# branch.oid ${head}`) && status.every((l) => l.startsWith("#"));
}

/**
 * `run: false` writes a REVIEW.md that tells the agent to review by reading only. Otherwise the agent runs checks
 * in the checkout itself when `checkedOutAt` holds, and in a throwaway worktree it creates when not.
 */
export function prepare(cwd: string, baseRef: string, headRef: string, opts: { run: boolean } = { run: true }): string {
  const top = toplevel(cwd);
  const g = { cwd: top };
  const { base, head } = resolveRange(g, baseRef, headRef);
  const m = buildManifest(top, base, head);
  const shas = m.files.filter((f) => f.hunks[0]?.kind !== "file").flatMap((f) => [f.oldBlob, f.newBlob]).filter((s): s is string => !!s);
  const blobs = readBlobs(g, shas);
  // Asked before the review directory exists: on a first run `.codestory/` is not excluded yet and would count as untracked.
  const here = opts.run && checkedOutAt(g, head);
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
  writeFileSync(`${dir}/PROMPT.md`, fill(TEMPLATE, vars));
  writeFileSync(`${dir}/review.schema.json`, reportJsonSchema());
  // Outside the repository, so the main checkout's tooling never crawls a second copy of the code.
  const worktree = join(tmpdir(), "codestory", `${basename(top)}-${base.slice(0, 10)}-${head.slice(0, 10)}`);
  const keep = { run: opts.run, "no-run": !opts.run, here, elsewhere: !here };
  const review = Object.entries(keep).reduce((text, [name, on]) => section(text, name, on), REVIEW_TEMPLATE);
  writeFileSync(`${dir}/REVIEW.md`, fill(review, { ...vars, top, worktree }));

  const exclude = resolve(top, gitText(g, ["rev-parse", "--git-path", "info/exclude"]).trim());
  const cur = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
  if (!cur.split("\n").some((l) => l.trim() === ".codestory/")) {
    mkdirSync(dirname(exclude), { recursive: true });
    appendFileSync(exclude, (cur && !cur.endsWith("\n") ? "\n" : "") + ".codestory/\n");
  }
  return dir;
}
