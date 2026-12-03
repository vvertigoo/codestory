import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepare } from "../src/cli/prepare.ts";
import { loadReview, loadStory, type Review } from "../src/format/review.ts";
import type { Story } from "../src/format/story.ts";
import { layoutConcern, MAX_COL, packRows } from "../src/viewer/server/layout.ts";
import { startServer } from "../src/viewer/server/server.ts";
import { Source } from "../src/viewer/server/source.ts";
import { buildView, fileRowsFor } from "../src/viewer/server/view.ts";
import type { ViewData } from "../src/viewer/types.ts";
import { demoRepo, demoStoryTemplate, edgeRepo, fillStory, git, type TempRepo } from "./helpers/repo.ts";

describe("layout", () => {
  test("columns follow reading-order depth; edges never point backwards", () => {
    const nodes = ["a", "b", "c", "d", "e"];
    const edges: [string, string][] = [["c", "a"], ["b", "c"], ["e", "d"]];
    const cols = layoutConcern(nodes, edges);
    expect(cols.flat().sort()).toEqual(nodes);
    const col = (n: string) => cols.findIndex((c) => c.includes(n));
    for (const [x, y] of edges) {
      const [early, late] = nodes.indexOf(x) < nodes.indexOf(y) ? [x, y] : [y, x];
      expect(col(early)).toBeLessThan(col(late));
    }
  });
  test("splits tall columns and packs rows of at most 4 columns", () => {
    const cols = layoutConcern(["a", "b", "c", "d", "e", "f", "g"], []);
    expect(cols).toEqual([["a", "b", "c"], ["d", "e", "f"], ["g"]]);
    expect(cols.every((c) => c.length <= MAX_COL)).toBe(true);
    const g = (id: string, n: number) => ({ id, cols: Array(n).fill(0) });
    expect(packRows([g("x", 3), g("y", 1), g("z", 2), g("w", 5), g("u", 1)])).toEqual([["x", "y"], ["z"], ["w"], ["u"]]);
  });
});

describe("view", () => {
  let r: TempRepo & { base: string; head: string };
  let rev: Review;
  let story: Story;
  beforeAll(() => {
    r = demoRepo();
    rev = loadReview(prepare(r.dir, r.base, r.head));
    writeFileSync(join(rev.dir, "story.json"), fillStory(demoStoryTemplate(), { base: r.base, head: r.head, manifest: rev.manifest.hash }));
    const s = loadStory(rev);
    if (!s.present || !s.story) throw new Error("demo story did not load");
    story = s.story;
  });
  afterAll(() => r.cleanup());

  async function view(st: Story | null, findings: { code: string; pointer: string; message: string }[] = []) {
    const src = new Source(rev.repo, rev.manifest);
    await src.loadAll();
    if (st) await src.loadHead(st.nodes.flatMap((n) => (n.refs ?? []).map((x) => x.file)));
    return { v: buildView({ manifest: rev.manifest, story: st, findings, reviewed: [], src }), src };
  }

  /** Every changed line is inside a block of a card that can mark its key (or in a folded lazy file). */
  function assertReachable(v: ViewData, input: Parameters<typeof fileRowsFor>[0]) {
    let adds = 0, dels = 0;
    for (const f of rev.manifest.files) {
      const holders = v.cards.flatMap((c) => c.files.filter((x) => x.path === f.path).map((x) => ({ c, x })));
      expect(holders.length).toBeGreaterThan(0);
      if (!f.hunks.length) continue;
      const lazy = f.flags.includes("generated") || f.flags.includes("large");
      if (lazy) { adds += holders.reduce((s, h) => s + h.x.adds, 0); dels += holders.reduce((s, h) => s + h.x.dels, 0); continue; }
      const total = holders[0]!.x.total;
      const rows = fileRowsFor(input, f.path, 0, total - 1)!;
      rows.forEach((row, i) => {
        if (row[0] === " " || row[0] === "~") return;
        if (row[0] === "+") adds++; else dels++;
        const ok = holders.some(({ c, x }) => c.markKeys.includes(row[4]!) && x.blocks.some((b) => i >= b.s && i <= b.e));
        if (!ok) throw new Error(`${f.path} row ${i} (${row[4]}) is not reachable`);
      });
    }
    expect([adds, dels]).toEqual([v.pr.adds, v.pr.dels]);
  }

  test("story mode: tour order, groups, arrows, every changed line reachable", async () => {
    const { v, src } = await view(story);
    expect(v.banner).toBeUndefined();
    expect(v.order).toEqual(["overview", "session", "limiter", "login", "tests", "config", "rename", "ttl", "x:0"]);
    expect(v.groupRows.flat()).toEqual(["rate-limit", "logger-rename", "session-ttl", "unaccounted"]);
    expect(v.arrows).toHaveLength(story.edges.length);
    expect([v.pr.adds, v.pr.dels]).toEqual([412, 47]);
    assertReachable(v, { manifest: rev.manifest, story, findings: [], src });
  });

  test("plain mode without a story covers every file", async () => {
    const { v, src } = await view(null);
    expect(v.banner).toBeUndefined();
    expect(v.groups.map((g) => g.id)).toEqual(["unaccounted"]);
    assertReachable(v, { manifest: rev.manifest, story: null, findings: [], src });
  });

  test("a story with errors falls back to plain mode with an error banner", async () => {
    const bad = [{ code: "E_HUNK_UNKNOWN", pointer: "/nodes/1/hunks/0", message: "x" }];
    const { v } = await view(story, bad);
    expect(v.banner?.level).toBe("error");
    expect(v.cards.every((c) => c.id === "overview" || c.id.startsWith("f:"))).toBe(true);
  });

  test("unplaced-only gaps keep story mode and list uncovered code", async () => {
    const st = structuredClone(story);
    st.unplaced = [];
    const { v, src } = await view(st, [{ code: "E_NOT_PLACED", pointer: "/nodes", message: "x" }]);
    expect(v.cards.some((c) => c.id === "u:bun.lock")).toBe(true);
    assertReachable(v, { manifest: rev.manifest, story: st, findings: [], src });
  });
});

describe("whitespace-only changes", () => {
  test("read as context marked ~ with head's text, and are not counted", async () => {
    const r = edgeRepo();
    try {
      const rev = loadReview(prepare(r.dir, r.base, r.head));
      expect(readFileSync(join(rev.dir, "diff.txt"), "utf8")).toContain("ctx     2     2 |     int b;");
      const src = new Source(rev.repo, rev.manifest);
      await src.loadAll();
      const input = { manifest: rev.manifest, story: null, findings: [], reviewed: [], src };
      const v = buildView(input);
      const fileOf = (p: string) => v.cards.flatMap((c) => c.files).find((f) => f.path === p)!;
      expect(fileOf("ws-only.c")).toMatchObject({ note: "whitespace", ws: 2, adds: 0, dels: 0 });
      expect(fileOf("ws-mixed.c")).toMatchObject({ ws: 1, adds: 2, dels: 1 });
      const rows = fileRowsFor(input, "ws-mixed.c", 0, 99)!;
      expect(rows.map((x) => x[0] + x[3].map((t) => t[1]).join(""))).toEqual([
        " int a;", "~    int b;", "-\tint c;", "+    int c2;", " int d;", "+int e;",
      ]);
    } finally { r.cleanup(); }
  });
});

describe("server", () => {
  let r: TempRepo & { base: string; head: string };
  let dir: string;
  beforeAll(() => { r = demoRepo(); dir = prepare(r.dir, r.base, r.head); });
  afterAll(() => r.cleanup());

  test("rejects foreign Host headers", async () => {
    const s = await startServer(dir, 0);
    try {
      const get = (host: string) => fetch(`${s.url}api/view`, { headers: { host } }).then((x) => x.status);
      expect(await get("evil.example")).toBe(403);
      expect(await get(`evil.example:${s.port}`)).toBe(403);
      expect(await get(`localhost:${s.port}`)).toBe(200);
      expect(await get(`127.0.0.1:${s.port}`)).toBe(200);
    } finally { s.stop(); }
  });

  test("review state survives a restart", async () => {
    let s = await startServer(dir, 0);
    try {
      const put = await fetch(`${s.url}api/state`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ reviewed: ["H22", "H17"] }) });
      expect(put.ok).toBe(true);
    } finally { s.stop(); }
    s = await startServer(dir, 0);
    try {
      const v = (await (await fetch(`${s.url}api/view`)).json()) as ViewData;
      expect([...v.reviewed].sort()).toEqual(["H17", "H22"]);
    } finally { s.stop(); }
  });

  test("rows endpoint serves an inclusive range", async () => {
    const s = await startServer(dir, 0);
    try {
      const rows = (await (await fetch(`${s.url}api/rows?path=src/auth/login.ts&from=0&to=4`)).json()) as unknown[];
      expect(rows).toHaveLength(5);
    } finally { s.stop(); }
  });
});

describe("prepare", () => {
  test("is idempotent and appends the exclude entry once", () => {
    const r = demoRepo();
    try {
      const a = prepare(r.dir, r.base, r.head);
      const first = readFileSync(join(a, "manifest.json"), "utf8");
      rmSync(join(a, "PROMPT.md"));
      const b = prepare(r.dir, r.base, r.head);
      expect(b).toBe(a);
      expect(readFileSync(join(b, "manifest.json"), "utf8")).toBe(first);
      expect(readFileSync(join(b, "PROMPT.md"), "utf8")).toContain(r.base);
      const exclude = readFileSync(join(r.dir, git(r.dir, ["rev-parse", "--git-path", "info/exclude"]).trim()), "utf8");
      expect(exclude.split("\n").filter((l) => l === ".codestory/")).toHaveLength(1);
      expect(git(r.dir, ["status", "--porcelain"])).toBe("");
    } finally { r.cleanup(); }
  });
});
