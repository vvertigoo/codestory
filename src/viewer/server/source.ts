// File contents of a review, from git objects only: unified rows plus tokens per file.

import { blobLines, readBlobs, readPathAt } from "../../format/git.ts";
import { type Hunk, type Manifest, type ManifestFile, fileLineHunks } from "../../format/manifest.ts";
import { type LineSpan, type URow, unifiedRows } from "../../format/rows.ts";
import type { Tok } from "../types.ts";
import { Highlight } from "./highlight.ts";
import { type Span, changedSpans } from "./intraline.ts";

export type FileData = {
  rows: URow[];
  /** Line spans the rows' `hunk` index refers to, and the manifest hunk each belongs to. */
  spans: (LineSpan & { label?: string })[];
  spanHunk: Hunk[];
  oldToks: Tok[][];
  newToks: Tok[][];
  /** Indices of context rows whose text differs between base and head: whitespace-only changes. */
  ws: Set<number>;
  /** Row index → the range of its line that differs from the paired line of the same replaced hunk. */
  em: Map<number, Span>;
};

/** Files with no line rows to show: binary content or submodule pointers. */
export const hasNoRows = (f: ManifestFile) => f.flags.includes("binary") || f.flags.includes("submodule");

export class Source {
  readonly hl = new Highlight();
  private files = new Map<string, FileData>();
  private heads = new Map<string, FileData | null>();

  constructor(readonly repo: string, readonly m: Manifest) {}

  private async build(path: string, oldLines: string[], newLines: string[], spans: FileData["spans"], spanHunk: Hunk[], oldKey: string, newKey: string): Promise<FileData> {
    const rows = unifiedRows(oldLines.length, newLines.length, spans);
    const ws = new Set<number>();
    if (oldLines !== newLines) {
      rows.forEach((r, i) => { if (r.sign === " " && oldLines[r.old! - 1] !== newLines[r.new! - 1]) ws.add(i); });
    }
    const [oldToks, newToks] = await Promise.all([
      this.hl.tokens(oldKey, path, oldLines),
      this.hl.tokens(newKey, path, newLines),
    ]);
    // Within a hunk the deleted rows come first: deleted row k pairs with added row k.
    const em = new Map<number, Span>();
    for (let i = 0; i < rows.length;) {
      const h = rows[i]!.hunk;
      if (rows[i]!.sign !== "-") { i++; continue; }
      let a = i;
      while (a < rows.length && rows[a]!.sign === "-" && rows[a]!.hunk === h) a++;
      let e = a;
      while (e < rows.length && rows[e]!.sign === "+" && rows[e]!.hunk === h) e++;
      for (let k = Math.min(a - i, e - a) - 1; k >= 0; k--) {
        const sp = changedSpans(oldLines[rows[i + k]!.old! - 1]!, newLines[rows[a + k]!.new! - 1]!);
        if (sp?.[0]) em.set(i + k, sp[0]);
        if (sp?.[1]) em.set(a + k, sp[1]);
      }
      i = e;
    }
    return { rows, spans, spanHunk, ws, em, oldToks, newToks };
  }

  /** Loads every changed text file (once). */
  async loadAll(): Promise<void> {
    const todo = this.m.files.filter((f) => !hasNoRows(f) && !this.files.has(f.path));
    if (!todo.length) return;
    const blobs = readBlobs({ cwd: this.repo }, todo.flatMap((f) => [f.oldBlob, f.newBlob]).filter((s): s is string => !!s));
    await Promise.all(todo.map(async (f) => {
      const oldL = blobLines(f.oldBlob ? blobs.get(f.oldBlob) : null);
      const newL = blobLines(f.newBlob ? blobs.get(f.newBlob) : null);
      let spans: FileData["spans"], spanHunk: Hunk[];
      if (f.hunks[0]?.kind === "file") {
        spans = fileLineHunks(this.repo, this.m, f);
        spanHunk = spans.map(() => f.hunks[0]!);
      } else {
        spans = f.hunks;
        spanHunk = f.hunks;
      }
      this.files.set(f.path, await this.build(f.path, oldL, newL, spans, spanHunk, f.oldBlob ?? "empty", f.newBlob ?? "empty"));
    }));
  }

  /** Loads unchanged files at head that context refs point at. */
  async loadHead(paths: string[]): Promise<void> {
    await Promise.all(paths.filter((p) => !this.files.has(p) && !this.heads.has(p)).map(async (p) => {
      const blob = readPathAt({ cwd: this.repo }, this.m.head, p);
      if (!blob) { this.heads.set(p, null); return; }
      const lines = blobLines(blob);
      this.heads.set(p, await this.build(p, lines, lines, [], [], `head:${p}`, `head:${p}`));
    }));
  }

  /** Changed file by manifest path. */
  file(path: string): FileData | undefined {
    return this.files.get(path);
  }

  /** Any file at head: the changed file's rows if it changed, else its unchanged rows. */
  head(path: string): FileData | undefined {
    return this.files.get(path) ?? this.heads.get(path) ?? undefined;
  }
}
