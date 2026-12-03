# codestory go/no-go slice: implementation plan

Date: 2026-12-03
Status: plan, not executed

## Goal

The smallest working codestory that lets the reviewer run the go/no-go test (design criterion 13): take a real PR of 500+ changed lines in a local clone, have any agent write a story for it, and review it on the canvas the Claude Design prototype demonstrated.

Done means: `codestory prepare`, `codestory validate`, and `codestory open` work end to end in an arbitrary git repository, and the viewer renders real diffs with the prototype's presentation and behaviour.

## Source

- Design: `docs/plans/2026-12-03-codestory-design.md` (revision 3). Where this plan and the design differ, this plan wins; differences are listed under Design amendments.
- Prototype: `codestory.zip` in the repo root (untracked). Relevant members: `codestory/src/App.jsx` (camera, measuring, arrows, review state), `codestory/src/View.jsx` (markup), `codestory/src/styles.css`, `codestory/src/data.json` (sample content and the data shape the client consumes), `codestory/README.md`.
- User verdict on the prototype: presentation is useful and should be kept. One bug reported so far: an arrow end with no line anchor lands on an arbitrary code line and reads as pointing at it (the `login.ts:44` call arrow lands beside `rate-limiter.ts:50` instead of `check()` at line 37).
- Agents available for this work: Claude only. Real-PR testing is done by the user by hand, outside this plan.

## Baseline

- Repository: no commits, no code. Only `docs/plans/` and `codestory.zip`. Nothing to run.
- Tooling present: Bun 1.4.2, git 2.50.1, Node 24.18.
- Checked on this machine, in a throwaway directory:
  - `Bun.serve({ hostname: "127.0.0.1", routes: { "/": importedIndexHtml, "/api/x": handler } })` bundles a TypeScript entry referenced from the HTML and serves it. No Vite needed.
  - `git --attr-source=<head> diff --raw -z -M --no-abbrev` and the `-U0` patch produce the same number of entries in the same order (one `diff --git` section per raw entry, including binary, mode-only, and pure-rename entries).
  - With `diff.noprefix=true` and `diff.algorithm=myers` in repo config, the explicit flags below still produce `a/` `b/` prefixes and histogram hunks.
  - `--attr-source=<head>` makes `linguist-generated` resolve from the head commit while the working tree is checked out at base.
- Not checked: Shiki and Zod APIs (not installed yet). The executor confirms them from installed type declarations before use.

## Design amendments

Decisions this plan fixes. All are recorded in the design as revision 3.

| Topic | Decision | Reason |
|---|---|---|
| Canvas | Port the prototype's hand-rolled canvas: one CSS-transformed world element, camera written straight to the DOM, geometry read back with `offsetLeft/offsetTop`. No `@xyflow/react`. | It is the thing the user evaluated and liked. It already keeps panning free of React renders. |
| Layout | Flex columns computed by a small pure function. No `elkjs`, no absolute positioning, no pre-measurement. | Matches the prototype's DOM. Reflow on expand or unfold is the browser's job, so cards cannot overlap. |
| Line alignment | The prototype's `align` shift (lining up one anchored line with another) is dropped. | Hand-tuned per sample; no general rule yet. |
| Highlighting | Shiki, run in the server over whole blobs; the client receives tokens. | Real PRs are in arbitrary languages; the prototype's tokenizer knows TypeScript and YAML only. Whole-blob tokenizing keeps multi-line constructs correct. |
| Bundler | Bun's HTML routes. No Vite, no npm. | User's stack choice; verified in Baseline. |
| Fonts | Inter and JetBrains Mono bundled from `@fontsource/*`. | The prototype loads Google Fonts, which breaks the no-network constraint. |
| Prose | Plain text. Backtick spans render as inline code. No Markdown library. | Prose is capped at a sentence or two. Plain text is inert by construction. |
| `overview.context` | `string[]`, at most 4 items. | The prototype's "Know this first" bullet list reads better than a paragraph. |
| Review state | One `state.json` per review directory, keyed by placement (`H12` or `H12:120-180`). | Survives reload, restart, and story regeneration for the same SHAs. Content-hash carry-over to a new head is deferred until after go/no-go. |
| Schema source | Zod 4 schema; `story.schema.json` emitted from it. | One definition for types, runtime parsing, and the agent-facing schema. |

## Constraints

Carried from the design, binding on every outcome:

- No model calls, no agent launching, no outbound network from CLI, server, or page. Server binds `127.0.0.1` only and rejects requests whose `Host` is not `127.0.0.1:<port>` or `localhost:<port>`.
- Code shown comes only from git objects at the pinned SHAs. Never the working tree, never the story.
- Every changed line is reachable in the viewer whether or not the story mentions it.
- One surface: no side panel, drawer, modal, or second view. Cards never scroll internally, share one width, and wrap long lines.
- `src/format` imports nothing from `src/cli` or `src/viewer`.
- Port the prototype's look and behaviour; do not redesign it. Change only what real data forces (listed in outcome 7).
- Private package. Nothing is published.

Deferred, not in this slice: content-hash review state across heads, off-screen culling or bitmap fallback (only if outcome 8's measurement fails), manual layout, reviewer notes, Markdown, moved-code detection.

## Load-bearing contracts

### Git invocation

Every git call sets `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1` and passes `--attr-source=<head>`.

```
base = git merge-base <baseRef> <headRef>      head = git rev-parse --verify <headRef>^{commit}

git diff --raw -z -M50% --no-abbrev --no-ext-diff --no-textconv <base> <head>
git diff --numstat -z -M50% --no-ext-diff --no-textconv <base> <head>
git diff -U0 -M50% --no-ext-diff --no-textconv --no-color --diff-algorithm=histogram \
         --indent-heuristic --inter-hunk-context=0 --src-prefix=a/ --dst-prefix=b/ <base> <head>
git check-attr -z --stdin linguist-generated          (paths on stdin, NUL-separated)
git cat-file --batch                                  (blob SHAs from --raw)
```

Paths, statuses, modes, and blob SHAs come from `--raw -z`. Binary detection comes from `--numstat` (`-\t-`). From the patch, read only lines starting with `diff --git ` (section boundary) and `@@ -` (hunk header, plus its trailing function-context text). Pair patch sections with raw entries by position and fail if the counts differ. Never parse a path out of a patch header. Line text comes from blobs.

### Manifest

```ts
type Manifest = { schema: "codestory-manifest/1"; base: string; head: string; files: ManifestFile[]; hash: string };
type ManifestFile = {
  path: string;                 // new path; old path for deletions
  oldPath?: string;             // renames only
  status: "added" | "deleted" | "modified" | "renamed";
  oldBlob?: string; newBlob?: string;
  flags: ("binary" | "generated" | "large" | "mode" | "submodule")[];
  hunks: Hunk[];
};
type Hunk = {
  id: string;                               // "H1".."Hn", manifest order
  kind: "add" | "del" | "replace" | "file"; // "file" = whole-file unit, not line-addressable
  old: { start: number; count: number };
  new: { start: number; count: number };
  adds: number; dels: number;               // sums equal --numstat
  label?: string;                           // function-context text from the @@ line
};
```

- A file gets exactly one `file` hunk when it is binary, a submodule, mode-only, a pure rename, `generated` (`linguist-generated` set, or a built-in list: lockfiles, `*.min.js`, `*.min.css`, `*.map`, `*.snap`), or `large` (more than 2,000 changed lines). Otherwise one hunk per `@@`.
- `hash` is `sha256:` over the canonical JSON of the manifest without `hash`.
- Review directory: `<toplevel>/.codestory/<base[0:10]>-<head[0:10]>/`.

### Story

As in the design's example, with the amendments above and these limits, all expressed in the schema so agents see them in `story.schema.json`:

| Field | Limit |
|---|---|
| any `title` | 80 chars |
| `overview.summary` | 400 chars |
| `overview.context` | 4 items, 200 chars each |
| concern `summary`, node `why` | 240 chars |
| node `attention` | 2 items, 200 chars each |
| edge `label` | 60 chars; required for `related` |

Hunk reference forms: `"H17"`, `{ "hunk": "H17", "lines": "120-180" }` (absolute file line numbers; new side on `add` hunks, old side on `del` hunks; illegal on `replace` and `file`), `{ "file": "path" }`. A normalized placement key is `H17` or `H17:120-180`.

### Validator codes

| Code | Meaning |
|---|---|
| `E_SCHEMA` | Schema violation, including length limits |
| `E_STALE_DIFF` | `diff.base`, `diff.head`, or `diff.manifest` does not match the review directory |
| `E_DUP_ID` | Duplicate concern or node ID |
| `E_HUNK_UNKNOWN` | Hunk ID or file path not in the manifest |
| `E_LINES_ILLEGAL` | `lines` on a `replace` or `file` hunk, or outside the hunk |
| `E_PLACED_TWICE` | A changed line is covered by more than one reference |
| `E_NOT_PLACED` | Changed lines in no node and not in `unplaced`; lists hunk IDs and ranges |
| `E_NODE_CONCERN` | Node in no concern or in more than one; concern lists an unknown node |
| `E_NODE_SHAPE` | `context` node with hunks, or other node with `refs` or without hunks |
| `E_REF_RANGE` | Context ref does not resolve to lines at `head` |
| `E_EDGE_NODE` | Edge endpoint names a missing node |
| `E_EDGE_ANCHOR` | Anchor line is not a changed line of the node's hunks in that file, nor inside its refs |
| `W_NODE_LARGE` | Warning: node over 150 changed lines containing a splittable hunk |
| `W_EDGE_UNANCHORED` | Warning: a `uses` or `flow` edge has a line anchor on one end only. Message asks for the definition or entry line on the other end if the node shows it |

Each finding carries `code`, a JSON pointer into `story.json`, and a one-line message that names the fix. Exit status 0 when there are no `E_` findings.

### View data (server to client)

The client consumes the prototype's `data.json` shape, adjusted for real data:

```ts
type Tok = [color: number, text: string];                 // color indexes ViewData.palette; -1 = whitespace
type Row = [sign: " " | "+" | "-", oldNo: number | null, newNo: number | null, toks: Tok[], key?: string];
                                                           // key = placement key that owns a changed row
type Block = { s: number; e: number; adds: number; dels: number; label: string; keys: string[] };
type ViewFile = { path: string; oldPath?: string; total: number; adds: number; dels: number;
                  note?: "binary" | "generated" | "large" | "mode" | "renamed" | "submodule";
                  blocks: Block[]; segments: { s: number; rows: Row[] }[] };
type ViewCard = { id: string; group: string; kind: string; title: string; why: string; attention: string[];
                  folded: boolean; markKeys: string[]; files: ViewFile[] };
type ViewGroup = { id: string; n: number; warn: boolean; title: string; summary: string; cols: string[][] };
type ViewArrow = { id: string; kind: "flow" | "uses" | "tests" | "configures" | "related"; label?: string;
                   from: End; to: End };
type End = { card: string; path?: string; line?: number; side?: "old" | "new" };
type ViewData = { pr: { title: string; summary: string; context: string[]; base: string; head: string;
                        files: number; adds: number; dels: number };
                  banner?: { level: "warn" | "error"; text: string; findings: string[] };
                  palette: string[]; groups: ViewGroup[]; groupRows: string[][]; order: string[];
                  cards: ViewCard[]; arrows: ViewArrow[]; reviewed: string[] };
```

Endpoints: `GET /api/view`, `GET /api/rows?path=&from=&to=` (rows of a file's unified row list, for context expansion and for unfolding `generated` or `large` files), `PUT /api/state` (`{ reviewed: string[] }`, written atomically to `state.json`).

## Ordered outcomes

### 1. Project skeleton

Private Bun package: `"private": true`, `bin: { "codestory": "src/cli/main.ts" }` with a Bun shebang, scripts `check` (`tsc --noEmit`) and `test` (`bun test`). Dependencies: `react`, `react-dom`, `zod`, `shiki`, `@fontsource/inter`, `@fontsource/jetbrains-mono`; dev: `typescript`, `@types/bun`, `@types/react`, `@types/react-dom`. Strict TypeScript. `.gitignore` covers `node_modules`.

### 2. Manifest and agent-readable diff (`src/format`)

- Git wrapper implementing the invocation contract.
- Manifest builder per the contract. Same SHAs give byte-identical `manifest.json` regardless of user git config, working-tree state, or checked-out branch.
- `diff.txt` renderer. Requirements: grouped by file with status and flags; each hunk under a header carrying its ID, kind, line ranges, and whether `lines` may split it; every line prefixed with sign and real old/new line numbers; three context lines around hunks, shared rather than repeated when hunks are close, visibly marked as context; `file` hunks show flags and counts with content omitted. The header states the base and head SHAs and that the working tree may not match head.
- Tolerates CRLF, missing final newline, and non-UTF-8 bytes (lossy decode).

### 3. Story schema and validator (`src/format`)

- Zod schema for the story with the limits table; emit `story.schema.json` from it.
- Reference normalization: expand `{file}`, resolve hunk IDs, produce placement keys and per-line coverage.
- Validator returning findings per the codes table. Pure: inputs are parsed story JSON, manifest, and a line-count lookup for context refs.

### 4. CLI `prepare` and `validate`, and `PROMPT.md` (`src/cli`)

- `prepare <baseRef> <headRef>`: writes `manifest.json`, `diff.txt`, `story.schema.json`, `PROMPT.md` into the review directory, appends `.codestory/` to the file `git rev-parse --git-path info/exclude` names (once), prints the directory path.
- `validate <reviewDir> [--json]`: human-readable findings by default.
- `PROMPT.md` is a template in the repo, filled with the review's paths and SHAs. It must tell the agent:
  - the goal: a reviewer who does not know this codebase should understand the change with the least reading;
  - write only `story.json` in the review directory, then run `codestory validate <dir>` and fix findings until it exits 0;
  - read surrounding code with `git show <head>:<path>`, not from the working tree;
  - concerns are changes that should have been separate commits; do not force unrelated work into one concern, and do not split one change to look tidy;
  - a node is one logical piece a reviewer can hold in mind; split large added files with `lines`; put renames and formatting in `mechanical` nodes;
  - node order inside a concern is the reading order: what must be understood first comes first;
  - add `context` nodes for unchanged code the reader needs, sparingly;
  - edges state real relations; never invent one to make the graph look connected;
  - anchor both ends of an edge wherever the lines exist: the call site on one end, the definition or entry line it reaches on the other. An end without an anchor points at the card as a whole, so use that only when the relation is to the whole card (a test file to the unit it tests);
  - prose says why the code exists and what to watch, never restates what the code does; the limits;
  - lockfiles and generated files go in `unplaced` with a reason;
  - a small complete example story.

### 5. View model (`src/viewer/server`, pure, no HTTP)

- **Rows.** For a file, build the unified row list from both blobs and its line hunks: context rows carry both numbers, deleted rows come from the base blob, added rows from the head blob. `file` hunks of text files get their line hunks computed on demand with the same pinned flags.
- **Tokens.** Tokenize whole blobs with Shiki (light theme matching the prototype's palette, language by path, plain text fallback) and cache per blob SHA. Whitespace-only runs become palette index `-1`, which the far-zoom silhouette depends on.
- **Blocks.** Per card and file: sort the card's placements, join those whose changed rows are within 6 rows, pad each cluster with 3 context rows. `keys` lists the placements a block covers. Label from the hunk's function context, else the line range.
- **Foreign rows.** Inside a card, a changed row owned by a placement that is not this card's renders as head state: added rows become context, deleted rows are skipped. The same rule renders `context` nodes, which own no placements.
- **Layout.** `layoutConcern(nodesInReadingOrder, intraConcernEdges) -> string[][]`. Orient every edge from the node read earlier to the node read later, which is acyclic by construction. Column = longest-path depth. Within a column, reading order. A column of more than 3 cards splits into consecutive columns of at most 3. A concern with no edges fills columns of 3 in reading order. Concerns pack into rows in tour order, starting a new row when a row would exceed 4 columns. The Unaccounted group goes last.
- **Lenient assembly.** `buildView(manifest, story | null, findings, reviewed)`:
  - no `story.json`: plain mode, one warn group with one card per file in manifest order, no arrows;
  - findings limited to `E_NOT_PLACED` and warnings: render the story and add the missing lines to the Unaccounted group, with a warn banner;
  - any other `E_` finding: plain mode with an error banner listing the findings (`E_STALE_DIFF` included);
  - `unplaced` entries render in the Unaccounted group with their reason as the card's `why`.
- `mechanical` cards and cards made of `generated` or `large` files start folded. `markKeys` of a `context` card is `["ctx:<nodeId>"]`.

### 6. Server and `codestory open`

- `open [<reviewDir>] [--port N] [--no-browser]`: with no argument, the review directory with the newest `manifest.json`. Starts the server on `127.0.0.1`, prints the URL, opens the system browser unless told not to.
- Serves the bundled client and the three endpoints. Enforces the `Host` rule. `PUT /api/state` writes through a temp file and rename.
- Story and findings are recomputed on every `GET /api/view`, so regenerating `story.json` needs only a page reload.

### 7. Client: port of the prototype (`src/viewer/client`)

Start from the prototype's `App.jsx`, `View.jsx`, and `styles.css`; convert to TypeScript. Keep the camera, glide, paging of tall cards, measuring, arrow routing, far-zoom silhouette, fold bar, key bindings, and control strip as they are. Changes that real data forces:

- Data arrives from `GET /api/view` instead of an imported JSON file; show a plain loading state until it does.
- Rows are sparse segments. Gap controls fetch missing rows from `/api/rows`, then extend the block. Unfolding a `generated` or `large` file fetches its rows the same way. `binary`, `submodule`, `mode`, and pure-rename files show a one-line note instead of code.
- Tokens render with palette colours instead of token classes; far-zoom CSS keys off the whitespace marker.
- Review state is one set of keys. A block is reviewed when all its `keys` are in the set; a card when all its `markKeys` are. Every change is sent to `PUT /api/state`. Initial state comes from `ViewData.reviewed`.
- Everything the prototype hardcodes becomes data-driven: the number of changes, "Change n of N", overview totals, group count text.
- Anchors carry `side`; an anchored row is matched on its old or new number accordingly.
- An arrow end without a line anchor attaches to the card's header row, on the side facing the other card, never beside a code row. The prototype levels an unanchored end with the anchored end's height, which makes it point at whatever line happens to be there; remove that. Two unanchored ends between vertically stacked cards keep the prototype's top/bottom-centre attachment.
- A banner region at the top of the overview card shows `ViewData.banner`.
- Remove the `align` shift and the Google Fonts links; import the bundled fonts.
- The canvas takes keyboard focus on load.

Prototype bugs: the unanchored-arrow bug above is in scope. Beyond it, fix only bugs that block reviewing a real PR, and report each one fixed. Do not hunt for others.

### 8. Fixtures, parity, and performance

- **Edge-case fixture** (built in a temp directory by a test helper with fixed author, committer, and dates): added, deleted, modified with several hunks, renamed with edits, pure rename, binary, mode-only, lockfile, `linguist-generated`, CRLF, no final newline.
- **Demo fixture**: the prototype's sample PR as a real two-commit repository. Derive base and head file contents from `data.json` for files marked `full`; synthesize the six logger-rename files. A hand-written `story.json` reproduces the prototype's three concerns, cards, and six arrows, plus `bun.lock` in `unplaced`. One deliberate difference from the prototype's data: the `login.ts:44` arrow is anchored on its far end at `rate-limiter.ts:37` (`check()`), and the story produces no `W_EDGE_UNANCHORED`.
- **Parity check**: open the demo fixture in a browser next to the running prototype. Same cards, same code, same arrows, same stepping and marking behaviour. Expected differences: layout (no hand placement), the `login.ts:44` arrow now ends on line 37, and the unanchored test arrow ends on the limiter card's header. Anything else that differs is a defect.
- **Performance check**: synthetic repository with 1,500 changed lines in 40 files, opened without a story (40 cards). Record `requestAnimationFrame` intervals over a scripted two-second pan and zoom at reading zoom. Pass at p95 of 33 ms or better. If it fails, stop and report the measurement; do not add culling without a decision.

### 9. Simulated agent run and handoff

A subagent with fresh context plays the reviewer's agent, to check that the file-and-exit-code contract is enough on its own.

- Materialize the demo fixture repository in a temp directory. Spawn a subagent whose entire brief is the repository path and the one-sentence instruction from the README (run `prepare`, follow `PROMPT.md` in the printed directory, run `validate` until it passes), plus a request to report afterwards what was unclear and how many `validate` rounds it took. Give it nothing about codestory's design, source, plan, or the hand-written demo story.
- Pass when: `validate` exits 0; the subagent wrote nothing but `story.json`; the story separates the three unrelated changes into separate concerns; the call edges are anchored on both ends; the story opens in the viewer and steps through cleanly.
- On failure or reported confusion, fix `PROMPT.md` or the validator message and rerun with a new subagent. A subagent that has seen an earlier prompt is contaminated; never reuse one. Stop after three runs and report what still fails.
- Report the final story's canvas as a screenshot beside the hand-written story's canvas.
- `README.md`: install (`bun install`, `bun link`), the three commands, the one-sentence instruction to give an agent, the key bindings. Nothing else.

## Affected files and components

```
package.json  tsconfig.json  .gitignore  README.md
src/format/    git.ts  manifest.ts  difftext.ts  story.ts  refs.ts  validate.ts
src/cli/       main.ts  prepare.ts  validate.ts  open.ts  prompt.md
src/viewer/    types.ts
src/viewer/server/   server.ts  view.ts  rows.ts  blocks.ts  layout.ts  highlight.ts  state.ts
src/viewer/client/   index.html  main.tsx  App.tsx  View.tsx  styles.css  api.ts
test/          helpers/repo.ts  fixtures/demo/**  *.test.ts
```

File names are a guide; the executor may regroup within the three directories as long as the dependency direction holds.

## Verification

Run once at the end, and per outcome where noted:

- `bun run check` and `bun test` pass.
- Tests exist for, and only for, behaviour a consumer would notice:
  - manifest: byte-identical on rerun; identical under hostile repo config (`diff.noprefix`, `diff.algorithm=myers`), with a dirty working tree, and with base checked out; hunk `adds`/`dels` sums equal `--numstat`; each edge-case file gets the expected flags and hunk kinds;
  - validator: one test per `E_` code and per `W_` code, each asserting the code and pointer; the demo story passes with no findings;
  - rows and blocks: row list reproduces both blobs exactly (context plus deletions equals base, context plus additions equals head); foreign rows render as head state; close placements join into one block;
  - layout: deterministic; every node appears exactly once; an edge never points from a later column to an earlier one;
  - `buildView`: story missing, story with one hunk removed, and stale story each give the specified mode; total `adds`/`dels` across cards equals the manifest's in every mode;
  - server: `Host` rule rejects a foreign host; state round-trips through a restart.
- Browser checks on the demo fixture: the parity check in outcome 8; no card has an internal scrollbar; expanding context and unfolding push neighbours without overlap; reload keeps review marks; story text containing `<script>alert(1)</script>` and `![x](https://example.com/x.png)` renders as literal text.
- No network: the browser's network log for a full session shows only `127.0.0.1` requests.
- Performance check in outcome 8.

## Acceptance-criteria mapping

Numbers refer to the design's acceptance criteria.

| # | Criterion | Covered by | Check |
|---|---|---|---|
| 1 | `prepare` offline and deterministic | 2, 4 | manifest tests |
| 2 | Agent succeeds from `PROMPT.md` alone | 4, 9 | simulated agent run (Claude subagent, fresh context). The second-agent half of the criterion is dropped: no other agent is available. |
| 3 | Distinct validator codes | 3 | validator tests |
| 4 | Canvas opens on overview; whole review by camera movement | 7 | parity check |
| 5 | Inline diffs, no internal scroll, clean reflow | 5, 7 | browser checks |
| 6 | Line-anchored edges; legible structure zoomed out | 5, 7 | parity check, including the two arrow-end cases |
| 7 | Removed hunk shows under Unaccounted; totals equal numstat | 5 | `buildView` tests |
| 8 | Same code with dirty tree or other branch | 2, 5 | manifest tests |
| 9 | Review marks persist | 6, 7 | restart and regeneration covered; carry-over to a new head deferred |
| 10 | Two unrelated changes render as two concerns | 5, 7 | demo fixture |
| 11 | Inert prose, no outbound connections | 7 | browser checks |
| 12 | 1,500 lines, 40 cards, no lag | 8 | performance check |
| 13 | Go/no-go on three real PRs | whole slice | the user, by hand on real PRs, after this plan is executed |

## Risks the executor should watch

- **Layout quality is the least proven part.** The column rule is a starting point, and the fixtures are small; real PRs will stress it more than anything in this plan. If the demo or simulated-run canvas is hard to follow because of layout rather than story content, report it with a screenshot; do not swap in a layout library without a decision.
- **Sparse rows change the prototype's assumptions.** `fileRows()` in the prototype indexes a complete row array. Expect the gap and expansion logic to need the most rework in the port.
- **Shiki cost.** Whole-blob tokenizing of every touched file happens on first `GET /api/view`. If that exceeds a few seconds on the performance fixture, tokenize lazily per file and report it.
