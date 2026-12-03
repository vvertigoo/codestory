# Review consumption, slice 3: plan

Date: 2026-12-03

## Goal

What agents write lands where the reader needs it. An attention item can name its line and is then drawn under that line, with the "Checked" box slice 2 built. A finding's body opens with the consequence. The slice ends with a go/no-go on one real PR.

## Source

`docs/plans/2026-12-03-review-consumption-design.md`, section "Slice 3: what agents write", acceptance criteria 18–21. Slices 1 and 2 are implemented (the "Checked" toggle on card-top items, `state.checked`, and the wrap-up's unchecked list exist).

## Baseline

`bun run check`: clean. `bun test`: 59 pass, 0 fail.

## Names

| Thing | Name |
|---|---|
| Attention item in the story | `Attention` in `story.ts`: `string \| { text, file, line, side? }` |
| Validator code | `E_ATTENTION_ANCHOR`, pointer `/nodes/<i>/attention/<j>/line` |
| Shared anchor check | one function in `validate.ts` used by edges and attention |
| Attention item in the view | `ViewAttention = { key: string; text: string; path?: string; side?: "old" \| "new"; line?: number; row?: number }`; `ViewCard.attention: ViewAttention[]` |
| Row in the client | `RowV` variant `{ attn: AttnV }`; `AttnV` is today's card-top shape plus `id` and `loc` |
| CSS / DOM | `.attn` (as today) with `data-attn=<key>`; measured into `Geo.notes` under `a:<key>` |

## Ordered Outcomes

Two parts that share no code: outcomes 1–5 (anchored attention) and outcome 6 (finding lead). Either order. `bun run check` and `bun test` pass after outcome 2, after 5, and after 6.

1. **Schema.** `src/format/story.ts`.
   - `attention` items become `z.union([string as today, z.strictObject({ text, file, line, side? })])`. `text` has the string's limits (1 to 200); `file`, `line`, `side` are typed and described as in `Endpoint`. The list limit stays 2. `schema` stays `codestory/2`.
   - `story.schema.json` follows by itself (`storyJsonSchema`). The field descriptions carry the rule: anchor when the item is about a line; no line number in `text`.

2. **Validator.** `src/format/validate.ts`.
   - The body of the edge-anchor test (context node: side `new` and inside a ref of that file; other nodes: inside `placementLines` of one of the node's placements in that file) moves into one function. Edges and attention call it; `E_EDGE_ANCHOR` keeps its pointer and behaviour.
   - For each object item of each node: when the test fails, `E_ATTENTION_ANCHOR` at `/nodes/<i>/attention/<j>/line`, message of the form `<file>:<line> (<side>) is not <an added | a deleted line of its hunks | inside its refs> in node "<id>"; anchor on a line the node shows, or write the item as a plain string`.
   - The view needs no change for this to gate drawing: story mode already requires that every error is `E_NOT_PLACED`.

3. **View model.** `src/viewer/types.ts`, `src/viewer/server/view.ts`.
   - `attentionOf` takes the node's items and the card's row source and returns `ViewAttention[]`.
   - Key: `stableKey([path, side, String(line), text])` for an anchored item; `["", "", "", text]` for a string, as today, so existing `checked` entries keep matching.
   - `row`: for a context card, the index in `src.head(file)` of the row whose `new` is `line`; for any other card, the index in `src.file(file)` of the `+` (side `new`) or `-` (side `old`) row with that number, the rule `placeReaderNotes` uses minus its whitespace exclusion. An item whose row is not found keeps its anchor fields and has no `row`; it is drawn at the card top.
   - `buildSnapshot` needs nothing: attention travels with the cards.

4. **Viewer.** `App.tsx`, `View.tsx`, `styles.css`.
   - `fileRows` pushes `{ attn }` after row `i` for the card's items with that path and row, **before** the findings of that row, then the reader's notes and the editor as today. Same `inline` filter as findings when the card is folded.
   - The block is today's `.attn` markup (amber, "Pay attention:", `Prose`, the "Checked" toggle, dimmed when on) at card width under the line, with `data-attn`. One component serves both places.
   - Card top (`CardV.attn`): items without `row`, and, on a folded card, anchored items that are not inline. An anchored item drawn at the top shows its `path:line` (" (old)" on the old side), so the remark never stands without its subject.
   - `findingBlocks` also counts anchored attention (ids `a:<key>`): its block is shown on a folded card while its rows are cached, as for findings and reader's notes.
   - `measure()` records `[data-attn]` into `Geo.notes` under `a:<key>`. The wrap-up's "Attention points not checked" entry jumps to the block when it is measured (as `goOwn` does for a reader's note), otherwise to the card.
   - Unchanged: not a tour stop, no key, no speed bump, no gutter mark, no far-silhouette count. On an exported page `toggle` is null, so there is no box; the block itself is drawn.

5. **Story prompt and demo story.** `src/cli/prompt.md`, `test/fixtures/demo/story.json`.
   - Prompt, in the Nodes or Prose part, one short paragraph: an `attention` item is a string, or `{ "text", "file", "line" }` (`"side": "old"` for a deleted line); anchor it whenever it is about a line, by the same rule as an edge anchor; write what to check, not a conclusion; never put a line number in the text, the anchor carries it. The limits sentence stays.
   - Prompt example: the `backoff` node's item becomes an anchored one that follows the rule, on a line other than the edge anchor's, e.g. `{ "text": "Check that the delay stops growing once the cap of 5 attempts is reached.", "file": "src/jobs/backoff.ts", "line": 12 }`.
   - Demo story, node `limiter`: `{ "text": "Check whether a failure exactly one window old should still count.", "file": "src/auth/rate-limiter.ts", "line": 61 }`. Line 61 at head is `const blocked = attempts >= this.max && now - oldest <= this.windowMillis;`, and the P1 finding (lines 58-61) is drawn after the same row.

6. **Finding body leads with the consequence.** `src/cli/review.md`, `src/format/report.ts` (description only), `test/fixtures/demo/review.json`.
   - `REVIEW.md`, the `body` bullet: one paragraph of at most 600 characters, in this order: first sentence, what goes wrong, for whom, and when; then the mechanism (the code that does it); then, for `reproduced`, the command and what it showed. The reader decides from the first sentence whether the finding matters. Rest of the bullet as today. The `title` bullet stays "what to fix". The `basis` bullet says the command comes last in the body.
   - `REVIEW.md` example, both bodies reordered. Shape, for the first: "Every retry of a failed delivery fires within milliseconds, so all 5 attempts are spent within a second of an outage. `nextDelay()` returns seconds and `enqueue()` takes `delayMs`. Shown by a throwaway test in `backoff.test.ts`: the job enqueued after the first failure has `delayMs` 2."
   - `report.ts`: the `.describe` of `body` states the same order. No type, limit, or validation changes.
   - Demo `review.json`: the three bodies rewritten to the order, each within 600 characters, titles and anchors unchanged (finding keys hash the title, not the body). Shape, for the P1: "A client at the limit stays locked out for one request longer than `LOGIN_WINDOW_SEC` says. `blocked` uses `now - oldest <= this.windowMillis`, so a failure exactly `windowMillis` old still counts. Shown by a throwaway case in `rate-limiter.test.ts` run with `bun test test/auth`: at `now = oldest + windowMillis` the limiter returned `blocked: true`."
   - The viewer does not style the first sentence.

7. **Docs.** `README.md`: one sentence where attention points are mentioned, saying an attention point that names a line is shown under it. Nothing else.

8. **Tests.** `test/format.test.ts`, `test/viewer.test.ts`.
   - Validator: the demo story (anchored item) plus a string item on another node is clean; `E_ATTENTION_ANCHOR` with pointer `/nodes/<i>/attention/0/line` for a line outside the node's hunks, for a file of another node, for side `old` on an added line, and on the context node `session` for a line outside refs 30-58 (a line inside them is clean); `E_SCHEMA` for an object item without `file`, with an unknown key, with 201 characters of `text`, and for three items. `E_EDGE_ANCHOR` case still passes.
   - The example in `PROMPT.md` parses with `StorySchema` (with a real `diff`), next to the existing `REVIEW.md` test.
   - View: the `limiter` card's item has `path`, `line` 61, and the `row` whose new-side number is 61, equal to the P1 finding's `row`; its key differs from the key of the same text unanchored and is the same in a second build; a string item has no `path` and no `row`; a context-node item gets a row inside the card's block; the snapshot carries the anchored item.
   - Server: the demo item's real key, checked through `PUT /api/state`, is in `view.checked` after `stop` and a new `startServer`.
   - Existing assertions on attention keys and on the demo attention text move to the new values.

9. **Go/no-go (criterion 21).** Not automated; needs the user and an agent run. After outcomes 1–8 are green:
   - On one real PR: `prepare`, regenerate `story.json` and `review.json` with the new prompts, `validate` both, open the viewer.
   - Record per attention item: is it about a line; is it anchored; is the anchor on the right line. Record per finding: does the first sentence alone tell the user whether it matters.
   - Anchors missing or wrong: tighten the attention paragraph of `prompt.md` once and regenerate. Still missing or wrong: drop the anchored form, meaning revert outcomes 1–5 and their tests (schema union, `E_ATTENTION_ANCHOR`, view fields, inline block, prompt paragraph, demo item back to a string without a line number). Outcome 6 stands either way.
   - The result goes into the design's status line.

## Affected Files

Changed: `src/format/story.ts`, `src/format/validate.ts`, `src/format/report.ts` (one description), `src/cli/prompt.md`, `src/cli/review.md`, `src/viewer/types.ts`, `src/viewer/server/view.ts`, `src/viewer/client/App.tsx`, `src/viewer/client/View.tsx`, `src/viewer/client/styles.css`, `test/fixtures/demo/story.json`, `test/fixtures/demo/review.json`, `test/format.test.ts`, `test/viewer.test.ts`, `README.md`, `docs/plans/2026-12-03-review-consumption-design.md` (status line, after the go/no-go).

Not touched: `state.ts`, `server.ts`, `api.ts`, `wrapup.ts`, `refs.ts`, `manifest.ts`, `review.ts`, `prepare.ts`, `source.ts`, `intraline.ts`, `layout.ts`, `export.ts`.

## Constraints

- Additive: every story and review that validates today validates after. `codestory/2` and `codestory-review/1` keep their names; limits are unchanged.
- `state.json` does not change shape. A key checked today on a string item still matches.
- No new validator code besides `E_ATTENTION_ANCHOR`; no warning for an unanchored item (the prompt asks, the validator cannot know whether an item is about a line).
- Attention text is rendered through `Prose`, never as HTML.
- No model call, no network, no new dependency. One surface, no modal, no nested scroll. Zoom does not reflow.
- An exported page stays read-only: the block is drawn, the "Checked" box is not.
- Anchored attention is not a tour stop and does not block `R`.
- The viewer does not parse or style a finding's first sentence.

## Deviations from the design

- **`report.ts`'s description of `body` changes with `REVIEW.md`.** The design says `REVIEW.md` only. The description is copied into `review.schema.json`, which the agent is told to read; left as "the bug, what triggers it, its impact" it states the old order next to the new rule. Validation is unchanged.
- **An anchored item drawn at the card top shows `path:line`.** The design does not say what a folded card with unloaded rows shows.
- **The wrap-up entry of an anchored item jumps to the block**, not to the card top. Criterion 15 asks that each entry moves the camera to its subject.
- **A test parses the `PROMPT.md` example.** The example now exercises the new form and nothing else guards it.

## Risks

- **Two amber-and-priority blocks under line 61 in the demo** (design, Open Questions). Accepted; the order attention-then-finding is fixed in `fileRows` and checked in the browser.
- **An inline block shifts everything below it**, like a finding. Arrows and paging come from `measure()`; nothing is computed from row counts. Verify arrows into `limiter` still meet their lines.
- **Rewriting the demo bodies** may break assertions pinned on the old sentences. Update them; do not keep old text to satisfy a test.
- **The go/no-go can undo outcomes 1–5.** Keep attention work and finding-lead work in separate commits so the revert is clean.

## Verification

- `bun run check`, `bun test`.
- `codestory validate <dir>` and `codestory validate <dir> --review` on a review directory built from the demo fixture: both exit 0. With the attention anchor moved to line 1 of `src/auth/login.ts`: exit 1, `E_ATTENTION_ANCHOR`, and the message names the fix.
- Browser, demo fixture with story and review, 1440×900, both themes:
  - `limiter`: no attention at the card top; the amber block under line 61, the P1 finding under it; the text has no line number.
  - "Checked" on the block: dimmed; gone from the wrap-up's list; still checked after a server restart.
  - Wrap-up entry for the item while unchecked: the camera lands on the block; `Backspace` returns.
  - A string item added by hand to another node: at the card top with its box, as before.
  - An anchored item added by hand to the `rename` node (mechanical, folded): the card stays folded and shows that block; "Show all" and "Fold" keep it in place.
  - An anchored item added by hand to the context node `session`: under its line.
  - Arrows and paging on `limiter` line up; decide the P1 (it folds) and check again.
  - Exported page: the block is under line 61 and has no box.
- Read the prepared `PROMPT.md`, `REVIEW.md`, `story.schema.json`, and `review.schema.json` once as the agent would: the attention rule and the body order each appear once and do not contradict another sentence.
- Outcome 9 on a real PR.

## Acceptance-Criteria Mapping

| Design criterion | Checked by |
|---|---|
| 18 a string item and an anchored one validate; an anchor outside the node's lines fails with `E_ATTENTION_ANCHOR`; the demo item is anchored at line 61 and drawn under it; "Checked" survives a restart | validator tests; view test for `row`; server restart test; browser |
| 19 `REVIEW.md` states the body order; its example and the demo review follow it and pass `validate --review` | reading the prompt; existing tests "the example in REVIEW.md is a valid review" and "the demo review is clean"; CLI run |
| 20 checks pass | `bun run check`, `bun test` |
| 21 go/no-go on a real PR | outcome 9, with the user |
