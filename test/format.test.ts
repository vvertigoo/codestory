import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepare } from "../src/cli/prepare.ts";
import { buildManifest, type Manifest } from "../src/format/manifest.ts";
import { type Report, ReportSchema } from "../src/format/report.ts";
import { headLineCount, loadReport, loadReview, loadStory, type Review } from "../src/format/review.ts";
import { unifiedRows } from "../src/format/rows.ts";
import { type Story, type StoryEdge, type StoryNode, StorySchema } from "../src/format/story.ts";
import { validateStory } from "../src/format/validate.ts";
import { demoRepo, demoReviewTemplate, demoStoryTemplate, edgeRepo, fillStory, git, type TempRepo } from "./helpers/repo.ts";

type Fixture = TempRepo & { base: string; head: string };

describe("manifest on edge cases", () => {
  let r: Fixture;
  let m: Manifest;
  beforeAll(() => { r = edgeRepo(); m = buildManifest(r.dir, r.base, r.head); });
  afterAll(() => r.cleanup());
  const file = (p: string) => {
    const f = m.files.find((x) => x.path === p);
    if (!f) throw new Error(`no ${p}`);
    return f;
  };

  test("statuses, renames and flags", () => {
    expect(file("added.ts")).toMatchObject({ status: "added", flags: [] });
    expect(file("added.ts").hunks.map((h) => h.kind)).toEqual(["add"]);
    expect(file("deleted.ts")).toMatchObject({ status: "deleted" });
    expect(file("deleted.ts").hunks.map((h) => [h.kind, h.dels])).toEqual([["del", 5]]);
    expect(file("multi.ts").hunks.map((h) => h.kind)).toEqual(["replace", "replace"]);
    expect(file("new-name.ts")).toMatchObject({ status: "renamed", oldPath: "old-name.ts" });
    expect(file("new-name.ts").hunks.map((h) => [h.adds, h.dels])).toEqual([[1, 1]]);
    expect(file("pure-new.ts")).toMatchObject({ status: "renamed", oldPath: "pure-old.ts" });
    expect(file("pure-new.ts").hunks.map((h) => h.kind)).toEqual(["file"]);
    expect(file("image.bin").flags).toContain("binary");
    expect(file("script.sh").flags).toEqual(["mode"]);
    expect(file("script.sh").hunks.map((h) => h.kind)).toEqual(["file"]);
    expect(file("bun.lock").flags).toContain("generated");
    expect(file("bun.lock").hunks.map((h) => h.kind)).toEqual(["file"]);
    expect(file("gen/out.ts").flags).toContain("generated");
    expect(file("crlf.txt").hunks.map((h) => [h.kind, h.new.start, h.adds, h.dels])).toEqual([["replace", 2, 1, 1]]);
    expect(file("nonl.txt").hunks.map((h) => [h.new.start, h.adds, h.dels])).toEqual([[2, 1, 1]]);
  });

  test("whitespace and line-ending differences are counted per file and are in no hunk", () => {
    const shape = (p: string) => [file(p).whitespace, file(p).hunks.map((h) => [h.kind, h.new.start, h.adds, h.dels])];
    expect(shape("ws-only.c")).toEqual([2, [["file", 0, 0, 0]]]);
    expect(shape("eol.txt")).toEqual([3, [["file", 0, 0, 0]]]);
    expect(shape("ws-mixed.c")).toEqual([1, [["replace", 3, 1, 1], ["add", 5, 1, 0]]]);
    expect(file("ws-new.c")).toMatchObject({ status: "renamed", oldPath: "ws-old.c" });
    expect(shape("ws-new.c")).toEqual([1, [["file", 0, 0, 0]]]);
    expect(file("crlf.txt").whitespace).toBeUndefined();
  });

  test("hunk IDs are sequential and counts match git numstat", () => {
    const ids = m.files.flatMap((f) => f.hunks.map((h) => h.id));
    expect(ids).toEqual(ids.map((_, i) => `H${i + 1}`));
    const numstat = git(r.dir, ["diff", "--numstat", "-M", "-w", r.base, r.head]).trim().split("\n");
    let adds = 0, dels = 0;
    for (const l of numstat) {
      const [a, d] = l.split("\t");
      if (a !== "-") { adds += Number(a); dels += Number(d); }
    }
    const sum = (k: "adds" | "dels") => m.files.reduce((s, f) => s + f.hunks.reduce((t, h) => t + h[k], 0), 0);
    expect([sum("adds"), sum("dels")]).toEqual([adds, dels]);
  });

  test("hash is stable", () => {
    expect(buildManifest(r.dir, r.base, r.head).hash).toBe(m.hash);
  });
});

describe("unifiedRows", () => {
  test("interleaves deletions before additions and numbers both sides", () => {
    const rows = unifiedRows(4, 4, [{ old: { start: 2, count: 1 }, new: { start: 2, count: 1 } }]);
    expect(rows.map((x) => [x.sign, x.old, x.new])).toEqual([
      [" ", 1, 1], ["-", 2, null], ["+", null, 2], [" ", 3, 3], [" ", 4, 4],
    ]);
  });
  test("pure add at file start and pure delete at end", () => {
    expect(unifiedRows(1, 2, [{ old: { start: 0, count: 0 }, new: { start: 1, count: 1 } }]).map((x) => x.sign)).toEqual(["+", " "]);
    expect(unifiedRows(2, 1, [{ old: { start: 2, count: 1 }, new: { start: 1, count: 0 } }]).map((x) => x.sign)).toEqual([" ", "-"]);
  });
});

describe("validator", () => {
  let r: Fixture;
  let rev: Review;
  let base: Story;
  beforeAll(() => {
    r = demoRepo();
    rev = loadReview(prepare(r.dir, r.base, r.head));
    // Test fixture with known shape; the clean-story test below validates it.
    base = JSON.parse(fillStory(demoStoryTemplate(), { base: r.base, head: r.head, manifest: rev.manifest.hash })) as Story;
  });
  afterAll(() => r.cleanup());

  const codes = (mut: (s: Story) => void) => {
    const s = structuredClone(base);
    mut(s);
    return validateStory(s, rev.manifest, headLineCount(rev)).findings.map((f) => f.code);
  };
  const node = (s: Story, id: string): StoryNode => s.nodes.find((n) => n.id === id)!;
  const nodeOf = (end: StoryEdge["from"]) => (typeof end === "string" ? end : end.node);
  const edge = (s: Story, from: string, to: string): StoryEdge => s.edges.find((e) => nodeOf(e.from) === from && nodeOf(e.to) === to)!;
  const anchored = (end: StoryEdge["from"]) => {
    if (typeof end === "string") throw new Error("expected an anchored end");
    return end;
  };

  test("the demo story is clean", () => expect(codes(() => {})).toEqual([]));

  const cases: [string, (s: Story) => void][] = [
    ["E_STALE_DIFF", (s) => { s.diff.manifest = `sha256:${"0".repeat(64)}`; }],
    ["E_DUP_ID", (s) => { s.concerns.push({ ...s.concerns[1]! }); }],
    ["E_HUNK_UNKNOWN", (s) => { node(s, "limiter").hunks!.push("H999"); }],
    ["E_LINES_ILLEGAL", (s) => { node(s, "login").hunks = ["H17", "H18", { hunk: "H19", lines: "42-43" }, "H20", "H21"]; }],
    ["E_PLACED_TWICE", (s) => { node(s, "tests").hunks!.push("H22"); }],
    ["E_NOT_PLACED", (s) => { node(s, "limiter").hunks = [{ hunk: "H22", lines: "1-10" }]; }],
    ["E_NODE_CONCERN", (s) => { s.concerns[0]!.steps[0]!.nodes.pop(); }],
    ["E_NODE_SHAPE", (s) => { node(s, "limiter").refs = [{ file: "src/auth/session.ts", lines: "1-2" }]; }],
    ["E_REF_RANGE", (s) => { node(s, "session").refs![0]!.lines = "30-9999"; }],
    ["E_EDGE_NODE", (s) => { s.edges[0]!.from = "nope"; }],
    ["E_EDGE_ANCHOR", (s) => { anchored(edge(s, "login", "limiter").from).line = 1; }],
    ["W_EDGE_UNANCHORED", (s) => { const e = edge(s, "login", "limiter"); e.kind = "uses"; e.to = "limiter"; }],
    ["W_NODE_LARGE", (s) => { node(s, "tests").hunks!.push("H22"); node(s, "limiter").hunks = ["H1"]; s.unplaced = []; }],
  ];
  for (const [code, mut] of cases) test(code, () => expect(codes(mut)).toContain(code));

  describe("anchored attention", () => {
    const at = (s: Story, id: string) => s.nodes.findIndex((n) => n.id === id);
    const item = (s: Story) => {
      const a = node(s, "limiter").attention![0]!;
      if (typeof a === "string") throw new Error("expected an anchored item");
      return a;
    };
    const anchorFindings = (mut: (s: Story) => void) => {
      const s = structuredClone(base);
      mut(s);
      return validateStory(s, rev.manifest, headLineCount(rev)).findings.map((f) => [f.code, f.pointer]);
    };

    test("an anchored item and a string item are clean", () => {
      expect(typeof node(base, "limiter").attention![0]).toBe("object");
      expect(codes((s) => { node(s, "login").attention = ["Check the order of the two awaits."]; })).toEqual([]);
    });

    test("E_ATTENTION_ANCHOR on a line the node does not show", () => {
      const ptr = (s: Story) => `/nodes/${at(s, "limiter")}/attention/0/line`;
      const login = anchored(edge(base, "login", "limiter").from);
      for (const mut of [
        (s: Story) => { item(s).line = 9999; },
        (s: Story) => { item(s).file = login.file; item(s).line = login.line; },
        (s: Story) => { item(s).side = "old"; },
      ]) expect(anchorFindings(mut)).toEqual([["E_ATTENTION_ANCHOR", ptr(base)]]);
      const s = structuredClone(base);
      item(s).line = 9999;
      const f = validateStory(s, rev.manifest, headLineCount(rev)).findings[0]!;
      expect(f.message).toContain("or write the item as a plain string");
    });

    test("a context node's item must be inside its refs", () => {
      const ctx = (line: number) => (s: Story) => { node(s, "session").attention = [{ text: "x", file: "src/auth/session.ts", line }]; };
      expect(anchorFindings(ctx(10))).toEqual([["E_ATTENTION_ANCHOR", `/nodes/${at(base, "session")}/attention/0/line`]]);
      expect(anchorFindings(ctx(40))).toEqual([]);
    });

    test("E_SCHEMA for a malformed item", () => {
      const file = "src/auth/rate-limiter.ts";
      for (const a of [
        { text: "x", line: 61 },
        { text: "x", file, line: 61, extra: 1 },
        { text: "x".repeat(201), file, line: 61 },
      ]) expect(codes((s) => { node(s, "limiter").attention = [a as never]; })).toEqual(["E_SCHEMA"]);
      expect(codes((s) => { node(s, "limiter").attention = ["a", "b", "c"]; })).toEqual(["E_SCHEMA"]);
    });
  });

  test("E_SCHEMA for broken JSON and unknown keys", () => {
    for (const text of ["{", JSON.stringify({ ...base, extra: 1 })]) {
      writeFileSync(join(rev.dir, "story.json"), text);
      const s = loadStory(rev);
      expect(s.present && s.findings.map((f) => f.code)).toContain("E_SCHEMA");
    }
  });

  test("E_NODE_CONCERN for a node listed in two steps", () => {
    expect(codes((s) => { s.concerns[1]!.steps[0]!.nodes.push("config"); })).toContain("E_NODE_CONCERN");
  });

  test("E_SCHEMA for codestory/1 concerns and for steps outside their limits", () => {
    const muts: ((s: Story) => void)[] = [
      (s) => { const c = s.concerns[0] as Record<string, unknown>; c.nodes = ["login"]; delete c.steps; },
      (s) => { s.concerns[0]!.steps[0]!.nodes.push("a", "b"); },
      (s) => { s.concerns[0]!.steps[0]!.nodes = []; },
      (s) => { s.concerns[0]!.steps[0]!.title = "x".repeat(61); },
      (s) => { s.concerns[0]!.steps[0]!.text = "x".repeat(281); },
    ];
    for (const mut of muts) expect(codes(mut)).toContain("E_SCHEMA");
  });
});

describe("review validator", () => {
  let r: Fixture;
  let rev: Review;
  let base: Report;
  beforeAll(() => {
    r = demoRepo();
    rev = loadReview(prepare(r.dir, r.base, r.head));
    // Test fixture with known shape; the clean-review test below validates it.
    base = JSON.parse(fillStory(demoReviewTemplate(), { base: r.base, head: r.head, manifest: rev.manifest.hash })) as Report;
  });
  afterAll(() => r.cleanup());

  const findings = (mut: (x: Report) => void) => {
    const x = structuredClone(base);
    mut(x);
    writeFileSync(join(rev.dir, "review.json"), JSON.stringify(x));
    const l = loadReport(rev);
    if (!l.present) throw new Error("review.json was not read");
    return l.findings;
  };
  const codes = (mut: (x: Report) => void) => findings(mut).map((f) => f.code);

  test("the demo review is clean", () => expect(codes(() => {})).toEqual([]));

  test("E_SCHEMA for broken JSON, unknown keys, and a failed check without a note", () => {
    writeFileSync(join(rev.dir, "review.json"), "{ nope");
    expect(loadReport(rev)).toMatchObject({ present: true, report: null, findings: [{ code: "E_SCHEMA" }] });
    expect(codes((x) => { (x as Record<string, unknown>).confidence = 0.9; })).toEqual(["E_SCHEMA"]);
    expect(codes((x) => { (x.findings[0] as Record<string, unknown>).suggestion = "x"; })).toEqual(["E_SCHEMA"]);
    const noNote = findings((x) => { delete x.checks[1]!.note; });
    expect(noNote.map((f) => [f.code, f.pointer])).toEqual([["E_SCHEMA", "/checks/1/note"]]);
    expect(codes((x) => { delete x.checks[0]!.note; })).toEqual([]);
  });

  test("E_STALE_DIFF for each field that is not this review directory's", () => {
    expect(findings((x) => { x.diff = { base: "a".repeat(40), head: "b".repeat(40), manifest: `sha256:${"0".repeat(64)}` }; })
      .map((f) => [f.code, f.pointer])).toEqual([["E_STALE_DIFF", "/diff/base"], ["E_STALE_DIFF", "/diff/head"], ["E_STALE_DIFF", "/diff/manifest"]]);
  });

  test("E_FINDING_ANCHOR names what is wrong with the anchor", () => {
    const anchors: [(x: Report) => void, string, string][] = [
      [(x) => { x.findings[0]!.file = "src/auth/nope.ts"; }, "/findings/0/file", "not a changed file"],
      [(x) => { x.findings[0]!.lines = "50-61"; }, "/findings/0/lines", "at most 10 lines"],
      [(x) => { x.findings[0]!.lines = "61-58"; }, "/findings/0/lines", "at most 10 lines"],
      [(x) => { x.findings[0]!.lines = "9990-9991"; }, "/findings/0/lines", "is outside"],
      [(x) => { x.findings[1]!.lines = "10-12"; }, "/findings/1/lines", "include no added line"],
      [(x) => { x.findings[0]!.side = "old"; }, "/findings/0/lines", "does not exist at base"],
      [(x) => { x.findings[2]!.lines = "1-2"; }, "/findings/2/lines", "has no line hunks"],
    ];
    for (const [mut, pointer, text] of anchors) {
      const out = findings(mut);
      expect(out.map((f) => [f.code, f.pointer])).toEqual([["E_FINDING_ANCHOR", pointer]]);
      expect(out[0]!.message).toContain(text);
    }
  });

  test("a deleted line is a valid anchor with side old", () => {
    expect(codes((x) => { x.findings[1]!.side = "old"; })).toEqual([]);
  });

  test("E_VERDICT for correct with a P0 or P1 finding", () => {
    expect(findings((x) => { x.verdict = "correct"; }).map((f) => [f.code, f.pointer])).toEqual([["E_VERDICT", "/verdict"]]);
    expect(codes((x) => { x.verdict = "correct"; x.findings[0]!.priority = 2; })).toEqual([]);
  });

  test("the example in PROMPT.md is a valid story", () => {
    const md = readFileSync(join(import.meta.dir, "../src/cli/prompt.md"), "utf8");
    const example = JSON.parse(/```json\n([\s\S]*?)```/.exec(md)![1]!) as Story;
    expect(StorySchema.safeParse({ ...example, diff: base.diff }).success).toBe(true);
  });

  test("the example in REVIEW.md is a valid review", () => {
    const md = readFileSync(join(import.meta.dir, "../src/cli/review.md"), "utf8");
    const example = JSON.parse(/```json\n([\s\S]*?)```/.exec(md)![1]!) as Report;
    expect(ReportSchema.safeParse({ ...example, diff: base.diff }).success).toBe(true);
  });
});
