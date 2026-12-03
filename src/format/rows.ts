// The unified row list of one file: every line of base and head exactly once, in diff order.

export type URow = {
  sign: " " | "+" | "-";
  old: number | null;
  new: number | null;
  /** Index into the hunk list passed to unifiedRows, for changed rows. */
  hunk: number;
};

export type LineSpan = { old: { start: number; count: number }; new: { start: number; count: number } };

export function unifiedRows(oldLen: number, newLen: number, hunks: LineSpan[]): URow[] {
  const rows: URow[] = [];
  let o = 1, n = 1;
  const ctxUntil = (oldNext: number) => {
    while (o < oldNext) rows.push({ sign: " ", old: o++, new: n++, hunk: -1 });
  };
  hunks.forEach((h, hi) => {
    ctxUntil(h.old.count > 0 ? h.old.start : h.old.start + 1);
    for (let i = 0; i < h.old.count; i++) rows.push({ sign: "-", old: o++, new: null, hunk: hi });
    for (let i = 0; i < h.new.count; i++) rows.push({ sign: "+", old: null, new: n++, hunk: hi });
  });
  ctxUntil(oldLen + 1);
  if (n !== newLen + 1) throw new Error(`hunks do not reconcile: head has ${newLen} lines, rows reach ${n - 1}`);
  return rows;
}
