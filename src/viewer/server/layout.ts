// Packing of groups into canvas rows. The columns inside a group come from view.ts: one per story step.

export const MAX_ROW_COLS = 4;

/** Packs groups (in tour order) into rows of at most MAX_ROW_COLS columns; a wider group gets a row of its own. */
export function packRows(groups: { id: string; cols: unknown[] }[]): string[][] {
  const rows: string[][] = [];
  let width = 0;
  for (const g of groups) {
    const w = g.cols.length;
    const cur = rows[rows.length - 1];
    if (cur && width + w <= MAX_ROW_COLS) { cur.push(g.id); width += w; }
    else { rows.push([g.id]); width = w; }
  }
  return rows;
}
