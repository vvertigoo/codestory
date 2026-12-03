// Deterministic column layout of a concern, and packing of concerns into rows.

export const MAX_COL = 3;
export const MAX_ROW_COLS = 4;

/**
 * Columns of node IDs. Every edge is oriented from the node read earlier to the node read later, so the
 * graph is acyclic; a node's column is its longest-path depth. Columns hold at most MAX_COL cards.
 */
export function layoutConcern(nodes: string[], edges: [string, string][]): string[][] {
  const pos = new Map(nodes.map((n, i) => [n, i]));
  const preds: number[][] = nodes.map(() => []);
  for (const [a, b] of edges) {
    const i = pos.get(a), j = pos.get(b);
    if (i === undefined || j === undefined || i === j) continue;
    preds[Math.max(i, j)]!.push(Math.min(i, j));
  }
  const depth: number[] = [];
  nodes.forEach((_, i) => { depth[i] = preds[i]!.reduce((d, p) => Math.max(d, depth[p]! + 1), 0); });
  const byDepth: string[][] = [];
  nodes.forEach((n, i) => (byDepth[depth[i]!] ??= []).push(n));
  const cols: string[][] = [];
  for (const col of byDepth) {
    if (!col) continue;
    for (let k = 0; k < col.length; k += MAX_COL) cols.push(col.slice(k, k + MAX_COL));
  }
  return cols;
}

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
