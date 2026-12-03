import type { Row, StatePatch, ViewData } from "../types.ts";

export async function fetchView(): Promise<ViewData> {
  const r = await fetch("/api/view");
  if (!r.ok) throw new Error(`GET /api/view: ${r.status} ${await r.text()}`);
  return (await r.json()) as ViewData;
}

export async function fetchRows(path: string, from: number, to: number): Promise<Row[]> {
  const q = new URLSearchParams({ path, from: String(from), to: String(to) });
  const r = await fetch(`/api/rows?${q}`);
  if (!r.ok) throw new Error(`GET /api/rows: ${r.status}`);
  return (await r.json()) as Row[];
}

let pending: Promise<unknown> = Promise.resolve();
/** Sends a change to state.json; requests are serialised so they apply in order. */
export function putState(patch: StatePatch): void {
  const body = JSON.stringify(patch);
  pending = pending.then(() => fetch("/api/state", { method: "PUT", headers: { "content-type": "application/json" }, body })).catch((e) => console.error(e));
}
