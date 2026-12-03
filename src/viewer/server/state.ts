// state.json: the reader's marks, decisions, checked attention points and notes. Only the viewer writes it.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Decision, ReaderNote, State, StatePatch } from "../types.ts";

const DECISIONS: readonly string[] = ["agree", "disagree", "later"] satisfies Decision[];
const NOTE_ID = /^[a-z0-9]{4,16}$/;
export const NOTE_MAX = 1000;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((k): k is string => typeof k === "string") : []);

/** The note fields without its id, or null when they do not have the shape a note needs. */
function noteBody(v: unknown): Omit<ReaderNote, "id"> | null {
  if (!isObj(v)) return null;
  const { path, side, line, text } = v;
  if (typeof path !== "string" || !path) return null;
  if (side !== "old" && side !== "new") return null;
  if (typeof line !== "number" || !Number.isInteger(line) || line < 1) return null;
  if (typeof text !== "string") return null;
  const t = text.trim();
  if (!t || t.length > NOTE_MAX) return null;
  return { path, side, line, text: t };
}

const empty = (): State => ({ reviewed: [], decisions: {}, checked: [], notes: [] });

/** Reads state.json. Entries of the wrong shape are left out; a file that is not a JSON object reads as empty. */
export function readState(dir: string): State {
  const f = join(dir, "state.json");
  if (!existsSync(f)) return empty();
  let v: unknown;
  try { v = JSON.parse(readFileSync(f, "utf8")); } catch { return empty(); }
  if (!isObj(v)) return empty();
  const decisions: Record<string, Decision> = {};
  if (isObj(v.decisions)) for (const [k, d] of Object.entries(v.decisions)) if (typeof d === "string" && DECISIONS.includes(d)) decisions[k] = d as Decision;
  const notes: ReaderNote[] = [];
  const seen = new Set<string>();
  for (const n of Array.isArray(v.notes) ? v.notes : []) {
    const body = noteBody(n);
    const id = isObj(n) ? n.id : undefined;
    if (!body || typeof id !== "string" || !NOTE_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    notes.push({ id, ...body });
  }
  return { reviewed: strings(v.reviewed), decisions, checked: strings(v.checked), notes };
}

/** A request body as a patch, or a message naming the key that is wrong. */
export function parsePatch(body: unknown): StatePatch | string {
  if (!isObj(body)) return "expected a JSON object";
  const out: StatePatch = {};
  for (const [k, v] of Object.entries(body)) {
    if (k === "reviewed") {
      if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) return "reviewed: expected an array of strings";
      out.reviewed = v as string[];
    } else if (k === "decisions") {
      if (!isObj(v) || !Object.values(v).every((d) => d === null || (typeof d === "string" && DECISIONS.includes(d)))) {
        return 'decisions: expected an object of "agree", "disagree", "later" or null';
      }
      out.decisions = v as StatePatch["decisions"];
    } else if (k === "checked") {
      if (!isObj(v) || !Object.values(v).every((x) => typeof x === "boolean")) return "checked: expected an object of booleans";
      out.checked = v as Record<string, boolean>;
    } else if (k === "notes") {
      if (!isObj(v)) return "notes: expected an object by note id";
      const notes: NonNullable<StatePatch["notes"]> = {};
      for (const [id, n] of Object.entries(v)) {
        if (!NOTE_ID.test(id)) return `notes: bad note id ${JSON.stringify(id)}`;
        if (n === null) { notes[id] = null; continue; }
        const body = noteBody(n);
        if (!body) return `notes.${id}: expected {path, side, line, text} with 1 to ${NOTE_MAX} characters of text`;
        notes[id] = body;
      }
      out.notes = notes;
    } else return `unknown key ${JSON.stringify(k)}`;
  }
  return out;
}

/**
 * Applies a patch to state.json and writes it through a temp file and rename, so a crash never leaves a torn file.
 * Read and write are synchronous, so no other request runs between them.
 */
export function patchState(dir: string, patch: StatePatch): void {
  const st = readState(dir);
  if (patch.reviewed) st.reviewed = patch.reviewed;
  for (const [k, d] of Object.entries(patch.decisions ?? {})) { if (d) st.decisions[k] = d; else delete st.decisions[k]; }
  if (patch.checked) {
    const set = new Set(st.checked);
    for (const [k, on] of Object.entries(patch.checked)) { if (on) set.add(k); else set.delete(k); }
    st.checked = [...set];
  }
  for (const [id, n] of Object.entries(patch.notes ?? {})) {
    const i = st.notes.findIndex((x) => x.id === id);
    if (!n) { if (i >= 0) st.notes.splice(i, 1); } else if (i >= 0) st.notes[i] = { id, ...n }; else st.notes.push({ id, ...n });
  }
  const out: Partial<State> = { reviewed: [...new Set(st.reviewed)].sort() };
  if (Object.keys(st.decisions).length) out.decisions = st.decisions;
  if (st.checked.length) out.checked = [...new Set(st.checked)].sort();
  if (st.notes.length) out.notes = st.notes;
  const f = join(dir, "state.json");
  const tmp = `${f}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(out, null, 2) + "\n");
  renameSync(tmp, f);
}
