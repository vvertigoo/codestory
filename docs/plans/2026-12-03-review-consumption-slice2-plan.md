# Review consumption, slice 2: plan

Date: 2026-12-03

## Goal

A finding stops being a dead end and the review gets an end. The reader decides each finding (Agree, Disagree, Later), ticks attention points off, writes notes on changed lines, and finishes on a wrap-up card whose Markdown goes to the forge. All of it lives in `state.json`; no file an agent writes changes.

## Source

`docs/plans/2026-12-03-review-consumption-design.md`, section "Slice 2: decide and hand off", acceptance criteria 11–17 and 20. Slice 1 is implemented (uncommitted in the worktree). Slice 3 is not in this plan.

## Baseline

`bun run check`: clean. `bun test`: 50 pass, 0 fail (run after the last slice 1 edit).

## Names

In the code a "note" is already a review finding (`ViewNote`, `NoteV`, `.note`, `noteById`, `curNote`). The reader's own notes get a different name in code; the UI and `state.json` say "notes".

| Thing | Name |
|---|---|
| Decision | `Decision = "agree" \| "disagree" \| "later"` in `types.ts` |
| Reader's note in `state.json` | `ReaderNote = { id, path, side, line, text }` in `types.ts` |
| State as read | `State = { reviewed: string[]; decisions: Record<string, Decision>; checked: string[]; notes: ReaderNote[] }` |
| Body of `PUT /api/state` | `StatePatch` (below) |
| Finding key | `ViewNote.key` |
| Attention item | `ViewCard.attention: { key: string; text: string }[]` |
| Reader's note on a card | `ViewCard.reader: ViewReaderNote[]`, `ViewReaderNote = ReaderNote & { row: number }` |
| Tour with the wrap-up | field `order` on `App`: `D.order`, plus `"wrapup"` on a live page |
| Markdown builder | `src/viewer/client/wrapup.ts`, `wrapupMarkdown(input)` |
| CSS / DOM | `.rnote`, `data-rnote`, `.card.wrap`, `data-card="wrapup"` |

## Ordered Outcomes

Two checkpoints. After outcome 6 (state, decisions, attention, wrap-up) and after outcome 8 (notes) `bun run check` and `bun test` pass and the viewer is usable. Outcomes 1–2 are covered by `bun test` before any client work.

1. **State file and patch API.** `types.ts`, `state.ts`, `server.ts`, `api.ts`.

   ```ts
   export type StatePatch = {
     /** Replaces the whole set, as the body does today. */
     reviewed?: string[];
     /** By finding key; null removes. */
     decisions?: Record<string, Decision | null>;
     /** By attention key. */
     checked?: Record<string, boolean>;
     /** By note id; null deletes, an existing id is replaced. */
     notes?: Record<string, Omit<ReaderNote, "id"> | null>;
   };
   ```

   - `readState(dir): State`. Every key but `reviewed` may be absent. Dropped on read: a non-string `reviewed` or `checked` entry, a decision whose value is not one of the three, a note that fails the shape below, a second note with an id already seen. A file that is not a JSON object reads as empty.
   - Note shape: `id` matches `^[a-z0-9]{4,16}$`; `path` a non-empty string; `side` `"old"` or `"new"`; `line` a positive integer; `text` 1 to 1,000 characters after trimming.
   - `patchState(dir, patch)` reads, applies, and writes through the temp file and rename as today, with no `await` between read and write. Keys the patch does not name are untouched, so entries that match nothing in the current review stay in the file. `reviewed` and `checked` are written sorted and unique; `decisions`, `checked`, `notes` are left out of the file while empty.
   - `PUT /api/state` takes a `StatePatch`. `{ "reviewed": [...] }` keeps its meaning. A body that is not an object, has an unknown key, or has a value of the wrong shape is answered 400 with a message that names the key. `writeState` goes away.
   - `api.ts`: `putState(patch: StatePatch)`, serialised as today.

2. **Keys and placement in the view model.** `types.ts`, `view.ts`, `server.ts`.
   - `BuildInput.reviewed` becomes `state: State`. `ViewData` gains `decisions` and `checked`, passed through whole like `reviewed`. `buildSnapshot` builds with an empty state.
   - A key is the first 16 hex characters of SHA-256 over the JSON array of its parts. Finding: `[file, side, lines ?? "", title]`, in `placeNotes`. Attention: `[path, side, line, text]`; every item is unanchored until slice 3, so the first three are empty strings.
   - `attention` becomes `{ key, text }[]` at its four construction sites.
   - Reader's notes are placed by the rule findings use: the row of `src.file(path)` whose sign is `+` (side `new`) or `-` (side `old`) and whose number on that side is `line`; its owner key through the same `KeyOf`; the card whose `markKeys` hold that key. A note with no such row or card is not in the view. `~` rows and context rows are not changed lines.

3. **Decisions on findings.** `App.tsx`, `View.tsx`, `styles.css`.
   - State: `dec: Record<string, Decision>` from `D.decisions`; `openNotes: Set<string>` (decided findings the reader reopened).
   - Every finding block on a live page has three toggle buttons, Agree, Disagree, Later (`aria-pressed`). Pressing one sets the decision, sends `{ decisions: { [key]: value } }`, and folds the block; pressing the active one removes the decision (`null`).
   - A decided finding is one line: priority, decision, title. A click reopens it as the full block with its buttons; deciding folds it again.
   - Disagreed: the line is dimmed, and its lines lose the gutter mark (`fileRows` skips it when it picks `pri`).
   - Overview: the list is headed "Findings · n of N decided", and each entry shows its decision. On an exported page the heading is "Findings" and nothing else changes.
   - Far level of detail: a card's silhouette counts undecided findings only, coloured by the worst undecided priority, and shows no finding line when none is undecided. The overview's far line reads "N findings · M undecided".
   - `A` / `D` / `L` (not on an exported page) decide the current finding, then go to the next undecided finding after it in the overview's order, wrapping; with none left the camera stays. Without a current finding they do nothing. The fold changes heights, so the move happens after the next `measure()`, not in the same tick.
   - `N` without a current finding goes to the first undecided finding, or the first finding when all are decided.

4. **Speed bump.** `markCur` (the `R` key and the strip button): when the current card holds a P0 or P1 finding without a decision, it calls `goNote` on the first such finding and marks nothing. Any decision, "later" included, lifts it. In that state the strip button reads "Go to P1 finding" (or P0). `toggleCard` (the header checkbox) is unchanged.

5. **Attention "Checked".** State `checked: Set<string>` from `D.checked`. On a live page each attention item at the card top has a "Checked" toggle; it sends `{ checked: { [key]: on } }`. A checked item is dimmed. Not a tour stop, no speed bump, no key.

6. **Wrap-up card.** `App.tsx`, `View.tsx`, new `wrapup.ts`, `styles.css`.
   - `App.order` replaces every use of `D.order` in the client. On a live page `"wrapup"` is its last entry; on an exported page it equals `D.order` and no wrap-up card is rendered.
   - The card is a `section.card.wrap` with `data-card="wrapup"` at card width, after the last row of groups in `.stack`. `measure()`, `camFor`, paging, and `Fit` treat it like any card. Its far silhouette shows "Wrap-up" and the reviewed-lines count.
   - `End` (not on an exported page) is a jump to it. `R` on the last card arrives there through `markCur`. On the wrap-up the strip's mark button is not shown and `R` does nothing; the strip names it "Wrap-up".
   - **Start.** With at least one mark and no card left unreviewed, the viewer opens on the wrap-up (slice 1 opened on the overview).
   - Content, each entry a button that jumps:
     - "X of Y changed lines reviewed · n of N cards", then every card `unreviewed()` is true for (context cards included), by tour order → `jump` to the card.
     - Findings under four headings, Agreed, Disagreed, Later, Undecided, each in the overview's order; empty headings are left out; the whole part is absent without a valid review → `goNote`.
     - Attention points not checked, with their card's title → `jump` to the card.
     - The reader's notes in tour order → jump to the note (outcome 8; empty until then).
   - **Copy as Markdown.** `wrapupMarkdown` is pure and returns one string. The card shows it in a `<pre>` as a text node (`white-space: pre-wrap`, no scroll box of its own), and the button passes the same string to `navigator.clipboard.writeText`. The button then reads "Copied"; when the call rejects it reads "Select the text above to copy".
   - A pointer press inside the `<pre>` starts no pan, so the text can be selected by dragging.
   - Text:

     ```markdown
     ## Review: <story title, or base7..head7 without a story>

     `<base7>..<head7>` · X of Y changed lines reviewed

     ### Findings

     - **P1** `src/auth/rate-limiter.ts:58-61` <title>
       <body, every line indented two spaces>

     ### Notes

     - `src/auth/login.ts:44` <text, further lines indented two spaces>
     ```

     Findings: agreed only, in the overview's order, located as `noteView().loc` writes it (a file-level finding has the path alone; the old side carries " (old)"). Notes: all, by tour position of their card, then file order on the card, then row. A section with no entry is left out, heading included. Nothing is escaped.

7. **Keys reach text fields.** `onKey` returns at once when the event's target is a `textarea` or `input`. A pointer press inside one starts no pan.

8. **Reader's notes.** `App.tsx`, `View.tsx`, `styles.css`.
   - State: `own: (ViewReaderNote & { card: string })[]` from the cards; `editing` (the anchor, and the note's id when editing an existing one) or null.
   - **Start.** On a live page a `+` or `−` row the card owns shows a `+` button in the gutter while the pointer is over the row (CSS hover, no per-row React state). The row carries what a note needs: card id, path, side, line, row index. Rows another card owns, context rows, and `~` rows have none.
   - **Editor.** One at a time, drawn under its row at card width. The `textarea` is uncontrolled (`maxLength` 1000) and gets the focus. Enter saves, Shift+Enter breaks the line, Escape cancels; save and cancel return the focus to the canvas root. Empty text on save cancels. Typing causes no render of the canvas; the editor grows with its text, and when its height changes the canvas is re-measured.
   - **Save.** A new note gets a client-made id (8 characters of `[a-z0-9]` from `crypto.getRandomValues`), is added to `own`, and is sent as `{ notes: { [id]: { path, side, line, text } } }`. Edit sends the same id; Delete sends `null` and asks nothing.
   - **Drawn.** Under its line, after any finding on that row: the text through `Prose`, `path:line` (" (old)" on the old side), Edit, Delete. Styled apart from findings and attention (neutral, no priority colour). `data-rnote` is measured into `Geo.notes` under a prefixed key so a wrap-up link can centre on it.
   - **Folded cards.** `findingBlocks` also counts a reader's note: its block is shown while its rows are cached, otherwise the note is drawn above the fold bar, as a finding is.
   - Far silhouette: "n notes" under the finding line. Exported page: no `+`, no editor, and no notes, since the snapshot has none.

9. **Help and docs.** The `?` popover gains `A` / `D` / `L` and `End` (both left out on an exported page). `README.md`: the Keys table gains the same; the sentence on `state.json` says it also holds decisions, checked attention points, and notes; one paragraph on the wrap-up and "Copy as Markdown". The design's status line names this plan.

10. **Tests.** `test/viewer.test.ts` (or a new `test/state.test.ts` for the first group).
    - State: a file with only `reviewed` reads with all marks and empty rest; an unknown decision value, a malformed note, and a duplicate note id are dropped while their valid neighbours stay; a patch that names one decision keeps every other entry, `reviewed` included; `null` removes a decision and a note; an existing note id is replaced.
    - Server: decisions, a checked key, and a note survive `stop` and a new `startServer`; the old `{ reviewed }` body still works; a patch with an unknown key or a 1,001-character note is answered 400 and changes nothing.
    - View: two findings differing only in title have different keys, and the same finding has the same key in two builds; a note on a `+` line of `src/auth/login.ts` is in `reader` of exactly one card, with the row of that line, in story mode and in plain-diff mode; a note on an unchanged line is in no card and still in the file after another patch; `buildSnapshot` has empty `decisions` and `checked` and no reader's note.
    - `wrapupMarkdown`: exact text for one agreed P1, one disagreed P2, one undecided P3, and two notes; no "Findings" heading when nothing is agreed; the SHA heading without a story.
    - Existing calls of `buildView` with `reviewed: []` and assertions on `attention` move to the new shapes.

## Affected Files

New: `src/viewer/client/wrapup.ts`.

Changed: `src/viewer/types.ts`, `src/viewer/server/state.ts`, `src/viewer/server/server.ts`, `src/viewer/server/view.ts`, `src/viewer/client/api.ts`, `src/viewer/client/App.tsx`, `src/viewer/client/View.tsx`, `src/viewer/client/styles.css`, `test/viewer.test.ts`, `README.md`, `docs/plans/2026-12-03-review-consumption-design.md` (status line).

Not touched: everything under `src/format` and `src/cli`, `source.ts`, `intraline.ts`, `layout.ts`, `export.ts`, `highlight.ts`, `test/fixtures`.

## Constraints

- `story.json`, `review.json`, both schemas, both prompts, and the validators do not change. `attention` stays a list of strings in the story (the object form is slice 3).
- A `state.json` written before this slice loads with all marks. A client that sends `{ reviewed }` alone is still served.
- No model call, no network beyond the local server, no new dependency.
- One surface: no modal, no side panel, no confirm dialog, no scroll box inside a card.
- Reader text is rendered as text: `Prose` or a text node, never HTML.
- Zoom does not reflow.
- Canvas keys still ignore events with Meta, Ctrl, or Alt.
- An exported page stays read-only: no wrap-up card, no decision buttons, no "Checked" toggle, no note gutter button; `A`, `D`, `L`, `End`, `R`, `U` do nothing there.
- Typing in the editor must not re-render the canvas per keystroke.
- No anchored attention, no `E_ATTENTION_ANCHOR`, no change to `REVIEW.md` or `PROMPT.md` (slice 3). No posting to a forge, no derived approve / request-changes.

## Deviations from the design

- **`PUT /api/state` takes a patch, not the full state.** The design keeps unmatched entries in the file; the client never sees them, so it cannot send them back.
- **The "Checked" toggle on card-top attention items is built here**, not in slice 3. The design puts `checked` in this slice's state and has the wrap-up list unchecked attention points (criterion 15); without the toggle that list could never shrink. Slice 3 keeps the anchored form.
- **An unanchored attention item is keyed by its text alone.** The same sentence on two cards shares one "Checked" state.
- **Pressing the active decision button removes the decision.** The design names no way to undo one.
- **The strip button names the speed bump** ("Go to P1 finding") while it applies. The design leaves the label at "Mark reviewed".
- **`N` without a current finding starts at the first undecided finding**, as slice 1's plan deferred to here.
- **With every card reviewed the viewer opens on the wrap-up.**
- **The strip's mark button is absent on the wrap-up.**
- **A folded card also shows the blocks that hold a reader's note.** The design says so only for findings.
- **Delete asks nothing.** A confirm would be a modal.

## Risks

- `App.tsx` is about 900 lines and gains three interactions. Keep new pure logic out of it (`wrapup.ts`); do not split the class in this slice.
- A decision folds its block and shifts everything below it in the column. A move computed from the old geometry lands off by that height: hence "after the next `measure()`" in outcome 3.
- `navigator.clipboard` needs a secure context; `127.0.0.1` and `localhost` are. The shown text is the fallback.
- If the slice has to stop early, it stops after outcome 6: outcomes 7 and 8 add nothing the first six depend on, and the wrap-up's Notes part is simply empty.

## Verification

- `bun run check`, `bun test`.
- Browser, demo fixture with `story.json` and `review.json` (review directory built as `beforeAll` in `test/viewer.test.ts` does; `bun src/cli/main.ts open <dir> --no-browser`), viewport 1440×900, both themes:
  - On the P1 finding: Agree, Disagree, Later by button and by `A` / `D` / `L`; the one-line form, reopen by click, the pressed button removes the decision; the disagreed finding's gutter mark is gone; overview heading and per-finding decision; far silhouette counts.
  - Restart the server: decisions, a checked attention point, and a note are still there.
  - `R` on `limiter` with the P1 undecided: camera on the finding, card unmarked, strip label; decide, `R`: marked. `R` on `rename` (P3 only): marked at once. The header checkbox on `limiter` with the P1 undecided: marked.
  - Hover a `+` row and a `−` row: gutter button; a context row: none. Write a note with `r`, `f`, `n`, `?`, Backspace in it: the letters are typed and the camera does not move. Shift+Enter, Enter, Escape. Edit, Delete. A note with `<script>alert(1)</script>` and a backtick span.
  - The same note flow with `story.json` removed (plain-diff mode).
  - A note on a line of the folded `rename` card, then reload: the card is folded and shows that block.
  - `R` on the last card: wrap-up. Every list against the state; each link moves the camera to its subject; `Backspace` returns. `End` from the overview. Reload with everything marked: opens on the wrap-up.
  - "Copy as Markdown": the clipboard text equals the `<pre>` text; select the text by dragging without panning.
  - Arrows and paging still line up after a finding folds and after the editor opens.
  - The exported page: no wrap-up, no decision buttons, no "Checked", no gutter button; `A`, `D`, `L`, `End` do nothing; the `?` popover lists none of them.
- Hand-edit `state.json`: an unknown decision value, a note on an unchanged line, a note with a 2,000-character text; the viewer loads without them and without an error.

## Acceptance-Criteria Mapping

| Design criterion | Checked by |
|---|---|
| 11 decisions survive a restart; a `reviewed`-only file loads; bad entries are left out | state and server tests; browser restart; hand-edited `state.json` |
| 12 decided finding is one line and reopens; overview shows decisions and the count | browser |
| 13 `R` stops at an undecided P1, marks after any decision, marks at once with P2 / P3 only | browser on `limiter` and `rename` |
| 14 a note is drawn once under its line in both modes, survives a restart, Edit and Delete work, letters type, `<script>` is inert | placement tests in both modes, server restart test; browser for editor, keys, and inert text |
| 15 `R` on the last card reaches the wrap-up; it lists unreviewed cards, findings by decision, unchecked attention, notes; each entry moves the camera | browser |
| 16 copied text equals shown text, holds exactly the agreed findings and the notes with `path:line`, states the reviewed-line count | `wrapupMarkdown` tests; browser for the clipboard |
| 17 exported page has no wrap-up, decision buttons, or gutter button | snapshot test for the data; browser on the exported page |
| 20 checks pass | `bun run check`, `bun test` |
