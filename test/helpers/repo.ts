// Temporary git repositories with fixed identities and dates, so SHAs are stable across runs.

import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, chmodSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const ENV = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.com",
  GIT_COMMITTER_NAME: "Fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.com",
  LC_ALL: "C",
};

export function git(cwd: string, args: string[], date = "2026-01-01T00:00:00Z"): string {
  const r = Bun.spawnSync(["git", ...args], { cwd, env: { ...process.env, ...ENV, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
  if (r.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.toString()}`);
  return r.stdout.toString().trim();
}

export type TempRepo = { dir: string; commit: (msg: string) => string; cleanup: () => void };

export function tempRepo(prefix = "codestory-"): TempRepo {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  git(dir, ["init", "-q", "-b", "main"]);
  let n = 0;
  return {
    dir,
    commit(msg) {
      git(dir, ["add", "-A"]);
      git(dir, ["commit", "-q", "--allow-empty", "-m", msg], `2026-01-01T00:0${n++}:00Z`);
      return git(dir, ["rev-parse", "HEAD"]);
    },
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

export function writeFiles(dir: string, files: Record<string, string | Uint8Array>) {
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), c);
  }
}

/** Replaces everything but .git with the given tree. */
function replaceTree(dir: string, src: string) {
  for (const e of readdirSync(dir)) if (e !== ".git") rmSync(join(dir, e), { recursive: true, force: true });
  cpSync(src, dir, { recursive: true });
}

export const FIXTURES = join(import.meta.dir, "../fixtures");

/** The demo PR: base and head commits of test/fixtures/demo. */
export function demoRepo(): TempRepo & { base: string; head: string } {
  const r = tempRepo("codestory-demo-");
  replaceTree(r.dir, join(FIXTURES, "demo/base"));
  const base = r.commit("base");
  replaceTree(r.dir, join(FIXTURES, "demo/head"));
  const head = r.commit("Rate-limit login attempts");
  return { ...r, base, head };
}

/** Fills {{base}}, {{head}}, {{manifest}} in a story or review template. */
export function fillStory(template: string, vars: { base: string; head: string; manifest: string }): string {
  return template.replace(/\{\{(base|head|manifest)\}\}/g, (_, k: keyof typeof vars) => vars[k]);
}

export const demoStoryTemplate = () => readFileSync(join(FIXTURES, "demo/story.json"), "utf8");
export const demoReviewTemplate = () => readFileSync(join(FIXTURES, "demo/review.json"), "utf8");

const lines = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i + 1)).join("\n") + "\n";

/** Every edge case the manifest must handle, as one base..head pair. */
export function edgeRepo(): TempRepo & { base: string; head: string } {
  const r = tempRepo("codestory-edge-");
  writeFiles(r.dir, {
    "deleted.ts": lines(5, (i) => `export const d${i} = ${i};`),
    "multi.ts": lines(60, (i) => `line ${i}`),
    "old-name.ts": lines(30, (i) => `export const r${i} = ${i};`),
    "pure-old.ts": lines(10, (i) => `same ${i}`),
    "image.bin": new Uint8Array([0, 1, 2, 3, 0, 255]),
    "script.sh": "#!/bin/sh\necho hi\n",
    "bun.lock": lines(5, (i) => `lock ${i}`),
    "gen/out.ts": lines(5, (i) => `gen ${i}`),
    ".gitattributes": "gen/** linguist-generated\n",
    "crlf.txt": "a\r\nb\r\nc\r\n",
    "nonl.txt": "x\ny",
    "ws-only.c": "int a;\n\tint b;\n\tint c;\nint d;\n",
    "ws-mixed.c": "int a;\n\tint b;\n\tint c;\nint d;\n",
    "ws-old.c": lines(10, (i) => (i === 2 ? "\tindented" : `keep ${i}`)),
    "eol.txt": "a\r\nb\r\nc\r\n",
  });
  const base = r.commit("base");
  rmSync(join(r.dir, "deleted.ts"));
  rmSync(join(r.dir, "old-name.ts"));
  rmSync(join(r.dir, "pure-old.ts"));
  rmSync(join(r.dir, "ws-old.c"));
  writeFiles(r.dir, {
    "added.ts": lines(8, (i) => `export const a${i} = ${i};`),
    "multi.ts": lines(60, (i) => (i === 5 ? "line five" : i === 40 ? "line forty" : `line ${i}`)),
    "new-name.ts": lines(30, (i) => (i === 15 ? "export const r15 = 1500;" : `export const r${i} = ${i};`)),
    "pure-new.ts": lines(10, (i) => `same ${i}`),
    "image.bin": new Uint8Array([0, 9, 9, 9, 0, 255]),
    "bun.lock": lines(6, (i) => `lock ${i}`),
    "gen/out.ts": lines(6, (i) => `gen ${i}`),
    "crlf.txt": "a\r\nB\r\nc\r\n",
    "nonl.txt": "x\nz",
    "ws-only.c": "int a;\n    int b;\n    int c;  \nint d;\n",
    "ws-mixed.c": "int a;\n    int b;\n    int c2;\nint d;\nint e;\n",
    "ws-new.c": lines(10, (i) => (i === 2 ? "    indented" : `keep ${i}`)),
    "eol.txt": "a\nb\nc\n",
  });
  chmodSync(join(r.dir, "script.sh"), 0o755);
  const head = r.commit("head");
  return { ...r, base, head };
}
