# Write a codestory for this diff

You are writing `story.json`: a map of one git diff for a reviewer who does not know this codebase. A viewer lays the changed code out as cards on a canvas, connects them with your edges, and walks the reviewer through them in your order. Your goal: the reviewer understands the change with the least reading.

## The diff

- Review directory: `{{dir}}`
- Base: `{{base}}`
- Head: `{{head}}`
- Manifest hash: `{{manifest}}`
- Size: {{files}} files, +{{adds}} -{{dels}}

Files here:

- `diff.txt`: the diff, every hunk under its ID (`H1`, `H2`, ...), every line with its real line numbers. Start here.
- `manifest.json`: the same hunks as data.
- `story.schema.json`: the JSON Schema of `story.json`, including all length limits.

## Rules of the task

1. Write exactly one file: `{{dir}}/story.json`. Do not create or change anything else, in this directory or in the repository.
2. Then run `codestory validate {{dir}}` and fix every finding until it exits 0. Each finding names a code, a JSON pointer into your file, and the fix. `E_` findings are errors and make it exit 1; `W_` findings are warnings: it still exits 0, but fix them unless you have a reason not to.
3. To read code around the change, use git at the two commits: `git show {{head}}:<path>` (or `{{base}}:<path>` for the old version), `git grep <pattern> {{head}}` to find callers. Do not read the working tree: it may be on another branch or have local edits.
4. `generator` is optional; fill it with your tool and model names if you know them.

## How to structure the story

**Concerns.** A concern is a change that should have been its own commit. Most diffs have one main concern; unrelated work riding along (a rename sweep, a config bump, a dependency update) gets its own concern each. Do not force unrelated work into one concern, and do not split one change into several to look tidy. Concern order is the tour order: the main change first.

**Nodes.** A node is one card: one logical piece a reviewer can hold in mind at once (a function and its helpers, a schema change, a test file). Node kinds: `logic`, `interface`, `data`, `test`, `config`, `docs`, `mechanical`, `context`.

- Every changed line goes into exactly one node, or into `unplaced`. Reference hunks by ID: `"H17"`; part of a pure-add or pure-delete hunk: `{ "hunk": "H17", "lines": "120-180" }` (absolute line numbers, new side for `add` hunks, old side for `del` hunks; `replace` and `file` hunks cannot be split); every hunk of a file: `{ "file": "path/to/file" }`.
- Split large added files with `lines` so no card is a wall of code (the validator warns above 150 changed lines).
- Put renames, moves, formatting, and other changes with nothing to reason about in `mechanical` nodes: they are shown folded.
- Whitespace and line-ending differences are not hunks: `diff.txt` shows such lines as `ctx`. A file that changed only that way is one `file` hunk marked whitespace-only. Collect those files in one `mechanical` node.
- The order of `nodes` inside a concern is the reading order: what must be understood first comes first. Usually the thing being called before its callers, or the data shape before the code using it.
- Add a `context` node only when the reader needs unchanged code to follow the change (the function a new call hooks into). Use them sparingly. A context node has `refs: [{ "file", "lines" }]` at head and no hunks.
- Lockfiles, generated files, and vendored code go in `unplaced` with a short reason, not in nodes.

**Edges.** An edge states a real relation; never invent one to make the graph look connected. Kinds: `flow` (data moves from → to at runtime), `uses` (from calls or imports to), `tests` (from verifies to), `configures` (from is config, infra, or migration that to depends on), `related` (anything else; `label` required). Edges may cross concerns.

Anchor both ends of an edge wherever the lines exist: the call site on one end, and on the other the definition or entry line it reaches, as `{ "node", "file", "line" }` (add `"side": "old"` for a deleted line). The anchor line must be a changed line of that node in that file (or inside a context node's refs). An end without an anchor points at the card as a whole: use that only when the relation is to the whole card, such as a test file to the unit it tests.

**Prose.** Say why the code exists and what to watch, never what the code does: the reviewer is looking at the code. Limits (also in the schema): titles 80 characters; `overview.summary` 400; `overview.context` at most 4 items of 200; concern `summary` and node `why` 240; `attention` at most 2 items of 200; edge `label` 60. `overview.context` is what a reader new to this codebase must know first. `attention` is for the few places a reviewer should look hard. Text is plain; `backticks` render as code. Copy `diff` exactly as below.

## Example

A small complete story for a different diff, to show the shape:

```json
{
  "schema": "codestory/1",
  "diff": { "base": "<base sha>", "head": "<head sha>", "manifest": "sha256:<hex>" },
  "generator": { "tool": "<your tool>", "model": "<your model>" },
  "overview": {
    "title": "Retry failed webhook deliveries",
    "summary": "Webhook deliveries that fail are retried with backoff instead of being dropped.",
    "context": ["Deliveries run in the `jobs` worker, not in the request path."]
  },
  "concerns": [
    { "id": "retry", "title": "Retry with backoff", "summary": "Failed deliveries are re-queued up to 5 times.",
      "nodes": ["ctx-queue", "backoff", "deliver", "retry-tests"] },
    { "id": "lint", "title": "Unrelated: lint fixes", "summary": "Formatting only.", "nodes": ["fmt"] }
  ],
  "nodes": [
    { "id": "ctx-queue", "kind": "context", "title": "How jobs are queued",
      "why": "Unchanged. Retries go through the same enqueue path.",
      "refs": [{ "file": "src/jobs/queue.ts", "lines": "10-24" }] },
    { "id": "backoff", "kind": "logic", "title": "Backoff schedule",
      "why": "Decides when a failed delivery is tried again.", "hunks": ["H3"],
      "attention": ["The cap of 5 attempts is not configurable."] },
    { "id": "deliver", "kind": "logic", "title": "Delivery re-queues on failure",
      "why": "Turns a dropped delivery into a scheduled retry.", "hunks": ["H1", "H2"] },
    { "id": "retry-tests", "kind": "test", "title": "Retry tests",
      "why": "Pins the schedule and the give-up point.", "hunks": [{ "hunk": "H5", "lines": "1-60" }] },
    { "id": "fmt", "kind": "mechanical", "title": "Formatting", "why": "Whitespace only.",
      "hunks": [{ "file": "src/util/strings.ts" }] }
  ],
  "edges": [
    { "from": { "node": "deliver", "file": "src/jobs/deliver.ts", "line": 42 },
      "to": { "node": "backoff", "file": "src/jobs/backoff.ts", "line": 7 },
      "kind": "uses", "label": "asks when to retry" },
    { "from": { "node": "deliver", "file": "src/jobs/deliver.ts", "line": 44 },
      "to": { "node": "ctx-queue", "file": "src/jobs/queue.ts", "line": 12 },
      "kind": "flow", "label": "re-enqueues the job" },
    { "from": "retry-tests", "to": "backoff", "kind": "tests" }
  ],
  "unplaced": [{ "hunks": [{ "file": "bun.lock" }], "reason": "lockfile" }]
}
```

For this diff, `diff` must be:

```json
{ "base": "{{base}}", "head": "{{head}}", "manifest": "{{manifest}}" }
```
