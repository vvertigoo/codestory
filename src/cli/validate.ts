import { isError } from "../format/validate.ts";
import { loadReport, loadReview, loadStory } from "../format/review.ts";

/** Validates story.json, or review.json with `review`. Returns the process exit code. */
export function validate(dirArg: string, json: boolean, review = false): number {
  const r = loadReview(dirArg);
  const name = review ? "review.json" : "story.json";
  const s = review ? loadReport(r) : loadStory(r);
  if (!s.present) {
    const f = { code: "E_SCHEMA", pointer: "", message: `no ${name} in ${r.dir}; write it first (see ${review ? "REVIEW.md" : "PROMPT.md"})` };
    console.log(json ? JSON.stringify({ ok: false, findings: [f] }, null, 2) : `${f.code} ${f.message}`);
    return 1;
  }
  const errors = s.findings.filter(isError).length;
  const warnings = s.findings.length - errors;
  if (json) {
    console.log(JSON.stringify({ ok: errors === 0, findings: s.findings }, null, 2));
  } else {
    for (const f of s.findings) console.log(`${f.code} ${f.pointer || "/"}\n  ${f.message}`);
    console.log(errors === 0
      ? `${name} is valid${warnings ? ` (${warnings} warning${warnings === 1 ? "" : "s"})` : ""}.`
      : `${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}. Fix the errors and run validate again.`);
  }
  return errors === 0 ? 0 : 1;
}
