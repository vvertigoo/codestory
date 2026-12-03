import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepare } from "../src/cli/prepare.ts";
import { validate } from "../src/cli/validate.ts";
import { loadReport, loadReview, loadStory, type ReportLoad, type Review } from "../src/format/review.ts";
import type { Story } from "../src/format/story.ts";
import { packRows } from "../src/viewer/server/layout.ts";
import { startServer } from "../src/viewer/server/server.ts";
import { changedSpans } from "../src/viewer/server/intraline.ts";
import { Source } from "../src/viewer/server/source.ts";
import { parsePatch, patchState, readState } from "../src/viewer/server/state.ts";
import { wrapupMarkdown } from "../src/viewer/client/wrapup.ts";
import { buildSnapshot, buildView, fileRowsFor, joinChecks } from "../src/viewer/server/view.ts";
import type { Row, State, ViewData } from "../src/viewer/types.ts";

const EMPTY: State = { reviewed: [], decisions: {}, checked: [], notes: [] };
import { demoRepo, demoReviewTemplate, demoStoryTemplate, edgeRepo, fillStory, git, type TempRepo } from "./helpers/repo.ts";

describe("layout", () => {
  test("packs groups into rows of at most 4 columns; a wider group gets a row of its own", () => {
    const g = (id: string, n: number) => ({ id, cols: Array(n).fill(0) });
    expect(packRows([g("x", 3), g("y", 1), g("z", 2), g("w", 5), g("u", 1)])).toEqual([["x", "y"], ["z"], ["w"], ["u"]]);
  });
});

describe("view", () => {
  let r: TempRepo & { base: string; head: string };
  let rev: Review;
  let story: Story;
  let report: ReportLoad;
  beforeAll(() => {
    r = demoRepo();
    rev = loadReview(prepare(r.dir, r.base, r.head));
    writeFileSync(join(rev.dir, "story.json"), fillStory(demoStoryTemplate(), { base: r.base, head: r.head, manifest: rev.manifest.hash }));
    const s = loadStory(rev);
    if (!s.present || !s.story) throw new Error("demo story did not load");
    story = s.story;
    writeFileSync(join(rev.dir, "review.json"), fillStory(demoReviewTemplate(), { base: r.base, head: r.head, manifest: rev.manifest.hash }));
    report = loadReport(rev);
  });
  afterAll(() => r.cleanup());

  async function view(st: Story | null, findings: { code: string; pointer: string; message: string }[] = [], rep: ReportLoad = { present: false }, state: State = EMPTY) {
    const src = new Source(rev.repo, rev.manifest);
    await src.loadAll();
    if (st) await src.loadHead(st.nodes.flatMap((n) => (n.refs ?? []).map((x) => x.file)));
    return { v: buildView({ manifest: rev.manifest, story: st, findings, report: rep, state, src }), src };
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

  test("story mode: one column per step in tour order, arrows, every changed line reachable", async () => {
    const { v, src } = await view(story);
    expect(v.banner).toBeUndefined();
    expect(v.order).toEqual(["overview", "login", "session", "limiter", "tests", "config", "rename", "ttl", "x:0"]);
    for (const c of story.concerns) {
      expect(v.groups.find((g) => g.id === c.id)!.cols.map((col) => col.cards)).toEqual(c.steps.map((s) => s.nodes));
    }
    expect(v.groups.flatMap((g) => g.cols.map((col) => col.step?.n))).toEqual([1, 2, 3, 4, 5, undefined]);
    const second = story.concerns[0]!.steps[1]!;
    expect(v.groups[0]!.cols[1]!.step).toEqual({ n: 2, title: second.title, text: second.text });
    expect(v.groupRows.flat()).toEqual(["rate-limit", "logger-rename", "session-ttl", "unaccounted"]);
    expect(v.arrows).toHaveLength(story.edges.length);
    expect([v.pr.adds, v.pr.dels]).toEqual([412, 47]);
    assertReachable(v, { manifest: rev.manifest, story, findings: [], src });
  });

  test("plain mode without a story covers every file", async () => {
    const { v, src } = await view(null);
    expect(v.banner).toBeUndefined();
    expect(v.groups.map((g) => g.id)).toEqual(["unaccounted"]);
    expect(v.groups[0]!.cols.every((col) => !col.step)).toBe(true);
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

  /** Card id by note id; throws when a note is on more than one card. */
  function noteCards(v: ViewData) {
    const out: Record<string, string> = {};
    for (const c of v.cards) for (const n of c.notes) {
      if (out[n.id]) throw new Error(`${n.id} is on ${out[n.id]} and ${c.id}`);
      out[n.id] = c.id;
    }
    return out;
  }

  test("review notes: each on the one card that shows its lines, after the last of them", async () => {
    const { v, src } = await view(story, [], report);
    expect(noteCards(v)).toEqual({ n0: "limiter", n1: "rename", n2: "x:0" });
    const card = (id: string) => v.cards.find((c) => c.id === id)!;
    const n0 = card("limiter").notes[0]!;
    expect(n0).toMatchObject({ priority: 1, basis: "reproduced", path: "src/auth/rate-limiter.ts", lines: [58, 61], side: "new" });
    expect(fileRowsFor({ manifest: rev.manifest, story, findings: [], src }, n0.path, n0.row, n0.row)![0]![2]).toBe(61);
    // A mechanical card stays folded with its finding inside a loaded block, which the viewer shows on its own;
    // a lazy file has no rows and the note has no row.
    const rename = card("rename"), n1 = rename.notes[0]!;
    const users = rename.files.find((f) => f.path === n1.path)!;
    expect(rename.folded).toBe(true);
    expect(users.blocks.some((b) => b.s <= n1.row && n1.row <= b.e)).toBe(true);
    expect(users.segments.some((s) => s.s <= n1.row && n1.row < s.s + s.rows.length)).toBe(true);
    expect(card("x:0")).toMatchObject({ folded: true, notes: [{ row: -1 }] });
    expect(v.review).toMatchObject({ state: "ok", verdict: "incorrect", notes: ["n0", "n2", "n1"] });
    expect(v.review).toMatchObject({
      checks: [
        { kind: "introduced", command: "bun test test/auth", notes: ["rate-limiter.test.ts: my added boundary case fails, the 6 existing cases pass"] },
        { kind: "unverified", command: "bun test test/e2e", notes: ["needs a running Redis"] },
      ],
      passed: ["bun run check"],
    });
    expect(v.order).toEqual(["overview", "login", "session", "limiter", "tests", "config", "rename", "ttl", "x:0"]);
  });

  test("finding and attention keys are distinct and the same on another build", async () => {
    const keys = (v: ViewData) => v.cards.flatMap((c) => [...c.notes.map((n) => n.key), ...c.attention.map((a) => a.key)]);
    const a = keys((await view(story, [], report)).v), b = keys((await view(story, [], report)).v);
    expect(a.length).toBeGreaterThan(3);
    expect(new Set(a).size).toBe(a.length);
    expect(b).toEqual(a);
  });

  test("an anchored attention item gets the row of its line; a string item has none", async () => {
    const { v, src } = await view(story, [], report);
    const lim = v.cards.find((c) => c.id === "limiter")!;
    const a = lim.attention[0]!;
    const p1 = lim.notes.find((n) => n.priority === 1)!;
    expect([a.path, a.side, a.line, a.row]).toEqual(["src/auth/rate-limiter.ts", "new", 61, p1.row]);
    expect(src.file(a.path!)!.rows[a.row!]!.new).toBe(61);
    expect((await view(story, [], report)).v.cards.find((c) => c.id === "limiter")!.attention[0]!.key).toBe(a.key);
    const plain = structuredClone(story);
    plain.nodes.find((n) => n.id === "limiter")!.attention = [a.text];
    plain.nodes.find((n) => n.id === "session")!.attention = [{ text: "x", file: "src/auth/session.ts", line: 40 }];
    const w = (await view(plain, [], report)).v;
    const s0 = w.cards.find((c) => c.id === "limiter")!.attention[0]!;
    expect(s0.key).not.toBe(a.key);
    expect([s0.path, s0.row]).toEqual([undefined, undefined]);
    const ctx = w.cards.find((c) => c.id === "session")!;
    const b = ctx.files[0]!.blocks[0]!;
    expect(ctx.attention[0]!.row).toBeGreaterThanOrEqual(b.s);
    expect(ctx.attention[0]!.row).toBeLessThanOrEqual(b.e);
    const snap = buildSnapshot({ manifest: rev.manifest, story, findings: [], report, src });
    expect(snap.view.cards.find((c) => c.id === "limiter")!.attention).toEqual([a]);
  });

  test("a reader's note on a changed line is on the one card that shows it, in story and plain modes", async () => {
    const { src } = await view(story);
    const path = "src/auth/login.ts";
    const total = (await view(story)).v.cards.flatMap((c) => c.files).find((f) => f.path === path)!.total;
    const rows = fileRowsFor({ manifest: rev.manifest, story, findings: [], src }, path, 0, total - 1)!;
    const row = rows.findIndex((x) => x[0] === "+");
    const line = rows[row]![2] as number;
    const state: State = { ...EMPTY, notes: [{ id: "abcd1234", path, side: "new", line, text: "why?" }] };
    for (const st of [story, null]) {
      const { v } = await view(st, [], report, state);
      const holders = v.cards.filter((c) => c.reader.length);
      expect(holders).toHaveLength(1);
      expect(holders[0]!.reader).toEqual([{ id: "abcd1234", path, side: "new", line, text: "why?", row }]);
    }
    // An unchanged line is on no card.
    const ctx = rows.findIndex((x) => x[0] === " ");
    const off: State = { ...EMPTY, notes: [{ id: "abcd5678", path, side: "new", line: rows[ctx]![2] as number, text: "x" }] };
    expect((await view(story, [], report, off)).v.cards.some((c) => c.reader.length)).toBe(false);
    const snap = buildSnapshot({ manifest: rev.manifest, story, findings: [], report, src });
    expect([snap.view.decisions, snap.view.checked, snap.view.cards.some((c) => c.reader.length)]).toEqual([{}, [], false]);
  });

  test("checks: one fact per command, or its runs as written when it ran more than once on a side", () => {
    const run = (command: string, at: "head" | "base", result: "pass" | "fail" | "not-run", note?: string) => ({ command, at, result, ...(note ? { note } : {}) });
    expect(joinChecks([])).toEqual({ checks: [], passed: [] });
    expect(joinChecks([
      run("lint", "head", "pass", "2 warnings"), run("unit", "head", "fail", "x"), run("unit", "base", "fail", "y"),
      run("e2e", "head", "fail", "z"), run("twice", "head", "pass"), run("twice", "head", "fail", "flaky"), run("twice", "base", "pass"),
      run("base-only", "base", "pass"), run("fmt", "head", "pass"),
    ])).toEqual({
      checks: [
        { kind: "fails-head", command: "e2e", notes: ["z"] },
        { kind: "already", command: "unit", notes: ["x", "y"] },
        { kind: "fail", command: "twice", at: "head", notes: ["flaky"] },
        { kind: "pass", command: "lint", notes: ["2 warnings"] },
        { kind: "pass", command: "twice", at: "head", notes: [] },
        { kind: "pass", command: "twice", at: "base", notes: [] },
        { kind: "pass", command: "base-only", at: "base", notes: [] },
      ],
      passed: ["fmt"],
    });
  });

  test("changed spans: the differing stretch of a replaced pair, cut at word boundaries", () => {
    const marked = (a: string, b: string) => {
      const sp = changedSpans(a, b);
      return sp && [sp[0] && a.slice(...sp[0]), sp[1] && b.slice(...sp[1])];
    };
    expect(marked("export function makeLoginHandler({ users }: LoginDeps) {", "export function makeLoginHandler({ users, limiter }: LoginDeps) {")).toEqual([null, ", limiter"]);
    expect(marked("    log.warn('user not found', { id });", "\tlogger.warn('user not found', { id });")).toEqual(["log", "logger"]);
    expect(marked("  return a + 1;", "  return a + 2;")).toEqual(["1", "2"]);
    expect(marked("    // TODO(security): rate-limit failed attempts", "    const limitKey = `${clientAddress(req)}|${email}`;")).toBeNull();
    expect(marked("  x = 1;", "      x = 1;")).toBeNull();
    expect(marked("", "x")).toBeNull();
  });

  test("rows carry the changed span and the add-hunk flag, in the viewer and in the export alike", async () => {
    const { src } = await view(story, [], report);
    const input = { manifest: rev.manifest, story, findings: [], src };
    const em = (row: Row) => row[3].filter((t) => t[2]).map((t) => t[1]).join("");
    const text = (row: Row) => row[3].map((t) => t[1]).join("");
    const login = fileRowsFor(input, "src/auth/login.ts", 0, 9999)!;
    const pair = login.filter((x) => x[0] !== " " && text(x).includes("makeLoginHandler"));
    expect(pair.map((x) => [x[0], em(x), x[5]])).toEqual([["-", "", undefined], ["+", ", limiter", undefined]]);
    expect(text(pair[1]!)).toBe("export function makeLoginHandler({ users, limiter }: LoginDeps) {");
    // Unrelated lines paired by position get no span.
    expect(em(login.find((x) => text(x).includes("const limitKey"))!)).toBe("");
    // Pure additions inside a changed file, and every line of a new file.
    expect(login.find((x) => text(x).includes("await limiter.reset"))![5]).toBe(1);
    const limiter = fileRowsFor(input, "src/auth/rate-limiter.ts", 0, 9999)!;
    expect(limiter.length > 0 && limiter.every((x) => x[0] === "+" && x[5] === 1)).toBe(true);
    expect(buildSnapshot({ ...input, report }).rows["src/auth/login.ts"]).toEqual(login);
  });

  test("review notes in plain mode and on a card outside the story", async () => {
    // Plain cards hold one file each.
    const files = (v: ViewData) => Object.fromEntries(Object.entries(noteCards(v)).map(([n, id]) => [n, v.cards.find((c) => c.id === id)!.files.map((f) => f.path)]));
    const plain = { n0: ["src/auth/rate-limiter.ts"], n1: ["src/api/users.ts"], n2: ["bun.lock"] };
    expect(files((await view(null, [], report)).v)).toEqual(plain);
    expect(files((await view(story, [{ code: "E_HUNK_UNKNOWN", pointer: "/nodes/1/hunks/0", message: "x" }], report)).v)).toEqual(plain);
    const st = structuredClone(story);
    st.nodes.find((n) => n.id === "limiter")!.hunks = [];
    const { v } = await view(st, [{ code: "E_NOT_PLACED", pointer: "/nodes", message: "x" }], report);
    expect(noteCards(v)).toMatchObject({ n0: "u:src/auth/rate-limiter.ts", n1: "rename" });
  });

  test("no review and an invalid review draw no note and change nothing else", async () => {
    const none = (await view(story)).v;
    expect(none.review).toEqual({ state: "none" });
    expect(none.cards.every((c) => c.notes.length === 0)).toBe(true);
    if (!report.present) throw new Error("demo review did not load");
    const bad: ReportLoad = { ...report, findings: [{ code: "E_VERDICT", pointer: "/verdict", message: "x" }] };
    const invalid = (await view(story, [], bad)).v;
    expect(invalid.review).toEqual({ state: "invalid", errors: ["E_VERDICT /verdict: x"] });
    expect({ ...invalid, review: null }).toEqual({ ...none, review: null });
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
      const input = { manifest: rev.manifest, story: null, findings: [], report: { present: false as const }, state: EMPTY, src };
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

  test("decisions, checks and notes persist; a bad patch answers 400 and changes nothing", async () => {
    let s = await startServer(dir, 0);
    const put = (body: unknown) => fetch(`${s.url}api/state`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const note = { path: "src/auth/login.ts", side: "new", line: 3, text: "a note" };
    try {
      expect((await put({ decisions: { k1: "agree" }, checked: { a1: true }, notes: { abcd1234: note } })).ok).toBe(true);
      const before = readFileSync(join(dir, "state.json"), "utf8");
      const bad = await put({ verdict: "x" });
      expect(bad.status).toBe(400);
      expect(((await bad.json()) as { error: string }).error).toContain("verdict");
      expect((await put({ notes: { abcd1234: { ...note, text: "x".repeat(1001) } } })).status).toBe(400);
      expect(readFileSync(join(dir, "state.json"), "utf8")).toBe(before);
    } finally { s.stop(); }
    s = await startServer(dir, 0);
    try {
      const v = (await (await fetch(`${s.url}api/view`)).json()) as ViewData;
      expect(v.decisions).toEqual({ k1: "agree" });
      expect(v.checked).toEqual(["a1"]);
    } finally { s.stop(); }
  });

  test("an anchored attention item stays checked after a restart", async () => {
    const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as { hash: string };
    writeFileSync(join(dir, "story.json"), fillStory(demoStoryTemplate(), { base: r.base, head: r.head, manifest: m.hash }));
    let s = await startServer(dir, 0);
    let key = "";
    try {
      const v = (await (await fetch(`${s.url}api/view`)).json()) as ViewData;
      const a = v.cards.find((c) => c.id === "limiter")!.attention[0]!;
      expect(a.line).toBe(61);
      key = a.key;
      expect((await fetch(`${s.url}api/state`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ checked: { [key]: true } }) })).ok).toBe(true);
    } finally { s.stop(); }
    s = await startServer(dir, 0);
    try {
      expect(((await (await fetch(`${s.url}api/view`)).json()) as ViewData).checked).toContain(key);
    } finally { s.stop(); rmSync(join(dir, "story.json")); }
  });

  test("rows endpoint serves an inclusive range", async () => {
    const s = await startServer(dir, 0);
    try {
      const rows = (await (await fetch(`${s.url}api/rows?path=src/auth/login.ts&from=0&to=4`)).json()) as unknown[];
      expect(rows).toHaveLength(5);
    } finally { s.stop(); }
  });

  test("the view carries review.json once it is written", async () => {
    const s = await startServer(dir, 0);
    const file = join(dir, "review.json");
    try {
      const state = async () => ((await (await fetch(`${s.url}api/view`)).json()) as ViewData).review.state;
      expect(await state()).toBe("none");
      const m = loadReview(dir).manifest;
      writeFileSync(file, fillStory(demoReviewTemplate(), { base: r.base, head: r.head, manifest: m.hash }));
      expect(await state()).toBe("ok");
      writeFileSync(file, "{}");
      expect(await state()).toBe("invalid");
    } finally { s.stop(); rmSync(file, { force: true }); }
  });
});

const ADD_HEAD = /git worktree add --detach \S+\/head /;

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

  test("writes the review prompt and schema, with or without the run section", () => {
    const r = demoRepo();
    try {
      const dir = prepare(r.dir, r.base, r.head);
      const read = (name: string) => readFileSync(join(dir, name), "utf8");
      const first = Object.fromEntries(["REVIEW.md", "review.schema.json", "PROMPT.md", "story.schema.json", "manifest.json", "diff.txt"].map((n) => [n, read(n)]));
      expect(first["REVIEW.md"]).toMatch(ADD_HEAD);
      expect(first["REVIEW.md"]).toContain(`codestory validate ${dir} --review`);
      expect(first["REVIEW.md"]).not.toMatch(/\{\{|<!--/);
      expect(JSON.parse(first["review.schema.json"]!).title).toBe("codestory review (review.json)");
      prepare(r.dir, r.base, r.head);
      for (const [name, text] of Object.entries(first)) expect(read(name)).toBe(text);
      prepare(r.dir, r.base, r.head, { run: false });
      const noRun = read("REVIEW.md");
      expect(noRun).toContain("by reading only");
      expect(noRun).not.toMatch(/worktree|\{\{|<!--/);
      for (const name of ["PROMPT.md", "story.schema.json", "manifest.json", "diff.txt", "review.schema.json"]) expect(read(name)).toBe(first[name]!);
    } finally { r.cleanup(); }
  });

  test("a linked worktree that is clean at head is reviewed in place; any other checkout gets a head worktree", () => {
    const r = demoRepo();
    const wt = `${r.dir}-wt`;
    try {
      git(r.dir, ["worktree", "add", "-q", "--detach", wt, r.head]);
      const review = (cwd: string, run = true) => readFileSync(join(prepare(cwd, r.base, r.head, { run }), "REVIEW.md"), "utf8");
      const here = review(wt);
      expect(here).toContain("Do not create another worktree for head");
      expect(here).not.toMatch(ADD_HEAD);
      expect(here).toMatch(/git worktree add --detach \S+\/base /);
      expect(here).not.toMatch(/\{\{|<!--/);
      // The review directory prepare has just written does not make the worktree dirty.
      expect(review(wt)).toBe(here);
      expect(review(wt, false)).not.toMatch(/worktree/);

      writeFileSync(join(wt, "scratch.txt"), "x");
      expect(review(wt)).toMatch(ADD_HEAD);
      rmSync(join(wt, "scratch.txt"));
      writeFileSync(join(wt, "bun.lock"), "edited");
      expect(review(wt)).toMatch(ADD_HEAD);
      git(wt, ["checkout", "-q", "--detach", "--force", r.base]);
      expect(review(wt)).toMatch(ADD_HEAD);
      // The main checkout is the user's, even when it is clean and at head.
      expect(git(r.dir, ["rev-parse", "HEAD"])).toBe(r.head);
      expect(review(r.dir)).toMatch(ADD_HEAD);
    } finally { rmSync(wt, { recursive: true, force: true }); r.cleanup(); }
  });

  test("validate reads story.json or, with --review, review.json; neither affects the other", () => {
    const r = demoRepo();
    const log = console.log;
    try {
      const dir = prepare(r.dir, r.base, r.head);
      const vars = { base: r.base, head: r.head, manifest: loadReview(dir).manifest.hash };
      const run = (json: boolean, review: boolean) => {
        const out: string[] = [];
        console.log = (...a: unknown[]) => { out.push(a.join(" ")); };
        try { return { code: validate(dir, json, review), out: out.join("\n") }; } finally { console.log = log; }
      };
      writeFileSync(join(dir, "story.json"), fillStory(demoStoryTemplate(), vars));
      const before = [run(false, false), run(true, false)];
      expect(before[0]).toEqual({ code: 0, out: "story.json is valid." });
      expect(run(false, true)).toMatchObject({ code: 1, out: expect.stringContaining("REVIEW.md") });
      writeFileSync(join(dir, "review.json"), fillStory(demoReviewTemplate(), vars).replace('"incorrect"', '"correct"'));
      expect([run(false, false), run(true, false)]).toEqual(before);
      expect(run(false, true)).toMatchObject({ code: 1, out: expect.stringContaining("E_VERDICT /verdict") });
      writeFileSync(join(dir, "review.json"), fillStory(demoReviewTemplate(), vars));
      expect(run(false, true)).toEqual({ code: 0, out: "review.json is valid." });
    } finally { console.log = log; r.cleanup(); }
  });
});

describe("state", () => {
  let dir: string;
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), "cs-state-")); });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const file = () => join(dir, "state.json");

  test("an old file with only marks loads, and bad entries are dropped", () => {
    writeFileSync(file(), JSON.stringify({ reviewed: ["H1"] }));
    expect(readState(dir)).toEqual({ reviewed: ["H1"], decisions: {}, checked: [], notes: [] });
    writeFileSync(file(), JSON.stringify({
      reviewed: ["H1", 3], decisions: { a: "agree", b: "maybe" }, checked: ["c", null],
      notes: [{ id: "abcd1234", path: "p", side: "new", line: 2, text: " t " }, { id: "X!", path: "p", side: "new", line: 2, text: "t" }, { id: "abcd5678", path: "p", side: "mid", line: 2, text: "t" }],
    }));
    expect(readState(dir)).toEqual({ reviewed: ["H1"], decisions: { a: "agree" }, checked: ["c"], notes: [{ id: "abcd1234", path: "p", side: "new", line: 2, text: "t" }] });
  });

  test("a note on a line no card shows stays in the file through other patches", () => {
    rmSync(file(), { force: true });
    patchState(dir, { notes: { abcd1234: { path: "p", side: "new", line: 1, text: "kept" } } });
    patchState(dir, { reviewed: ["H1"], decisions: { a: "agree" } });
    expect(readState(dir).notes).toEqual([{ id: "abcd1234", path: "p", side: "new", line: 1, text: "kept" }]);
  });

  test("patches set, replace and remove entries; untouched fields stay", () => {
    rmSync(file(), { force: true });
    const note = { path: "p", side: "old" as const, line: 4, text: "one" };
    patchState(dir, { reviewed: ["H2", "H1", "H2"], decisions: { a: "agree" }, checked: { c: true }, notes: { abcd1234: note } });
    patchState(dir, { decisions: { a: "later", b: "disagree" }, notes: { abcd1234: { ...note, text: "two" } } });
    expect(readState(dir)).toEqual({ reviewed: ["H1", "H2"], decisions: { a: "later", b: "disagree" }, checked: ["c"], notes: [{ id: "abcd1234", ...note, text: "two" }] });
    patchState(dir, { decisions: { a: null, b: null }, checked: { c: false }, notes: { abcd1234: null } });
    expect(readState(dir)).toEqual({ reviewed: ["H1", "H2"], decisions: {}, checked: [], notes: [] });
    expect(JSON.parse(readFileSync(file(), "utf8"))).toEqual({ reviewed: ["H1", "H2"] });
  });

  test("a patch with an unknown key, a bad decision or a long note is refused by name", () => {
    expect(parsePatch({ foo: 1 })).toBe('unknown key "foo"');
    expect(typeof parsePatch({ decisions: { a: "maybe" } })).toBe("string");
    expect(typeof parsePatch({ notes: { abcd1234: { path: "p", side: "new", line: 1, text: "x".repeat(1001) } } })).toBe("string");
    expect(parsePatch({ reviewed: ["H1"] })).toEqual({ reviewed: ["H1"] });
  });
});

describe("wrap-up markdown", () => {
  const base = "1111111aaaa", head = "2222222bbbb";
  test("agreed findings and notes, with bodies kept inside their items", () => {
    expect(wrapupMarkdown({
      title: "Rate limits", base, head, reviewed: 3, total: 10,
      findings: [{ pri: "P1", loc: "a.ts:5", title: "Off by one", body: "First.\n\nSecond." }],
      notes: [{ loc: "b.ts:2 (old)", text: "why\nthis" }],
    })).toBe([
      "## Review: Rate limits", "", "`1111111..2222222` · 3 of 10 changed lines reviewed", "",
      "### Findings", "", "- **P1** `a.ts:5` Off by one", "  First.", "", "  Second.", "",
      "### Notes", "", "- `b.ts:2 (old)` why", "  this", "",
    ].join("\n"));
  });
  test("nothing agreed and no story: no sections, the range as the heading", () => {
    expect(wrapupMarkdown({ title: null, base, head, reviewed: 0, total: 1, findings: [], notes: [] }))
      .toBe("## Review: 1111111..2222222\n\n`1111111..2222222` · 0 of 1 changed lines reviewed\n");
  });
});
