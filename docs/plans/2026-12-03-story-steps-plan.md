# Story steps plan

Date: 2026-12-03

## Goal

A concern is an ordered list of steps (caption plus 1 to 3 cards). One step is one canvas column, left to right, so position is reading order and each step says how it follows from the previous one.

## Source

`docs/plans/2026-12-03-story-steps-design.md` (accepted by the user 2026-12-03).

## Baseline

`bun run check`: clean. `bun test`: 32 pass, 0 fail.

## Ordered Outcomes

1. **Format.** `src/format/story.ts`: schema literal `codestory/2`; `concerns[].nodes` replaced by `concerns[].steps: { title, text, nodes }[]` (min 1); `LIMITS` gains `stepTitle: 60`, `stepText: 280`, `stepNodes: 3`. `story.schema.json` follows, since it is generated from the Zod schema.
2. **Validator.** `src/format/validate.ts`: membership is counted over `steps[].nodes`. Code stays `E_NODE_CONCERN`; pointers become `/concerns/i/steps/j/nodes/k`; messages name steps.
3. **View model.** `src/viewer/types.ts`: `ViewGroup.cols` becomes `{ step?: { n, title, text }; cards: string[] }[]`. `src/viewer/server/view.ts`: one column per step, `n` running 1..N across the story in tour order, `order` built from the steps; plain-diff and "Not covered" columns carry no step. `layoutConcern` and its `MAX_COL` export are deleted from `layout.ts`; `packRows` stays.
4. **Canvas.** `View.tsx`, `App.tsx`, `styles.css`:
   - a step header (number, title, text) above the cards of its column; the step holding the current card is highlighted;
   - far zoom: the header collapses to number and title at a size that follows `--inv`, like `cfar` and `gfar`, without changing layout;
   - overview card: numbered step titles under each concern; a click goes to the step's first card;
   - tour: the camera rectangle of a step's first card starts at the step header, so page 0 of that card shows the caption. No new tour stop.
5. **Prompt.** `src/cli/prompt.md`: a "Steps" section replaces the node-order bullet; prose limits and the example move to `codestory/2`.
6. **Fixture and tests.** `test/fixtures/demo/story.json` rewritten with steps. Tests: `layoutConcern` cases removed; view test asserts columns equal steps and step numbers are consecutive; validator cases for a node in no step, a node in two steps, and schema failures (old `nodes` key, 4 nodes in a step, over-limit title).
7. **Docs.** README intro mentions steps. Design status set to accepted.

## Affected Files

`src/format/story.ts`, `src/format/validate.ts`, `src/viewer/types.ts`, `src/viewer/server/view.ts`, `src/viewer/server/layout.ts`, `src/viewer/client/View.tsx`, `src/viewer/client/App.tsx`, `src/viewer/client/styles.css`, `src/cli/prompt.md`, `test/fixtures/demo/story.json`, `test/viewer.test.ts`, `test/format.test.ts`, `README.md`, `docs/plans/2026-12-03-story-steps-design.md`.

## Constraints

- No reader for `codestory/1`. No shim that derives steps from `nodes`.
- Zoom must not reflow the canvas: the far-zoom step label is an absolutely positioned overlay.
- Nodes, hunk addressing, edges, coverage, review state, plain-diff mode, and the "Not covered" group are unchanged.
- Step headers are not review-tracked and are not tour stops.

## Verification

- `bun run check`, `bun test`.
- Browser: serve the demo fixture, check the canvas at reading zoom and at fit-all zoom, the overview outline, and stepping to the first card of a step.

## Acceptance-Criteria Mapping

| Design criterion | Checked by |
|---|---|
| 1 schema and membership | `format.test.ts` validator cases |
| 2 columns equal steps, order column by column | `viewer.test.ts` story-mode test |
| 3 header above first card, legible far | browser |
| 4 overview outline, click centres step | browser |
| 5 first card of a step shows the header | browser |
| 6 plain diff and "Not covered" unchanged | existing view tests, plus a no-step assertion |
| 7 fixture and prompt example are `codestory/2`, checks pass | `bun run check`, `bun test` (demo story clean) |
| 8 go/no-go on the sample PR | the user, after regenerating that story |
