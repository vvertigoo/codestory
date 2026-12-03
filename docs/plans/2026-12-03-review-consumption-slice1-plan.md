# Review consumption, slice 1: plan

Date: 2026-12-03

## Goal

The viewer alone gets easier to read: the overview is a briefing at reading zoom, checks are joined into facts, the reader can jump and come back, replaced lines show what differs, added code stops shouting, and a folded card opens only where a finding is. No file an agent writes changes, and neither does `state.json`.

## Source

`docs/plans/2026-12-03-review-consumption-design.md`, section "Slice 1: viewer only", acceptance criteria 1–10 and 20 (accepted by the user 2026-12-03). Slices 2 and 3 are not in this plan.

## Baseline

`bun run check`: clean. `bun test`: 47 pass, 0 fail.

## Names

| Thing | Name |
|---|---|
| Emphasis module | `src/viewer/server/intraline.ts`, `changedSpans(a, b)` |
| Emphasis per file | `FileData.em: Map<number, [number, number]>`: row index → character range in that row's line |
| Emphasised token | `Tok = [color, text, em?: 1]` |
| Row of an add hunk | `Row = [sign, oldNo, newNo, toks, key?, add?: 1]` |
| Joined checks | `ViewCheck` (new shape below), `ViewReview.passed` |
| Strip popover | state `panel: "settings" \| "help" \| null`, replacing `settingsOpen` |
| Current finding | state `curNote: string \| null` |
| Jump history | field `hist` on `App`, method `jump()` |
| Theme variables | `--add-quiet`, `--add-em`, `--del-em` |

## Ordered Outcomes

Server first: outcomes 1–4 are covered by `bun test` before any client work.

1. **Joined checks in the view model.** `types.ts`, `view.ts`.

   ```ts
   export type ViewCheck = {
     kind: "introduced" | "fails-head" | "already" | "fail" | "unverified" | "pass";
     command: string;
     /** Only on a row kept as written. */
     at?: "head" | "base";
     notes: string[];
   };
   // ViewReview, state "ok": checks: ViewCheck[]; passed: string[]
   ```

   - Entries are grouped by `command`. A group with exactly one `head` entry and at most one `base` entry is **joined**; any other group is **kept as written**.
   - Joined, by head result: `fail` with base `pass` → `introduced`; `fail` with no base entry → `fails-head`; `fail` with base `fail` → `already`; `not-run` → `unverified`; `pass` without a note → the command goes to `passed`; `pass` with a note → a `pass` row. `notes` holds the head note, then the base note.
   - Kept as written: one row per entry, `fail` / `unverified` / `pass` by its own result, with `at`.
   - Rows are stably sorted in the order of the `kind` union above.

2. **Changed spans.** New `intraline.ts`, `source.ts`, `view.ts` (`toRow`), `types.ts`.
   - `changedSpans(a, b)` returns the changed character range of each line, or `null` for the pair. Leading whitespace is ignored. The common prefix and suffix are cut back to word boundaries (a cut never falls between two `\w` characters on either line). A side with nothing left gets no range. The pair gets `null` when prefix plus suffix is less than half of the shorter trimmed line, when nothing differs, or when either line is longer than 2,000 characters.
   - `Source.build` fills `em`: in each span with deleted and added rows, deleted row *k* pairs with added row *k* up to the smaller count.
   - `toRow` splits the row's tokens at the range and sets the third element on the tokens inside it. Rows without a range keep their token arrays untouched. Because every row passes through `toRow`, `/api/view`, `/api/rows`, and the export agree.

3. **Add-hunk rows.** `toRow` sets the sixth element on a `+` row whose span has `old.count === 0`. The span decides, not the hunk kind, so files held as one `file` hunk are covered.

4. **A finding no longer unfolds its card.** Delete the unfold loop at the end of `placeNotes`. `folded` is again a function of card kind and laziness only.

5. **Briefing.** `View.tsx`, `App.tsx`, `styles.css`.
   - `camFor`: delete the overview's shrink-to-fit line. The overview is framed and paged like any card.
   - Overview order: banner, meta, title, summary, Review block, "Know this first", outline, then one line: "Press ? for keys and the arrow legend." The legend and the key list leave the card.
   - Review block order: verdict line, findings, checks.
   - Verdict chip: `incorrect` → "N blocking finding(s)", N = findings of priority 0 or 1; `correct` → "No blocking findings". With no check at all the verdict line ends with "by reading only: nothing was run", and "No checks were run." is removed. `ovFarLine` uses the same wording.
   - Check rows: label chip per `kind` (Introduced, Fails at head, Already failing, Fail, Not verified, Pass), command, `at` where present, notes one per line. Last, one line "Passed:" with the commands of `passed`. The label column widens to fit "Already failing".

6. **Help popover.** One `panel` state for Settings and Help; opening one closes the other. A `?` button in the strip and the `?` key toggle Help; `Escape` and a pointer press on the canvas close either and return the focus to the canvas, as `closeSettings` does today. Content: the arrow legend (`LegendItem`, moved) and every key, including the ones this slice adds; `R` and `U` are left out on an exported page.

7. **Navigation.** `App.tsx`, `View.tsx`.
   - **Start.** The first `go` in `measure()` targets the first card in `order` that is not done when at least one mark belongs to a card; otherwise the overview.
   - **`U`** (not on an exported page): the next card after the current one that is not done, wrapping, skipping the overview. No such card: nothing moves.
   - **`N` / `Shift+N`**: walk `review.notes`. Without a current finding `N` goes to the first. No wrapping at either end. The finding reached becomes `curNote` and is outlined (`NoteV` gains the class). A click on a finding in the overview sets it too. `go()` clears `curNote` when the target is a different card than the finding's.
   - **`jump()`** pushes `{ cur, page, cam, vw, vh }` onto `hist` (20 kept, oldest dropped), then goes. It replaces `go` in: overview outline and finding clicks, card and step title clicks, `follow`, `goNote`, `U`, `N`, `Home`. `step()` and `markCur` keep `go`.
   - **`Backspace`** pops and restores that camera and position without pushing. If the viewport size differs from the saved one it calls `go(cur, page)` instead.
   - **Strip.** For a card inside a step the second line reads "Step n of total" in place of `i/N`; other cards keep `i/N`. The part text is unchanged.

8. **Rows on the canvas.** `App.tsx`, `View.tsx`, `styles.css`.
   - Emphasised tokens get a class; it is styled only inside added and deleted rows (`--add-em`, `--del-em`), so a row another card owns, drawn as context, shows none.
   - Add-hunk rows get a class: background `--add-quiet`, line-number cells in the plain gutter colour, and a green bar between the line numbers and the code. The bar does not share the left edge with the finding mark. `del` and `replace` rows are unchanged. Far zoom is unchanged.
   - The three variables get a value in both themes.
   - **Folded card with a finding.** While a card is folded, a block is shown when one of the card's findings has its `row` inside the block and the block's rows are cached. Files with such a block are drawn with those blocks only (`fileRows` takes the set of block indices; `ext` keys keep the original index). A finding whose file is not drawn stays above the fold bar as today, so each finding is drawn once. With something shown, the fold bar sits below it and reads "N more files · M more changed lines" (the files part only when N > 0) with the button "Show all"; otherwise bar and button are as today.

9. **Tests.** `test/viewer.test.ts`.
   - Checks: the demo review gives `introduced` for `bun test test/auth` with its note, `unverified` for `bun test test/e2e`, `passed: ["bun run check"]`. A second `head` entry for one command keeps every entry of that command as a row with `at`. A pass with a note is a `pass` row.
   - `changedSpans`: `({ users }` → `({ users, limiter }` marks `, limiter` on the new line and nothing on the old; `log.warn(` → `logger.warn(` marks `log` and `logger`; two unrelated lines give `null`; lines differing only in indentation give `null`.
   - Rows: the demo's two `makeLoginHandler` rows carry the emphasis above through `fileRowsFor`, and the same tokens are in `buildSnapshot`. Every `+` row of `src/auth/rate-limiter.ts` has the add flag; the `makeLoginHandler` rows do not.
   - Folding: the `rename` card is `folded: true` with its finding's `row` inside a block that has rows in `segments`; `x:0` is as before. The existing assertion `folded: false` is replaced, and the existing reachability assertion still holds.
   - Existing assertions on `checks[].result` move to the new shape.

10. **Docs.** `README.md` Keys table gains `N` / `Shift+N`, `U`, `Backspace`, `?`. The design's status line becomes "accepted 2026-12-03; slice 1 planned in" this file.

## Affected Files

New: `src/viewer/server/intraline.ts`.

Changed: `src/viewer/types.ts`, `src/viewer/server/source.ts`, `src/viewer/server/view.ts`, `src/viewer/client/App.tsx`, `src/viewer/client/View.tsx`, `src/viewer/client/styles.css`, `test/viewer.test.ts`, `README.md`, `docs/plans/2026-12-03-review-consumption-design.md` (status line).

Not touched: everything under `src/format` and `src/cli`, `src/viewer/server/state.ts`, `server.ts`, `export.ts`, `highlight.ts`, `test/fixtures`.

## Constraints

- `story.json`, `review.json`, both schemas, both prompts, the validators, `state.json`, and `/api/state` do not change.
- No new dependency.
- Zoom does not reflow. Nothing is added to the far level of detail.
- Canvas keys still ignore events with Meta, Ctrl, or Alt.
- An exported page stays read-only: `N`, `Backspace`, `?` work there; `R` and `U` do not.
- No decisions, notes, wrap-up card, `End` key, or `A` / `D` / `L` (slice 2). No change to `attention` or to `review.md` (slice 3).
- `intraline.ts` is pure and imports nothing from the client.

## Deviations from the design

- **Word boundaries, not highlighter tokens.** The design says "token boundaries". Shiki tokens differ per language and are absent for unhighlighted files; word boundaries give the same result everywhere.
- **A pass with a note keeps its own row.** The design puts every pass on the "Passed" line and also says notes are kept; a one-line list has no room for a note.
- **Rows kept as written use plain labels** (Fail, Pass, Not verified, with `at`). The design names labels only for joined rows.
- **`incorrect` without a P0 or P1 finding** passes the validator. The chip then reads "Marked incorrect" instead of "0 blocking findings".
- **`N` starts at the first finding** and stops at the ends. "First undecided" needs decisions (slice 2).
- **All cards reviewed: the viewer opens on the overview.** The wrap-up card is slice 2.
- **A short overview is centred**, like any card that fits one page. The design says top-aligned, which holds for the paged case.

## Verification

- `bun run check`, `bun test`.
- Browser, demo fixture with its `story.json` and `review.json` (review directory built as `beforeAll` in `test/viewer.test.ts` does; `bun src/cli/main.ts open <dir> --no-browser`), viewport 1440×900, in both themes:
  - Overview on arrival: zoom, what is visible without paging, chip, check rows, no legend or keys; `?` by key and by button, `Escape`.
  - `review.json` edited to `verdict: "correct"`, no P0/P1 finding, `checks: []`; then with `bun test test/auth` listed twice at head.
  - Mark `login` and `session`, reload: opens on `limiter`. Unmark all, reload: overview.
  - Click the P1 finding in the overview, click an arrow, `Backspace` twice.
  - `U` from the overview; `U` with every card marked; `N` three times, `Shift+N`.
  - Strip text on a step card and on the "Not covered" card.
  - `makeLoginHandler` rows, a rewritten pair, the new file `rate-limiter.ts` with its P1 gutter mark and an arrow anchor, the `rename` card folded with one block and its fold bar, then "Show all".
  - The exported page: emphasis and add rows as in the viewer; `R` and `U` do nothing.
- If criterion 1 fails with the reorder alone, tighten the overview's vertical spacing. Do not lower the zoom.

## Acceptance-Criteria Mapping

| Design criterion | Checked by |
|---|---|
| 1 overview at reading zoom, title through findings on the first page | browser at 1440×900 |
| 2 no legend or keys on the card; `?` popover; `Escape` | browser |
| 3 chip wording, joined check rows, kept-as-written case | `viewer.test.ts` check cases; browser for the wording |
| 4 opens on the first unreviewed card; overview without marks | browser, `login` and `session` marked |
| 5 `Backspace` returns through two jumps | browser |
| 6 `U`, and `N` in overview order (`n0`, `n2`, `n1`) | browser |
| 7 step number and count in the strip | browser |
| 8 emphasis on the differing stretch only; none on a dissimilar pair; same in the export | `changedSpans` and row tests; browser |
| 9 add-hunk rows quiet, `del` and `replace` as today, marks distinguishable in both themes | add-flag test; browser |
| 10 `rename` card folded with the finding's block; every changed line still reachable | folding test, existing reachability test; browser for the fold bar |
| 20 checks pass | `bun run check`, `bun test` |
