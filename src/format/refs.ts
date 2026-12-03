// Hunk reference normalization and per-line coverage, shared by the validator and the viewer.

import { type Hunk, type Manifest, type ManifestFile, hunkSpan } from "./manifest.ts";
import type { HunkRefT, Story } from "./story.ts";

export type Finding = { code: string; pointer: string; message: string };

export type Owner = { node: string } | { unplaced: number };

export type Placement = {
  key: string;
  hunk: Hunk;
  file: ManifestFile;
  /** Sub-range on the hunk's span side; absent = whole hunk. */
  range?: [number, number];
  owner: Owner;
  pointer: string;
};

export type HunkIndex = Map<string, { hunk: Hunk; file: ManifestFile }>;

export function indexHunks(m: Manifest): HunkIndex {
  const idx: HunkIndex = new Map();
  for (const file of m.files) for (const hunk of file.hunks) idx.set(hunk.id, { hunk, file });
  return idx;
}

export const placementKey = (hunk: Hunk, range?: [number, number]) => (range ? `${hunk.id}:${range[0]}-${range[1]}` : hunk.id);

/** Number of coverage units of a hunk: one per changed line on add/del hunks, one for atomic hunks. */
const unitCount = (h: Hunk) => {
  const sp = hunkSpan(h);
  return sp ? sp.end - sp.start + 1 : 1;
};

export type Coverage = {
  placements: Placement[];
  findings: Finding[];
  /** Placement keys of changed lines no reference covers, with their hunk and file. */
  uncovered: { key: string; hunk: Hunk; file: ManifestFile; range?: [number, number] }[];
  /** For each hunk, placement index owning each unit (-1 = none). */
  owners: Map<string, Int32Array>;
};

function resolveRef(ref: HunkRefT, ptr: string, idx: HunkIndex, m: Manifest, out: Finding[]):
  { hunk: Hunk; file: ManifestFile; range?: [number, number] }[] {
  if (typeof ref === "string") {
    const e = idx.get(ref);
    if (!e) { out.push({ code: "E_HUNK_UNKNOWN", pointer: ptr, message: `${ref} is not a hunk in manifest.json; copy hunk IDs from diff.txt` }); return []; }
    return [e];
  }
  if ("file" in ref) {
    const f = m.files.find((x) => x.path === ref.file) ?? m.files.find((x) => x.oldPath === ref.file);
    if (!f) { out.push({ code: "E_HUNK_UNKNOWN", pointer: `${ptr}/file`, message: `"${ref.file}" is not a changed file in manifest.json; use the path shown in diff.txt` }); return []; }
    return f.hunks.map((hunk) => ({ hunk, file: f }));
  }
  const e = idx.get(ref.hunk);
  if (!e) { out.push({ code: "E_HUNK_UNKNOWN", pointer: `${ptr}/hunk`, message: `${ref.hunk} is not a hunk in manifest.json; copy hunk IDs from diff.txt` }); return []; }
  const sp = hunkSpan(e.hunk);
  if (!sp) {
    out.push({ code: "E_LINES_ILLEGAL", pointer: `${ptr}/lines`, message: `${ref.hunk} is a ${e.hunk.kind} hunk and cannot be split; reference it whole as "${ref.hunk}"` });
    return [];
  }
  const [a, b] = ref.lines.split("-").map(Number) as [number, number];
  if (a > b || a < sp.start || b > sp.end) {
    out.push({ code: "E_LINES_ILLEGAL", pointer: `${ptr}/lines`, message: `lines ${ref.lines} is outside ${ref.hunk}, which spans ${sp.side} lines ${sp.start}-${sp.end}` });
    return [];
  }
  return [{ ...e, range: a === sp.start && b === sp.end ? undefined : [a, b] }];
}

export function coverage(story: Story, m: Manifest, idx: HunkIndex = indexHunks(m)): Coverage {
  const findings: Finding[] = [];
  const placements: Placement[] = [];
  const owners = new Map<string, Int32Array>();
  for (const f of m.files) for (const h of f.hunks) owners.set(h.id, new Int32Array(unitCount(h)).fill(-1));

  const take = (refs: HunkRefT[] | undefined, base: string, owner: Owner) => {
    refs?.forEach((ref, j) => {
      const ptr = `${base}/${j}`;
      for (const r of resolveRef(ref, ptr, idx, m, findings)) {
        const own = owners.get(r.hunk.id)!;
        const sp = hunkSpan(r.hunk);
        const lo = r.range && sp ? r.range[0] - sp.start : 0;
        const hi = r.range && sp ? r.range[1] - sp.start : own.length - 1;
        const pi = placements.length;
        let clash = -1, got = false;
        for (let u = lo; u <= hi; u++) {
          if (own[u]! >= 0) { if (clash < 0) clash = own[u]!; } else { own[u] = pi; got = true; }
        }
        if (clash >= 0) {
          const other = placements[clash]!;
          const who = "node" in other.owner ? `node "${other.owner.node}"` : "unplaced";
          findings.push({
            code: "E_PLACED_TWICE", pointer: ptr,
            message: `${r.hunk.id} lines are already placed by ${who} (${other.pointer}); every changed line belongs to exactly one node or to unplaced`,
          });
        }
        if (got) placements.push({ key: placementKey(r.hunk, r.range), hunk: r.hunk, file: r.file, range: r.range, owner, pointer: ptr });
      }
    });
  };
  story.nodes.forEach((n, i) => take(n.hunks, `/nodes/${i}/hunks`, { node: n.id }));
  story.unplaced?.forEach((u, i) => take(u.hunks, `/unplaced/${i}/hunks`, { unplaced: i }));

  const uncovered: Coverage["uncovered"] = [];
  for (const f of m.files) {
    for (const h of f.hunks) {
      const own = owners.get(h.id)!;
      const sp = hunkSpan(h);
      let u = 0;
      while (u < own.length) {
        if (own[u]! >= 0) { u++; continue; }
        let v = u;
        while (v + 1 < own.length && own[v + 1]! < 0) v++;
        const range: [number, number] | undefined = sp && !(u === 0 && v === own.length - 1) ? [sp.start + u, sp.start + v] : undefined;
        uncovered.push({ key: placementKey(h, range), hunk: h, file: f, range });
        u = v + 1;
      }
    }
  }
  return { placements, findings, uncovered, owners };
}

/** Changed lines (on the given side) a placement covers. */
export function placementLines(p: { hunk: Hunk; range?: [number, number] }, side: "old" | "new"): [number, number] | null {
  const h = p.hunk;
  if (h.kind === "file") return null;
  if (p.range) {
    const sp = hunkSpan(h)!;
    return sp.side === side ? p.range : null;
  }
  const r = side === "new" ? h.new : h.old;
  return r.count > 0 ? [r.start, r.start + r.count - 1] : null;
}

/** Number of changed lines a placement covers. */
export function placementSize(p: { hunk: Hunk; range?: [number, number] }): number {
  if (p.range) return p.range[1] - p.range[0] + 1;
  return p.hunk.adds + p.hunk.dels;
}
