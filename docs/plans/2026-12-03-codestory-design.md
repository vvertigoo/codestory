# codestory design

Date: 2026-12-03
Status: design accepted (revision 2), not planned

## Problem

Reviewers receive large, often agent-written PRs for projects they do not actively develop. A PR page shows the change as a flat, path-ordered list of files. That ordering hides how the pieces relate, mixes unrelated work, and gives no reading order. Reading 1k lines this way costs more than the review is worth.

codestory presents one diff as a single surface where the code and its diagram are the same thing: the changed code sits on a canvas as cards, the cards are connected by data flow, test, and config relations, the whole is split into independent concerns, and a guided reading order walks through it with review progress.

The tool has two separable deliverables:

1. A **story format** and CLI tooling that any coding agent can use to describe a diff.
2. A **viewer** that renders a story over the real git diff. It contains no model calls.

## Constraints

- Viewer and CLI never call a model, never launch an agent, never touch the network. The server binds to `127.0.0.1` only.
- Agent-agnostic: the whole contract with an agent is files on disk plus CLI exit codes. No skill format, plugin, or MCP server specific to one agent.
- Git-host-agnostic: input is a local clone and two refs. Nothing knows about GitHub, GitLab, or PR numbers.
- The story is produced by the reviewer's own agent, locally, after the fact. PR authors are not expected to cooperate.
- Code shown always comes from git objects at the pinned SHAs. Never from the story file, never from the working tree.
- Every changed line in the diff is visible in the viewer whether or not the story mentions it.
- **One surface.** Code is read on the canvas itself. No side panel, no separate reader, no separate overview screen.
- **Structure over prose.** Comprehension must come from the map: the split into concerns, node boundaries, order, and edges. Prose is limited to what the code cannot say and is capped hard. Basis: the user's hands-on reading of the pr-review-canvas sample, where layered prose plus excerpts did not improve comprehension of even a small PR.
- Story prose is untrusted input (it is derived from third-party PR content). Markdown renders with raw HTML disabled and no remote resource loading.
- Stack: Bun, TypeScript, React. Private repository, `"private": true`, no registry publishing.

## Non-Goals

- Generating stories, bundling prompts for a specific agent, or AI chat.
- Posting comments, approvals, or any write to a forge. Fetching PR refs is the user's job (`git fetch`).
- Finding bugs. The story explains and orients; it is not a findings report.
- Verifying that edges are true. Edges are authored by an agent and trusted as such.
- Working with weak models. The design assumes a frontier-class model (Opus 5.5 or similar) writes the story.
- Diffs too large for an agent to read in one pass (order of 10k changed lines).
- Manual arrangement of the canvas. Layout is automatic and deterministic.
- Sharing stories between people, hosted mode, multi-user state.
- Editor integration, moved-code detection, semantic or AST diffing.
- Reviewer comments or notes inside the viewer (see Open Questions).

## Chosen Approach

### Pipeline

```mermaid
flowchart LR
  A[codestory prepare base head] --> B[manifest.json + diff.txt + PROMPT.md + story.schema.json]
  B --> C[any agent writes story.json]
  C --> D[codestory validate]
  D -- errors --> C
  D -- ok --> E[codestory open]
  E --> F[viewer: git objects + story + review state]
```

Three commands, all local:

- `prepare <baseRef> <headRef>` resolves `base = merge-base(baseRef, headRef)` and `head`, computes the manifest, and writes a review directory under `.codestory/` containing `manifest.json`, `diff.txt`, `PROMPT.md`, and `story.schema.json`. It prints the directory path. `.codestory/` is added to `.git/info/exclude`, so nothing changes in the reviewed project's tracked files.
- `validate <reviewDir>` checks `story.json` against schema and manifest. Exit 0 or a list of errors, each with a stable code and a JSON pointer; `--json` for machine output. This is the loop an agent runs until green.
- `open [<reviewDir>]` serves the viewer.

The user's instruction to any agent is one sentence: run `prepare`, follow `PROMPT.md` in the printed directory, run `validate` until it passes.

### Manifest and hunk addressing

The agent never quotes code and never invents locations. `prepare` issues IDs; the story references them.

- The diff is computed with pinned flags (`-U0 -M --no-ext-diff --no-textconv --diff-algorithm=histogram --ignore-all-space`) so the same two SHAs always yield the same manifest. With zero context, a **hunk** is one contiguous block of changed lines: the atomic unit. Lines that differ only in whitespace or line endings are in no hunk; the manifest records their count per file.
- Hunks get sequential IDs (`H1`..`Hn`) in manifest order. `diff.txt` is the agent-readable rendering: each hunk under its ID, each line prefixed with its real line number, with surrounding context shown but marked as context.
- Binary files, mode-only changes, pure renames, and generated files (path patterns plus `linguist-generated` in `.gitattributes`) collapse to one file-level hunk each, flagged in the manifest.
- A hunk reference is `"H17"`, or `{ "hunk": "H17", "lines": "120-180" }` to take part of a hunk, or `{ "file": "path" }` for every hunk in a file.
- Splitting by `lines` is allowed only on pure-addition hunks (new-side line numbers) and pure-deletion hunks (old-side). Replacement hunks are atomic. A new 400-line file is one hunk and is divisible; a rewritten block is not.
- The story records `base`, `head`, and the manifest hash. A mismatch is a validation error and a blocking banner in the viewer.

### Story format

One JSON file. The JSON Schema is the specification; types and schema are generated from a single definition. Semantic rules live in the validator.

```json
{
  "schema": "codestory/1",
  "diff": { "base": "<sha>", "head": "<sha>", "manifest": "sha256:<hex>" },
  "generator": { "tool": "cursor", "model": "..." },
  "overview": {
    "title": "Rate-limit login attempts",
    "summary": "Two or three sentences: what changed and why.",
    "context": "What a reader new to this codebase must know first."
  },
  "concerns": [
    { "id": "rate-limit", "title": "Login rate limiting", "summary": "...",
      "nodes": ["ctx-session", "limiter", "login-handler", "limiter-tests", "redis-config"] },
    { "id": "logger-rename", "title": "Unrelated: logger rename", "summary": "...",
      "nodes": ["rename"] }
  ],
  "nodes": [
    { "id": "limiter", "kind": "logic", "title": "Sliding-window limiter",
      "why": "One or two sentences: the role this code plays.",
      "hunks": ["H4", { "hunk": "H5", "lines": "1-88" }],
      "attention": ["Window boundary is inclusive; check the edge at line 61."] },
    { "id": "ctx-session", "kind": "context", "title": "Where sessions are created",
      "why": "Unchanged code the limiter hooks into.",
      "refs": [{ "file": "src/auth/session.ts", "lines": "30-58" }] }
  ],
  "edges": [
    { "from": { "node": "login-handler", "file": "src/auth/login.ts", "line": 42 },
      "to": "limiter", "kind": "uses", "label": "checks before password compare" },
    { "from": "limiter-tests", "to": "limiter", "kind": "tests" },
    { "from": "redis-config", "to": "limiter", "kind": "configures" }
  ],
  "unplaced": [{ "hunks": [{ "file": "bun.lock" }], "reason": "lockfile" }]
}
```

- **Concern**: one independently reviewable change, what should have been its own commit. Array order is tour order. `nodes` is both membership and reading order, so there is one source of truth for the path.
- **Node**: one card on the canvas. `kind` is a closed set: `logic`, `interface`, `data`, `test`, `config`, `docs`, `mechanical`, `context`. `mechanical` nodes start folded. `context` nodes point at unchanged code at `head` via `refs`, carry no hunks, and are not review-tracked.
- **Edge**: closed `kind` set with fixed direction semantics. `flow`: data moves from → to at runtime. `uses`: from calls or imports to. `tests`: from verifies to. `configures`: from is config, infra, or migration that to depends on. `related`: catch-all, `label` required. Edges may cross concerns; a cross-concern edge is itself a signal that the split is not clean.
- **Edge endpoint**: a node ID, or `{ node, file, line }` to anchor the edge at a specific line the node displays (`"side": "old"` for deleted lines). Anchors are optional; they are what makes the diagram and the code one thing, so `PROMPT.md` asks for them wherever a relation has a concrete call site.
- **No coordinates.** Layout is the viewer's job.
- Prose caps enforced by the validator: `why` and concern `summary` are a sentence or two, `attention` items one sentence each. Exact limits set during planning.

### Validation rules

Schema conformance, plus:

- Every hunk reference resolves in the manifest; `lines` ranges are inside their hunk, legal for the hunk type, and non-overlapping.
- Coverage: every changed line is in exactly one node or in `unplaced`. Not zero, not two.
- Every node is in exactly one concern. Every edge endpoint exists. IDs are unique.
- Edge line anchors fall inside a hunk or ref of the named node.
- `context` refs resolve to existing lines at `head`.
- `diff.base`, `diff.head`, `diff.manifest` match the review directory.
- Warning, not error: a node above a changed-line threshold that contains a splittable hunk. Oversized cards are the main threat to reading flow.

The validator is strict so agents converge. The viewer is lenient and loud: anything the story fails to cover is rendered in a synthetic **Unaccounted** concern, one card per file. With no story at all, the viewer still works as a plain diff reader.

### Viewer

Bun HTTP server plus a React SPA. The server exposes the story, the manifest, diff content with context read through `git show <sha>:<path>`, and review state. The UI is one canvas.

**What is on the canvas**

- An **overview card** at the start: title, summary, context, concern list with size and progress, Unaccounted warning if any. It is the first stop of the tour.
- Each **concern** is a frame with a header: title, summary, progress.
- Each **node** is a card holding its code: header (title, kind, +/- counts, reviewed state), `why`, attention points, then the node's diffs inline, grouped by file, syntax highlighted, with context expandable in place. `context` cards show unchanged code in a muted style.
- **Edges** run between cards, styled by kind, labelled. An anchored endpoint attaches at that line's gutter; an unanchored one at the card border.

**Rules that keep it in flow**

- No nested scrolling. A card is always full height and never scrolls internally; long lines wrap; cards have one fixed width. Pan and zoom are the only navigation.
- Guided movement is camera movement. One key advances: down the current card if it is taller than the viewport, then along the reading order to the next stop, at a zoom where code is readable. Previous reverses. Mark-reviewed marks the card and advances. Edges to and from the current card are emphasized, so the next hop is visible before it happens.
- Reviewed cards dim. `mechanical` cards are folded to their header until opened. Individual hunks can be marked as well as whole cards.
- Level of detail. Below the zoom where code is legible, a card renders as its header plus a change-density silhouette; off-screen cards are not rendered. Zoomed out, the canvas is the diagram; zoomed in, it is the code.

**Layout**

Automatic and deterministic: a layered graph layout inside each concern driven by edges, reading order as tie-break, concerns placed in tour order. Card sizes depend on their code, so cards are measured before layout. Expanding context or unfolding a card reflows its concern. No manual positioning, so there is no layout state to persist or reconcile.

Library candidates, to confirm during planning: `@xyflow/react` for the canvas, `elkjs` for layout, Shiki for highlighting.

### Review state

Marks are stored per hunk, keyed by a content hash of path, changed lines, and three lines of surrounding context. A node is reviewed when all its hunks are. State is one file under `.codestory/`, shared across all reviews in the clone.

Consequences: regenerating the story with a different grouping keeps progress; when the PR gets new commits, only hunks whose content changed need another look.

### Code layout

One private Bun package, three directories with a one-way dependency: `format` (schema, types, manifest, validator; imports nothing from the others), `cli`, `viewer`. The format module must be usable without the viewer.

## Acceptance Criteria

1. `prepare` works in any git repository with two refs and no network, and produces byte-identical output when rerun on the same SHAs.
2. An agent given only the printed directory path and `PROMPT.md` can produce a story that `validate` accepts. Checked with at least two different agents (Claude Code and Cursor).
3. `validate` rejects, each with a distinct error code: unknown hunk ID, hunk placed twice, hunk not placed, overlapping or illegal `lines` range, edge to a missing node, edge anchor outside its node, node in two concerns or none, stale `base`/`head`/`manifest`.
4. `open` shows the canvas centred on the overview card. Advancing walks concerns in order and nodes in listed order, entirely by camera movement. The whole review can be completed without any panel, modal, or second view.
5. Every card shows its full diff inline. No card has an internal scrollbar. Expanding context reflows without overlapping other cards.
6. An edge with a line anchor visibly attaches at that line. Zoomed out, concerns, cards, and edge kinds are distinguishable without legible code.
7. A story with one hunk deliberately removed still shows that hunk, under Unaccounted. Total changed lines shown in the viewer equals `git diff --numstat -w` for the two SHAs.
8. Code shown is identical with a dirty working tree and with an unrelated branch checked out.
9. Review marks survive a server restart, survive story regeneration for the same SHAs, and survive a new `head` for every hunk whose content did not change.
10. A diff containing two unrelated changes renders as two concerns with separate progress.
11. Story prose containing `<script>` or a remote image renders inert. Neither CLI nor viewer opens an outbound connection.
12. A diff of 1,500 changed lines across 40 cards pans and zooms without visible lag with all code on the canvas.
13. **Go/no-go.** On three real PRs of 500+ changed lines from projects the reviewer does not develop, with stories written by a frontier model, the reviewer comprehends the change faster than on the forge's diff view. If not, the idea is not viable and work stops.

## Decision Log

| Decision | Chosen | Rejected | Reason |
|---|---|---|---|
| Direction | Build new | Adopt or fork pr-review-canvas, pr-lens, plannotator guide | None put the diff itself on a graph. User read the pr-review-canvas sample hands-on: it added nothing to comprehension. pr-lens and plannotator assessed from docs only. |
| Form factor | Local CLI + browser UI over the clone | Static drag-and-drop app, VS Code extension, forge browser extension | Diff comes from git, so the story cannot misquote code. No dependency on an editor or a forge's DOM. |
| Producer | Reviewer's agent, locally | Author-attached, either side | Reviewer cannot rely on authors of external PRs. Removes transport, sharing, and trust-in-author questions from v1. |
| Forge | No integration | Read-only via `gh`/`glab`, read + write | User requirement: host-agnostic. Two refs are sufficient input. |
| Code placement | Inline in canvas cards | Compact cards plus a reader panel (revision 1) | User requirement: a panel breaks flow; the canvas is code and diagram as one. |
| Overview | First card on the canvas | Separate landing screen (revision 1) | Follows from one surface. |
| Edge attachment | Optional line anchors on endpoints | Node-to-node only (revision 1) | With code on the canvas, an edge that lands on the call site is the diagram reading as code. |
| Scrolling | Full-height cards, no internal scroll, fixed width, wrapped lines | Scrollable cards | Nested scroll regions fight canvas panning and hide code. |
| Canvas arrangement | Automatic only | Draggable cards with persisted positions (revision 1) | Card sizes change on expand; reflow and manual positions conflict. One less state to reconcile. |
| Code addressing | CLI-issued hunk IDs from a pinned manifest | Agent-written path + line ranges; patch embedded in the story | IDs are copied, not counted; validation is exact. Embedding makes the file the source of truth for code. |
| Atomic unit | Zero-context hunk, splittable only when pure add or pure delete | Default 3-line-context hunks; arbitrary line splits; tree-sitter symbol units | Finer atoms let the agent group freely. Restricted splits stay unambiguous. No per-language parser. Unsplittable rewrites accepted by user. |
| Coverage | Exactly once, strict in validator, Unaccounted fallback in viewer | Primary/secondary placements; file-level coverage | A reviewer must be able to trust that nothing is hidden. Relations between nodes are edges, not duplicate placements. |
| Structure | Concerns → nodes → typed edges, ordered | Flat graph; linear chapters only | Concerns answer the "should have been four commits" problem. Order gives the guided path. Edges give the 2D map. |
| Prose | Hard caps, structure carries meaning | Rich per-layer narrative | Narrative-first presentation is what failed in the pr-review-canvas sample. |
| Model dependence | Assume a frontier model; no compensating machinery | Heuristics to repair weak stories or verify edges | User premise: if a frontier model cannot produce a good story and true edges, the idea is not viable. Tested by acceptance criterion 13. |
| Layout source | Automatic in viewer | Coordinates in the story | Agents are poor at layout, and coordinates would couple the format to one renderer. |
| Review state | Per hunk, content-hashed, repo-wide | Per node, per story | Progress survives regrouping and PR updates. |
| File format | JSON + JSON Schema | YAML, Markdown with front matter | Every agent emits JSON reliably; schema doubles as the spec. Prose is capped, so escaping cost is small. |
| Whitespace | Ignored in the diff, counted per file, marked per line | Shown as changes; a viewer or CLI toggle | On a real PR, re-indentation and line-ending churn was about a third of the diff and buried the code changes. A toggle would make the manifest depend on an option. |
| Distribution | Private Bun package | npm publish | User requirement for now. |

## Open Questions and Risks

- **Viability is unproven until criterion 13 runs.** It needs only `prepare`, `validate`, a first `PROMPT.md`, and a bare canvas with inline code. Everything else (level of detail, review-state carry-over, polish) is wasted if it fails, so it should be reached as early as possible.
- **Rendering cost of code on the canvas.** Thousands of highlighted lines as DOM inside a zoomable surface is the main technical risk. Level of detail and off-screen culling are the planned answer; criterion 12 is the check. If DOM cannot hold, the fallback is rendering card bodies to a bitmap below a zoom threshold, not a panel.
- **Layout with tall, uneven cards.** Layered layouts assume roughly similar node sizes. A 300-line card next to a 10-line card may produce long edges and wasted space. Layout direction and spacing need tuning on real stories.
- **Tall cards and reading flow.** An unsplittable 200-line rewrite is one long card. The single advance key pages down it, but edges leaving its middle are off-screen while reading. Accepted for now.
- **Content-hash collisions in review state.** An identical change in identical nearby context elsewhere in the same file would inherit a mark. Considered rare; path and context are in the hash.
- **Reviewer notes.** With no forge integration, findings must be retyped on the forge. A note attached to a line on the canvas with a copyable `file:line` is the likely first addition. Deferred until the core loop is used.
- **Teammates reviewing the same PR.** The story file is portable (pinned to SHAs and manifest hash) and can be passed by hand, but nothing supports it.

## Revisions

**Revision 2 (2026-12-03), from user review of revision 1:**

- Reader panel removed; code is inline on the canvas. Viewer section rewritten; one-surface constraint, no-nested-scroll rule, level of detail, and camera-based guidance added.
- Overview moved from a landing screen to the first canvas card.
- Edge endpoints gained optional line anchors.
- Manual card positioning dropped in favour of deterministic reflow.
- Story quality and edge truth reclassified from risks to an accepted premise (frontier model), with an explicit go/no-go criterion.
- "Structure over prose" added as a constraint, based on the user's reading of the pr-review-canvas sample.
- Unsplittable replacement hunks: accepted by user, kept as designed.
- Very large diffs: moved to Non-Goals.

**Revision 3 (2026-12-03), from the Claude Design prototype and slice planning:**

The user judged the prototype's presentation useful. The following supersede the text above; details are in `2026-12-03-codestory-slice-plan.md`.

- Canvas: the prototype's hand-rolled CSS-transform canvas, not `@xyflow/react`.
- Layout: flex columns from a small pure function oriented by reading order, not `elkjs`. No pre-measurement; the browser reflows.
- Highlighting: Shiki, run in the server.
- Prose: plain text with backtick code spans, not Markdown.
- `overview.context` is a list of up to four short strings.
- Prose limits and the oversized-node threshold are set (see the plan).
- Review state in the go/no-go slice is per review directory and keyed by placement; content-hash carry-over to a new head stays as designed but is built after go/no-go.
- Additional file flags: `large` (over 2,000 changed lines) and `submodule` collapse to a file-level hunk like binary and generated files.
- Viewer leniency is defined: only uncovered lines are tolerated in a rendered story; any other validation error falls back to plain diff mode with a banner.
