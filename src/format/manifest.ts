import { createHash } from "node:crypto";
import {
  type Git, GitError, NULL_SHA, checkAttr, diffNumstat, diffPatch, diffRaw, type PatchHunk,
} from "./git.ts";

export type FileFlag = "binary" | "generated" | "large" | "mode" | "submodule";
export type HunkKind = "add" | "del" | "replace" | "file";

export type Hunk = {
  id: string;
  kind: HunkKind;
  old: { start: number; count: number };
  new: { start: number; count: number };
  adds: number;
  dels: number;
  label?: string;
};

export type ManifestFile = {
  path: string;
  oldPath?: string;
  status: "added" | "deleted" | "modified" | "renamed";
  oldBlob?: string;
  newBlob?: string;
  flags: FileFlag[];
  hunks: Hunk[];
  /** Lines that differ only in whitespace or line endings. They are in no hunk. */
  whitespace?: number;
};

export type Manifest = { schema: "codestory-manifest/1"; base: string; head: string; files: ManifestFile[]; hash: string };

/** A file with more changed lines than this gets one `file` hunk and starts folded. */
export const LARGE_LINES = 2000;

const GENERATED_NAMES: Record<string, true> = Object.fromEntries([
  "bun.lock", "bun.lockb", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml",
  "Cargo.lock", "Gemfile.lock", "poetry.lock", "composer.lock", "go.sum", "uv.lock", "Pipfile.lock",
  "flake.lock", "Podfile.lock", "mix.lock", "pubspec.lock", "packages.lock.json",
].map((n) => [n, true]));
const GENERATED_SUFFIX = [".min.js", ".min.css", ".map", ".snap"];

export function isBuiltinGenerated(path: string): boolean {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return GENERATED_NAMES[name] === true || GENERATED_SUFFIX.some((s) => name.endsWith(s));
}

/** Changed-line extent of a line hunk on the side that `lines` addresses: new for add, old for del. */
export function hunkSpan(h: Hunk): { side: "old" | "new"; start: number; end: number } | null {
  if (h.kind === "add") return { side: "new", start: h.new.start, end: h.new.start + h.new.count - 1 };
  if (h.kind === "del") return { side: "old", start: h.old.start, end: h.old.start + h.old.count - 1 };
  return null;
}

export function lineHunk(p: PatchHunk): Omit<Hunk, "id"> {
  const kind: HunkKind = p.oldCount === 0 ? "add" : p.newCount === 0 ? "del" : "replace";
  const h: Omit<Hunk, "id"> = {
    kind,
    old: { start: p.oldStart, count: p.oldCount },
    new: { start: p.newStart, count: p.newCount },
    adds: p.newCount,
    dels: p.oldCount,
  };
  if (p.label) h.label = p.label;
  return h;
}

function canonical(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return "{" + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canonical(o[k])).join(",") + "}";
  }
  return JSON.stringify(v);
}

export function manifestHash(m: Omit<Manifest, "hash">): string {
  const { schema, base, head, files } = m;
  return "sha256:" + createHash("sha256").update(canonical({ schema, base, head, files })).digest("hex");
}

export function buildManifest(repo: string, base: string, head: string): Manifest {
  const g: Git = { cwd: repo, attrSource: head };
  const raw = diffRaw(g, base, head);
  // `lit` counts every differing line; `num` and the patch ignore whitespace, as the hunks do.
  const lit = diffNumstat(g, base, head, "count");
  const num = diffNumstat(g, base, head, "ignore");
  const patch = diffPatch(g, base, head);
  if (raw.length !== lit.length || num.length !== patch.length) {
    throw new GitError(`diff outputs disagree: ${raw.length} raw, ${lit.length} and ${num.length} numstat, ${patch.length} patch entries`);
  }
  /** Files git still reports with whitespace ignored. A file missing here changed in whitespace only. */
  const real = new Map(num.map((ns, i) => [ns.path, { ns, ph: patch[i]! }]));
  const attrs = checkAttr(g, "linguist-generated", raw.map((r) => r.path));

  let n = 0;
  const files: ManifestFile[] = raw.map((r, i) => {
    const { ns, ph } = real.get(r.path) ?? { ns: { path: r.path, adds: 0, dels: 0, binary: false }, ph: [] };
    const status: ManifestFile["status"] =
      r.status === "A" ? "added" : r.status === "D" ? "deleted" : r.status === "R" ? "renamed" : "modified";
    const flags: FileFlag[] = [];
    const attr = attrs.get(r.path);
    const generated = attr === "set" || attr === "true" ? true : attr === "unset" || attr === "false" ? false : isBuiltinGenerated(r.path);
    const submodule = r.oldMode === "160000" || r.newMode === "160000";
    const modeChanged = r.oldMode !== "000000" && r.newMode !== "000000" && r.oldMode !== r.newMode;
    if (ns.binary) flags.push("binary");
    if (generated) flags.push("generated");
    if (ns.adds + ns.dels > LARGE_LINES) flags.push("large");
    if (modeChanged) flags.push("mode");
    if (submodule) flags.push("submodule");

    const f: ManifestFile = { path: r.path, status, flags, hunks: [] };
    if (r.oldPath !== undefined) f.oldPath = r.oldPath;
    if (r.oldSha !== NULL_SHA) f.oldBlob = r.oldSha;
    if (r.newSha !== NULL_SHA) f.newBlob = r.newSha;
    // Both diffs add and delete the same net number of lines, so the added side alone measures the difference.
    const ws = lit[i]!.adds - ns.adds;
    if (ws > 0) f.whitespace = ws;

    const whole = ns.binary || submodule || generated || flags.includes("large") || ph.length === 0;
    if (whole) {
      f.hunks.push({
        id: `H${++n}`, kind: "file",
        old: { start: 0, count: 0 }, new: { start: 0, count: 0 },
        adds: ns.adds, dels: ns.dels,
      });
    } else {
      for (const p of ph) f.hunks.push({ id: `H${++n}`, ...lineHunk(p) });
      const a = f.hunks.reduce((s, h) => s + h.adds, 0), d = f.hunks.reduce((s, h) => s + h.dels, 0);
      if (a !== ns.adds || d !== ns.dels) throw new GitError(`hunk sums for ${r.path} disagree with --numstat`);
    }
    return f;
  });

  const body = { schema: "codestory-manifest/1" as const, base, head, files };
  return { ...body, hash: manifestHash(body) };
}

export const manifestJson = (m: Manifest) => JSON.stringify(m, null, 2) + "\n";

/** Line hunks of a file whose manifest entry is a single `file` hunk (generated or large text files). */
export function fileLineHunks(repo: string, m: Manifest, f: ManifestFile): Omit<Hunk, "id">[] {
  if (f.flags.includes("binary") || f.flags.includes("submodule")) return [];
  const g: Git = { cwd: repo, attrSource: m.head };
  const paths = f.oldPath ? [f.oldPath, f.path] : [f.path];
  const sections = diffPatch(g, m.base, m.head, paths);
  return (sections[0] ?? []).map(lineHunk);
}
