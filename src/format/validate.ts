import type { Manifest } from "./manifest.ts";
import { type Coverage, type Finding, coverage, indexHunks, placementLines, placementSize } from "./refs.ts";
import { LIMITS, type Story, type StoryNode, StorySchema } from "./story.ts";

export type { Finding } from "./refs.ts";

/** Line count of a file at head, or null when the path does not exist there. */
export type LineCount = (path: string) => number | null;

type Placement = Coverage["placements"][number];

export type Validation = { story: Story | null; findings: Finding[] };

export const pointer = (path: PropertyKey[]) => path.map((p) => "/" + String(p).replace(/~/g, "~0").replace(/\//g, "~1")).join("");

/** E_STALE_DIFF for each field of a file's `diff` that differs from the review directory. */
export function staleDiff(diff: Story["diff"], m: Manifest): Finding[] {
  const out: Finding[] = [];
  for (const k of ["base", "head", "manifest"] as const) {
    const want = k === "manifest" ? m.hash : m[k];
    if (diff[k] !== want) {
      out.push({ code: "E_STALE_DIFF", pointer: `/diff/${k}`, message: `diff.${k} is ${diff[k]}, but this review directory has ${want}; copy it from manifest.json` });
    }
  }
  return out;
}

export const isError = (f: Finding) => f.code.startsWith("E_");

export function validateStory(input: unknown, m: Manifest, lineCount: LineCount): Validation {
  const parsed = StorySchema.safeParse(input);
  if (!parsed.success) {
    return {
      story: null,
      findings: parsed.error.issues.map((i) => ({ code: "E_SCHEMA", pointer: pointer(i.path), message: i.message + " (see story.schema.json)" })),
    };
  }
  const story = parsed.data;
  const out: Finding[] = staleDiff(story.diff, m);

  const seenConcern = new Set<string>();
  story.concerns.forEach((c, i) => {
    if (seenConcern.has(c.id)) out.push({ code: "E_DUP_ID", pointer: `/concerns/${i}/id`, message: `concern ID "${c.id}" is used twice; give each concern its own ID` });
    seenConcern.add(c.id);
  });
  const nodes = new Map<string, number>();
  story.nodes.forEach((n, i) => {
    if (nodes.has(n.id)) out.push({ code: "E_DUP_ID", pointer: `/nodes/${i}/id`, message: `node ID "${n.id}" is used twice; give each node its own ID` });
    else nodes.set(n.id, i);
  });

  const idx = indexHunks(m);
  const cov = coverage(story, m, idx);
  out.push(...cov.findings);
  if (cov.uncovered.length) {
    const list = cov.uncovered.map((u) => (u.range ? `${u.hunk.id} lines ${u.range[0]}-${u.range[1]}` : u.hunk.id) + ` (${u.file.path})`);
    const shown = list.slice(0, 30).join(", ") + (list.length > 30 ? `, and ${list.length - 30} more` : "");
    out.push({ code: "E_NOT_PLACED", pointer: "/nodes", message: `changed lines are in no node and not in unplaced: ${shown}; add them to a node, or to unplaced with a reason` });
  }

  const membership = new Map<string, number>();
  story.concerns.forEach((c, i) => {
    c.steps.forEach((st, j) => {
      st.nodes.forEach((id, k) => {
        const p = `/concerns/${i}/steps/${j}/nodes/${k}`;
        if (!nodes.has(id)) out.push({ code: "E_NODE_CONCERN", pointer: p, message: `step "${st.title}" of concern "${c.id}" lists node "${id}", which does not exist` });
        else if (membership.has(id)) out.push({ code: "E_NODE_CONCERN", pointer: p, message: `node "${id}" is listed in more than one step; each node belongs to exactly one step of one concern` });
        membership.set(id, (membership.get(id) ?? 0) + 1);
      });
    });
  });
  story.nodes.forEach((n, i) => {
    if (!membership.has(n.id)) out.push({ code: "E_NODE_CONCERN", pointer: `/nodes/${i}`, message: `node "${n.id}" is in no step; add it to the nodes list of exactly one step` });
  });

  story.nodes.forEach((n, i) => {
    const p = `/nodes/${i}`;
    const hasHunks = !!n.hunks?.length, hasRefs = !!n.refs?.length;
    if (n.kind === "context") {
      if (hasHunks) out.push({ code: "E_NODE_SHAPE", pointer: `${p}/hunks`, message: `context node "${n.id}" has hunks; context nodes show unchanged code via refs only` });
      if (!hasRefs) out.push({ code: "E_NODE_SHAPE", pointer: p, message: `context node "${n.id}" has no refs; add refs [{ file, lines }] at head` });
      n.refs?.forEach((r, j) => {
        const count = lineCount(r.file);
        const [a, b] = r.lines.split("-").map(Number) as [number, number];
        if (count === null) out.push({ code: "E_REF_RANGE", pointer: `${p}/refs/${j}/file`, message: `"${r.file}" does not exist at head` });
        else if (a > b || b > count) out.push({ code: "E_REF_RANGE", pointer: `${p}/refs/${j}/lines`, message: `lines ${r.lines} is outside "${r.file}", which has ${count} lines at head` });
      });
    } else {
      if (hasRefs) out.push({ code: "E_NODE_SHAPE", pointer: `${p}/refs`, message: `node "${n.id}" is kind ${n.kind}; only context nodes have refs. Use a separate context node` });
      if (!hasHunks) out.push({ code: "E_NODE_SHAPE", pointer: p, message: `node "${n.id}" has no hunks; every non-context node shows changed code` });
    }
  });

  const byNode = new Map<string, typeof cov.placements>();
  for (const pl of cov.placements) {
    if (!("node" in pl.owner)) continue;
    const list = byNode.get(pl.owner.node) ?? [];
    list.push(pl);
    byNode.set(pl.owner.node, list);
  }

  story.nodes.forEach((n, i) => {
    const pls = byNode.get(n.id) ?? [];
    const size = pls.reduce((s, pl) => s + placementSize(pl), 0);
    const splittable = pls.find((pl) => pl.hunk.kind === "add" || pl.hunk.kind === "del");
    if (size > LIMITS.largeNode && splittable) {
      out.push({ code: "W_NODE_LARGE", pointer: `/nodes/${i}`, message: `node "${n.id}" has ${size} changed lines; split ${splittable.hunk.id} with "lines" into nodes a reader can hold in mind` });
    }
  });

  story.edges.forEach((e, i) => {
    const ends = [["from", e.from], ["to", e.to]] as const;
    for (const [k, end] of ends) {
      const p = `/edges/${i}/${k}`;
      const id = typeof end === "string" ? end : end.node;
      const ni = nodes.get(id);
      if (ni === undefined) {
        out.push({ code: "E_EDGE_NODE", pointer: typeof end === "string" ? p : `${p}/node`, message: `edge ${k} names node "${id}", which does not exist` });
        continue;
      }
      if (typeof end === "string") continue;
      const fail = anchorFailure(story.nodes[ni]!, byNode.get(id) ?? [], end.file, end.line, end.side ?? "new");
      if (fail) out.push({ code: "E_EDGE_ANCHOR", pointer: `${p}/line`, message: `${fail}; anchor on a line the node shows, or drop the anchor` });
    }
    if (e.kind === "uses" || e.kind === "flow") {
      const a = typeof e.from !== "string", b = typeof e.to !== "string";
      if (a !== b) {
        const bare = a ? "to" : "from";
        out.push({
          code: "W_EDGE_UNANCHORED", pointer: `/edges/${i}/${bare}`,
          message: `${e.kind} edge is anchored on one end only; if node "${typeof e[bare] === "string" ? e[bare] : ""}" shows the definition or entry line this reaches, anchor "${bare}" there too`,
        });
      }
    }
  });

  story.nodes.forEach((n, i) => {
    n.attention?.forEach((a, j) => {
      if (typeof a === "string") return;
      const fail = anchorFailure(n, byNode.get(n.id) ?? [], a.file, a.line, a.side ?? "new");
      if (fail) out.push({ code: "E_ATTENTION_ANCHOR", pointer: `/nodes/${i}/attention/${j}/line`, message: `${fail}; anchor on a line the node shows, or write the item as a plain string` });
    });
  });

  return { story, findings: out };
}

/**
 * Whether a node shows `file:line` on `side`: a context node inside one of its refs (new side only), any other node
 * inside the lines of one of its placements. Returns the reason it does not, or null.
 */
function anchorFailure(node: StoryNode, pls: Placement[], file: string, line: number, side: "old" | "new"): string | null {
  const ok = node.kind === "context"
    ? side === "new" && !!node.refs?.some((r) => {
      const [a, b] = r.lines.split("-").map(Number) as [number, number];
      return r.file === file && line >= a && line <= b;
    })
    : pls.some((pl) => {
      if (pl.file.path !== file) return false;
      const r = placementLines(pl, side);
      return !!r && line >= r[0] && line <= r[1];
    });
  if (ok) return null;
  const what = node.kind === "context" ? "inside its refs" : `${side === "new" ? "an added" : "a deleted"} line of its hunks`;
  return `${file}:${line} (${side}) is not ${what} in node "${node.id}"`;
}
