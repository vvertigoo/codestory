// Port of the prototype's App.jsx: camera, review state, and view building, driven by ViewData.

import React from "react";
import type { ArrowKind, Block, Decision, End, Row, ViewArrow, ViewCard, ViewCheck, ViewData, ViewFile, ViewGroup, ViewAttention, ViewNote, ViewReaderNote } from "../types.ts";
import { fetchRows, putState } from "./api.ts";
import View, { type ArrowV, type AttnV, type CardV, type EditorV, type GroupV, type NoteV, type ReviewV, type RNoteV, type RowV, type ViewProps, type WrapV } from "./View.tsx";
import { wrapupMarkdown } from "./wrapup.ts";
import { type Bezier, bezAt, visibleSpots } from "./curve.ts";
import { type Settings, THEMES, type Theme, applySettings, saveSettings } from "./settings.ts";

const CARD_W = 760;
/** Screen px kept between an arrow label and the viewport edge; the bottom one clears the control strip. */
const LABEL_PAD = 10;
const LABEL_BOT = 80;
/** World px kept between two arrow labels. */
const LABEL_GAP = 4;
const TOP_M = 64;
const BOT_M = 104;
const FAR_AT = 0.45;
const BANNER_MAX = 12;
const KIND_LABEL: Record<string, string> = { logic: "Logic", interface: "Interface", data: "Data", test: "Test", config: "Config", docs: "Docs", mechanical: "Mechanical", context: "Context", uncovered: "Not covered" };
const ARROW_CLS: Record<ArrowKind, string> = { flow: "flow", uses: "uses", tests: "tests", configures: "conf", related: "rel" };
const ARROW_LABEL: Record<ArrowKind, string> = { flow: "data flow", uses: "uses", tests: "tests", configures: "configures", related: "related" };
const NOTE_LABEL: Record<string, string> = { binary: "binary", generated: "generated", large: "large", mode: "mode change", renamed: "renamed", submodule: "submodule", whitespace: "whitespace only" };
const CHECK_LABEL: Record<ViewCheck["kind"], string> = { introduced: "Introduced", "fails-head": "Fails at head", already: "Already failing", fail: "Fail", unverified: "Not verified", pass: "Pass" };
const CHECK_CLS: Record<ViewCheck["kind"], string> = { introduced: "fail", "fails-head": "fail", already: "fail", fail: "fail", unverified: "", pass: "pass" };
/** Jumps kept for Backspace. */
const HIST_MAX = 20;
const WRAPUP = "wrapup";
const DECISIONS: { d: Decision; label: string }[] = [{ d: "agree", label: "Agree" }, { d: "disagree", label: "Disagree" }, { d: "later", label: "Later" }];
const DEC_DONE: Record<Decision, string> = { agree: "Agreed", disagree: "Disagreed", later: "Later" };
const COPY = "Copy as Markdown";

const noteLoc = (n: ViewNote) => n.lines ? `${n.path}:${n.lines[0] === n.lines[1] ? n.lines[0] : `${n.lines[0]}-${n.lines[1]}`}${n.side === "old" ? " (old)" : ""}` : n.path;
const attnLoc = (a: ViewAttention) => `${a.path}:${a.line}${a.side === "old" ? " (old)" : ""}`;
const readerLoc = (r: ViewReaderNote) => `${r.path}:${r.line}${r.side === "old" ? " (old)" : ""}`;

/** 8 characters of [a-z0-9] for a new note's id. */
function newNoteId(): string {
  const a = "abcdefghijklmnopqrstuvwxyz0123456789";
  return [...crypto.getRandomValues(new Uint8Array(8))].map((b) => a[b % a.length]).join("");
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

type Rect = { x: number; y: number; w: number; h: number; hy: number };
type Geo = { cards: Record<string, Rect>; lines: Record<string, { y: number; h: number }>; notes: Record<string, { y: number; h: number }>; groups: Record<string, Rect>; bounds: Rect };
type Ext = Record<string, { up: number; down: number }>;
type Panel = "settings" | "help" | null;
type OwnNote = ViewReaderNote & { card: string };
/** Where the note editor is open: the line, and `id` when it edits an existing note. */
type Editing = { card: string; path: string; side: "old" | "new"; line: number; row: number; id?: string };
type State = {
  cur: number; page: number; rev: Set<string>; unfold: Record<string, boolean>; ext: Ext; geo: Geo | null; zoom: number; focused: boolean; rowsVer: number; settings: Settings;
  /** The panel open above the control strip. */
  panel: Panel;
  /** The finding last reached with N or from the overview, while its card is the current one. */
  curNote: string | null;
  /** Decisions by finding key; `openNotes` are decided findings the reader opened again, by finding id. */
  dec: Record<string, Decision>; openNotes: Set<string>;
  /** Checked attention points, by key. */
  checked: Set<string>;
  /** The reader's notes, each with the card it is on. */
  own: OwnNote[]; editing: Editing | null;
  /** The Markdown last passed to the clipboard, and whether that worked. */
  copied: { md: string; ok: boolean } | null;
};
type Anc = Record<string, { kind: string; hot: boolean }>;
type Curve = { a: ViewArrow; p: Bezier; ang: number; dot: boolean };
/** `rows` is given on an exported page: every row of every file, by path. `settings` are the stored ones, already applied to the page. */
type Props = { data: ViewData; rows?: Record<string, Row[]>; settings: Settings };

export default class App extends React.Component<Props, State> {
  D: ViewData;
  /** The tour: the cards in order, then the wrap-up on a live page. */
  order: string[];
  /** An exported page: no server to fetch rows from or save review marks to, so nothing can be marked. */
  readOnly: boolean;
  /** One style object per palette entry, shared by every token. */
  styles: React.CSSProperties[];
  byId: Record<string, ViewCard> = {};
  groupById: Record<string, ViewGroup> = {};
  /** Step number by card id, for cards inside a story step. */
  stepOf: Record<string, number> = {};
  steps = 0;
  /** Where the camera was before each jump, oldest first. */
  hist: { cur: number; page: number; cam: { x: number; y: number; s: number }; vw: number; vh: number; note: string | null }[] = [];
  /** World y of the step header above a step's first card, by that card's id. */
  heads: Record<string, number> = {};
  /** Each review note with the card it is drawn on, by note id. */
  noteById: Record<string, { n: ViewNote; card: string }> = {};
  /** Row cache per path, by unified row index. Rows of one path are identical in every card. */
  rows = new Map<string, (Row | undefined)[]>();
  cam = { x: 0, y: 0, s: 1 };
  vw = 1440; vh = 900;
  centered = false;
  geo: Geo | null = null;
  geoStr = "";
  root: HTMLDivElement | null = null;
  world: HTMLDivElement | null = null;
  arrowsEl: HTMLDivElement | null = null;
  /** Arrow curves of `curveGeo`, by arrow id. */
  curveMap = new Map<string, Curve>();
  curveGeo: Geo | null = null;
  /** Label sizes in world px by arrow id, read in measure() so that panning never forces layout. */
  labelSize: Record<string, [number, number]> = {};
  drag: { id: number; x: number; y: number; cx: number; cy: number; on: boolean } | null = null;
  suppress = false;
  ro?: ResizeObserver;
  raf = 0;
  lateT?: number;
  settleT?: number;
  /** Runs once after the next measure(), when a change of height has reached the geometry. */
  afterMeasure: (() => void) | null = null;

  constructor(props: Props) {
    super(props);
    this.D = props.data;
    this.readOnly = !!props.rows;
    this.order = this.readOnly ? this.D.order : [...this.D.order, WRAPUP];
    for (const [path, rows] of Object.entries(props.rows ?? {})) this.rows.set(path, rows);
    this.styles = this.D.palette.map((p) => (p.italic ? { color: p.color, fontStyle: "italic" } : { color: p.color }));
    for (const c of this.D.cards) for (const n of c.notes) this.noteById[n.id] = { n, card: c.id };
    for (const c of this.D.cards) {
      this.byId[c.id] = c;
      for (const f of c.files) for (const seg of f.segments) this.putRows(f.path, seg.s, seg.rows);
    }
    for (const g of this.D.groups) {
      this.groupById[g.id] = g;
      for (const col of g.cols) if (col.step) { this.steps++; for (const id of col.cards) this.stepOf[id] = col.step.n; }
    }
    this.state = {
      cur: 0, page: 0, rev: new Set(this.D.reviewed), unfold: {}, ext: {}, geo: null, zoom: 100, focused: false, rowsVer: 0, settings: props.settings, panel: null, curNote: null,
      dec: { ...this.D.decisions }, openNotes: new Set(), checked: new Set(this.D.checked),
      own: this.D.cards.flatMap((c) => c.reader.map((r) => ({ ...r, card: c.id }))), editing: null, copied: null,
    };
  }

  putRows(path: string, s: number, rows: Row[]) {
    let arr = this.rows.get(path);
    if (!arr) this.rows.set(path, (arr = []));
    rows.forEach((r, i) => { arr![s + i] = r; });
  }

  /** Makes sure rows [s, e] of a path are cached, fetching the missing run. */
  async ensure(path: string, total: number, s: number, e: number): Promise<void> {
    s = Math.max(0, s); e = Math.min(total - 1, e);
    const arr = this.rows.get(path) ?? [];
    let a = s; while (a <= e && arr[a]) a++;
    let b = e; while (b >= a && arr[b]) b--;
    if (a > b) return;
    this.putRows(path, a, await fetchRows(path, a, b));
  }

  setRoot = (el: HTMLDivElement | null) => { this.root = el; };
  setWorld = (el: HTMLDivElement | null) => { this.world = el; };
  setArrows = (el: HTMLDivElement | null) => { this.arrowsEl = el; };
  onFocus = () => { if (!this.state.focused) this.setState({ focused: true }); };
  onBlur = (e: React.FocusEvent) => {
    if (this.root && e.relatedTarget && this.root.contains(e.relatedTarget as Node)) return;
    if (this.state.focused) this.setState({ focused: false });
  };
  onKey = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t.tagName === "TEXTAREA" || t.tagName === "INPUT") return;
    const k = e.key;
    let handled = true;
    if (k === "Escape" && this.state.panel) this.closePanel();
    else if (k === "?") this.togglePanel("help");
    else if (k === "ArrowRight" || k === "PageDown") this.next();
    else if (k === "ArrowLeft" || k === "PageUp") this.prev();
    else if ((k === "r" || k === "R") && !this.readOnly) this.markCur();
    else if (k === "f" || k === "F") this.fit();
    else if (k === "Home") this.jump(0, 0);
    else if (k === "End" && !this.readOnly) this.jump(this.order.length - 1, 0);
    else if ((k === "a" || k === "A") && !this.readOnly) this.decideCur("agree");
    else if ((k === "d" || k === "D") && !this.readOnly) this.decideCur("disagree");
    else if ((k === "l" || k === "L") && !this.readOnly) this.decideCur("later");
    else if ((k === "u" || k === "U") && !this.readOnly) this.nextUnreviewed();
    else if (k === "n" || k === "N") this.stepNote(e.shiftKey ? -1 : 1);
    else if (k === "Backspace") this.back();
    else if (k === "+" || k === "=") this.zoomBy(1.25);
    else if (k === "-" || k === "_") this.zoomBy(0.8);
    else handled = false;
    if (handled) e.preventDefault();
  };
  next = () => this.step(1);
  prev = () => this.step(-1);
  markCur = () => {
    const c = this.byId[this.order[this.state.cur]!];
    if (this.order[this.state.cur] === WRAPUP) return;
    if (c) {
      const stop = this.blocker(c);
      if (stop) { this.goNote(stop.id); return; }
      this.setRev(c.markKeys, true);
    }
    if (this.state.cur < this.order.length - 1) this.go(this.state.cur + 1, 0);
  };
  /** The first P0 or P1 finding of a card that has no decision, in the overview's order: marking the card stops there. */
  blocker(c: ViewCard): ViewNote | undefined {
    const rv = this.D.review;
    if (rv.state !== "ok") return undefined;
    const id = rv.notes.find((id) => {
      const x = this.noteById[id]!;
      return x.card === c.id && x.n.priority <= 1 && !this.state.dec[x.n.key];
    });
    return id ? this.noteById[id]!.n : undefined;
  }
  fit = () => this.doFit(true);
  zoomIn = () => this.zoomBy(1.25);
  zoomOut = () => this.zoomBy(0.8);
  togglePanel(p: Panel) { this.setState((st) => ({ panel: st.panel === p ? null : p })); }
  toggleSettings = () => this.togglePanel("settings");
  toggleHelp = () => this.togglePanel("help");
  /** Hands the keyboard back to the canvas: the panel's buttons, one of which may hold the focus, go away. */
  closePanel() {
    this.setState({ panel: null });
    this.root?.focus({ preventScroll: true });
  }
  setTheme(theme: Theme) {
    const settings = { ...this.state.settings, theme };
    applySettings(settings);
    saveSettings(settings);
    this.setState({ settings });
  }

  // pointer + wheel (attached natively for passive:false and to avoid re-renders while panning)
  wheel = (e: WheelEvent) => {
    if ((e.target as Element).closest?.(".strip")) return;
    e.preventDefault();
    const r = this.root!.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    let dx = e.deltaX, dy = e.deltaY;
    if (e.deltaMode === 1) { dx *= 16; dy *= 16; }
    if (e.ctrlKey || e.metaKey) this.zoomAt(mx, my, clamp(Math.exp(-dy * 0.0075), 0.6, 1.6), false);
    else { this.cam.x -= dx; this.cam.y -= dy; this.apply(false); }
  };
  pdown = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    // Text can be selected in the Markdown and typed in the editor, so a press there starts no pan.
    if ((e.target as Element).closest?.(".strip, textarea, input, .wmd")) return;
    if (this.state.panel) this.closePanel();
    if (this.root && document.activeElement !== this.root && !this.root.contains(document.activeElement)) this.root.focus({ preventScroll: true });
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, cx: this.cam.x, cy: this.cam.y, on: false };
  };
  pmove = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.on && Math.hypot(dx, dy) > 4) {
      d.on = true;
      try { this.root!.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      this.root!.classList.add("panning");
      window.getSelection?.()?.removeAllRanges();
    }
    if (d.on) { this.cam.x = d.cx + dx; this.cam.y = d.cy + dy; this.apply(false); }
  };
  pup = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    if (d.on) { this.suppress = true; setTimeout(() => { this.suppress = false; }, 60); }
    this.root!.classList.remove("panning");
    this.drag = null;
  };
  clickCap = (e: MouseEvent) => { if (this.suppress) { e.stopPropagation(); e.preventDefault(); this.suppress = false; } };

  override componentDidMount() {
    const r = this.root;
    if (!r) return;
    r.tabIndex = 0;
    r.addEventListener("wheel", this.wheel, { passive: false });
    r.addEventListener("pointerdown", this.pdown);
    r.addEventListener("pointermove", this.pmove);
    r.addEventListener("pointerup", this.pup);
    r.addEventListener("pointercancel", this.pup);
    r.addEventListener("click", this.clickCap, true);
    // The canvas moves by transform only. A browser scrolls the root to show a focused caret; undo that.
    r.addEventListener("scroll", () => { r.scrollLeft = 0; r.scrollTop = 0; });
    r.focus({ preventScroll: true });
    this.vw = r.clientWidth || 1440; this.vh = r.clientHeight || 900;
    this.ro = new ResizeObserver(() => {
      const w = r.clientWidth, h = r.clientHeight;
      if (w && h && (w !== this.vw || h !== this.vh)) {
        this.vw = w; this.vh = h;
        if (this.centered) this.go(this.state.cur, this.state.page, false);
      }
    });
    this.ro.observe(r);
    this.measure();
    document.fonts?.ready.then(() => this.measure());
    this.lateT = window.setTimeout(() => this.measure(), 900);
  }

  override componentWillUnmount() {
    const r = this.root;
    if (r) {
      r.removeEventListener("wheel", this.wheel);
      r.removeEventListener("pointerdown", this.pdown);
      r.removeEventListener("pointermove", this.pmove);
      r.removeEventListener("pointerup", this.pup);
      r.removeEventListener("pointercancel", this.pup);
      r.removeEventListener("click", this.clickCap, true);
    }
    this.ro?.disconnect();
    clearTimeout(this.lateT); clearTimeout(this.settleT);
    cancelAnimationFrame(this.raf);
  }

  override componentDidUpdate() {
    this.placeLabels();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => this.measure());
  }

  // ---------- geometry ----------
  measure() {
    const w = this.world;
    if (!w) return;
    const pos = (el: HTMLElement) => {
      let x = 0, y = 0;
      let e: HTMLElement | null = el;
      while (e && e !== w) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent as HTMLElement | null; }
      return { x, y };
    };
    const cards: Geo["cards"] = {}, lines: Geo["lines"] = {}, notes: Geo["notes"] = {}, groups: Geo["groups"] = {};
    w.querySelectorAll<HTMLElement>("[data-card]").forEach((el) => {
      const p = pos(el);
      const head = el.querySelector<HTMLElement>(".chead");
      const hy = head ? head.offsetTop + head.offsetHeight / 2 : 40;
      cards[el.getAttribute("data-card")!] = { x: p.x, y: p.y, w: el.offsetWidth, h: el.offsetHeight, hy };
    });
    w.querySelectorAll<HTMLElement>("[data-group]").forEach((el) => { const p = pos(el); groups[el.getAttribute("data-group")!] = { x: p.x, y: p.y, w: el.offsetWidth, h: el.offsetHeight, hy: 0 }; });
    w.querySelectorAll<HTMLElement>("[data-anc]").forEach((el) => { const k = el.getAttribute("data-anc"); if (!k) return; const p = pos(el); lines[k] = { y: p.y, h: el.offsetHeight }; });
    w.querySelectorAll<HTMLElement>("[data-note]").forEach((el) => { notes[el.getAttribute("data-note")!] = { y: pos(el).y, h: el.offsetHeight }; });
    // The reader's notes, apart from findings by their prefix.
    w.querySelectorAll<HTMLElement>("[data-rnote]").forEach((el) => { notes[`r:${el.getAttribute("data-rnote")!}`] = { y: pos(el).y, h: el.offsetHeight }; });
    // Attention points under their line, by key.
    w.querySelectorAll<HTMLElement>("[data-attn]").forEach((el) => { notes[`a:${el.getAttribute("data-attn")!}`] = { y: pos(el).y, h: el.offsetHeight }; });
    const heads: Record<string, number> = {};
    w.querySelectorAll<HTMLElement>("[data-step]").forEach((el) => { heads[el.getAttribute("data-step")!] = pos(el).y; });
    this.heads = heads;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of [...Object.values(cards), ...Object.values(groups)]) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
    if (!isFinite(x0)) return;
    const geo: Geo = { cards, lines, notes, groups, bounds: { x: x0 - 80, y: y0 - 240, w: x1 - x0 + 160, h: y1 - y0 + 320, hy: 0 } };
    this.arrowsEl?.querySelectorAll<HTMLElement>(".alabel").forEach((el) => {
      // Far zoom hides labels, so they have no size then; the last one stays.
      if (el.offsetWidth) this.labelSize[el.dataset.al!] = [el.offsetWidth, el.offsetHeight];
    });
    const str = JSON.stringify(geo);
    if (str !== this.geoStr) { this.geoStr = str; this.geo = geo; this.setState({ geo }); }
    if (!this.centered) { this.centered = true; this.go(this.startAt(), 0, false); } else this.placeLabels();
    const after = this.afterMeasure;
    this.afterMeasure = null;
    after?.();
  }

  readS() { return clamp((this.vw - 120) / CARD_W, 0.5, 1.15); }

  /** Camera for a card: page `page` of it, or with `at` the window that puts world y `at` mid-screen. */
  camFor(i: number, page: number, at?: number) {
    const id = this.order[i]!;
    let R = this.geo?.cards[id];
    if (!R) return null;
    // The first card of a step is framed from its step header, so the caption is read on arrival.
    const head = this.heads[id];
    if (head !== undefined && head < R.y) R = { ...R, y: head, h: R.y + R.h - head };
    const avail = this.vh - TOP_M - BOT_M;
    let s = this.readS();
    const x = this.vw / 2 - (R.x + R.w / 2) * s;
    const ph = avail / s;
    if (R.h <= ph + 1) return { x, y: TOP_M + (avail - R.h * s) / 2 - R.y * s, s, pages: 1, page: 0 };
    const stepW = ph - 72 / s;
    const pages = 1 + Math.ceil((R.h - ph) / stepW);
    const last = R.y + R.h - ph;
    let top: number;
    if (at == null) { page = clamp(page, 0, pages - 1); top = Math.min(R.y + page * stepW, last); }
    else { top = clamp(at - ph / 2, R.y, last); page = Math.min(pages - 1, Math.round((top - R.y) / stepW)); }
    return { x, y: TOP_M - top * s, s, pages, page };
  }

  pagesOf(i: number) { return this.camFor(i, 0)?.pages ?? 1; }

  /** A card that can be marked and is not fully marked yet. */
  unreviewed(i: number) {
    const c = this.byId[this.order[i]!];
    return !!c && c.markKeys.length > 0 && !this.cardDone(c);
  }

  /**
   * Where a review opens: with marks from an earlier sitting, the first card still to review, or the wrap-up when
   * none is left; else the overview.
   */
  startAt() {
    if (!this.D.cards.some((c) => c.markKeys.some((k) => this.state.rev.has(k)))) return 0;
    const i = this.order.findIndex((_, i) => this.unreviewed(i));
    return i >= 0 ? i : this.readOnly ? 0 : this.order.length - 1;
  }

  /** `note` makes that finding the current one; without it the current finding stays only while its card does. */
  go(i: number, page: number, anim = true, at?: number, note?: string) {
    i = clamp(i, 0, this.order.length - 1);
    const c = this.camFor(i, page, at);
    if (!c) return;
    this.cam = { x: c.x, y: c.y, s: c.s };
    this.apply(anim);
    const st = this.state;
    const curNote = note ?? (st.curNote && this.noteById[st.curNote]?.card === this.order[i] ? st.curNote : null);
    if (i !== st.cur || c.page !== st.page || curNote !== st.curNote) this.setState({ cur: i, page: c.page, curNote });
  }

  /** A move that is not the next or previous stop: remembers the camera, so Backspace returns to it. */
  jump(i: number, page: number, at?: number, note?: string) {
    const { cur, page: p, curNote } = this.state;
    this.hist.push({ cur, page: p, cam: { ...this.cam }, vw: this.vw, vh: this.vh, note: curNote });
    if (this.hist.length > HIST_MAX) this.hist.shift();
    this.go(i, page, true, at, note);
  }

  back() {
    const h = this.hist.pop();
    if (!h) return;
    // A saved camera is in screen px: after a resize only the stop it stood on is still right.
    if (h.vw !== this.vw || h.vh !== this.vh) { this.go(h.cur, h.page, true, undefined, h.note ?? undefined); return; }
    this.cam = h.cam;
    this.apply(true);
    this.setState({ cur: h.cur, page: h.page, curNote: h.note });
  }

  /** Moves to the card of a review note, with the note mid-screen. */
  goNote(id: string) {
    const at = this.geo?.notes[id];
    this.jump(this.order.indexOf(this.noteById[id]!.card), 0, at ? at.y + at.h / 2 : undefined, id);
  }

  /** Moves to the card of one of the reader's notes, with the note mid-screen. */
  goOwn(n: OwnNote) {
    const at = this.geo?.notes[`r:${n.id}`];
    this.jump(this.order.indexOf(n.card), 0, at ? at.y + at.h / 2 : undefined);
  }

  /**
   * The next (or previous) finding in the overview's order. Without a current finding, N starts at the first
   * undecided one.
   */
  stepNote(dir: number) {
    const rv = this.D.review;
    if (rv.state !== "ok") return;
    const at = this.state.curNote ? rv.notes.indexOf(this.state.curNote) : -1;
    const first = rv.notes.find((id) => !this.state.dec[this.noteById[id]!.n.key]) ?? rv.notes[0];
    const id = at < 0 ? (dir > 0 ? first : rv.notes[rv.notes.length - 1]) : rv.notes[at + dir];
    if (id) this.goNote(id);
  }

  /** Sets (or with `d` null removes) a finding's decision; a decided finding folds to one line. */
  decide(n: ViewNote, d: Decision | null) {
    this.setState((st) => {
      const dec = { ...st.dec };
      if (d) dec[n.key] = d; else delete dec[n.key];
      const openNotes = new Set(st.openNotes);
      openNotes.delete(n.id);
      return { dec, openNotes };
    });
    putState({ decisions: { [n.key]: d } });
  }

  /** A, D, L: decides the current finding, then moves to the next undecided one after it, wrapping. */
  decideCur(d: Decision) {
    const rv = this.D.review, id = this.state.curNote;
    if (rv.state !== "ok" || !id) return;
    const n = this.noteById[id]!.n;
    this.decide(n, d);
    const at = rv.notes.indexOf(id);
    for (let k = 1; k < rv.notes.length; k++) {
      const next = rv.notes[(at + k) % rv.notes.length]!;
      if (this.state.dec[this.noteById[next]!.n.key]) continue;
      // The fold moves everything below it: the target's place is known after the next measure.
      this.afterMeasure = () => this.goNote(next);
      return;
    }
  }

  /** The next card after the current one that is not fully reviewed, wrapping round. */
  nextUnreviewed() {
    const n = this.order.length;
    for (let k = 1; k < n; k++) {
      const i = (this.state.cur + k) % n;
      if (this.unreviewed(i)) { this.jump(i, 0); return; }
    }
  }

  step(dir: number) {
    const { cur, page } = this.state;
    if (dir > 0) {
      if (page < this.pagesOf(cur) - 1) this.go(cur, page + 1);
      else if (cur < this.order.length - 1) this.go(cur + 1, 0);
      else this.go(cur, page);
    } else {
      if (page > 0) this.go(cur, page - 1);
      else if (cur > 0) this.go(cur - 1, this.pagesOf(cur - 1) - 1);
      else this.go(0, 0);
    }
  }

  doFit(anim: boolean) {
    const g = this.geo;
    if (!g) return;
    const b = g.bounds;
    const avail = this.vh - TOP_M - BOT_M;
    const s = Math.min((this.vw - 80) / b.w, avail / b.h);
    this.cam = { s, x: (this.vw - b.w * s) / 2 - b.x * s, y: TOP_M + (avail - b.h * s) / 2 - b.y * s };
    this.apply(anim);
  }

  zoomAt(mx: number, my: number, f: number, anim: boolean) {
    const c = this.cam;
    const s2 = clamp(c.s * f, 0.06, 2.5);
    const wx = (mx - c.x) / c.s, wy = (my - c.y) / c.s;
    this.cam = { s: s2, x: mx - wx * s2, y: my - wy * s2 };
    this.apply(anim);
  }

  zoomBy(f: number) { this.zoomAt(this.vw / 2, this.vh / 2, f, true); }

  apply(anim: boolean) {
    const w = this.world, r = this.root;
    if (!w || !r) return;
    const { x, y, s } = this.cam;
    w.classList.toggle("glide", anim);
    r.classList.toggle("glide", anim);
    w.classList.add("moving");
    w.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${s.toFixed(4)})`;
    const inv = Math.min(1 / s, 6);
    w.style.setProperty("--inv", inv.toFixed(3));
    w.style.setProperty("--sw", Math.max(1, inv).toFixed(3));
    w.classList.toggle("far", s < FAR_AT);
    let gs = 24 * s;
    while (gs < 14) gs *= 3;
    r.style.backgroundSize = `${gs.toFixed(2)}px ${gs.toFixed(2)}px`;
    r.style.backgroundPosition = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
    this.placeLabels();
    clearTimeout(this.settleT);
    this.settleT = window.setTimeout(() => {
      w.classList.remove("moving", "glide");
      r.classList.remove("glide");
      const z = Math.round(s * 100);
      if (z !== this.state.zoom) this.setState({ zoom: z });
    }, anim ? 640 : 180);
  }

  // ---------- review state: a set of placement keys (plus ctx:<id> for context cards) ----------
  setRev(keys: string[], on: boolean) {
    const rev = new Set(this.state.rev);
    for (const k of keys) { if (on) rev.add(k); else rev.delete(k); }
    this.setState({ rev });
    putState({ reviewed: [...rev] });
  }

  toggleChecked(key: string) {
    const on = !this.state.checked.has(key);
    this.setState((st) => {
      const checked = new Set(st.checked);
      if (on) checked.add(key); else checked.delete(key);
      return { checked };
    });
    putState({ checked: { [key]: on } });
  }

  // ---------- the reader's notes ----------
  /** Hands the keyboard back to the canvas after the editor. */
  closeEditor() {
    this.setState({ editing: null });
    this.root?.focus({ preventScroll: true });
  }

  saveNote(text: string) {
    const ed = this.state.editing;
    const t = text.trim();
    if (!ed || !t) { this.closeEditor(); return; }
    const id = ed.id ?? newNoteId();
    const { card, path, side, line, row } = ed;
    this.setState((st) => {
      const own = st.own.filter((x) => x.id !== id);
      own.push({ id, path, side, line, row, text: t, card });
      return { own };
    });
    putState({ notes: { [id]: { path, side, line, text: t } } });
    this.closeEditor();
  }

  deleteNote(id: string) {
    this.setState((st) => ({ own: st.own.filter((x) => x.id !== id), editing: st.editing?.id === id ? null : st.editing }));
    putState({ notes: { [id]: null } });
  }

  rnoteView(n: OwnNote): RNoteV {
    return {
      id: n.id, text: n.text, loc: readerLoc(n),
      edit: () => this.setState({ editing: { card: n.card, path: n.path, side: n.side, line: n.line, row: n.row, id: n.id } }),
      del: () => this.deleteNote(n.id),
    };
  }

  /** `cur` is the id of the current finding, which is outlined. */
  noteView(n: ViewNote, cur: string | null): NoteV {
    const dec = this.state.dec[n.key];
    return {
      id: n.id, cls: `fp${n.priority}${n.id === cur ? " ncur" : ""}${dec === "disagree" ? " ndis" : ""}`, pri: `P${n.priority}`,
      basis: n.basis === "reproduced" ? "Reproduced" : "By reading", title: n.title, body: n.body, loc: noteLoc(n),
      dec: dec ? DEC_DONE[dec] : "", fold: !!dec && !this.state.openNotes.has(n.id),
      reopen: () => this.setState((st) => ({ openNotes: new Set(st.openNotes).add(n.id) })),
      decide: this.readOnly ? null : DECISIONS.map(({ d, label }) => ({ label, on: dec === d, act: () => this.decide(n, dec === d ? null : d) })),
    };
  }

  allIn(keys: string[]) { return keys.length > 0 && keys.every((k) => this.state.rev.has(k)); }
  cardDone(c: ViewCard) { return this.allIn(c.markKeys); }

  cardLines(c: ViewCard) {
    let total = 0, rev = 0;
    for (const f of c.files) for (const b of f.blocks) {
      total += b.adds + b.dels;
      if (this.allIn(b.keys)) rev += b.adds + b.dels;
    }
    return { total, rev };
  }

  toggleCard(c: ViewCard) { this.setRev(c.markKeys, !this.cardDone(c)); }
  toggleBlock(b: Block) { this.setRev(b.keys, !this.allIn(b.keys)); }

  expand(c: ViewCard, f: ViewFile, bi: number, dir: "up" | "down", amount: number) {
    const k = `${c.id}/${f.path}/${bi}`;
    const e = { up: 0, down: 0, ...this.state.ext[k] };
    e[dir] += amount;
    const b = f.blocks[bi]!;
    this.ensure(f.path, f.total, b.s - e.up, b.e + e.down).then(
      () => this.setState((st) => ({ ext: { ...st.ext, [k]: e } })),
      (err) => console.error(err),
    );
  }

  toggleFold(c: ViewCard, open: boolean) {
    if (open) { this.setState((st) => ({ unfold: { ...st.unfold, [c.id]: false } })); return; }
    Promise.all(c.files.flatMap((f) => f.blocks.filter((b) => b.s >= 0).map((b) => this.ensure(f.path, f.total, b.s, b.e)))).then(
      () => this.setState((st) => ({ unfold: { ...st.unfold, [c.id]: true } })),
      (err) => console.error(err),
    );
  }

  // ---------- view building ----------
  /**
   * While a card is folded, the blocks holding one of its findings, anchored attention points, or the reader's notes
   * (by path), and those drawn with them: finding ids, attention keys prefixed "a:", and reader's note ids prefixed "r:". A block counts only when its rows are loaded.
   */
  findingBlocks(c: ViewCard, own: OwnNote[]) {
    const blocks = new Map<string, Set<number>>(), inline = new Set<string>();
    const items = [
      ...c.notes.map((n) => ({ id: n.id, path: n.path, row: n.row })),
      ...own.map((n) => ({ id: `r:${n.id}`, path: n.path, row: n.row })),
      ...c.attention.flatMap((a) => (a.path !== undefined && a.row !== undefined ? [{ id: `a:${a.key}`, path: a.path, row: a.row }] : [])),
    ];
    for (const n of items) {
      const f = n.row < 0 ? undefined : c.files.find((v) => v.path === n.path);
      const bi = f ? f.blocks.findIndex((b) => b.s <= n.row && n.row <= b.e) : -1;
      const cache = this.rows.get(n.path);
      if (bi < 0 || !cache) continue;
      const b = f!.blocks[bi]!;
      let loaded = true;
      for (let i = b.s; i <= b.e && loaded; i++) loaded = !!cache[i];
      if (!loaded) continue;
      let set = blocks.get(n.path);
      if (!set) blocks.set(n.path, (set = new Set()));
      set.add(bi);
      inline.add(n.id);
    }
    for (const n of c.notes) if (n.row < 0 && blocks.has(n.path)) inline.add(n.id);
    return { blocks, inline };
  }

  /** An attention point; `top`: drawn at the card top, where an anchored one names its line. */
  attnView(a: ViewAttention, top: boolean): AttnV {
    return {
      id: a.key, text: a.text, loc: top && a.path !== undefined ? attnLoc(a) : "",
      on: this.state.checked.has(a.key), toggle: this.readOnly ? null : () => this.toggleChecked(a.key),
    };
  }

  /** Moves to an attention point's block when it is drawn under its line, else to its card. */
  goAttn(card: string, key: string) {
    const at = this.geo?.notes[`a:${key}`];
    this.jump(this.order.indexOf(card), 0, at ? at.y + at.h / 2 : undefined);
  }

  /** The editor where `ed` is open. */
  editorView(ed: Editing): EditorV {
    return {
      id: `${ed.card}|${ed.path}|${ed.row}|${ed.id ?? ""}`,
      initial: ed.id ? this.state.own.find((x) => x.id === ed.id)?.text ?? "" : "",
      save: (t) => this.saveNote(t), cancel: () => this.closeEditor(), resized: () => this.measure(),
    };
  }

  /** `only` and `inline` narrow a folded card's file to the blocks and notes of findingBlocks(). `own` are the card's reader's notes. */
  fileRows(c: ViewCard, f: ViewFile, anc: Anc, cardDone: boolean, ownNotes: OwnNote[], only?: Set<number>, inline?: Set<string>): RowV[] {
    const st = this.state;
    const N = f.total;
    const cache = this.rows.get(f.path) ?? [];
    const own = new Set(c.markKeys);
    const isCtx = c.kind === "context";
    const rows: RowV[] = [];
    const cur = st.curNote;
    const notes = c.notes.filter((n) => n.path === f.path && (!inline || inline.has(n.id)));
    const ed = st.editing && st.editing.card === c.id && st.editing.path === f.path ? st.editing : null;
    const mineR = ownNotes.filter((n) => n.path === f.path && n.id !== ed?.id && (!inline || inline.has(`r:${n.id}`)));
    const attn = c.attention.filter((a) => a.path === f.path && a.row !== undefined && (!inline || inline.has(`a:${a.key}`)));
    for (const n of notes) if (n.row < 0) rows.push({ note: this.noteView(n, cur) });
    const hh = (b: Block) => {
      const on = cardDone || this.allIn(b.keys);
      rows.push({ hh: true, label: b.label, adds: b.adds, dels: b.dels, cls: on ? "on" : "", btn: on ? "Block reviewed" : "Mark block", toggle: this.readOnly ? null : () => this.toggleBlock(b) });
    };
    // Files without rows (binary, submodule, mode-only, pure rename): a header per block, nothing else.
    if (!only) for (const b of f.blocks) if (b.s < 0) hh(b);
    const ranges = f.blocks.map((b, bi) => ({ b, bi })).filter(({ b, bi }) => b.s >= 0 && (!only || only.has(bi))).map(({ b, bi }) => {
      const e = st.ext[`${c.id}/${f.path}/${bi}`] ?? { up: 0, down: 0 };
      return { bi, s: Math.max(0, b.s - e.up), e: Math.min(N - 1, b.e + e.down) };
    }).sort((x, y) => x.s - y.s);
    const merged: { s: number; e: number; bs: number[] }[] = [];
    for (const r of ranges) {
      const last = merged[merged.length - 1];
      if (last && r.s <= last.e + 1) { last.e = Math.max(last.e, r.e); last.bs.push(r.bi); }
      else merged.push({ s: r.s, e: r.e, bs: [r.bi] });
    }
    const gap = (text: string, act: () => void) => rows.push({ gap: true, act, text });
    const showAmt = (hidden: number) => (hidden <= 15 ? hidden : 10);
    if (merged.length && merged[0]!.s > 0) {
      const m = merged[0]!, hidden = m.s, b = f.blocks[m.bs[0]!]!, amt = showAmt(hidden);
      gap(`↑  ${plural(hidden, "line")} above  ·  show ${amt === hidden ? "all" : amt}`, () => this.expand(c, f, m.bs[0]!, "up", b.s - m.s + amt));
    }
    merged.forEach((m, mi) => {
      if (mi > 0) {
        const prev = merged[mi - 1]!;
        const hidden = m.s - prev.e - 1, b = f.blocks[m.bs[0]!]!, amt = showAmt(hidden);
        gap(`↕  ${plural(hidden, "line")} unchanged  ·  show ${amt === hidden ? "all" : amt}`, () => this.expand(c, f, m.bs[0]!, "up", b.s - m.s + amt));
      }
      for (let i = m.s; i <= m.e; i++) {
        if (!isCtx) for (const bi of m.bs) { const b = f.blocks[bi]!; if (i === Math.max(m.s, b.s)) hh(b); }
        const r = cache[i];
        row: if (r) {
          let [sign] = r;
          const [, o, n, toks, key, add] = r;
          // Lines owned by another card: an added line reads as context, a deleted one is left out.
          const mine = !!key && own.has(key);
          if (key && !mine) { if (sign === "-") break row; sign = " "; }
          const hd = mine && (cardDone || st.rev.has(key!));
          const kNew = n !== null ? `${c.id}|${f.path}|new|${n}` : "";
          const kOld = o !== null ? `${c.id}|${f.path}|old|${o}` : "";
          const ak = sign !== "-" && kNew && anc[kNew] ? kNew : sign !== "+" && kOld && anc[kOld] ? kOld : "";
          const a = ak ? anc[ak] : undefined;
          let cls = sign === "+" ? (add ? "a ao" : "a") : sign === "-" ? "d" : sign === "~" ? "ws" : "";
          if (hd) cls += " hd";
          if (a) cls += ` anc ak-${a.kind}${a.hot ? " ahot" : ""}`;
          // The lines a finding is about carry its priority colour in the gutter; the worst one wins.
          let pri = 4;
          for (const nt of notes) {
            if (st.dec[nt.key] === "disagree") continue;
            const num = nt.side === "new" ? (sign === "-" ? null : n) : sign === "+" ? null : o;
            if (nt.lines && num !== null && num >= nt.lines[0] && num <= nt.lines[1]) pri = Math.min(pri, nt.priority);
          }
          if (pri < 4) cls += ` fd fp${pri}`;
          const shown = sign === "-" ? "" : n ?? "";
          const side = sign === "+" ? "new" : "old", line = sign === "+" ? n : o;
          const addNote = !this.readOnly && mine && (sign === "+" || sign === "-") && line !== null
            ? () => this.setState({ editing: { card: c.id, path: f.path, side, line, row: i } })
            : null;
          rows.push({ ln: true, cls, o: o ?? "", n: shown, sg: sign === "-" ? "−" : sign === " " ? "" : sign, toks, anc: ak, add: addNote });
        }
        // After its last line, also while that row is not loaded or not drawn on this card. Attention before findings.
        for (const a of attn) if (a.row === i) rows.push({ attn: this.attnView(a, false) });
        for (const nt of notes) if (nt.row === i) rows.push({ note: this.noteView(nt, cur) });
        for (const rn of mineR) if (rn.row === i) rows.push({ rnote: this.rnoteView(rn) });
        if (ed && ed.row === i) rows.push({ editor: this.editorView(ed) });
      }
    });
    if (merged.length) {
      const m = merged[merged.length - 1]!;
      const hidden = N - 1 - m.e;
      if (hidden > 0) {
        const bi = m.bs[m.bs.length - 1]!, b = f.blocks[bi]!, amt = showAmt(hidden);
        gap(`↓  ${plural(hidden, "line")} below  ·  show ${amt === hidden ? "all" : amt}`, () => this.expand(c, f, bi, "down", m.e - b.e + amt));
      }
    }
    return rows;
  }

  cardView(c: ViewCard, curId: string, nxId: string | undefined, anc: Anc): CardV {
    const st = this.state;
    const idx = this.order.indexOf(c.id);
    const done = this.cardDone(c);
    const isCtx = c.kind === "context";
    const open = !c.folded || !!st.unfold[c.id];
    let cls = "kk-" + c.kind;
    if (isCtx) cls += " ctx";
    if (c.kind === "uncovered") cls += " unc";
    if (done) cls += " rev";
    if (c.id === curId) cls += " cur";
    if (c.id === nxId) cls += " nx";
    if (!open) cls += " folded";
    const lines = this.cardLines(c);
    const partial = !done && !isCtx && lines.rev > 0 ? `${lines.rev} of ${lines.total} lines` : "";
    const adds = c.files.reduce((s, f) => s + f.adds, 0), dels = c.files.reduce((s, f) => s + f.dels, 0);
    const own = st.own.filter((n) => n.card === c.id);
    // Folded, a card still shows the blocks its findings and the reader's notes are on.
    const part = open ? null : this.findingBlocks(c, own);
    const shown = part ? c.files.filter((f) => part.blocks.has(f.path)) : c.files;
    const files = shown.map((f) => ({
      path: f.oldPath ? `${f.oldPath} → ${f.path}` : f.path,
      note: f.note ? NOTE_LABEL[f.note]! : "",
      ws: f.ws ? `~${f.ws} whitespace` : "",
      adds: f.adds, dels: f.dels, hasStat: !isCtx,
      rows: this.fileRows(c, f, anc, done, own, part?.blocks.get(f.path), part?.inline),
    }));
    let rest = adds + dels;
    if (part) for (const f of shown) for (const bi of part.blocks.get(f.path)!) rest -= f.blocks[bi]!.adds + f.blocks[bi]!.dels;
    const some = !!part && shown.length > 0;
    const more = c.files.length - shown.length;
    const b0 = isCtx ? c.files[0]?.blocks[0] : undefined;
    const undecided = c.notes.filter((n) => !st.dec[n.key]);
    const above = part ? own.filter((n) => !part.inline.has(`r:${n.id}`)) : [];
    const edAbove = st.editing && above.some((n) => n.id === st.editing!.id) ? st.editing : null;
    return {
      id: c.id, cls, kindLabel: KIND_LABEL[c.kind] ?? c.kind, title: c.title, why: c.why,
      attn: c.attention.filter((a) => a.row === undefined || (part !== null && !part.inline.has(`a:${a.key}`))).map((a) => this.attnView(a, true)),
      hasStats: !isCtx, adds, dels, isCtx,
      ctxRange: b0?.label ?? "",
      go: () => this.jump(idx, 0),
      toggle: this.readOnly ? null : () => this.toggleCard(c),
      done,
      rvLabel: isCtx ? (done ? "Read" : "Mark read") : done ? "Reviewed" : "Mark reviewed",
      partial,
      foldable: c.folded, foldBelow: some, files,
      foldText: some
        ? `${more ? `${plural(more, "more file")}  ·  ` : ""}${rest} more changed lines`
        : `${plural(c.files.length, "file")}  ·  ${adds + dels} changed lines`,
      foldBtn: open ? "Fold" : some ? "Show all" : "Show changes",
      fold: () => this.toggleFold(c, open),
      farMeta: isCtx ? "Context" : `${KIND_LABEL[c.kind] ?? c.kind}  +${adds} −${dels}`,
      notes: part ? c.notes.filter((n) => !part.inline.has(n.id)).map((n) => this.noteView(n, st.curNote)) : [],
      farFind: undecided.length ? plural(undecided.length, "finding") : "",
      farFindCls: undecided.length ? `fp${Math.min(...undecided.map((n) => n.priority))}` : "",
      rnotes: above.filter((n) => n.id !== edAbove?.id).map((n) => this.rnoteView(n)),
      editor: edAbove ? this.editorView(edAbove) : null,
      farNotes: own.length ? plural(own.length, "note") : "",
    };
  }

  // ---------- arrows ----------
  /** World y of an arrow end's anchor line, or null when the end has no visible anchor. */
  lineY(g: Geo, ep: End) {
    if (!ep.line) return null;
    const l = g.lines[`${ep.card}|${ep.path}|${ep.side ?? "new"}|${ep.line}`];
    return l ? l.y + Math.min(l.h, 20) / 2 : null;
  }

  /** Arrow curves for a geometry, by arrow id. */
  curves(g: Geo): Map<string, Curve> {
    if (g === this.curveGeo) return this.curveMap;
    const out = new Map<string, Curve>();
    for (const a of this.D.arrows) {
      const R1 = g.cards[a.from.card], R2 = g.cards[a.to.card];
      if (!R1 || !R2) continue;
      // An end without a visible anchor line attaches at the card's header row.
      const y1 = this.lineY(g, a.from), y2 = this.lineY(g, a.to);
      let p0: [number, number], p3: [number, number], n0: [number, number], n3: [number, number];
      const hOverlap = Math.min(R1.x + R1.w, R2.x + R2.w) - Math.max(R1.x, R2.x);
      if (hOverlap > 0 && y1 == null && y2 == null) {
        const x = Math.max(R1.x, R2.x) + hOverlap / 2;
        if (R2.y > R1.y) { p0 = [x, R1.y + R1.h]; n0 = [0, 1]; p3 = [x, R2.y]; n3 = [0, -1]; }
        else { p0 = [x, R1.y]; n0 = [0, -1]; p3 = [x, R2.y + R2.h]; n3 = [0, 1]; }
      } else {
        const Y1 = y1 ?? R1.y + R1.hy, Y2 = y2 ?? R2.y + R2.hy;
        const toRight = hOverlap > 0 ? false : R2.x + R2.w / 2 > R1.x + R1.w / 2;
        if (hOverlap > 0) { p0 = [R1.x, Y1]; n0 = [-1, 0]; p3 = [R2.x, Y2]; n3 = [-1, 0]; }
        else if (toRight) { p0 = [R1.x + R1.w, Y1]; n0 = [1, 0]; p3 = [R2.x, Y2]; n3 = [-1, 0]; }
        else { p0 = [R1.x, Y1]; n0 = [-1, 0]; p3 = [R2.x + R2.w, Y2]; n3 = [1, 0]; }
      }
      const dist = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
      const k = clamp(dist * 0.42, 40, 260);
      const c1 = [p0[0] + n0[0] * k, p0[1] + n0[1] * k] as const;
      const c2 = [p3[0] + n3[0] * k, p3[1] + n3[1] * k] as const;
      out.set(a.id, { a, p: [p0, c1, c2, p3], ang: Math.atan2(-n3[1], -n3[0]) * 180 / Math.PI, dot: y1 != null });
    }
    this.curveGeo = g;
    return (this.curveMap = out);
  }

  arrowViews(curId: string): ArrowV[] {
    const g = this.state.geo;
    if (!g) return [];
    const out: ArrowV[] = [];
    const f = (v: number) => v.toFixed(1);
    for (const { a, p: [p0, c1, c2, p3], ang, dot } of this.curves(g).values()) {
      const hot = curId !== "overview" && (a.from.card === curId || a.to.card === curId);
      out.push({
        id: a.id,
        d: `M${f(p0[0])} ${f(p0[1])} C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p3[0])} ${f(p3[1])}`,
        cls: `ak-${ARROW_CLS[a.kind]}${hot ? " hot" : ""}${curId === "overview" ? " calm" : ""}`,
        ht: `translate(${f(p3[0])}px, ${f(p3[1])}px) rotate(${ang.toFixed(1)}deg) scale(var(--sw, 1))`,
        dt: `translate(${f(p0[0])}px, ${f(p0[1])}px) scale(var(--sw, 1))`,
        dotCls: dot ? "" : "nodot",
        kindLabel: ARROW_LABEL[a.kind], label: a.label ?? "",
        follow: (e) => this.follow(a.id, e),
      });
    }
    return out;
  }

  /** Click on an arrow or its label: go to the end farther from the pointer. */
  follow(id: string, e: React.MouseEvent) {
    const w = this.world, g = this.geo;
    const c = g && this.curves(g).get(id);
    if (!w || !g || !c) return;
    // The world's box on screen is the camera as drawn, also in the middle of a glide.
    const b = w.getBoundingClientRect();
    const s = b.width / w.offsetWidth;
    const x = (e.clientX - b.left) / s, y = (e.clientY - b.top) / s;
    const [p0, , , p3] = c.p;
    const far = Math.hypot(x - p0[0], y - p0[1]) < Math.hypot(x - p3[0], y - p3[1]) ? c.a.to : c.a.from;
    const i = this.order.indexOf(far.card);
    if (i >= 0) this.jump(i, 0, this.lineY(g, far) ?? undefined);
  }

  /**
   * Keeps each arrow label on the on-screen part of its curve: as near the curve's middle as the screen
   * allows, and clear of the labels placed before it where the curve has room.
   */
  placeLabels() {
    const el = this.arrowsEl, g = this.geo;
    const { x, y, s } = this.cam;
    if (!el || !g || s < FAR_AT) return; // far zoom hides labels
    const box = { x0: (LABEL_PAD - x) / s, y0: (LABEL_PAD - y) / s, x1: (this.vw - LABEL_PAD - x) / s, y1: (this.vh - LABEL_BOT - y) / s };
    const curves = this.curves(g);
    const fit = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : clamp(v, lo, hi));
    const taken: number[] = []; // x0, y0, x1, y1 of every label placed on screen so far
    el.querySelectorAll<HTMLElement>(".alabel").forEach((lab) => {
      const id = lab.dataset.al!;
      const c = curves.get(id);
      if (!c) return;
      const [w, h] = this.labelSize[id] ?? [0, 0];
      let cx = 0, cy = 0, set = false;
      const onScreen = visibleSpots(c.p, box, (px, py) => {
        // Pull the whole pill inside the screen, not just its centre.
        const nx = fit(px, box.x0 + w / 2, box.x1 - w / 2), ny = fit(py, box.y0 + h / 2, box.y1 - h / 2);
        let clash = false;
        // Lines run under cards, so a label over a card would sit on a hidden stretch of its curve.
        for (const k in g.cards) {
          const r = g.cards[k]!;
          if (nx - w / 2 < r.x + r.w && nx + w / 2 > r.x && ny - h / 2 < r.y + r.h && ny + h / 2 > r.y) { clash = true; break; }
        }
        for (let k = 0; k < taken.length && !clash; k += 4) {
          clash = nx - w / 2 < taken[k + 2]! && nx + w / 2 > taken[k]! && ny - h / 2 < taken[k + 3]! && ny + h / 2 > taken[k + 1]!;
        }
        // The spot nearest the middle stands unless a free one turns up.
        if (!set || !clash) { cx = nx; cy = ny; set = true; }
        return !clash;
      });
      if (onScreen) taken.push(cx - w / 2 - LABEL_GAP, cy - h / 2 - LABEL_GAP, cx + w / 2 + LABEL_GAP, cy + h / 2 + LABEL_GAP);
      else [cx, cy] = bezAt(c.p, 0.5); // the arrow is off screen, and so is its label
      const left = `${cx.toFixed(1)}px`, top = `${cy.toFixed(1)}px`;
      if (lab.style.left !== left) lab.style.left = left;
      if (lab.style.top !== top) lab.style.top = top;
    });
  }

  renderVals(): ViewProps {
    const st = this.state;
    const D = this.D;
    const curId = this.order[st.cur]!;
    const nxId = this.order[st.cur + 1];
    const anc: Anc = {};
    for (const a of D.arrows) {
      const hot = curId !== "overview" && (a.from.card === curId || a.to.card === curId);
      for (const ep of [a.from, a.to]) {
        if (!ep.line) continue;
        const k = `${ep.card}|${ep.path}|${ep.side ?? "new"}|${ep.line}`;
        anc[k] = { kind: ARROW_CLS[a.kind], hot: hot || !!anc[k]?.hot };
      }
    }

    // progress
    let tot = 0, rev = 0, cardsTot = 0, cardsDone = 0;
    const gstat: Record<string, { tot: number; rev: number; n: number; nd: number; adds: number; dels: number }> = {};
    for (const g of D.groups) gstat[g.id] = { tot: 0, rev: 0, n: 0, nd: 0, adds: 0, dels: 0 };
    for (const c of D.cards) {
      const gs = gstat[c.group]!;
      const done = this.cardDone(c);
      gs.n++;
      if (done) gs.nd++;
      if (c.kind === "context") continue;
      const l = this.cardLines(c);
      tot += l.total; rev += l.rev; cardsTot++; if (done) cardsDone++;
      gs.tot += l.total; gs.rev += l.rev;
      for (const f of c.files) { gs.adds += f.adds; gs.dels += f.dels; }
    }
    const pct = tot ? Math.round(100 * rev / tot) : 0;
    const nChanges = D.groups.filter((g) => !g.warn).length;
    const warnGroup = D.groups.find((g) => g.warn);
    const nUncovered = warnGroup ? gstat[warnGroup.id]!.n : 0;

    const curStep = this.stepOf[curId];
    const groupView = (g: ViewGroup): GroupV => {
      const s = gstat[g.id]!;
      return {
        id: g.id,
        cls: (g.warn ? "warn" : "") + (s.tot && s.rev === s.tot ? " gdone" : ""),
        label: g.warn ? "Outside the story" : `Change ${g.n} of ${nChanges}`,
        title: g.title, summary: g.summary,
        progText: this.readOnly ? "" : `${s.nd} of ${s.n} cards`,
        pct: s.tot ? Math.round(100 * s.rev / s.tot) : 0,
        cols: g.cols.map((col) => ({
          step: col.step
            ? { ...col.step, first: col.cards[0]!, cls: col.step.n === curStep ? "cur" : "", go: () => this.jump(this.order.indexOf(col.cards[0]!), 0) }
            : null,
          cards: col.cards.map((id) => this.cardView(this.byId[id]!, curId, nxId, anc)),
        })),
      };
    };
    const rows = D.groupRows.map((ids) => ({ groups: ids.map((id) => groupView(this.groupById[id]!)) }));

    const ovGroups = D.groups.slice().sort((a, b) => Number(a.warn) - Number(b.warn) || a.n - b.n).map((g) => {
      const s = gstat[g.id]!;
      const firstIdx = Math.min(...g.cols.flatMap((col) => col.cards.map((id) => this.order.indexOf(id))));
      return {
        key: g.id,
        n: g.warn ? "!" : String(g.n), title: g.title, warn: g.warn ? "warn" : "",
        meta: `+${s.adds} −${s.dels}  ·  ${plural(s.n, "card")}`,
        pct: s.tot ? Math.round(100 * s.rev / s.tot) : 0,
        prog: this.readOnly ? "" : `${s.rev}/${s.tot}`,
        go: () => this.jump(isFinite(firstIdx) ? firstIdx : 0, 0),
        steps: g.cols.flatMap((col) => (col.step
          ? [{ n: col.step.n, title: col.step.title, cls: col.step.n === curStep ? "cur" : "", go: () => this.jump(this.order.indexOf(col.cards[0]!), 0) }]
          : [])),
      };
    });

    const curCard = this.byId[curId];
    const pages = this.geo ? this.pagesOf(st.cur) : 1;
    const curDone = curCard ? this.cardDone(curCard) : false;
    const heading = nChanges === 0 ? "No story yet" : nChanges === 1 ? "This PR is one change" : `This PR is ${nChanges} separate changes`;
    const far = [nChanges ? plural(nChanges, "change") : "", nUncovered ? `${plural(nUncovered, "card")} not covered` : ""].filter(Boolean).join("  ·  ");
    const banner = D.banner
      ? { level: D.banner.level, text: D.banner.text, findings: D.banner.findings.slice(0, BANNER_MAX), more: Math.max(0, D.banner.findings.length - BANNER_MAX) }
      : null;
    const rv = D.review;
    const blocking = rv.state === "ok" ? rv.notes.filter((id) => this.noteById[id]!.n.priority <= 1).length : 0;
    const decOf = (id: string) => st.dec[this.noteById[id]!.n.key];
    const nDecided = rv.state === "ok" ? rv.notes.filter((id) => decOf(id)).length : 0;
    // The validator lets "incorrect" stand without a P0 or P1 finding; there is then nothing to count.
    const verdict = rv.state !== "ok" ? "" : rv.verdict === "correct" ? "No blocking findings" : blocking ? plural(blocking, "blocking finding") : "Marked incorrect";
    const review: ReviewV = rv.state === "none"
      ? rv
      : rv.state === "invalid"
        ? { state: "invalid", errors: rv.errors.slice(0, BANNER_MAX), more: Math.max(0, rv.errors.length - BANNER_MAX) }
        : {
          state: "ok", verdict, verdictCls: rv.verdict, summary: rv.summary,
          checks: rv.checks.map((c) => ({ cls: CHECK_CLS[c.kind], label: CHECK_LABEL[c.kind], command: c.command, at: c.at ?? "", notes: c.notes })),
          passed: rv.passed, unrun: rv.checks.length + rv.passed.length === 0,
          findHead: this.readOnly ? "Findings" : `Findings  ·  ${nDecided} of ${rv.notes.length} decided`,
          findings: rv.notes.map((id) => {
            const n = this.noteById[id]!.n, d = decOf(id);
            return { id, cls: `fp${n.priority}${d === "disagree" ? " ndis" : ""}`, pri: `P${n.priority}`, title: n.title, loc: noteLoc(n), dec: d ? DEC_DONE[d] : "", go: () => this.goNote(id) };
          }),
        };
    const farReview = rv.state === "ok"
      ? `Review: ${verdict.toLowerCase()}  ·  ${plural(rv.notes.length, "finding")}${this.readOnly ? "" : `  ·  ${rv.notes.length - nDecided} undecided`}`
      : "";
    const stop = curCard && !this.readOnly ? this.blocker(curCard) : undefined;

    return {
      setRoot: this.setRoot, setWorld: this.setWorld, setArrows: this.setArrows, onKey: this.onKey, onFocus: this.onFocus, onBlur: this.onBlur,
      palette: this.styles,
      ovCls: curId === "overview" ? "cur" : nxId === "overview" ? "nx" : "",
      prTitle: D.pr.title, prSummary: D.pr.summary, know: D.pr.context,
      prMeta: `${plural(D.pr.files, "file")}  ·  +${D.pr.adds} −${D.pr.dels}${D.pr.ws ? `  ·  ~${D.pr.ws} whitespace-only` : ""}`,
      banner,
      ovFarLine: [far, farReview].filter(Boolean).join("  ·  "), ovHeading: heading, review,
      ovGroups, rows, wrap: this.readOnly ? null : this.wrapView(curId, rev, tot, cardsDone, cardsTot, nChanges > 0),
      arrows: this.arrowViews(curId),
      pctW: pct + "%",
      progText: `${rev} of ${tot} lines`,
      progCards: `${cardsDone}/${cardsTot} cards`,
      posText: curStep ? `Step ${curStep} of ${this.steps}` : `${st.cur + 1}/${this.order.length}`,
      posTitle: curCard ? curCard.title : curId === WRAPUP ? "Wrap-up" : "Overview",
      pageText: pages > 1 ? `part ${st.page + 1} of ${pages}` : "",
      markLabel: curId === WRAPUP ? "" : curId === "overview" ? "Start reading" : stop ? `Go to P${stop.priority} finding` : curDone ? "Reviewed · next" : "Mark reviewed",
      markCls: curDone ? "primary on" : "primary",
      next: this.next, prev: this.prev, markCur: this.markCur, fit: this.fit, zoomIn: this.zoomIn, zoomOut: this.zoomOut,
      zoom: st.zoom,
      showHint: !st.focused,
      panel: st.panel, toggleSettings: this.toggleSettings, toggleHelp: this.toggleHelp,
      themes: THEMES.map((t) => ({ id: t.id, label: t.label, on: t.id === st.settings.theme, pick: () => this.setTheme(t.id) })),
      readOnly: this.readOnly,
    };
  }

  wrapView(curId: string, rev: number, tot: number, cardsDone: number, cardsTot: number, story: boolean): WrapV {
    const D = this.D, st = this.state, rv = D.review;
    const goCard = (id: string) => () => this.jump(this.order.indexOf(id), 0);
    const pos = new Map(this.order.map((id, i) => [id, i]));
    const unrev = this.order.flatMap((id, i) => (this.unreviewed(i) ? [{ id, title: this.byId[id]!.title, go: goCard(id) }] : []));
    let finds: WrapV["finds"] = null;
    const agreed: { pri: string; loc: string; title: string; body: string }[] = [];
    if (rv.state === "ok") {
      const heads: [Decision | undefined, string][] = [["agree", "Agreed"], ["disagree", "Disagreed"], ["later", "Later"], [undefined, "Undecided"]];
      finds = heads.map(([d, head]) => ({
        head,
        items: rv.notes.filter((id) => st.dec[this.noteById[id]!.n.key] === d).map((id) => {
          const n = this.noteById[id]!.n;
          return { id, cls: `fp${n.priority}`, pri: `P${n.priority}`, title: n.title, loc: noteLoc(n), go: () => this.goNote(id) };
        }),
      })).filter((g) => g.items.length);
      for (const id of rv.notes) {
        const n = this.noteById[id]!.n;
        if (st.dec[n.key] === "agree") agreed.push({ pri: `P${n.priority}`, loc: noteLoc(n), title: n.title, body: n.body });
      }
    }
    const attn = D.order.flatMap((id) => {
      const c = this.byId[id];
      return c ? c.attention.filter((a) => !st.checked.has(a.key)).map((a) => ({ key: a.key, text: a.text, card: c.title, go: () => this.goAttn(id, a.key) })) : [];
    });
    const fileAt = (n: OwnNote) => this.byId[n.card]!.files.findIndex((f) => f.path === n.path);
    const own = st.own.slice().sort((a, b) => pos.get(a.card)! - pos.get(b.card)! || fileAt(a) - fileAt(b) || a.row - b.row);
    const md = wrapupMarkdown({
      title: story ? D.pr.title : null, base: D.pr.base, head: D.pr.head, reviewed: rev, total: tot,
      findings: agreed, notes: own.map((n) => ({ loc: readerLoc(n), text: n.text })),
    });
    const copied = st.copied?.md === md ? st.copied : null;
    return {
      cls: curId === WRAPUP ? "cur" : this.order[st.cur + 1] === WRAPUP ? "nx" : "",
      farLine: `${rev} of ${tot} lines reviewed`,
      line: `${rev} of ${tot} changed lines reviewed  ·  ${cardsDone} of ${cardsTot} cards`,
      unrev, finds, attn,
      notes: own.map((n) => ({ id: n.id, text: n.text, loc: readerLoc(n), go: () => this.goOwn(n) })),
      md,
      copy: () => navigator.clipboard.writeText(md).then(
        () => this.setState({ copied: { md, ok: true } }),
        () => this.setState({ copied: { md, ok: false } }),
      ),
      copyLabel: !copied ? COPY : copied.ok ? "Copied" : "Select the text above to copy",
    };
  }

  override render() {
    return <View {...this.renderVals()} />;
  }
}
