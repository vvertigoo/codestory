// Git invocation contract: hostile user config is neutralised, attributes resolve from head,
// and every diff call pins its flags so the same SHAs always give the same output.

export class GitError extends Error {}

export type Git = {
  cwd: string;
  attrSource?: string;
};

const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" };

export function runGit(g: Git, args: string[], stdin?: Uint8Array | string): Uint8Array {
  const pre = g.attrSource ? [`--attr-source=${g.attrSource}`] : [];
  const p = Bun.spawnSync(["git", ...pre, ...args], {
    cwd: g.cwd,
    env: ENV,
    stdin: stdin === undefined ? "ignore" : typeof stdin === "string" ? new TextEncoder().encode(stdin) : stdin,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (p.exitCode !== 0) {
    throw new GitError(`git ${args.join(" ")} failed: ${new TextDecoder().decode(p.stderr).trim()}`);
  }
  return p.stdout;
}

export const gitText = (g: Git, args: string[], stdin?: string) => new TextDecoder().decode(runGit(g, args, stdin));

export function toplevel(cwd: string): string {
  return gitText({ cwd }, ["rev-parse", "--show-toplevel"]).trim();
}

export function resolveRange(g: Git, baseRef: string, headRef: string) {
  const head = gitText(g, ["rev-parse", "--verify", `${headRef}^{commit}`]).trim();
  const base = gitText(g, ["merge-base", baseRef, headRef]).trim();
  return { base, head };
}

const DIFF_COMMON = ["-M50%", "--no-ext-diff", "--no-textconv"];
/** How lines are matched; shared by --numstat and the patch so that their counts agree. */
const LINE_MATCH = ["--diff-algorithm=histogram", "--indent-heuristic"];
/** Lines that differ only in whitespace (indentation, trailing blanks, CR at line end) are not changes. */
const IGNORE_WS = "--ignore-all-space";

export const PATCH_FLAGS = [
  "-U0", ...DIFF_COMMON, ...LINE_MATCH, IGNORE_WS, "--no-color",
  "--inter-hunk-context=0", "--src-prefix=a/", "--dst-prefix=b/",
];

export type RawEntry = {
  oldMode: string; newMode: string; oldSha: string; newSha: string;
  status: string; score: number; path: string; oldPath?: string;
};

export function diffRaw(g: Git, base: string, head: string): RawEntry[] {
  const parts = gitText(g, ["diff", "--raw", "-z", ...DIFF_COMMON, "--no-abbrev", base, head]).split("\0");
  const out: RawEntry[] = [];
  let i = 0;
  while (i < parts.length) {
    const meta = parts[i++];
    if (!meta) continue;
    const [oldMode, newMode, oldSha, newSha, st] = meta.slice(1).split(" ") as [string, string, string, string, string];
    const status = st[0]!;
    const score = st.length > 1 ? Number(st.slice(1)) : 0;
    if (status === "R" || status === "C") {
      const oldPath = parts[i++]!, path = parts[i++]!;
      out.push({ oldMode, newMode, oldSha, newSha, status, score, path, oldPath });
    } else {
      out.push({ oldMode, newMode, oldSha, newSha, status, score, path: parts[i++]! });
    }
  }
  return out;
}

export type NumStat = { path: string; adds: number; dels: number; binary: boolean };

/**
 * Per-file line counts, in diff order. With "ignore" the counts match the patch, and a modified file
 * whose lines differ only in whitespace has no entry. With "count" every changed file has one.
 */
export function diffNumstat(g: Git, base: string, head: string, whitespace: "ignore" | "count"): NumStat[] {
  const ws = whitespace === "ignore" ? [IGNORE_WS] : [];
  const parts = gitText(g, ["diff", "--numstat", "-z", ...DIFF_COMMON, ...LINE_MATCH, ...ws, base, head]).split("\0");
  const out: NumStat[] = [];
  let i = 0;
  while (i < parts.length) {
    const rec = parts[i++];
    if (!rec) continue;
    const [a, d, ...rest] = rec.split("\t") as [string, string, ...string[]];
    let path = rest.join("\t");
    if (path === "") { i++; path = parts[i++]!; } // rename: old\0new\0 follow
    const binary = a === "-";
    out.push({ path, adds: binary ? 0 : Number(a), dels: binary ? 0 : Number(d), binary });
  }
  return out;
}

export type PatchHunk = { oldStart: number; oldCount: number; newStart: number; newCount: number; label: string };

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

/** One entry per `diff --git` section, in output order. Only section boundaries and hunk headers are read. */
export function parsePatchHunks(patch: string): PatchHunk[][] {
  const sections: PatchHunk[][] = [];
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) sections.push([]);
    else if (line.startsWith("@@ -")) {
      const m = HUNK_RE.exec(line);
      const cur = sections[sections.length - 1];
      if (!m || !cur) throw new GitError(`unparseable hunk header: ${line}`);
      cur.push({
        oldStart: Number(m[1]), oldCount: m[2] === undefined ? 1 : Number(m[2]),
        newStart: Number(m[3]), newCount: m[4] === undefined ? 1 : Number(m[4]),
        label: (m[5] ?? "").trim(),
      });
    }
  }
  return sections;
}

export function diffPatch(g: Git, base: string, head: string, paths?: string[]): PatchHunk[][] {
  const args = ["diff", ...PATCH_FLAGS, base, head];
  if (paths) args.push("--", ...paths.map((p) => `:(literal)${p}`));
  return parsePatchHunks(new TextDecoder("utf-8", { fatal: false }).decode(runGit(g, args)));
}

export function checkAttr(g: Git, attr: string, paths: string[]): Map<string, string> {
  const res = new Map<string, string>();
  if (!paths.length) return res;
  const parts = gitText(g, ["check-attr", "-z", "--stdin", attr], paths.join("\0") + "\0").split("\0");
  for (let i = 0; i + 2 < parts.length; i += 3) res.set(parts[i]!, parts[i + 2]!);
  return res;
}

/** Reads blobs through one `git cat-file --batch`. */
export function readBlobs(g: Git, shas: string[]): Map<string, Uint8Array> {
  const res = new Map<string, Uint8Array>();
  const uniq = [...new Set(shas)];
  if (!uniq.length) return res;
  const out = runGit(g, ["cat-file", "--batch"], uniq.join("\n") + "\n");
  let pos = 0;
  for (const sha of uniq) {
    const nl = out.indexOf(10, pos);
    const header = new TextDecoder().decode(out.subarray(pos, nl));
    const [, type, size] = header.split(" ");
    if (type === undefined || header.endsWith(" missing")) throw new GitError(`missing object ${sha}`);
    const n = Number(size);
    res.set(sha, out.subarray(nl + 1, nl + 1 + n));
    pos = nl + 1 + n + 1;
  }
  return res;
}

/** Blob at `<rev>:<path>`, or null when the path does not exist there. */
export function readPathAt(g: Git, rev: string, path: string): Uint8Array | null {
  const out = runGit(g, ["cat-file", "--batch"], `${rev}:${path}\n`);
  const nl = out.indexOf(10);
  const header = new TextDecoder().decode(out.subarray(0, nl));
  const [, type, size] = header.split(" ");
  if (type !== "blob") return null;
  return out.subarray(nl + 1, nl + 1 + Number(size));
}

export const NULL_SHA = "0000000000000000000000000000000000000000";

/** Lossy UTF-8 decode, split into lines; a trailing CR is dropped from each line. */
export function blobLines(blob: Uint8Array | null | undefined): string[] {
  if (!blob || blob.length === 0) return [];
  const text = new TextDecoder("utf-8", { fatal: false }).decode(blob);
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (l.endsWith("\r")) lines[i] = l.slice(0, -1);
  }
  return lines;
}
