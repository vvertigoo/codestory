# Review consumption design

Date: 2026-12-03
Status: accepted 2026-12-03; slice 1 planned in `docs/plans/2026-12-03-review-consumption-slice1-plan.md`; slice 2 planned in `docs/plans/2026-12-03-review-consumption-slice2-plan.md`; slice 3 planned in `docs/plans/2026-12-03-review-consumption-slice3-plan.md`
Amends: `2026-12-03-codestory-design.md` (Non-Goals, review state, viewer), `2026-12-03-story-steps-design.md` (overview card), `2026-12-03-review-findings-design.md` (Non-Goals, overview block, folding)

## Problem

The viewer shows the story and the findings, but the reader still does work the page could do, and the review ends without a result. Observed on the demo fixture (story + `review.json`) in the running viewer at 1365×768, and in the code:

1. **The first screen is small and half reference.** The overview arrives at 50% zoom (`camFor` shrinks it to fit) and still takes two pages. The arrow legend and the key list take about a third of it.
2. **The verdict overclaims.** The chip says "Correct" or "Incorrect". "Correct" means only "no P0 or P1 finding", also when nothing was run.
3. **Checks are rows to join by hand.** `bun test test/auth` at head (fail) and at base (pass) are two rows; the fact is one: the patch introduced the failure. Passes take as much room as failures.
4. **Attention is away from its line.** "Window boundary is inclusive, check the comparison at line 61" sits at the top of a five-page card; line 61 is on page 4.
5. **A finding is a dead end.** The reader cannot record whether it holds. Marking every card reviewed leaves nothing to take to the forge except `path:lines` selected by hand. Both earlier designs name this as the next addition ("Reviewer notes", "Forge hand-off").
6. **Jumps lose the place.** Clicking a finding in the overview, an outline entry, or an arrow moves the camera with no way back. Reopening or reloading always starts at the overview with "Start reading".
7. **Replaced lines show no difference.** `makeLoginHandler({ users })` → `({ users, limiter })` is one full red line and one full green line.
8. **Green carries no information on new code.** A new file is a wall of green fill; a finding's gutter mark and an arrow's anchor outline compete with it.
9. **One finding unfolds a whole mechanical card.** The 62-line logger rename opens fully because of one P3 and becomes the tallest column on the canvas.

## Principles

The choices below follow six rules. Each is a known effect in reading and reviewing; none is new to this project (inline findings already follow the first).

- **A remark sits where the thing it is about sits.** Text in one place and its subject in another costs a search and a held number.
- **Exceptions get the space.** What failed or was not verified is shown in full; what passed is one line.
- **A label claims no more than its evidence.**
- **Friction in proportion to risk.** The fast path slows only at P0 and P1.
- **An explicit end.** What is still open stays visible, and finishing produces something.
- **Recognition over recall.** The page says where the reader is and how to get back.

## Constraints

- Unchanged: no model calls and no network in viewer or CLI; code only from git objects; one surface, no side panel, no modal, no nested scroll; prose is plain text with backtick spans and is rendered inert; automatic layout.
- A popover from the control strip is the accepted form for reference content (Settings is the precedent).
- Reviewer state lives in `state.json` in the review directory. A `state.json` written today still loads.
- The agent contract stays files plus `validate` exit codes. Format changes are additive: every story and review that validates today validates after.
- The exported page stays read-only: no marks, no decisions, no notes.

## Non-Goals

- Posting to a forge, or deriving "approve" / "request changes". The outcome is the reviewer's.
- Notes on unchanged lines. A note anchors on a changed line, as a finding does.
- Carrying decisions or notes in the exported page, or sharing them between people.
- Hiding findings until the reader has formed a view ("findings after my read"). Offered, not chosen.
- An evidence path for findings (excerpts of the unchanged code a finding relies on). Offered, not chosen.
- Time estimates, pace tracking, break reminders.
- A full word-level diff (LCS, several spans per line).
- Persisting expanded context or the camera position.
- A line cursor. Notes are started with the pointer.

## Approaches considered

| | Approach | Verdict |
|---|---|---|
| A | One change with all nine items | Rejected. Mixes viewer polish, a state format, and two agent contracts; a failed go/no-go on the format part would hold back the rest. |
| B | **Three slices: viewer only, then decide and hand off, then agent formats** | **Chosen.** Slice 1 changes no contract and removes friction seen today. Slice 2 changes only `state.json`. Slice 3 is the only one that depends on what agents write, so it carries its own go/no-go. |
| C | Agent formats first | Rejected. Highest uncertainty first, and anchored attention reuses the under-the-line block and the "Checked" state that slice 2 builds. |

Each slice is usable without the next.

## Chosen Approach

### Slice 1: viewer only

**Briefing.** The overview is read like any card: at reading zoom, top-aligned, paged. The shrink-to-fit case in `camFor` is deleted.

- Order: meta, title, summary, **Review** (verdict line, findings, checks), **Know this first**, outline.
- The arrow legend and the key list leave the card. A `?` button in the strip and the `?` key open them in a popover, like Settings. The overview ends with one line: "Press ? for keys and the arrow legend."
- Verdict chip: `incorrect` reads "N blocking findings" (N = P0 + P1 count), `correct` reads "No blocking findings". With an empty `checks` list the line adds "by reading only: nothing was run", replacing "No checks were run."
- Checks are joined by `command`. A command with exactly one `head` entry and at most one `base` entry is one row; any other shape keeps its rows as written.

  | Head | Base | Row label |
  |---|---|---|
  | fail | pass | Introduced |
  | fail | none | Fails at head |
  | fail | fail | Already failing |
  | not-run | any | Not verified |
  | pass | any | listed in one "Passed" line with every other pass |

  Rows are drawn in that order. Notes are kept. `review.json` is unchanged.

**Navigation.**

- Opening a review with at least one mark starts at the first card in tour order that is not fully reviewed. Without marks it starts at the overview.
- `U`: the next not fully reviewed card after the current one, wrapping.
- `N` / `Shift+N`: the next / previous finding in the overview's order (priority, then tour position). The finding reached is the **current finding** and is outlined. Moving to another card with `←` / `→` clears it.
- `Backspace`: back to where the camera was before the last jump. A jump is any move other than `←` / `→` / `R` between neighbours: a click in the overview, on a card or step title, on an arrow, and `N`, `U`, `Home`. Up to 20 are kept. Free panning is not recorded.
- The strip's second line names the step for story cards: "Step 2 of 5 · part 4 of 5".

**Word-level highlight.** In a `replace` hunk, deleted line *k* is paired with added line *k*. Ignoring leading whitespace, the common prefix and suffix are taken at token boundaries; what remains on each side is drawn with a stronger background of the same hue. A pair that shares less than half of its shorter line gets no highlight. One span per line. Computed in the server, so the exported page has it.

**Quieter canvas.**

- Rows of `add` hunks get a green gutter bar and a faint tint (a theme variable per theme) in place of the full fill. `del` and `replace` rows keep today's fill: a deleted line must be unmistakable, and in a replacement the fill now means "compare with its pair".
- A folded card with a finding stays folded and shows only the blocks that hold a finding. The fold bar counts the rest ("11 more files · 58 changed lines · Show all"). This replaces "a card that holds a finding does not start folded".

### Slice 2: decide and hand off

**State.** `state.json` grows; all keys but `reviewed` are optional on read. Unknown or invalid entries are dropped on read, as `reviewed` entries are today.

```json
{
  "reviewed": ["..."],
  "decisions": { "<finding key>": "agree" },
  "checked": ["<attention key>"],
  "notes": [{ "id": "k3f9", "path": "src/auth/login.ts", "side": "new", "line": 44, "text": "Why awaited here?" }]
}
```

A finding key is a digest of its `file`, `side`, `lines`, and `title`; an attention key is a digest of path, side, line, and text. Identity is content: a regenerated review keeps the decisions on findings it repeats word for word, and no others. Entries that match nothing stay in the file and are not shown.

**Deciding a finding.** Every finding block has three buttons: Agree, Disagree, Later. `A` / `D` / `L` do the same for the current finding and then move to the next undecided one.

- A decided finding folds to one line (priority, decision, title); a click reopens it. Disagreed findings are dimmed and lose their gutter mark.
- The overview list shows each finding's decision and is headed "Findings · 2 of 3 decided". The far level of detail counts undecided findings only.
- **Speed bump.** `R` and the strip's mark button, on a card with a P0 or P1 finding that has no decision, move to that finding and make it current instead of marking the card. "Later" counts as a decision here. The checkbox in a card's header marks directly.

**Notes.** A `+` appears in the gutter of a changed line under the pointer. A click opens an editor under that line at card width: Enter saves, Shift+Enter breaks the line, Esc cancels. Canvas keys are off while a text field has the focus.

- A note is plain text of at most 1,000 characters, drawn through `Prose` under its line with `path:line`, Edit, and Delete. It is styled apart from findings and attention.
- It is placed by the rule findings use: once, on the card that owns the line. It works without a story and without a review.
- A card's far silhouette shows its note count.

**Wrap-up card.** A last stop of the tour (`wrapup`, after the last card; `End` goes there), drawn under the last row of groups. Absent on an exported page.

- Lines and cards reviewed, and the cards that are not, as links.
- Findings by decision: agreed, disagreed, later, undecided. Each is a link.
- Attention points not checked, and the reader's notes, as links.
- **Copy as Markdown**: the text is shown on the card as selectable preformatted text, and one button copies it. What is copied is what is shown.

```markdown
## Review: Rate-limit login attempts

`<base7>..<head7>` · 459 of 459 changed lines reviewed

### Findings

- **P1** `src/auth/rate-limiter.ts:58-61` Exclude the window boundary when deciding to block
  <body>

### Notes

- `src/auth/login.ts:44` Why awaited here?
```

Only agreed findings and the reader's notes are in the text, findings by priority, notes in tour order. The reviewed-lines count is always there, complete or not. Without a story the heading is the two short SHAs.

### Slice 3: what agents write

**Attention at the line.** An `attention` item is a string, as today, or `{ "text", "file", "line", "side"? }`. Limits are unchanged (2 items, 200 characters). The schema stays `codestory/2`.

- Validator: the anchor obeys the edge-anchor rule (a changed line of that node in that file, or a line inside a context node's refs). New code `E_ATTENTION_ANCHOR`, with a message that names the fix.
- `PROMPT.md`: anchor an attention item whenever it is about a line; write what to check, not a conclusion; never put a line number in the text.
- Viewer: an anchored item is drawn under its line as an amber block with a "Checked" box (state key `checked`). Unanchored items stay at the top of the card and get the box too. A folded card shows the block that holds one, as for findings. Not a tour stop, no speed bump. On an exported page the box is absent.

**Finding body leads with the consequence.** `REVIEW.md` only: the first sentence of `body` says what goes wrong, for whom, and when; then the mechanism; then, for `reproduced`, the command and what it showed. The title stays the fix. Schema, limits, and validator are unchanged, and the viewer does not style the first sentence apart. The example in `REVIEW.md` and the demo fixture are rewritten to this shape.

### Keys added

| Key | Action |
|---|---|
| `N` / `Shift+N` | Next / previous finding |
| `A` / `D` / `L` | Agree / Disagree / Later for the current finding |
| `U` | Next unreviewed card |
| `Backspace` | Back to before the last jump |
| `End` | Wrap-up |
| `?` | Keys and arrow legend |

## Acceptance Criteria

Slice 1:

1. With the demo fixture at 1440×900 the overview arrives at reading zoom, and title, summary, verdict line, and all three findings are visible without paging.
2. The overview card contains no legend and no key list; `?` (key and button) shows both, Esc closes it and returns the keyboard to the canvas.
3. The demo review shows the chip "1 blocking finding" and three check rows: "Introduced" for `bun test test/auth` with its note, "Not verified" for `bun test test/e2e`, and one "Passed" line with `bun run check`. A review with `verdict: "correct"` and no checks shows "No blocking findings" and "by reading only: nothing was run". A command run twice at head keeps its rows as written.
4. With two cards marked, reloading opens on the third card of the tour. With none marked it opens on the overview.
5. After clicking a finding in the overview and then following an arrow, `Backspace` twice returns to the finding and then to the overview, each at the earlier camera position.
6. `U` from the overview goes to the first unreviewed card; with every card reviewed it does not move. `N` visits the findings in the overview's order.
7. On a story card the strip shows the step number and the step count.
8. In the demo, the replaced `makeLoginHandler` lines highlight only the differing stretch on each side. A replaced pair with less than half in common has no highlight. The exported page shows the same.
9. Rows of an `add` hunk have the faint tint and the gutter bar; rows of `del` and `replace` hunks look as today. On a new file at reading zoom a finding's gutter mark and an arrow anchor are distinguishable from the row background in both themes.
10. The demo's rename card starts folded with only the block of its P3 finding shown, and the fold bar counts the rest. Total changed lines reachable in the viewer still equals `git diff --numstat -w`.

Slice 2:

11. Agree, Disagree, and Later on a finding survive a server restart. A `state.json` holding only `reviewed` loads with all marks. A `state.json` with an unknown decision value or a note on an unchanged line loads without that entry.
12. A decided finding is one line and reopens on click. The overview shows each decision and the decided count.
13. `R` on a card with an undecided P1 moves to the finding and leaves the card unmarked; after any decision `R` marks the card. A card with only P2 and P3 findings is marked at once.
14. A note added on a changed line is drawn once, under that line, in story mode and in plain-diff mode; it survives a restart; Edit and Delete work. Typing `r`, `f`, or `n` in the editor types the letter and moves nothing. Note text with `<script>` renders inert.
15. `R` on the last card goes to the wrap-up. It lists every unreviewed card, every finding under its decision, every unchecked attention point, and every note, and each entry moves the camera to its subject.
16. The copied text equals the text shown, contains exactly the agreed findings and the notes, each with `path:line`, and states the reviewed-line count.
17. The exported page has no wrap-up card, no decision buttons, no note gutter button.

Slice 3:

18. A story with a string `attention` item and an anchored one validates. An anchor outside the node's lines fails with `E_ATTENTION_ANCHOR`. The demo story's attention item is anchored at line 61 and drawn under it; its "Checked" state survives a restart.
19. `REVIEW.md` states the body order; its example and the demo `review.json` follow it and pass `validate --review`.
20. `bun run check` and `bun test` pass after each slice.
21. **Go/no-go for slice 3.** On one real PR with a regenerated story and review: the attention items that are about a line carry anchors on the right lines, and the user can tell from the first sentence of each finding whether it matters. If anchors are missing or wrong, tighten the prompt once; if they still are, keep attention at the card top and drop the anchored form.

## Decision Log

| Decision | Chosen | Rejected | Reason |
|---|---|---|---|
| Scope | Briefing, navigation, word highlight, quieter canvas, finding decisions, notes, wrap-up, anchored attention, finding lead | "Findings after my read" mode; evidence path for findings | User decision (form, 2026-12-03). |
| Not offered | — | Time estimates, break reminders | No evidence from this tool that pace is the problem; a wrong estimate costs trust. |
| Delivery | Three slices by contract touched | One change; formats first | See Approaches considered. |
| Overview zoom | Reading zoom, paged | Shrink to fit (today) | At 50% the first thing read is the smallest text on the canvas. |
| Legend and keys | `?` popover in the strip | On the overview card (today) | Reference, not briefing. Settings already established the strip popover. |
| Verdict wording | "N blocking findings" / "No blocking findings" | "Incorrect" / "Correct" | "Correct" is defined as "no P0 or P1" and is shown also when nothing ran. The format's enum stays. |
| Check rows | Joined by command in the viewer | New fields in `review.json` | The join is mechanical; the agent already writes what is needed. |
| Join rule | Only one head entry and at most one base entry per command | Last run wins | An agent may run a command before and after adding a test; guessing which run counts would hide one. |
| Where a reopened review starts | First unreviewed card | Overview with a "Continue" button | User accepted this form. It is also right for the commonest reopen, a reload after regenerating a file. `Home` is one key away. |
| `N` order | Priority, then tour position | Tour position | `N` is the triage walk; findings met while reading are already under their lines. One order shared with the overview list. |
| Word highlight | Common prefix and suffix, one span, similarity floor | LCS word diff; a diff library | Covers the common case (an argument added, a name changed) with no dependency and no noise on rewritten lines. |
| Fill | Faint tint on `add` hunks only | No fill by file status; no fill on deletions too | Hunk kind is one rule for every file. Deleted code read as present code is the worse error. |
| Card with a finding | Folded, finding's blocks shown | Fully unfolded (today) | One P3 should not make the largest shape on the canvas. |
| Finding decisions | Agree / Disagree / Later | Resolve / dismiss; free-text reply | Three answers cover "paste it", "drop it", "not now". A reply is a note on the same line. |
| Finding identity | Digest of file, side, lines, title | Index in `review.json`; file and lines only | An index moves when the list changes; a reworded finding at the same lines may be a different claim. |
| Speed bump | `R` and the strip button, P0 and P1 only | Every path; every priority; none | The bump targets the autopilot path. An explicit click on the card's checkbox is a decision already. |
| Note anchor | Changed lines only, placed like findings | Any visible line | Expanded context is not persisted, and an unchanged line can show in two cards. Same rule as findings. |
| Starting a note | Pointer on the gutter | A key on a line cursor | There is no line cursor, and adding one is a second navigation model. |
| End of the tour | Wrap-up card with the Markdown shown on it | Copy button only; modal preview | One surface. Showing the text makes the copy checkable and works without clipboard access. |
| What is copied | Agreed findings and notes | Also "later" and disagreed findings | The text is for the author. The card still lists the rest for the reviewer. |
| Outcome | Not derived | "Approve" when nothing is agreed | The reviewer's notes carry no severity; a derived verdict would overclaim. |
| Attention format | Optional anchor on the item, schema stays `codestory/2` | `codestory/3`; a separate `checks` list on nodes | Additive: old stories stay valid. |
| Finding lead | Prompt rule | `impact` / `trigger` fields in `codestory-review/2` | A format bump for a sentence order. Revisit if agents ignore the rule. |
| Export | Unchanged, read-only | Include decisions and notes | Sharing reviewer state is a Non-Goal of the base design. |

## Open Questions and Risks

- **One-key agreement can be a rubber stamp.** `A` is as cheap as `R`. The speed bump forces a look, not a thought. "Findings after my read" is the stronger remedy and was not chosen; revisit if agreed findings turn out wrong on the forge.
- **Additions without fill may be missed.** Readers trained on forges look for green. The tint is a theme variable so it can be raised; if a small addition in a block of context is overlooked in use, restrict the faint tint to hunks above a line count.
- **Index pairing mispairs** when a replacement has different numbers of deleted and added lines. The similarity floor hides most wrong pairs. If wrong highlights show up, pair only in hunks with equal counts.
- **Two blocks under one line.** In the demo the attention item and the P1 finding are about line 61. The agents are independent by design, so duplicates will occur. Accepted; attention is drawn first.
- **The overview of a large story is still several pages.** Order guarantees that verdict and findings are on the first.
- **Ten new keys.** Letters now act on the canvas, so every text field must stop them. The `?` popover is the only list of keys in the viewer.
- **The Markdown is for forges that render Markdown.** `path:line` is not a link anywhere. Line comments on the forge stay manual.
- **Decisions do not follow a new head.** `state.json` is per review directory (base design, revision 3). A push to the PR starts a review with no decisions and no notes. Content-hash carry-over would cover them when it is built.
- **Slice size.** Slice 2 is the largest (state, three interactions, a new card). It can ship as decisions plus wrap-up first and notes second if planning shows the need.
