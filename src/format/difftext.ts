// diff.txt: the agent-readable rendering of the manifest.

import { type Manifest, hunkSpan } from "./manifest.ts";
import { unifiedRows } from "./rows.ts";

const CONTEXT = 3;

/** `lines(sha)` returns the decoded lines of a blob. */
export function renderDiffText(m: Manifest, lines: (sha: string | undefined) => string[]): string {
  const out: string[] = [
    "codestory diff",
    `base ${m.base}`,
    `head ${m.head}`,
    `manifest ${m.hash}`,
    "",
    "Line text comes from the git objects at these SHAs. The working tree may not match head:",
    "read other code with `git show <head>:<path>`.",
    "",
    "Row format:  <kind> <old line> <new line> | <text>",
    "  ctx  = context (not part of any hunk), shown for orientation only; its text is the head side",
    "  del  = deleted line (old side)      add = added line (new side)",
    "Whitespace and line-ending differences are not changes: such lines are ctx and belong to no hunk.",
    "Hunk header: ## <ID> <kind> ...   add/del hunks may be split with { \"hunk\", \"lines\" }; replace and file hunks are atomic.",
    "",
  ];
  const files = m.files.length;
  const adds = m.files.reduce((s, f) => s + f.hunks.reduce((t, h) => t + h.adds, 0), 0);
  const dels = m.files.reduce((s, f) => s + f.hunks.reduce((t, h) => t + h.dels, 0), 0);
  const ws = m.files.reduce((s, f) => s + (f.whitespace ?? 0), 0);
  out.push(`${files} files changed, +${adds} -${dels}${ws ? `, ${ws} more lines differ in whitespace only` : ""}`, "");

  const w = 5;
  const num = (n: number | null) => (n === null ? "" : String(n)).padStart(w);

  for (const f of m.files) {
    const fa = f.hunks.reduce((s, h) => s + h.adds, 0), fd = f.hunks.reduce((s, h) => s + h.dels, 0);
    out.push("=".repeat(78));
    const wsNote = f.whitespace ? `  ~${f.whitespace} whitespace-only` : "";
    out.push(`FILE ${f.path}  (${f.status}${f.oldPath ? ` from ${f.oldPath}` : ""})  +${fa} -${fd}${wsNote}${f.flags.length ? `  [${f.flags.join(", ")}]` : ""}`);
    out.push("=".repeat(78));
    const first = f.hunks[0];
    if (first?.kind === "file") {
      const why = f.flags.length ? f.flags.join(", ") : f.whitespace ? "whitespace-only changes" : f.status === "renamed" ? "pure rename" : "no line changes";
      out.push(`## ${first.id} file  (whole-file unit: ${why}; +${first.adds} -${first.dels}; content omitted; reference as "${first.id}", cannot be split)`, "");
      continue;
    }
    const oldL = lines(f.oldBlob), newL = lines(f.newBlob);
    const rows = unifiedRows(oldL.length, newL.length, f.hunks);
    // Visible windows: each hunk's rows padded with context, merged when they touch.
    const changed: [number, number, number][] = [];
    rows.forEach((r, i) => {
      if (r.hunk < 0) return;
      const last = changed[changed.length - 1];
      if (last && last[2] === r.hunk) last[1] = i; else changed.push([i, i, r.hunk]);
    });
    const windows: [number, number][] = [];
    for (const [s, e] of changed) {
      const a = Math.max(0, s - CONTEXT), b = Math.min(rows.length - 1, e + CONTEXT);
      const last = windows[windows.length - 1];
      if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b); else windows.push([a, b]);
    }
    windows.forEach(([a, b], wi) => {
      if (wi > 0) out.push("     ...");
      let lastHunk = -1;
      for (let i = a; i <= b; i++) {
        const r = rows[i]!;
        if (r.hunk >= 0 && r.hunk !== lastHunk) {
          const h = f.hunks[r.hunk]!;
          const sp = hunkSpan(h);
          const oldR = h.old.count ? `old ${h.old.start}-${h.old.start + h.old.count - 1}` : `old (none, after ${h.old.start})`;
          const newR = h.new.count ? `new ${h.new.start}-${h.new.start + h.new.count - 1}` : `new (none, after ${h.new.start})`;
          const split = sp ? `splittable: "lines" on ${sp.side} side ${sp.start}-${sp.end}` : "atomic: no \"lines\"";
          out.push(`## ${h.id} ${h.kind}  ${oldR}  ${newR}  +${h.adds} -${h.dels}  ${split}${h.label ? `  @ ${h.label}` : ""}`);
        }
        if (r.hunk >= 0) lastHunk = r.hunk;
        const kind = r.sign === "+" ? "add" : r.sign === "-" ? "del" : "ctx";
        const text = r.sign === "-" ? oldL[r.old! - 1] : newL[r.new! - 1];
        out.push(`${kind} ${num(r.old)} ${num(r.new)} | ${text}`);
      }
    });
    out.push("");
  }
  return out.join("\n") + "\n";
}
