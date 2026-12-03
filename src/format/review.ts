// The review directory on disk: <toplevel>/.codestory/<base10>-<head10>/

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { blobLines, readPathAt } from "./git.ts";
import type { Manifest } from "./manifest.ts";
import type { Finding } from "./refs.ts";
import { type ReportValidation, validateReport } from "./report.ts";
import { type Validation, validateStory } from "./validate.ts";

export const reviewDirFor = (top: string, base: string, head: string) =>
  join(top, ".codestory", `${base.slice(0, 10)}-${head.slice(0, 10)}`);

export type Review = { dir: string; repo: string; manifest: Manifest };

export function loadReview(dirArg: string): Review {
  const dir = resolve(dirArg);
  const mf = join(dir, "manifest.json");
  if (!existsSync(mf)) throw new Error(`${dir} is not a review directory (no manifest.json); run codestory prepare first`);
  const manifest = JSON.parse(readFileSync(mf, "utf8")) as Manifest;
  return { dir, repo: dirname(dirname(dir)), manifest };
}

function lineCountAt(r: Review, rev: string): (path: string) => number | null {
  const cache = new Map<string, number | null>();
  return (path) => {
    if (!cache.has(path)) {
      const blob = readPathAt({ cwd: r.repo }, rev, path);
      cache.set(path, blob ? blobLines(blob).length : null);
    }
    return cache.get(path)!;
  };
}

export const headLineCount = (r: Review) => lineCountAt(r, r.manifest.head);

/** A JSON file of the review directory: absent, unparsable (as an E_SCHEMA finding), or its value. */
function readJson(r: Review, name: string): null | { input: unknown } | { error: Finding } {
  const file = join(r.dir, name);
  if (!existsSync(file)) return null;
  try {
    return { input: JSON.parse(readFileSync(file, "utf8")) };
  } catch (e) {
    return { error: { code: "E_SCHEMA", pointer: "", message: `${name} is not valid JSON: ${(e as Error).message}` } };
  }
}

export type StoryLoad = { present: false } | ({ present: true } & Validation);

/** Reads and validates story.json of a review. */
export function loadStory(r: Review): StoryLoad {
  const j = readJson(r, "story.json");
  if (!j) return { present: false };
  if ("error" in j) return { present: true, story: null, findings: [j.error] };
  return { present: true, ...validateStory(j.input, r.manifest, headLineCount(r)) };
}

export type ReportLoad = { present: false } | ({ present: true } & ReportValidation);

/** Reads and validates review.json of a review. */
export function loadReport(r: Review): ReportLoad {
  const j = readJson(r, "review.json");
  if (!j) return { present: false };
  if ("error" in j) return { present: true, report: null, findings: [j.error] };
  const head = headLineCount(r), base = lineCountAt(r, r.manifest.base);
  return { present: true, ...validateReport(j.input, r.manifest, (f, side) => (side === "new" ? head(f.path) : base(f.oldPath ?? f.path))) };
}
