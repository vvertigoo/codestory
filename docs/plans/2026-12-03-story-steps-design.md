# Story steps design

Date: 2026-12-03
Status: accepted 2026-12-03; plan in `2026-12-03-story-steps-plan.md`
Amends: `2026-12-03-codestory-design.md` (revision 3), `2026-12-03-codestory-slice-plan.md` (layout, story format, prompt)

## Problem

On a real story (7 cards, one concern: log-level option, `SafeLogAdapter`, wiring, README) the reviewer understands every card and every arrow, but not the changeset as a whole. Three causes, all visible in the current code:

1. **Position does not encode order.** `layoutConcern` puts a card in the column of its longest-path edge depth. Any card with no edge to an earlier card lands in column 0, wherever it sits in the reading order. In the sample, "FeatureFlagLogLevel enum" and "SafeLogAdapter: level mapping" share column 0 while "LogHandler options" opens column 1. The tour (`ViewData.order`) follows `concerns[].nodes`, so the camera zigzags across columns, and the canvas itself shows no order at all: no numbers, no path. The only trace is `3/8` in the toolbar.
2. **No level between concern and card.** A concern has one `summary`; below it are N cards with equal weight. "Public knob, then the adapter that honours it, then where it is installed, then docs" is the changeset; the format has no place to say it.
3. **Prose is per card.** `why` explains a card in isolation. Nothing says how one card follows from the previous one.

## Constraints

- Unchanged from the base design: no model calls in viewer or CLI, code only from git objects, exactly-once coverage, one surface, no nested scroll, automatic deterministic layout, plain-text prose with backtick spans.
- **"Structure over prose" is amended, not dropped.** Glue text is added at one level only (the step), capped, and must state how the step follows from the previous one. It never restates code and never repeats a card's `why`. Per-card and per-line narration stay out.
- The agent contract stays files plus `validate` exit codes. Glue text is written by the story's agent into `story.json`.

## Non-Goals

- Verifying that the narrative is true or that the step order is the best one.
- Enforcing a narrative direction (callee-first or caller-first). The agent chooses; the prompt gives the rule of thumb.
- Reading old `codestory/1` stories. They are regenerated.
- Changing nodes, hunk addressing, edges, coverage, review state, or the plain-diff and "Not covered" groups.
- Wrapping a long concern into several rows, a minimap, or manual arrangement.

## Approaches considered

| | Approach | Order visible | Whole-changeset level | Cost | Verdict |
|---|---|---|---|---|---|
| A | **Steps**: a concern is an ordered list of steps; a step is a short caption plus 1–3 cards; one step = one column, left to right | Yes, by position | Yes: steps | Schema change, layout function replaced, prompt rewrite | Chosen |
| B | Keep depth layout; add order badges on cards, a drawn path, and a per-node `lead` sentence | Only by reading badges; position still contradicts it | No: still N equal cards | Small | Rejected: fixes none of the three causes at the root |
| C | Linear document: one column, prose paragraphs between code blocks, no 2D graph | Yes | Yes | Viewer rewrite | Rejected: discards the canvas the user judged useful, and is the narrative-first form that failed in the pr-review-canvas sample |

## Chosen Approach

### Format: `codestory/2`

`concerns[].nodes` is replaced by `concerns[].steps`. Nothing else in the story changes.

```json
{ "id": "log-level", "title": "Configurable log level", "summary": "...",
  "steps": [
    { "title": "A new public knob",
      "text": "Callers can now set a minimum level and their own handler. Everything after this exists to honour these two options.",
      "nodes": ["level-enum", "options"] },
    { "title": "The adapter that honours it",
      "text": "The SDK logs through its own interface, so the options need a translator that also must never throw into the host app.",
      "nodes": ["adapter-mapping", "adapter-channel"] },
    { "title": "Installing it",
      "text": "With the adapter in place, the client factory wraps the SDK logger once, and the entry points only forward the options.",
      "nodes": ["get-client", "entry-points"] },
    { "title": "Docs", "text": "README documents the two options.", "nodes": ["readme"] }
  ] }
```

- **Step**: a group of cards read together, with the sentence that connects it to what came before. Array order is reading order; `nodes` order is reading order inside the step. Steps are the only source of order, as `nodes` was.
- Limits (schema, so agents see them): step `title` 60, `text` 280, `nodes` 1 to 3.
- Validator: "every node is in exactly one concern" becomes "in exactly one step" (same code `E_NODE_CONCERN`, new messages). No other rule changes. A `codestory/1` file fails `E_SCHEMA`, so the viewer shows the plain diff with the existing error banner until the story is regenerated.
- `why` stays on nodes with its meaning unchanged: the role of that card. Step `text` is the transition between steps.

### Layout: one step, one column

- Inside a concern, column *i* holds exactly the cards of step *i*, top to bottom in listed order. Columns run left to right in step order. Reading order is therefore left to right, top to bottom, and the tour never moves left inside a concern.
- Each column is headed by the step number, `title`, and `text`, drawn on the canvas at card width. Numbers run 1..N across the whole story in tour order.
- `layoutConcern` and its edge-depth rule are deleted; edges no longer influence position. `packRows` stays: concerns pack into rows by column count, a concern wider than four columns gets its own row.
- Plain-diff and "Not covered" groups keep columns of three with no headers.
- Edges are drawn as today. Since order is now position, a dependency arrow from a later step visibly points back to something already read; an arrow pointing right is a forward reference the caption should have prepared.

### Viewer

- **Far level of detail**: step number and title stay legible when cards collapse to silhouettes (same mechanism as `cfar` / `gfar`). Zoomed out, the canvas reads as a storyboard: numbered captions over card shapes.
- **Overview card**: under each concern, its numbered step titles as an outline; clicking one moves the camera to that step. Step `text` appears only on the canvas.
- **Tour**: stops stay cards. Arriving at the first card of a step frames the step header together with the top of the card. No separate stop for the header.
- Step headers are not review-tracked.

### Prompt

`PROMPT.md` replaces the node-order bullet with a "Steps" section:

- Write the steps first, as the outline you would give a colleague in four or five sentences; then assign cards to them.
- Step 1 is where the change starts for the reader: the new capability or the trigger. Each later step answers the question the previous one raises. Tests follow what they test. Mechanical changes and docs come last.
- `text` connects: what the previous step established, what this step adds. It does not list what the code does and does not repeat a card's `why`.
- Three to seven steps per main concern is typical; a one-card concern is one step.

The example story in the prompt is rewritten to `codestory/2`.

## Acceptance Criteria

1. A story with `steps` validates. A story with `concerns[].nodes` fails with `E_SCHEMA`. A node in two steps, or in none, fails with `E_NODE_CONCERN`. Over-limit `title`, `text`, or a step with 0 or 4 nodes fails with `E_SCHEMA`.
2. For every concern in a rendered story, the DOM columns equal the steps: same count, same cards, same order. `ViewData.order` visits them column by column.
3. Every step column shows its number, title, and text above its first card. At the zoom where code is replaced by silhouettes, number and title are still readable.
4. The overview card lists every step title under its concern; clicking one centres that step.
5. Stepping to the first card of a step shows the step header in the viewport.
6. Plain-diff mode and the "Not covered" group render as before.
7. The demo fixture story and the prompt example are `codestory/2` and pass `validate`; `bun run check` and `bun test` pass.
8. **Go/no-go for this change.** The story for the sample PR in the screenshot is regenerated with the new prompt. Reading only the overview outline and the zoomed-out canvas, the reviewer can retell the change; reading card by card, no step feels out of place. If not, see the first risk.

## Decision Log

| Decision | Chosen | Rejected | Reason |
|---|---|---|---|
| Missing level | Steps between concern and card | Finer concerns; per-node lead text | Concerns mean "separate commit", not "chapter". Per-node text keeps N equal cards. |
| What drives position | Step order | Edge depth (current); edge depth with order as tie-break | The reader's eye follows position. Depth put card 3 beside card 1 in the sample. |
| Step direction | Columns left to right, cards stacked | Rows top to bottom, cards side by side | Cards are fixed width and very uneven in height; a row is as tall as its tallest card. Columns also reuse the existing flex structure. |
| Glue text placement | Caption at the head of the step, on the canvas | Text cards as nodes; side panel; text inside each card | One surface. A text node would need hunks or a new kind and would sit in coverage rules for no reason. |
| Step fields | `title` and `text` | `text` only | A 280-character paragraph is not legible zoomed out; the title is what makes the storyboard and the overview outline. |
| Cards per step | 1 to 3, enforced in schema | Unbounded with automatic column split | A split column breaks "one step, one column". Three matches the current column cap. |
| Header as tour stop | No | Yes | One more key press per step for two lines of text; the header is in frame with the first card anyway. |
| Narrative direction | Agent's choice, guided by the prompt | Validator warning on forward references | Both callee-first and caller-first stories are legitimate; a rule would force one. |
| Compatibility | `codestory/2`, no reader for `/1` | Accept both; derive one step per node from `nodes` | Private tool, stories are regenerated in a minute. A derived story would have empty captions, which is the current problem. |
| Error code | Keep `E_NODE_CONCERN` | New `E_NODE_STEP` | Agents key on message text, which names the fix; the code's meaning (membership) is unchanged. |

## Open Questions and Risks

- **More prose may not help.** The base design capped prose because narrative failed in the pr-review-canvas sample. Here the bet is that one caption per step, tied to position, is different from layered narrative. If criterion 8 fails on captions specifically, drop `text` and keep numbered titles; the layout change stands on its own.
- **Story quality now depends on the outline.** A bad step order is worse than a bad edge set, because position follows it. The premise stays: a frontier model writes it; criterion 8 is the check.
- **Longer arrows.** Edge depth kept related cards adjacent; step order does not. Expect more arrows spanning several columns. Accepted: order outranks arrow length. Revisit only with a screenshot of a real story where arrows become unreadable.
- **Wide concerns.** Seven steps are seven columns in one strip, wider than a viewport at reading zoom. The tour handles it by camera; free panning is horizontal. No wrapping until a real story shows the need.
- **Three-card cap.** A step with four small test cards must be split into two steps or merged into fewer cards. If agents fight this cap in practice, raise it to four.
- **Uneven header heights** push the first cards of neighbouring columns to different y positions. Cosmetic; decide during implementation whether headers in a concern share a height.
