// Server-side syntax highlighting: whole blobs through Shiki, tokens as palette indexes.

import { type BundledLanguage, type Highlighter, bundledLanguagesInfo, createHighlighter } from "shiki";
import type { ThemeRegistrationRaw } from "shiki";
import type { Tok } from "../types.ts";

// Token colours are CSS variables, so the client's theme decides them: styles.css gives each --tk-* a value per theme.
const FG = "var(--tk-fg)";
const THEME: ThemeRegistrationRaw = {
  name: "codestory",
  type: "light",
  settings: [
    { settings: { foreground: FG, background: "#ffffff" } },
    { scope: ["comment", "punctuation.definition.comment"], settings: { foreground: "var(--tk-comment)", fontStyle: "italic" } },
    { scope: ["keyword", "storage", "keyword.operator.new", "keyword.operator.expression", "keyword.control", "variable.language"], settings: { foreground: "var(--tk-keyword)" } },
    { scope: ["keyword.operator", "punctuation"], settings: { foreground: FG } },
    { scope: ["string", "string.template", "punctuation.definition.string", "markup.inline.raw"], settings: { foreground: "var(--tk-string)" } },
    { scope: ["constant", "constant.numeric", "constant.language", "support.constant", "variable.other.constant.property"], settings: { foreground: "var(--tk-const)" } },
    { scope: ["entity.name.function", "support.function", "meta.function-call entity.name.function"], settings: { foreground: "var(--tk-func)" } },
    { scope: ["entity.name.type", "entity.name.class", "support.type", "support.class", "entity.other.inherited-class", "entity.name.tag", "meta.object-literal.key", "support.type.property-name", "entity.name.namespace"], settings: { foreground: "var(--tk-type)" } },
    { scope: ["markup.heading"], settings: { foreground: "var(--tk-const)", fontStyle: "bold" } },
  ],
};

const BY_EXT: Record<string, string> = {
  ts: "typescript", mts: "typescript", cts: "typescript", tsx: "tsx", js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "jsx",
  yml: "yaml", h: "c", hh: "cpp", hpp: "cpp", cc: "cpp", cxx: "cpp", cs: "csharp", kt: "kotlin", kts: "kotlin", md: "markdown",
  sh: "bash", zsh: "bash", lock: "json", jsonc: "jsonc", rs: "rust", py: "python", rb: "ruby", go: "go", mdx: "mdx", vue: "vue",
};
const BY_NAME: Record<string, string> = { Dockerfile: "docker", Makefile: "make", "CMakeLists.txt": "cmake", Gemfile: "ruby", Rakefile: "ruby" };

const KNOWN = new Set<string>(bundledLanguagesInfo.flatMap((l) => [l.id, ...(l.aliases ?? [])]));

export function langOf(path: string): string | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (BY_NAME[name]) return BY_NAME[name]!;
  const dot = name.lastIndexOf(".");
  if (dot < 0) return null;
  const ext = name.slice(dot + 1).toLowerCase();
  const id = BY_EXT[ext] ?? ext;
  return KNOWN.has(id) ? id : null;
}

/** Lines longer than this, or blobs above MAX_BYTES, are not highlighted. */
const MAX_LINE = 2000;
const MAX_BYTES = 1_500_000;

export class Highlight {
  palette: { color: string; italic?: true }[] = [{ color: FG }];
  private styleIdx = new Map<string, number>([[`${FG}|0`, 0]]);
  private hl: Promise<Highlighter> | null = null;
  private cache = new Map<string, Tok[][]>();

  /** Palette index of a colour and Shiki font style (bit 1 = italic). */
  private style(c: string | undefined, fontStyle: number | undefined): number {
    const color = c ?? FG;
    const italic = ((fontStyle ?? 0) & 1) === 1;
    const k = `${color}|${italic ? 1 : 0}`;
    let i = this.styleIdx.get(k);
    if (i === undefined) { i = this.palette.length; this.palette.push(italic ? { color, italic } : { color }); this.styleIdx.set(k, i); }
    return i;
  }

  /** Splits text into whitespace runs (palette -1) and coloured runs. */
  private push(out: Tok[], color: number, text: string) {
    for (const part of text.split(/(\s+)/)) {
      if (!part) continue;
      const c = /^\s+$/.test(part) ? -1 : color;
      const last = out[out.length - 1];
      if (last && last[0] === c) last[1] += part; else out.push([c, part]);
    }
  }

  private plain(lines: string[]): Tok[][] {
    return lines.map((l) => { const out: Tok[] = []; this.push(out, 0, l); return out; });
  }

  /** Tokens per line of a blob; cached by key (the blob SHA). */
  async tokens(key: string, path: string, lines: string[]): Promise<Tok[][]> {
    const hit = this.cache.get(key);
    if (hit) return hit;
    const lang = langOf(path);
    let res: Tok[][];
    const bytes = lines.reduce((s, l) => s + l.length + 1, 0);
    if (!lang || bytes > MAX_BYTES || lines.length === 0) res = this.plain(lines);
    else {
      this.hl ??= createHighlighter({ themes: [THEME], langs: [] });
      const hl = await this.hl;
      try {
        if (!hl.getLoadedLanguages().includes(lang)) await hl.loadLanguage(lang as BundledLanguage);
        const toks = hl.codeToTokensBase(lines.join("\n"), { lang: lang as BundledLanguage, theme: THEME, tokenizeMaxLineLength: MAX_LINE });
        res = toks.map((line) => {
          const out: Tok[] = [];
          for (const t of line) this.push(out, this.style(t.color, t.fontStyle), t.content);
          return out;
        });
        // Shiki drops nothing, but guard against a line-count mismatch.
        if (res.length !== lines.length) res = this.plain(lines);
      } catch {
        res = this.plain(lines);
      }
    }
    this.cache.set(key, res);
    return res;
  }
}
