// Data the server sends to the client.

/** [palette index, text]; index -1 marks a whitespace run. */
export type Tok = [color: number, text: string];
/** key = placement key that owns a changed row. "~" is a context row whose whitespace changed. */
export type Row = [sign: " " | "+" | "-" | "~", oldNo: number | null, newNo: number | null, toks: Tok[], key?: string];
export type Block = { s: number; e: number; adds: number; dels: number; label: string; keys: string[] };
export type FileNote = "binary" | "generated" | "large" | "mode" | "renamed" | "submodule" | "whitespace";
export type ViewFile = {
  path: string; oldPath?: string; total: number; adds: number; dels: number;
  /** Lines that differ only in whitespace or line endings; shown as context. */
  ws?: number;
  note?: FileNote;
  blocks: Block[];
  segments: { s: number; rows: Row[] }[];
};
export type CardKind = "logic" | "interface" | "data" | "test" | "config" | "docs" | "mechanical" | "context" | "uncovered";
export type ViewCard = {
  id: string; group: string; kind: CardKind; title: string; why: string; attention: string[];
  folded: boolean; markKeys: string[]; files: ViewFile[];
  /** Review findings shown on this card. */
  notes: ViewNote[];
};
/** Caption of one story step. `n` runs 1..N across the story in tour order. */
export type ViewStep = { n: number; title: string; text: string };
/** One canvas column. The columns of a story concern are its steps; columns outside the story have no step. */
export type ViewCol = { step?: ViewStep; cards: string[] };
export type ViewGroup = { id: string; n: number; warn: boolean; title: string; summary: string; cols: ViewCol[] };
export type ArrowKind = "flow" | "uses" | "tests" | "configures" | "related";
export type End = { card: string; path?: string; line?: number; side?: "old" | "new" };
export type ViewArrow = { id: string; kind: ArrowKind; label?: string; from: End; to: End };
/** A review finding placed on a card. `row` is the unified row index it is drawn after; -1 = under the file header. */
export type ViewNote = {
  id: string; priority: 0 | 1 | 2 | 3; basis: "reproduced" | "traced"; title: string; body: string;
  path: string; lines?: [number, number]; side: "old" | "new"; row: number;
};
export type ViewCheck = { command: string; at: "head" | "base"; result: "pass" | "fail" | "not-run"; note?: string };
/** review.json as shown: absent, rejected by the validator (nothing of it is drawn), or valid. */
export type ViewReview =
  | { state: "none" }
  | { state: "invalid"; errors: string[] }
  /** `notes`: note ids, by priority, then tour position. */
  | { state: "ok"; verdict: "correct" | "incorrect"; summary: string; checks: ViewCheck[]; notes: string[] };
export type ViewData = {
  pr: { title: string; summary: string; context: string[]; base: string; head: string; files: number; adds: number; dels: number; ws: number };
  banner?: { level: "warn" | "error"; text: string; findings: string[] };
  /** Token styles: a CSS colour (a variable the client's theme defines), plus italic where the highlighter asks for it. */
  palette: { color: string; italic?: true }[];
  groups: ViewGroup[];
  groupRows: string[][];
  order: string[];
  cards: ViewCard[];
  arrows: ViewArrow[];
  reviewed: string[];
  review: ViewReview;
};
/** A view with every row of every file a card can unfold or expand to, by path: a page that needs no server. */
export type Snapshot = { view: ViewData; rows: Record<string, Row[]> };
