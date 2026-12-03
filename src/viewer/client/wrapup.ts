// The wrap-up card's text for the forge: plain Markdown, built from what the reader decided and wrote.

export type WrapupInput = {
  /** The story's title, or null without a story. */
  title: string | null;
  base: string; head: string;
  reviewed: number; total: number;
  /** The agreed findings, in the overview's order. `loc` is written as the finding shows it. */
  findings: { pri: string; loc: string; title: string; body: string }[];
  /** The reader's notes in tour order. */
  notes: { loc: string; text: string }[];
};

/** Indents the lines of a text two spaces, from line `from` on, so they stay inside their list item. */
function indent(text: string, from: number): string {
  return text.split("\n").map((l, i) => (i < from || !l ? l : `  ${l}`)).join("\n");
}

export function wrapupMarkdown(w: WrapupInput): string {
  const range = `${w.base.slice(0, 7)}..${w.head.slice(0, 7)}`;
  const parts = [`## Review: ${w.title ?? range}`, `\`${range}\` · ${w.reviewed} of ${w.total} changed lines reviewed`];
  if (w.findings.length) {
    parts.push("### Findings", w.findings.map((f) => `- **${f.pri}** \`${f.loc}\` ${f.title}\n${indent(f.body, 0)}`).join("\n"));
  }
  if (w.notes.length) parts.push("### Notes", w.notes.map((n) => `- \`${n.loc}\` ${indent(n.text, 1)}`).join("\n"));
  return parts.join("\n\n") + "\n";
}
