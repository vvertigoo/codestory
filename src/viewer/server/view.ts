// View model: manifest + story + findings + review state -> ViewData. Pure apart from the Source lookups.

import { type Manifest, type ManifestFile, hunkSpan } from "../../format/manifest.ts";
import { type Coverage, type Finding, coverage, indexHunks, placementKey } from "../../format/refs.ts";
import type { Report } from "../../format/report.ts";
import type { ReportLoad } from "../../format/review.ts";
import type { Attention, Story } from "../../format/story.ts";
import { createHash } from "node:crypto";
import type { Block, CardKind, FileNote, Row, Snapshot, Tok, ViewArrow, ViewCard, ViewCheck, ViewCol, ViewData, ViewFile, ViewGroup, ViewNote, ViewReview, State, ViewAttention } from "../types.ts";
import type { Span } from "./intraline.ts";
import { packRows } from "./layout.ts";
import type { FileData, Source } from "./source.ts";

export const JOIN_ROWS = 6;
export const PAD_ROWS = 3;
const MAX_COL = 3;

const UNACCOUNTED = "unaccounted";

/** A key that stays the same while its parts do: the first 16 hex characters of SHA-256 over their JSON array. */
export function stableKey(parts: string[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
}

/**
 * Attention items as the card shows them. A string is keyed by its text alone; an anchored item by its line and text,
 * and gets the row of its line: in the head file for a context card, else the `+` (new) or `-` (old) row.
 */
function attentionOf(items: Attention[] | undefined, rows: (path: string) => FileData | undefined, context: boolean): ViewAttention[] {
  return (items ?? []).map((a) => {
    if (typeof a === "string") return { key: stableKey(["", "", "", a]), text: a };
    const side = a.side ?? "new";
    const out: ViewAttention = { key: stableKey([a.file, side, String(a.line), a.text]), text: a.text, path: a.file, side, line: a.line };
    const d = rows(a.file);
    const sign = side === "new" ? "+" : "-";
    const row = d ? d.rows.findIndex((r) => (context || r.sign === sign) && r[side] === a.line) : -1;
    if (row >= 0) out.row = row;
    return out;
  });
}

/** Owner key of a changed row, or undefined for context rows. */
type KeyOf = (f: ManifestFile, d: FileData, i: number) => string | undefined;

/** Splits tokens at the range and marks the ones inside it; the highlighter's cached arrays are left as they are. */
function emphasize(toks: Tok[], [s, e]: Span): Tok[] {
  const out: Tok[] = [];
  let at = 0;
  for (const t of toks) {
    const end = at + t[1].length;
    if (end <= s || at >= e) out.push(t);
    else {
      const a = Math.max(s, at) - at, b = Math.min(e, end) - at;
      if (a > 0) out.push([t[0], t[1].slice(0, a)]);
      out.push([t[0], t[1].slice(a, b), 1]);
      if (b < t[1].length) out.push([t[0], t[1].slice(b)]);
    }
    at = end;
  }
  return out;
}

export function toRow(d: FileData, i: number, key: string | undefined): Row {
  const r = d.rows[i]!;
  // Context shows head's text: with whitespace ignored, the two sides of a context row can differ.
  const line = r.sign === "-" ? d.oldToks[r.old! - 1]! : d.newToks[r.new! - 1]!;
  const span = d.em.get(i);
  const toks = span ? emphasize(line, span) : line;
  const sign = d.ws.has(i) ? "~" : r.sign;
  if (!key) return [sign, r.old, r.new, toks];
  return r.sign === "+" && d.spans[r.hunk]?.old.count === 0 ? [sign, r.old, r.new, toks, key, 1] : [sign, r.old, r.new, toks, key];
}

const CHECK_ORDER: ViewCheck["kind"][] = ["introduced", "fails-head", "already", "fail", "unverified", "pass"];

/** Joins the runs of one command into one fact where there is one run at head and at most one at base. */
export function joinChecks(checks: Report["checks"]): { checks: ViewCheck[]; passed: string[] } {
  const by = new Map<string, Report["checks"]>();
  for (const c of checks) by.set(c.command, [...(by.get(c.command) ?? []), c]);
  const rows: ViewCheck[] = [], passed: string[] = [];
  for (const [command, runs] of by) {
    const head = runs.filter((c) => c.at === "head"), base = runs.filter((c) => c.at === "base");
    if (head.length !== 1 || base.length > 1) {
      for (const c of runs) rows.push({ kind: c.result === "not-run" ? "unverified" : c.result, command, at: c.at, notes: c.note ? [c.note] : [] });
      continue;
    }
    const h = head[0]!, b = base[0];
    const notes = [h.note, b?.note].filter((n): n is string => !!n);
    if (h.result === "pass" && !notes.length) passed.push(command);
    else rows.push({
      kind: h.result === "pass" ? "pass" : h.result === "not-run" ? "unverified" : !b ? "fails-head" : b.result === "pass" ? "introduced" : b.result === "fail" ? "already" : "fails-head",
      command, notes,
    });
  }
  rows.sort((x, y) => CHECK_ORDER.indexOf(x.kind) - CHECK_ORDER.indexOf(y.kind));
  return { checks: rows, passed };
}

/** Rows [s, e] of a file, with owner keys. */
export function rowsOf(f: ManifestFile | undefined, d: FileData, s: number, e: number, keyOf: KeyOf): Row[] {
  const out: Row[] = [];
  for (let i = Math.max(0, s); i <= Math.min(d.rows.length - 1, e); i++) out.push(toRow(d, i, f ? keyOf(f, d, i) : undefined));
  return out;
}

function noteOf(f: ManifestFile): FileNote | undefined {
  if (f.flags.includes("binary")) return "binary";
  if (f.flags.includes("submodule")) return "submodule";
  if (f.hunks[0]?.kind !== "file") return undefined;
  if (f.flags.includes("large")) return "large";
  if (f.flags.includes("generated")) return "generated";
  if (f.whitespace) return "whitespace";
  if (f.flags.includes("mode")) return "mode";
  if (f.status === "renamed") return "renamed";
  return undefined;
}

const NOTE_TEXT: Record<FileNote, string> = {
  binary: "Binary file: content not shown",
  submodule: "Submodule pointer changed",
  mode: "File mode changed, content unchanged",
  renamed: "Renamed, content unchanged",
  generated: "Generated file",
  large: "Large change",
  whitespace: "Only whitespace or line endings changed",
};

/** Files whose rows are fetched only on unfold. */
const lazyFile = (f: ManifestFile) => f.hunks[0]?.kind === "file" && (f.flags.includes("generated") || f.flags.includes("large"));
/** Files shown as a one-line note instead of rows. */
const noteOnly = (f: ManifestFile, d: FileData | undefined) => !d || !d.rows.some((r) => r.sign !== " ");

/** Clusters of changed rows owned by `keys`, joined when within JOIN_ROWS and padded by PAD_ROWS. */
export function blocksFor(f: ManifestFile, d: FileData, keys: Set<string>, keyOf: KeyOf): Block[] {
  const runs: { s: number; e: number; key: string }[] = [];
  d.rows.forEach((r, i) => {
    if (r.sign === " ") return;
    const k = keyOf(f, d, i);
    if (!k || !keys.has(k)) return;
    const last = runs[runs.length - 1];
    if (last && last.key === k && last.e === i - 1) last.e = i; else runs.push({ s: i, e: i, key: k });
  });
  const clusters: { s: number; e: number; keys: string[] }[] = [];
  for (const run of runs) {
    const last = clusters[clusters.length - 1];
    if (last && run.s - last.e - 1 <= JOIN_ROWS) {
      last.e = Math.max(last.e, run.e);
      if (!last.keys.includes(run.key)) last.keys.push(run.key);
    } else clusters.push({ s: run.s, e: run.e, keys: [run.key] });
  }
  return clusters.map((c) => {
    let adds = 0, dels = 0, n0 = Infinity, n1 = -Infinity, o0 = Infinity, o1 = -Infinity;
    for (let i = c.s; i <= c.e; i++) {
      const r = d.rows[i]!;
      if (r.sign === " ") continue;
      const k = keyOf(f, d, i);
      if (!k || !c.keys.includes(k)) continue;
      if (r.sign === "+") { adds++; n0 = Math.min(n0, r.new!); n1 = Math.max(n1, r.new!); }
      else { dels++; o0 = Math.min(o0, r.old!); o1 = Math.max(o1, r.old!); }
    }
    const first = d.rows[c.s]!;
    const label = d.spans[first.hunk]?.label
      ?? (n0 <= n1 ? `lines ${n0}–${n1}` : `old lines ${o0}–${o1}`);
    return { s: Math.max(0, c.s - PAD_ROWS), e: Math.min(d.rows.length - 1, c.e + PAD_ROWS), adds, dels, label, keys: c.keys };
  });
}

function segmentsFor(f: ManifestFile | undefined, d: FileData, blocks: Block[], keyOf: KeyOf): ViewFile["segments"] {
  const segs: ViewFile["segments"] = [];
  let last: { s: number; e: number } | null = null;
  const ranges: { s: number; e: number }[] = [];
  for (const b of [...blocks].filter((b) => b.s >= 0).sort((x, y) => x.s - y.s)) {
    if (last && b.s <= last.e + 1) last.e = Math.max(last.e, b.e);
    else { last = { s: b.s, e: b.e }; ranges.push(last); }
  }
  for (const r of ranges) segs.push({ s: r.s, rows: rowsOf(f, d, r.s, r.e, keyOf) });
  return segs;
}

/** A card's view of one changed file, restricted to the placement keys the card owns. */
function changedFileView(f: ManifestFile, d: FileData | undefined, keys: Set<string>, keyOf: KeyOf): ViewFile {
  const base = { path: f.path, ...(f.oldPath ? { oldPath: f.oldPath } : {}), ...(f.whitespace ? { ws: f.whitespace } : {}) };
  const note = noteOf(f);
  const own = f.hunks.filter((h) => keys.has(h.id) || [...keys].some((k) => k.startsWith(h.id + ":")));
  if (noteOnly(f, d)) {
    const h = f.hunks[0]!;
    const adds = own.reduce((s, x) => s + x.adds, 0), dels = own.reduce((s, x) => s + x.dels, 0);
    const n = note ?? "renamed";
    const label = NOTE_TEXT[n] + (f.oldPath ? ` (from ${f.oldPath})` : "");
    return { ...base, total: d?.rows.length ?? 0, adds, dels, note: n, blocks: [{ s: -1, e: -1, adds, dels, label, keys: [h.id] }], segments: [] };
  }
  const blocks = blocksFor(f, d!, keys, keyOf);
  const adds = blocks.reduce((s, b) => s + b.adds, 0), dels = blocks.reduce((s, b) => s + b.dels, 0);
  return {
    ...base, total: d!.rows.length, adds, dels, ...(note ? { note } : {}), blocks,
    segments: lazyFile(f) ? [] : segmentsFor(f, d!, blocks, keyOf),
  };
}

export type BuildInput = {
  manifest: Manifest;
  story: Story | null;
  findings: Finding[];
  report: ReportLoad;
  state: State;
  src: Source;
};

const fileAdds = (f: ManifestFile) => f.hunks.reduce((s, h) => s + h.adds, 0);
const fileDels = (f: ManifestFile) => f.hunks.reduce((s, h) => s + h.dels, 0);

/** Key function for a story: rows belong to the placement covering them, or to an uncovered key. */
function storyKeyOf(cov: Coverage): KeyOf {
  const unc = new Map<string, Coverage["uncovered"]>();
  for (const u of cov.uncovered) (unc.get(u.hunk.id) ?? unc.set(u.hunk.id, []).get(u.hunk.id)!).push(u);
  return (_f, d, i) => {
    const r = d.rows[i]!;
    if (r.sign === " ") return undefined;
    const h = d.spanHunk[r.hunk]!;
    const sp = hunkSpan(h);
    const line = sp ? (sp.side === "new" ? r.new : r.old) : null;
    const unit = sp && line !== null ? line - sp.start : 0;
    const o = cov.owners.get(h.id)?.[unit] ?? -1;
    if (o >= 0) return cov.placements[o]!.key;
    const u = unc.get(h.id)?.find((x) => !x.range || (line !== null && line >= x.range[0] && line <= x.range[1]));
    return u?.key ?? h.id;
  };
}

const plainKeyOf: KeyOf = (_f, d, i) => {
  const r = d.rows[i]!;
  return r.sign === " " ? undefined : d.spanHunk[r.hunk]!.id;
};

function cardTotals(files: ViewFile[]) {
  return { adds: files.reduce((s, f) => s + f.adds, 0), dels: files.reduce((s, f) => s + f.dels, 0) };
}

const allLazy = (files: ManifestFile[]) => files.length > 0 && files.every((f) => f.flags.includes("generated") || f.flags.includes("large"));

/** Columns of at most MAX_COL cards, in order, for groups outside the story. */
const chunk = (ids: string[]) => {
  const cols: ViewCol[] = [];
  for (let i = 0; i < ids.length; i += MAX_COL) cols.push({ cards: ids.slice(i, i + MAX_COL) });
  return cols;
};

const fmt = (f: Finding) => `${f.code} ${f.pointer || "/"}: ${f.message}`;

/**
 * Puts each finding of a valid report on the one card that shows its lines (or, without lines, the first card
 * showing its file) and returns the note ids by priority, then tour position.
 */
function placeNotes(report: Report, m: Manifest, src: Source, cards: ViewCard[], order: string[], keyOf: KeyOf): string[] {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const pos = new Map(order.map((id, i) => [id, i]));
  const placed: { note: ViewNote; at: number }[] = [];
  report.findings.forEach((fd, i) => {
    const f = m.files.find((x) => x.path === fd.file);
    if (!f) return;
    const side = fd.side ?? "new";
    let card: ViewCard | undefined, row = -1, lines: [number, number] | undefined;
    if (fd.lines) {
      lines = fd.lines.split("-").map(Number) as [number, number];
      const [a, b] = lines;
      const d = src.file(fd.file);
      const rows = d?.rows ?? [];
      const within = (j: number) => { const n = rows[j]![side]; return n != null && n >= a && n <= b; };
      const first = rows.findIndex((r, j) => r.sign === (side === "new" ? "+" : "-") && within(j));
      if (d && first >= 0) {
        const key = keyOf(f, d, first);
        card = key === undefined ? undefined : cards.find((c) => c.markKeys.includes(key));
        if (card) {
          const block = card.files.find((v) => v.path === fd.file)?.blocks.find((bl) => bl.s <= first && first <= bl.e);
          row = first;
          for (let j = first + 1; j <= (block?.e ?? first); j++) if (within(j)) row = j;
        }
      }
    }
    card ??= order.map((id) => byId.get(id)).find((c) => c && c.kind !== "context" && c.files.some((v) => v.path === fd.file));
    if (!card) return;
    const note: ViewNote = {
      id: `n${i}`, key: stableKey([fd.file, side, fd.lines ?? "", fd.title]), priority: fd.priority as ViewNote["priority"], basis: fd.basis, title: fd.title, body: fd.body,
      path: fd.file, ...(lines ? { lines } : {}), side, row,
    };
    card.notes.push(note);
    placed.push({ note, at: pos.get(card.id) ?? 0 });
  });
  return placed
    .sort((x, y) => x.note.priority - y.note.priority || x.at - y.at || x.note.row - y.note.row)
    .map((p) => p.note.id);
}

/**
 * Puts each of the reader's notes on the card that owns its line, as findings are placed: the `+` (new side) or `-`
 * (old side) row with that number. A note on any other line is on no card.
 */
function placeReaderNotes(notes: State["notes"], m: Manifest, src: Source, cards: ViewCard[], keyOf: KeyOf) {
  for (const n of notes) {
    const f = m.files.find((x) => x.path === n.path);
    const d = f && src.file(n.path);
    if (!d) continue;
    const sign = n.side === "new" ? "+" : "-";
    const row = d.rows.findIndex((r, i) => r.sign === sign && r[n.side] === n.line && !d.ws.has(i));
    if (row < 0) continue;
    const key = keyOf(f, d, row);
    const card = key === undefined ? undefined : cards.find((c) => c.markKeys.includes(key));
    card?.reader.push({ ...n, row });
  }
}

export function buildView({ manifest: m, story, findings, report, state, src }: BuildInput): ViewData {
  const errors = findings.filter((f) => f.code.startsWith("E_"));
  const storyMode = !!story && errors.every((f) => f.code === "E_NOT_PLACED");

  const cards: ViewCard[] = [];
  const groups: ViewGroup[] = [];
  const arrows: ViewArrow[] = [];
  const order: string[] = ["overview"];
  let banner: ViewData["banner"];
  let cardKeyOf: KeyOf = plainKeyOf;

  const uncoveredCard = (id: string, f: ManifestFile, keys: Set<string>, keyOf: KeyOf, why: string): ViewCard => {
    const vf = changedFileView(f, src.file(f.path), keys, keyOf);
    return {
      id, group: UNACCOUNTED, kind: "uncovered", title: f.path, why, attention: [], notes: [], reader: [],
      folded: allLazy([f]), markKeys: vf.blocks.flatMap((b) => b.keys), files: [vf],
    };
  };

  if (!storyMode) {
    if (story || findings.length) {
      banner = { level: "error", text: "story.json has errors, so the plain diff is shown. Fix the story and reload.", findings: findings.map(fmt) };
    }
    const ids: string[] = [];
    m.files.forEach((f, i) => {
      const id = `f:${i}`;
      cards.push(uncoveredCard(id, f, new Set(f.hunks.map((h) => h.id)), plainKeyOf, ""));
      ids.push(id);
    });
    groups.push({
      id: UNACCOUNTED, n: 0, warn: true,
      title: story || findings.length ? "Plain diff (story has errors)" : "Plain diff (no story yet)",
      summary: "Every changed file, one card each, in path order.",
      cols: chunk(ids),
    });
    order.push(...ids);
  } else {
    const s = story!;
    const cov = coverage(s, m, indexHunks(m));
    const keyOf = storyKeyOf(cov);
    cardKeyOf = keyOf;
    if (findings.length) {
      banner = {
        level: "warn",
        text: errors.length ? "The story does not place every changed line; the rest is under “Not covered by the story”." : "The story has warnings.",
        findings: findings.map(fmt),
      };
    }
    const byOwner = new Map<string, Coverage["placements"]>();
    for (const p of cov.placements) {
      const k = "node" in p.owner ? `n:${p.owner.node}` : `u:${p.owner.unplaced}`;
      (byOwner.get(k) ?? byOwner.set(k, []).get(k)!).push(p);
    }
    const filesOf = (pls: Coverage["placements"]) => {
      const keys = new Set(pls.map((p) => p.key));
      const files = m.files.filter((f) => pls.some((p) => p.file === f));
      return { keys, files, views: files.map((f) => changedFileView(f, src.file(f.path), keys, keyOf)) };
    };

    const nodeById = new Map(s.nodes.map((n) => [n.id, n]));
    let stepN = 0;

    s.concerns.forEach((c, ci) => {
      for (const id of c.steps.flatMap((st) => st.nodes)) {
        const n = nodeById.get(id)!;
        if (n.kind === "context") {
          const files: ViewFile[] = [];
          for (const ref of n.refs ?? []) {
            const d = src.head(ref.file);
            if (!d) continue;
            const [a, b] = ref.lines.split("-").map(Number) as [number, number];
            let s0 = -1, e0 = -1;
            d.rows.forEach((r, i) => {
              if (r.new !== null && r.new >= a && r.new <= b) { if (s0 < 0) s0 = i; e0 = i; }
            });
            if (s0 < 0) continue;
            const block: Block = { s: s0, e: e0, adds: 0, dels: 0, label: `lines ${a}–${b}`, keys: [] };
            const mf = m.files.find((f) => f.path === ref.file);
            let vf = files.find((f) => f.path === ref.file);
            if (!vf) { vf = { path: ref.file, total: d.rows.length, adds: 0, dels: 0, blocks: [], segments: [] }; files.push(vf); }
            vf.blocks.push(block);
            vf.segments = segmentsFor(mf, d, vf.blocks, keyOf);
          }
          cards.push({ id: n.id, group: c.id, kind: "context", title: n.title, why: n.why, attention: attentionOf(n.attention, (p) => src.head(p), true), folded: false, markKeys: [`ctx:${n.id}`], files, notes: [], reader: [] });
        } else {
          const { keys, files, views } = filesOf(byOwner.get(`n:${n.id}`) ?? []);
          cards.push({
            id: n.id, group: c.id, kind: n.kind, title: n.title, why: n.why, attention: attentionOf(n.attention, (p) => src.file(p), false),
            folded: n.kind === "mechanical" || allLazy(files), markKeys: [...keys], files: views, notes: [], reader: [],
          });
        }
        order.push(id);
      }
      // One column per step: position on the canvas is reading order.
      const cols = c.steps.map((st) => ({ step: { n: ++stepN, title: st.title, text: st.text }, cards: st.nodes }));
      groups.push({ id: c.id, n: ci + 1, warn: false, title: c.title, summary: c.summary, cols });
    });

    s.edges.forEach((e, i) => {
      const end = (x: typeof e.from) => typeof x === "string"
        ? { card: x }
        : { card: x.node, path: x.file, line: x.line, side: x.side ?? "new" as const };
      arrows.push({ id: `e${i}`, kind: e.kind, ...(e.label ? { label: e.label } : {}), from: end(e.from), to: end(e.to) });
    });

    const unIds: string[] = [];
    s.unplaced?.forEach((u, i) => {
      const { keys, files, views } = filesOf(byOwner.get(`u:${i}`) ?? []);
      if (!files.length) return;
      const id = `x:${i}`;
      const title = files.map((f) => f.path).join(", ");
      cards.push({
        id, group: UNACCOUNTED, kind: "uncovered", title: title.length > 80 ? title.slice(0, 79) + "…" : title,
        why: u.reason, attention: [], folded: allLazy(files), markKeys: [...keys], files: views, notes: [], reader: [],
      });
      unIds.push(id);
    });
    for (const f of m.files) {
      const keys = new Set(cov.uncovered.filter((u) => u.file === f).map((u) => u.key));
      if (!keys.size) continue;
      const id = `u:${f.path}`;
      cards.push(uncoveredCard(id, f, keys, keyOf, "No card in the story explains these changed lines."));
      unIds.push(id);
    }
    if (unIds.length) {
      groups.push({
        id: UNACCOUNTED, n: 0, warn: true, title: "Not covered by the story",
        summary: "Changed in this PR but explained by no card. Listed so nothing is hidden.", cols: chunk(unIds),
      });
      order.push(...unIds);
    }
  }

  const review: ViewReview = !report.present
    ? { state: "none" }
    : !report.report || report.findings.length
      ? { state: "invalid", errors: report.findings.map(fmt) }
      : {
        state: "ok", verdict: report.report.verdict, summary: report.report.summary, ...joinChecks(report.report.checks),
        notes: placeNotes(report.report, m, src, cards, order, cardKeyOf),
      };

  placeReaderNotes(state.notes, m, src, cards, cardKeyOf);

  const adds = m.files.reduce((s, f) => s + fileAdds(f), 0), dels = m.files.reduce((s, f) => s + fileDels(f), 0);
  const ov = storyMode ? story!.overview : null;
  return {
    pr: {
      title: ov?.title ?? `${m.base.slice(0, 10)}..${m.head.slice(0, 10)}`,
      summary: ov?.summary ?? "",
      context: ov?.context ?? [],
      base: m.base, head: m.head, files: m.files.length, adds, dels,
      ws: m.files.reduce((s, f) => s + (f.whitespace ?? 0), 0),
    },
    ...(banner ? { banner } : {}),
    palette: src.hl.palette,
    groups,
    groupRows: packRows(groups),
    order,
    cards,
    arrows,
    reviewed: state.reviewed,
    decisions: state.decisions,
    checked: state.checked,
    review,
  };
}

type RowsInput = Omit<BuildInput, "state" | "report">;

/** Owner keys of rows outside buildView, the same as inside it. */
function rowKeyOf({ manifest: m, story, findings }: RowsInput): KeyOf {
  const storyMode = !!story && findings.every((x) => !x.code.startsWith("E_") || x.code === "E_NOT_PLACED");
  return storyMode ? storyKeyOf(coverage(story!, m)) : plainKeyOf;
}

/** Rows of a file for `/api/rows`. */
export function fileRowsFor(input: RowsInput, path: string, from: number, to: number): Row[] | null {
  const f = input.manifest.files.find((x) => x.path === path);
  const d = f ? input.src.file(path) : input.src.head(path);
  if (!d) return null;
  return rowsOf(f, d, from, to, rowKeyOf(input));
}

/** The view for an exported page: all rows travel with it, and nobody's review marks, decisions or notes do. */
export function buildSnapshot(input: Omit<BuildInput, "state">): Snapshot {
  const view = buildView({ ...input, state: { reviewed: [], decisions: {}, checked: [], notes: [] } });
  const keyOf = rowKeyOf(input);
  const changed = new Map(input.manifest.files.map((f) => [f.path, f]));
  // A Map, so that no path can collide with a property of Object.prototype.
  const rows = new Map<string, Row[]>();
  for (const c of view.cards) for (const vf of c.files) {
    // The full rows hold the segments, and files shown as a note have no rows to show.
    vf.segments = [];
    if (rows.has(vf.path) || !vf.blocks.some((b) => b.s >= 0)) continue;
    const f = changed.get(vf.path);
    const d = (f ? input.src.file(vf.path) : input.src.head(vf.path))!;
    rows.set(vf.path, rowsOf(f, d, 0, d.rows.length - 1, keyOf));
  }
  return { view, rows: Object.fromEntries(rows) };
}
