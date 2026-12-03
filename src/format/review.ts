// The review directory on disk: <toplevel>/.codestory/<base10>-<head10>/

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { blobLines, readPathAt } from "./git.ts";
import type { Manifest } from "./manifest.ts";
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

export function headLineCount(r: Review): (path: string) => number | null {
  const cache = new Map<string, number | null>();
  return (path) => {
    if (!cache.has(path)) {
      const blob = readPathAt({ cwd: r.repo }, r.manifest.head, path);
      cache.set(path, blob ? blobLines(blob).length : null);
    }
    return cache.get(path)!;
  };
}

export type StoryLoad = { present: false } | ({ present: true; parseError?: string } & Validation);

/** Reads and validates story.json of a review. */
export function loadStory(r: Review): StoryLoad {
  const sf = join(r.dir, "story.json");
  if (!existsSync(sf)) return { present: false };
  let input: unknown;
  try {
    input = JSON.parse(readFileSync(sf, "utf8"));
  } catch (e) {
    const message = `story.json is not valid JSON: ${(e as Error).message}`;
    return { present: true, parseError: message, story: null, findings: [{ code: "E_SCHEMA", pointer: "", message }] };
  }
  return { present: true, ...validateStory(input, r.manifest, headLineCount(r)) };
}
