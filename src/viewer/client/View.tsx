// The markup of the canvas. Everything it shows comes from App.renderVals().

import { type CSSProperties, type ReactNode, useLayoutEffect, useRef } from "react";
import type { Tok } from "../types.ts";

export type RowV =
  /** `add` opens a note editor on this line; null where the reader cannot write one. */
  | { ln: true; cls: string; o: string | number; n: string | number; sg: string; toks: Tok[]; anc: string; add: (() => void) | null }
  | { hh: true; label: string; adds: number; dels: number; cls: string; btn: string; toggle: (() => void) | null }
  | { gap: true; text: string; act: (() => void) | null }
  | { note: NoteV }
  | { rnote: RNoteV }
  | { attn: AttnV }
  | { editor: EditorV };

/**
 * A review finding as drawn. `cls` carries the priority colour. `dec` names the decision ("" for none); `fold` draws
 * the finding as one line that `reopen` opens. `decide` is null where nothing can be decided.
 */
export type NoteV = {
  id: string; cls: string; pri: string; basis: string; title: string; body: string; loc: string;
  dec: string; fold: boolean; reopen: () => void;
  decide: { label: string; on: boolean; act: () => void }[] | null;
};

/** An attention point. `id` is its key; `loc` names its line when it is anchored but drawn at the card top. `toggle` is null where nothing can be checked. */
export type AttnV = { id: string; text: string; loc: string; on: boolean; toggle: (() => void) | null };

/** One of the reader's notes. */
export type RNoteV = { id: string; text: string; loc: string; edit: () => void; del: () => void };

/** The note editor. `id` makes React start a new one for another anchor. `resized` reports a change of its height. */
export type EditorV = { id: string; initial: string; save: (text: string) => void; cancel: () => void; resized: () => void };

export type ReviewV =
  | { state: "none" }
  | { state: "invalid"; errors: string[]; more: number }
  | {
    state: "ok"; verdict: string; verdictCls: string; summary: string;
    /** `unrun`: the reviewer ran nothing. `passed`: commands shown on one line. */
    checks: { cls: string; label: string; command: string; at: string; notes: string[] }[]; passed: string[]; unrun: boolean;
    findHead: string;
    findings: { id: string; cls: string; pri: string; title: string; loc: string; dec: string; go: () => void }[];
  };

/** The wrap-up card. `finds` is null without a valid review. */
export type WrapV = {
  cls: string; farLine: string; line: string;
  unrev: { id: string; title: string; go: () => void }[];
  finds: { head: string; items: { id: string; cls: string; pri: string; title: string; loc: string; go: () => void }[] }[] | null;
  attn: { key: string; text: string; card: string; go: () => void }[];
  notes: { id: string; text: string; loc: string; go: () => void }[];
  md: string; copy: () => void; copyLabel: string;
};

export type FileV = { path: string; note: string; adds: number; dels: number; ws: string; hasStat: boolean; rows: RowV[] };

export type CardV = {
  id: string; cls: string; kindLabel: string; title: string; why: string;
  /** Attention points drawn at the card top. */
  attn: AttnV[];
  hasStats: boolean; adds: number; dels: number; isCtx: boolean; ctxRange: string;
  /** `toggle` is null where nothing can be marked. */
  go: () => void; toggle: (() => void) | null; done: boolean; rvLabel: string; partial: string;
  /** `foldBelow`: the fold bar follows the blocks a folded card still shows, and counts the rest. */
  foldable: boolean; foldBelow: boolean; files: FileV[]; foldText: string; foldBtn: string; fold: () => void; farMeta: string;
  /** Findings drawn above the fold bar: all of the card's, while it is folded. */
  notes: NoteV[]; farFind: string; farFindCls: string;
  /** The reader's notes drawn above the fold bar, as `notes`. */
  rnotes: RNoteV[]; editor: EditorV | null; farNotes: string;
};

export type StepV = { n: number; title: string; text: string; first: string; cls: string; go: () => void };

export type GroupV = { id: string; cls: string; label: string; title: string; summary: string; progText: string; pct: number; cols: { step: StepV | null; cards: CardV[] }[] };

export type ArrowV = { id: string; cls: string; d: string; ht: string; dt: string; dotCls: string; kindLabel: string; label: string; follow: (e: React.MouseEvent) => void };

export type ViewProps = {
  setRoot: (el: HTMLDivElement | null) => void; setWorld: (el: HTMLDivElement | null) => void; setArrows: (el: HTMLDivElement | null) => void;
  onKey: (e: React.KeyboardEvent) => void; onFocus: () => void; onBlur: (e: React.FocusEvent) => void;
  palette: CSSProperties[];
  ovCls: string; prTitle: string; prSummary: string; know: string[]; prMeta: string;
  banner: { level: string; text: string; findings: string[]; more: number } | null;
  ovFarLine: string; ovHeading: string; review: ReviewV;
  ovGroups: {
    key: string; n: string; title: string; warn: string; meta: string; pct: number; prog: string; go: () => void;
    steps: { n: number; title: string; cls: string; go: () => void }[];
  }[];
  rows: { groups: GroupV[] }[];
  /** Null on an exported page. */
  wrap: WrapV | null;
  arrows: ArrowV[];
  pctW: string; progText: string; progCards: string; posText: string; posTitle: string; pageText: string;
  markLabel: string; markCls: string;
  next: () => void; prev: () => void; markCur: () => void; fit: () => void; zoomIn: () => void; zoomOut: () => void;
  zoom: number; showHint: boolean;
  panel: "settings" | "help" | null; toggleSettings: () => void; toggleHelp: () => void;
  /** The choices of the theme setting; `on` marks the one in use. */
  themes: { id: string; label: string; on: boolean; pick: () => void }[];
  /** An exported page: no marking, no progress, no export. Inside groups it shows as null toggles and empty progress texts. */
  readOnly: boolean;
};

/** Plain text with `backtick` spans as inline code. Never HTML. */
export function Prose({ text }: { text: string }) {
  const parts = text.split(/`([^`]+)`/);
  return <>{parts.map((p, i) => (i % 2 ? <code key={i} className="ic">{p}</code> : p))}</>;
}

const Check = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 8.5l3.2 3L13 4.5" />
  </svg>
);

const LegendItem = ({ kind, children, dot }: { kind: string; children: ReactNode; dot?: boolean }) => (
  <div className={"ak-" + kind}>
    <svg width="36" height="10" aria-hidden="true">
      {dot && <path className="adot" d="M2.5 5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0" style={{ opacity: 1 }} />}
      <path className="aln" d={dot ? "M6 5 H34" : "M2 5 H34"} style={{ opacity: 1 }} />
    </svg>
    {children}
  </div>
);

/** One finding. Text only: the body goes through Prose, the rest is plain text nodes. */
function Note({ n }: { n: NoteV }) {
  if (n.fold) {
    return (
      <button className={"note nfold " + n.cls} data-note={n.id} onClick={n.reopen} title="Show the finding">
        <span className="np">{n.pri}</span><span className="ndec">{n.dec}</span><b className="ntitle">{n.title}</b>
      </button>
    );
  }
  return (
    <div className={"note " + n.cls} data-note={n.id}>
      <div className="nhead"><span className="np">{n.pri}</span><span className="nbasis">{n.basis}</span><b className="ntitle">{n.title}</b></div>
      <p className="nbody"><Prose text={n.body} /></p>
      <div className="nfoot">
        <code className="nloc">{n.loc}</code>
        {n.decide && (
          <span className="ndecide">
            {n.decide.map((d) => <button key={d.label} aria-pressed={d.on} onClick={d.act}>{d.label}</button>)}
          </span>
        )}
      </div>
    </div>
  );
}

/** One of the reader's notes. The text goes through Prose. */
function Attn({ a }: { a: AttnV }) {
  return (
    <div className={a.on ? "attn on" : "attn"} data-attn={a.id}>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M8 1.8l6.4 11.4H1.6z" /><path d="M8 6.3v3.2" /><path d="M8 11.6v.1" />
      </svg>
      <span className="attx"><b>Pay attention:</b> {a.loc && <span className="aloc">{a.loc}</span>} <Prose text={a.text} /></span>
      {a.toggle && <button className="achk" aria-pressed={a.on} onClick={a.toggle}>{a.on ? <Check /> : <span className="box" />}Checked</button>}
    </div>
  );
}

function RNote({ r }: { r: RNoteV }) {
  return (
    <div className="rnote" data-rnote={r.id}>
      <p className="rtext"><Prose text={r.text} /></p>
      <div className="rfoot">
        <code className="nloc">{r.loc}</code>
        <button onClick={r.edit}>Edit</button>
        <button onClick={r.del}>Delete</button>
      </div>
    </div>
  );
}

/** The note editor: an uncontrolled textarea, so typing renders nothing but itself. */
function Editor({ e }: { e: EditorV }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const h = useRef(0);
  const fit = () => {
    const t = ref.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${t.scrollHeight}px`;
    if (t.scrollHeight !== h.current) { h.current = t.scrollHeight; e.resized(); }
  };
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.focus({ preventScroll: true });
    t.setSelectionRange(t.value.length, t.value.length);
    fit();
  }, []);
  const key = (k: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (k.key === "Enter" && !k.shiftKey) { k.preventDefault(); e.save(k.currentTarget.value); }
    else if (k.key === "Escape") { k.preventDefault(); e.cancel(); }
  };
  return (
    <div className="rnote redit">
      <textarea ref={ref} defaultValue={e.initial} maxLength={1000} rows={2} onInput={fit} onKeyDown={key} aria-label="Note" placeholder="Note on this line" />
      <div className="rfoot">
        <span className="rhint">Enter saves · Shift+Enter new line · Escape cancels</span>
        <button onClick={() => e.save(ref.current?.value ?? "")}>Save</button>
        <button onClick={e.cancel}>Cancel</button>
      </div>
    </div>
  );
}

function Row({ r, palette }: { r: RowV; palette: CSSProperties[] }) {
  if ("note" in r) return <Note n={r.note} />;
  if ("attn" in r) return <Attn a={r.attn} />;
  if ("rnote" in r) return <RNote r={r.rnote} />;
  if ("editor" in r) return <Editor key={r.editor.id} e={r.editor} />;
  if ("ln" in r) {
    return (
      <div className={"ln " + r.cls} data-anc={r.anc || undefined}>
        <span className="no">{r.o}</span>
        <span className="no">{r.n}</span>
        <span className="sg" title={r.sg === "~" ? "Only whitespace changed on this line; not counted as a change" : undefined}>{r.sg}</span>
        {r.add && <button className="nadd" onClick={r.add} aria-label="Write a note on this line" title="Write a note on this line">+</button>}
        <span className="tx">{r.toks.map((t, i) => (t[0] < 0
          ? <span key={i} className={t[2] ? "w e" : "w"}>{t[1]}</span>
          : <span key={i} className={t[2] ? "e" : undefined} style={palette[t[0]]}>{t[1]}</span>))}</span>
      </div>
    );
  }
  if ("hh" in r) {
    return (
      <div className={"hh " + r.cls}>
        <span className="hhl">{r.label}</span>
        <span><span className="add">+{r.adds}</span> <span className="del">−{r.dels}</span></span>
        {r.toggle && <button onClick={r.toggle}><span className="box" />{r.btn}</button>}
      </div>
    );
  }
  return r.act
    ? <button className="gap" onClick={r.act}>{r.text}</button>
    : <div className="gap static">{r.text}</div>;
}

function Card({ c, palette }: { c: CardV; palette: CSSProperties[] }) {
  return (
    <article className={"card " + c.cls} data-card={c.id}>
      <div className="cfar" aria-hidden="true">
        <div className="cfar-m">{c.farMeta}</div>
        <div className="cfar-t">{c.title}</div>
        {c.done && <div className="cfar-d">✓ Reviewed</div>}
        {c.farFind && <div className={"cfar-f " + c.farFindCls}>{c.farFind}</div>}
        {c.farNotes && <div className="cfar-n">{c.farNotes}</div>}
      </div>
      <header className="chead">
        <span className="kind">{c.kindLabel}</span>
        <button className="ctitle" onClick={c.go}>{c.title}</button>
        {c.partial && <span className="partial">{c.partial}</span>}
        {c.hasStats && <span className="cstat"><span className="add">+{c.adds}</span> <span className="del">−{c.dels}</span></span>}
        {c.isCtx && <span className="cstat">{c.ctxRange}</span>}
        {c.toggle && (
          <button className="rv" onClick={c.toggle} aria-pressed={c.done}>
            {c.done ? <Check /> : <span className="box" />}
            {c.rvLabel}
          </button>
        )}
      </header>
      {c.why && <p className="why"><Prose text={c.why} /></p>}
      {c.attn.map((a) => <Attn key={a.id} a={a} />)}
      {c.notes.length > 0 && <div className="cnotes">{c.notes.map((n) => <Note key={n.id} n={n} />)}</div>}
      {(c.rnotes.length > 0 || c.editor) && (
        <div className="cnotes">
          {c.rnotes.map((r) => <RNote key={r.id} r={r} />)}
          {c.editor && <Editor key={c.editor.id} e={c.editor} />}
        </div>
      )}
      {c.foldable && !c.foldBelow && (
        <div className="foldbar"><span>{c.foldText}</span><button onClick={c.fold}>{c.foldBtn}</button></div>
      )}
      {c.files.map((f) => (
        <div className="file" key={f.path}>
          <div className="fhead">
            <span className="fpath">{f.path}{f.note && <span className="fnote">{f.note}</span>}</span>
            {f.hasStat && (
              <span className="fs">
                {f.ws && <span className="fws" title="Lines that differ only in whitespace or line endings; not shown as changes">{f.ws}</span>}
                <span className="add">+{f.adds}</span> <span className="del">−{f.dels}</span>
              </span>
            )}
            {c.isCtx && <span className="fs">unchanged</span>}
          </div>
          <div className="code">
            {f.rows.map((r, i) => <Row key={i} r={r} palette={palette} />)}
          </div>
        </div>
      ))}
      {c.foldable && c.foldBelow && (
        <div className="foldbar below"><span>{c.foldText}</span><button onClick={c.fold}>{c.foldBtn}</button></div>
      )}
    </article>
  );
}

/** Caption of a step, above its column. `data-step` names the step's first card, which the camera frames together with it. */
function Step({ s }: { s: StepV }) {
  return (
    <header className={"step " + s.cls} data-step={s.first}>
      <div className="sfar" aria-hidden="true"><span className="sfar-n">{s.n}</span>{s.title}</div>
      <span className="stepn">{s.n}</span>
      <button className="stept" onClick={s.go}>{s.title}</button>
      <p className="stepx"><Prose text={s.text} /></p>
    </header>
  );
}

function Group({ g, palette }: { g: GroupV; palette: CSSProperties[] }) {
  return (
    <section className={"group " + g.cls} data-group={g.id}>
      <div className="gfar" aria-hidden="true">{g.title}{g.progText && <span>{g.progText} reviewed</span>}</div>
      <header className="ghead">
        <div>
          <p className="glabel">{g.label}</p>
          <h2 className="gtitle">{g.title}</h2>
          <p className="gsum"><Prose text={g.summary} /></p>
        </div>
        {g.progText && (
          <div className="gprog">
            <span>{g.progText} reviewed</span>
            <div className="bar"><div style={{ width: g.pct + "%" }} /></div>
          </div>
        )}
      </header>
      <div className="gcols">
        {g.cols.map((col, ci) => (
          <div className="gcol" key={ci}>
            {col.step && <Step s={col.step} />}
            <div className="gcards">
              {col.cards.map((c) => <Card key={c.id} c={c} palette={palette} />)}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** The last stop of a live review: what is left, what was decided, and the text for the forge. */
function Wrap({ w }: { w: WrapV }) {
  return (
    <section className={"card wrap " + w.cls} data-card="wrapup">
      <div className="cfar" aria-hidden="true">
        <div className="cfar-t">Wrap-up</div>
        <div className="cfar-m">{w.farLine}</div>
      </div>
      <header className="chead"><span className="kind">Wrap-up</span><span className="ctitle">{w.line}</span></header>
      <div className="wbody">
        {w.unrev.length > 0 && (
          <>
            <h3 className="ovh">Not reviewed yet</h3>
            <ul className="wlist">{w.unrev.map((u) => <li key={u.id}><button onClick={u.go}>{u.title}</button></li>)}</ul>
          </>
        )}
        {w.finds?.map((g) => (
          <div key={g.head}>
            <h3 className="ovh">{g.head}</h3>
            <ol className="rvfinds">
              {g.items.map((f) => (
                <li key={f.id}>
                  <button className={"rvf " + f.cls} onClick={f.go}>
                    <span className="np">{f.pri}</span><span className="rvft">{f.title}</span><code className="nloc">{f.loc}</code>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        ))}
        {w.attn.length > 0 && (
          <>
            <h3 className="ovh">Attention points not checked</h3>
            <ul className="wlist">{w.attn.map((a, i) => <li key={i}><button onClick={a.go}><Prose text={a.text} /><span className="wcard">{a.card}</span></button></li>)}</ul>
          </>
        )}
        {w.notes.length > 0 && (
          <>
            <h3 className="ovh">Your notes</h3>
            <ul className="wlist">{w.notes.map((n) => <li key={n.id}><button onClick={n.go}><Prose text={n.text} /><code className="nloc">{n.loc}</code></button></li>)}</ul>
          </>
        )}
        <h3 className="ovh">Markdown</h3>
        <pre className="wmd">{w.md}</pre>
        <button className="wcopy" onClick={w.copy}>{w.copyLabel}</button>
      </div>
    </section>
  );
}

function Arrow({ a }: { a: ArrowV }) {
  return (
    <>
      {/* Two layers: the line runs under the cards it passes, its ends sit on top of the cards they touch. */}
      <svg className={"arr " + a.cls} width="8" height="8">
        <path className="aln" d={a.d} />
        <path className="ahit" d={a.d} onClick={a.follow}><title>Go to the other end</title></path>
      </svg>
      <svg className={"arr aend " + a.cls} width="8" height="8">
        <path className="ahd" d="M1 0 L-12 -6.5 L-12 6.5 Z" style={{ transform: a.ht }} />
        <path className={"adot " + a.dotCls} d="M-4.5 0a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0 -9 0" style={{ transform: a.dt }} />
      </svg>
      {/* No left/top here: App.placeLabels positions the label as the camera moves, without a render. */}
      <div className={"alabel " + a.cls} data-al={a.id} onClick={a.follow} title="Go to the other end">
        <span className="akl">{a.kindLabel}</span>
        {a.label && <span>{a.label}</span>}
      </div>
    </>
  );
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

export default function View(v: ViewProps) {
  return (
    <div className="app" ref={v.setRoot} onKeyDown={v.onKey} onFocus={v.onFocus} onBlur={v.onBlur} aria-label="codestory canvas">
      <div className="world" ref={v.setWorld}>
        <div className="wrow">
          <section className={"card ov " + v.ovCls} data-card="overview">
            <div className="ovfar" aria-hidden="true">
              <div className="t">{v.prTitle}</div>
              <div className="m">{v.ovFarLine}</div>
              <div className="m">{v.prMeta}{!v.readOnly && <>  ·  {v.progText} reviewed</>}</div>
            </div>
            {v.banner && (
              <div className={"banner " + v.banner.level} role="alert">
                <b>{v.banner.text}</b>
                <ul>
                  {v.banner.findings.map((f, i) => <li key={i}>{f}</li>)}
                  {v.banner.more > 0 && <li>and {v.banner.more} more (run codestory validate)</li>}
                </ul>
              </div>
            )}
            <p className="ovmeta">Pull request  ·  {v.prMeta}</p>
            <h1 className="ovtitle">{v.prTitle}</h1>
            {v.prSummary && <p className="ovsum"><Prose text={v.prSummary} /></p>}
            {v.review.state === "none" && !v.readOnly && (
              <p className="rvnone">No review yet. To get one, give REVIEW.md from the review directory to an agent.</p>
            )}
            {v.review.state === "invalid" && (
              <>
                <h3 className="ovh">Review</h3>
                <div className="banner error" role="alert">
                  <b>review.json has errors, so no finding is shown. Fix it and reload.</b>
                  <ul>
                    {v.review.errors.map((f, i) => <li key={i}>{f}</li>)}
                    {v.review.more > 0 && <li>and {v.review.more} more (run codestory validate --review)</li>}
                  </ul>
                </div>
              </>
            )}
            {v.review.state === "ok" && (
              <div className="rvw">
                <h3 className="ovh">Review</h3>
                <p className="rvsum">
                  <span className={"rvv " + v.review.verdictCls}>{v.review.verdict}</span>
                  {v.review.unrun && <span className="rvby">by reading only: nothing was run</span>}
                  <Prose text={v.review.summary} />
                </p>
                {v.review.findings.length === 0
                  ? <p className="rvempty">No findings.</p>
                  : (
                    <>
                      <h4 className="rvfh">{v.review.findHead}</h4>
                      <ol className="rvfinds">
                        {v.review.findings.map((f) => (
                          <li key={f.id}>
                            <button className={"rvf " + f.cls} onClick={f.go}>
                              <span className="np">{f.pri}</span>
                              <span className="rvft">{f.title}{f.dec && <span className="ndec">{f.dec}</span>}</span>
                              <code className="nloc">{f.loc}</code>
                            </button>
                          </li>
                        ))}
                      </ol>
                    </>
                  )}
                {(v.review.checks.length > 0 || v.review.passed.length > 0) && (
                  <ul className="rvchecks">
                    {v.review.checks.map((c, i) => (
                      <li key={i}>
                        <span className={"rvr " + c.cls}>{c.label}</span>
                        <span><code>{c.command}</code>{c.at && <span className="rvat">at {c.at}</span>}{c.notes.map((n, j) => <span key={j} className="rvcn">{n}</span>)}</span>
                      </li>
                    ))}
                    {v.review.passed.length > 0 && (
                      <li>
                        <span className="rvr pass">Passed</span>
                        <span className="rvpass">{v.review.passed.map((p, i) => <code key={i}>{p}</code>)}</span>
                      </li>
                    )}
                  </ul>
                )}
              </div>
            )}
            {v.know.length > 0 && (
              <div className="know">
                <h3>Know this first</h3>
                <ul>{v.know.map((k, i) => <li key={i}><Prose text={k} /></li>)}</ul>
              </div>
            )}
            <h3 className="ovh">{v.ovHeading}</h3>
            <div className="ovgroups">
              {v.ovGroups.map((g) => (
                <div key={g.key}>
                  <button className={"ovg " + g.warn} onClick={g.go}>
                    <span className="ovn">{g.n}</span>
                    <span><span className="ovgt">{g.title}</span><span className="ovgm">{g.meta}</span></span>
                    {g.prog && <span className="ovgp"><span className="bar"><span style={{ width: g.pct + "%" }} /></span>{g.prog} lines</span>}
                  </button>
                  {g.steps.length > 0 && (
                    <ol className="ovsteps">
                      {g.steps.map((s) => (
                        <li key={s.n}>
                          <button className={"ovs " + s.cls} onClick={s.go}><span className="ovsn">{s.n}</span>{s.title}</button>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              ))}
            </div>
            <p className="ovkeys">Press <kbd>?</kbd> for keys and the arrow legend.</p>
          </section>

          <div className="stack">
            {v.rows.map((row, ri) => (
              <div className="grow" key={ri}>
                {row.groups.map((g) => <Group key={g.id} g={g} palette={v.palette} />)}
              </div>
            ))}
            {v.wrap && <Wrap w={v.wrap} />}
          </div>
        </div>

        <div className="arrows" aria-hidden="true" ref={v.setArrows}>
          {v.arrows.map((a) => <Arrow key={a.id} a={a} />)}
        </div>
      </div>

      {v.showHint && <div className="hint">Click the canvas to use the keyboard</div>}

      <div className="strip" role="toolbar" aria-label="Review controls">
        {!v.readOnly && (
          <>
            <div className="sprog">
              <div className="bar"><div style={{ width: v.pctW }} /></div>
              <span>{v.progText}  ·  {v.progCards}</span>
            </div>
            <div className="sep" />
          </>
        )}
        <button onClick={v.prev} aria-label="Previous (left arrow)"><Icon d="M10 3.5L5.5 8l4.5 4.5" /></button>
        <div className="spos">
          <b>{v.posTitle}</b>
          <span>{v.posText}{v.pageText && "  ·  " + v.pageText}</span>
        </div>
        <button onClick={v.next} aria-label="Next (right arrow)"><Icon d="M6 3.5L10.5 8 6 12.5" /></button>
        {!v.readOnly && v.markLabel && <button className={v.markCls} onClick={v.markCur}>{v.markLabel} <kbd>R</kbd></button>}
        <div className="sep" />
        <button onClick={v.zoomOut} aria-label="Zoom out"><Icon d="M3.5 8h9" /></button>
        <span className="zp">{v.zoom}%</span>
        <button onClick={v.zoomIn} aria-label="Zoom in"><Icon d="M3.5 8h9M8 3.5v9" /></button>
        <button onClick={v.fit}>Fit <kbd>F</kbd></button>
        <div className="sep" />
        {!v.readOnly && <a href="/api/export" download title="Download this page as one read-only HTML file to share">Export</a>}
        <button className={v.panel === "help" ? "on" : undefined} onClick={v.toggleHelp} aria-label="Keys and arrow legend" aria-expanded={v.panel === "help"} title="Keys and arrow legend (?)">?</button>
        <button className={v.panel === "settings" ? "on" : undefined} onClick={v.toggleSettings} aria-label="Settings" aria-expanded={v.panel === "settings"} title="Settings">
          <Icon d="M2.5 5h6M12 5h1.5M8.5 5a1.75 1.75 0 1 0 3.5 0a1.75 1.75 0 1 0 -3.5 0M2.5 11h1.5M7.5 11h6M4 11a1.75 1.75 0 1 0 3.5 0a1.75 1.75 0 1 0 -3.5 0" />
        </button>
        {v.panel === "help" && (
          <div className="settings help" role="group" aria-label="Keys and arrow legend">
            <h3 className="ovh">Keys</h3>
            <div className="keys">
              <span><kbd>→</kbd> next</span><span><kbd>←</kbd> back</span>
              {!v.readOnly && <><span><kbd>R</kbd> mark reviewed</span><span><kbd>U</kbd> next unreviewed card</span></>}
              {!v.readOnly && <><span><kbd>A</kbd> <kbd>D</kbd> <kbd>L</kbd> agree, disagree, later on the finding</span><span><kbd>End</kbd> wrap-up</span></>}
              <span><kbd>N</kbd> next finding</span><span><kbd>Shift</kbd> <kbd>N</kbd> previous finding</span>
              <span><kbd>Backspace</kbd> back to before the last jump</span><span><kbd>Home</kbd> overview</span>
              <span><kbd>F</kbd> fit all</span><span><kbd>+</kbd> <kbd>−</kbd> zoom</span><span><kbd>?</kbd> this panel</span>
              <span>drag to pan  ·  pinch or ⌘ scroll to zoom</span>
              <span>click an arrow to jump to its other end</span>
            </div>
            <h3 className="ovh">Arrows</h3>
            <div className="legend">
              <LegendItem kind="flow">data flow</LegendItem>
              <LegendItem kind="uses">uses / calls</LegendItem>
              <LegendItem kind="tests">tests</LegendItem>
              <LegendItem kind="conf">configures</LegendItem>
              <LegendItem kind="rel">related</LegendItem>
              <LegendItem kind="uses" dot>starts at a line</LegendItem>
            </div>
          </div>
        )}
        {v.panel === "settings" && (
          <div className="settings" role="group" aria-label="Settings">
            <h3 className="ovh">Settings</h3>
            <div className="setrow">
              <span>Theme</span>
              <div className="seg">
                {v.themes.map((t) => <button key={t.id} aria-pressed={t.on} onClick={t.pick}>{t.label}</button>)}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
