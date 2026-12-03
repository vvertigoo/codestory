// What differs inside a replaced line: one span per side, from the common prefix and suffix of the pair.

/** Character range [start, end) in a line. */
export type Span = [start: number, end: number];

/** Lines longer than this are not compared. */
const MAX_LINE = 2000;
const WORD = /\w/;

/** True when position `i` of `s` lies between two word characters. */
const inWord = (s: string, i: number) => i > 0 && i < s.length && WORD.test(s[i - 1]!) && WORD.test(s[i]!);

/**
 * The changed range of each line of a replaced pair, or null where a side has nothing of its own.
 * Leading whitespace is ignored and cuts fall on word boundaries. Null for the pair when the lines
 * share less than half of the shorter one, or do not differ.
 */
export function changedSpans(a: string, b: string): [Span | null, Span | null] | null {
  if (a.length > MAX_LINE || b.length > MAX_LINE) return null;
  const a0 = a.length - a.trimStart().length, b0 = b.length - b.trimStart().length;
  const la = a.length - a0, lb = b.length - b0, min = Math.min(la, lb);
  if (!min) return null;
  let p = 0;
  while (p < min && a[a0 + p] === b[b0 + p]) p++;
  while (p > 0 && (inWord(a, a0 + p) || inWord(b, b0 + p))) p--;
  let s = 0;
  while (s < min - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  while (s > 0 && (inWord(a, a.length - s) || inWord(b, b.length - s))) s--;
  const shared = p + s;
  if ((shared === la && shared === lb) || shared * 2 < min) return null;
  return [la > shared ? [a0 + p, a.length - s] : null, lb > shared ? [b0 + p, b.length - s] : null];
}
