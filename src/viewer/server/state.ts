import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function readState(dir: string): string[] {
  const f = join(dir, "state.json");
  if (!existsSync(f)) return [];
  try {
    const v = JSON.parse(readFileSync(f, "utf8")) as { reviewed?: unknown };
    return Array.isArray(v.reviewed) ? v.reviewed.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

/** Writes through a temp file and rename, so a crash never leaves a torn state.json. */
export function writeState(dir: string, reviewed: string[]) {
  const f = join(dir, "state.json");
  const tmp = `${f}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ reviewed: [...new Set(reviewed)].sort() }, null, 2) + "\n");
  renameSync(tmp, f);
}
