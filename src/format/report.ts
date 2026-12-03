// review.json: a second agent's verdict on the diff, with the checks it ran and findings anchored to changed lines.

import { z } from "zod";
import type { Manifest, ManifestFile } from "./manifest.ts";
import type { Finding } from "./refs.ts";
import { DiffRef, Generator } from "./story.ts";
import { pointer, staleDiff } from "./validate.ts";

export const REPORT_LIMITS = {
  summary: 400,
  command: 200,
  checkNote: 200,
  title: 80,
  body: 600,
  anchorLines: 10,
} as const;

const Check = z.strictObject({
  command: z.string().min(1).max(REPORT_LIMITS.command).describe("The command as it was run, or would have been."),
  at: z.enum(["head", "base"]).describe("The commit it ran on."),
  result: z.enum(["pass", "fail", "not-run"]),
  note: z.string().min(1).max(REPORT_LIMITS.checkNote).optional()
    .describe("What failed, or why it was not run. Required unless result is \"pass\"."),
}).refine((c) => c.result === "pass" || c.note !== undefined, {
  path: ["note"],
  message: "note is required unless result is \"pass\": say what failed, or why the check was not run",
});

const ReportFindingSchema = z.strictObject({
  title: z.string().min(1).max(REPORT_LIMITS.title).describe("Imperative: what to fix."),
  body: z.string().min(1).max(REPORT_LIMITS.body).describe("One paragraph. First sentence: what goes wrong, for whom, and when. Then the mechanism. For \"reproduced\", the command and what it showed, last."),
  priority: z.int().min(0).max(3).describe("0 blocks release, 1 fix before or right after merge, 2 fix eventually, 3 nice to have."),
  basis: z.enum(["reproduced", "traced"])
    .describe("\"reproduced\": a command you ran showed it, and the body names the command. \"traced\": established by reading the code path."),
  file: z.string().min(1).describe("A changed file, path as in the manifest."),
  lines: z.string().regex(/^[1-9][0-9]*-[1-9][0-9]*$/).optional()
    .describe(`Inclusive range "start-end" of at most ${REPORT_LIMITS.anchorLines} lines that includes a changed line. Omit for a finding about the file as a whole.`),
  side: z.enum(["old", "new"]).optional().describe("\"old\" when lines are line numbers at base (deleted code). Default \"new\"."),
});

export const ReportSchema = z.strictObject({
  $schema: z.string().optional(),
  schema: z.literal("codestory-review/1"),
  diff: DiffRef,
  generator: Generator.optional(),
  verdict: z.enum(["correct", "incorrect"]).describe("\"correct\" means no finding of priority 0 or 1."),
  summary: z.string().min(1).max(REPORT_LIMITS.summary).describe("One to three sentences explaining the verdict."),
  checks: z.array(Check).describe("Every check you ran or decided not to run, in order."),
  findings: z.array(ReportFindingSchema),
});

export type Report = z.infer<typeof ReportSchema>;
export type ReportFinding = Report["findings"][number];
export type ReportCheck = Report["checks"][number];

export function reportJsonSchema(): string {
  const s = z.toJSONSchema(ReportSchema, { target: "draft-2020-12" }) as Record<string, unknown>;
  return JSON.stringify({ ...s, title: "codestory review (review.json)" }, null, 2) + "\n";
}

/** Line count of a changed file at head ("new") or base ("old"), or null when it does not exist on that side. */
export type SideLineCount = (f: ManifestFile, side: "old" | "new") => number | null;

export type ReportValidation = { report: Report | null; findings: Finding[] };

/** True when [a, b] on `side` includes a changed line of the file. */
function touchesChange(f: ManifestFile, side: "old" | "new", a: number, b: number): boolean {
  return f.hunks.some((h) => {
    if (h.kind !== "replace" && h.kind !== (side === "new" ? "add" : "del")) return false;
    const r = h[side];
    return a <= r.start + r.count - 1 && b >= r.start;
  });
}

export function validateReport(input: unknown, m: Manifest, lineCount: SideLineCount): ReportValidation {
  const parsed = ReportSchema.safeParse(input);
  if (!parsed.success) {
    return {
      report: null,
      findings: parsed.error.issues.map((i) => ({ code: "E_SCHEMA", pointer: pointer(i.path), message: i.message + " (see review.schema.json)" })),
    };
  }
  const report = parsed.data;
  const out: Finding[] = staleDiff(report.diff, m);

  report.findings.forEach((fd, i) => {
    const p = `/findings/${i}`;
    const anchor = (at: string, message: string) => out.push({ code: "E_FINDING_ANCHOR", pointer: `${p}/${at}`, message });
    const f = m.files.find((x) => x.path === fd.file);
    if (!f) {
      anchor("file", `"${fd.file}" is not a changed file in manifest.json; use the path shown in diff.txt, and anchor a defect in unchanged code at the changed line that triggers it`);
      return;
    }
    if (!fd.lines) return;
    if (f.hunks[0]?.kind === "file") {
      anchor("lines", `"${fd.file}" has no line hunks (binary, generated, large, or changed in mode, name, or whitespace only); drop "lines" to report on the file as a whole`);
      return;
    }
    const side = fd.side ?? "new";
    const where = side === "new" ? "head" : "base";
    const [a, b] = fd.lines.split("-").map(Number) as [number, number];
    const count = lineCount(f, side);
    if (a > b || b - a + 1 > REPORT_LIMITS.anchorLines) {
      anchor("lines", `lines ${fd.lines} must be start-end and span at most ${REPORT_LIMITS.anchorLines} lines; narrow it to the lines that hold the defect`);
    } else if (count === null) {
      anchor("lines", `"${fd.file}" does not exist at ${where}; ${side === "new" ? "add \"side\": \"old\" to anchor on its deleted lines" : "drop \"side\" to anchor on its added lines"}`);
    } else if (b > count) {
      anchor("lines", `lines ${fd.lines} is outside "${fd.file}", which has ${count} lines at ${where}`);
    } else if (!touchesChange(f, side, a, b)) {
      anchor("lines", `lines ${fd.lines} of "${fd.file}" include no ${side === "new" ? "added" : "deleted"} line; move the range onto a changed line of this file (diff.txt shows them)${side === "new" ? ", or add \"side\": \"old\" for deleted lines" : ""}`);
    }
  });

  if (report.verdict === "correct") {
    const i = report.findings.findIndex((fd) => fd.priority <= 1);
    if (i >= 0) {
      out.push({
        code: "E_VERDICT", pointer: "/verdict",
        message: `verdict is "correct", but findings/${i} is priority ${report.findings[i]!.priority}; a change with a P0 or P1 finding is "incorrect"`,
      });
    }
  }
  return { report, findings: out };
}
