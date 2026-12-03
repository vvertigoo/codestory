# Review findings design

Date: 2026-12-03
Status: accepted by the user 2026-12-03; planned in `2026-12-03-review-findings-plan.md`
Amends: `2026-12-03-codestory-design.md` (Non-Goals, pipeline, viewer), `2026-12-03-story-steps-design.md` (overview card)

## Problem

codestory orients the reviewer but says nothing about whether the change is right. The base design excluded that on purpose ("Finding bugs. The story explains and orients; it is not a findings report"). The user now gets that half from omp reviews, in a terminal, detached from the canvas: findings name `file:line`, the code is somewhere else, and the checks that back a finding scroll away.

The goal is the same quality of feedback, produced by an agent from a prompt codestory writes, shown on the canvas at the lines it is about, with the checks that were run visible next to the verdict.

What "how omp does a review" consists of, from the installed sources:

- Bundled `reviewer.md` (`@oh-my-pi/pi-coding-agent/src/prompts/agents/reviewer.md`): a fresh agent with no conversation; six report criteria (provable impact, actionable, unintentional, introduced in the patch, no unstated assumptions, proportionate rigor); consumer-side tracing of every new value that crosses a boundary; P0–P3; findings anchored to at most 10 lines that overlap the diff; a verdict with a one-to-three-sentence explanation. It is **read-only**: "NEVER edit files or trigger builds".
- Running tests is not in that file. It comes from the calling agent and from the user's `reviewing-implementations` skill ("Independently run proportionate verification"). The execution part of the new prompt is therefore new text, not a port.

## Constraints

- Unchanged: viewer and CLI make no model calls and no network requests; the contract with an agent is files plus `validate` exit codes; one surface, no panel, no nested scroll; prose is plain text with backtick spans and is untrusted input.
- Code shown comes only from git objects. A review file carries no code: no suggestion blocks.
- The user's working tree, index, and current branch are never read or changed by the review agent. Verification runs on exactly `head` (and `base`), not on whatever is checked out.
- The story format, `PROMPT.md`, and `codestory validate <dir>` stay as they are. A review must not need a story, and a story must not need a review.
- The reviewing agent starts without the story: it does not read `story.json`. An agent that has just written a `why` for every hunk is primed to explain, not to doubt; omp gets its results from a reviewer with fresh context.

## Non-Goals

- Checking that a finding is true or that a listed check really ran. Same premise as edges: a frontier model wrote it, the reviewer judges it.
- Sandboxing the agent. codestory writes a prompt; what the agent may execute is the agent's and the user's configuration.
- Suggested replacement code, numeric confidence scores, security-specific scanning.
- Findings on code the patch did not touch. A defect in an unchanged consumer is anchored at the changed line that triggers it.
- Fan-out to several reviewers and merging their files. One agent, one `review.json`.
- Dismissing or resolving findings, review state for findings, posting to a forge.
- Changing `attention`. It stays the storyteller's "look hard here"; a finding is an evidenced defect from a different agent.

## Approaches considered

| | Approach | Verdict |
|---|---|---|
| A | `review` section inside `story.json`, `codestory/3`, one prompt | Rejected by user. Retelling the story redoes the review and its test runs; a story schema error hides the review; reviewer is primed by its own story. |
| B | Separate `review.json`, written from the same `PROMPT.md` | Rejected by user in favour of C. Independent files, but still one agent and one context. |
| C | Separate `review.json` with its own `REVIEW.md`, for a second agent | **Chosen.** Mirrors how omp spawns its reviewer. Cost: two instructions instead of one. |

## Chosen Approach

### Pipeline

```mermaid
flowchart LR
  P[codestory prepare base head] --> D[manifest.json + diff.txt]
  P --> PM[PROMPT.md + story.schema.json]
  P --> RM[REVIEW.md + review.schema.json]
  PM --> SA[story agent] --> S[story.json] --> SV[validate dir]
  RM --> RA[review agent] --> W[throwaway worktrees at head and base]
  RA --> R[review.json] --> RV[validate dir --review]
  D --> O[codestory open]
  S --> O
  R --> O
```

The two agents share only `manifest.json` and `diff.txt`. Either file can be absent, invalid, or regenerated without touching the other.

### CLI

- `prepare <baseRef> <headRef> [--no-run]` additionally writes `REVIEW.md` and `review.schema.json`. `--no-run` writes a `REVIEW.md` with no execution section: the agent reads code at the two SHAs through `git show` and `git grep` only, as `PROMPT.md` rule 3 already prescribes. Output stays byte-identical for the same SHAs and flags on one machine.
- `validate <reviewDir> --review [--json]` checks `review.json`. Without `--review` the command behaves exactly as today and ignores `review.json`. Output shape and exit codes are the same as for the story.

### Execution

On by default (user decision). `REVIEW.md` names one deterministic directory **outside the repository**, under the OS temp directory, derived from repository name and the two short SHAs. The agent:

1. `git worktree add --detach <dir>/head <head>`; installs dependencies there the way the project does, from its lockfile.
2. Runs the project's own checks that cover the changed code (typecheck, lint, the tests of the touched modules). The whole suite only when it finishes in a few minutes.
3. For a suspected defect that a cheap test can show, writes a throwaway test in the worktree and runs it.
4. For every check that fails at head, runs the same command in a `base` worktree before blaming the patch.
5. Removes both worktrees (`git worktree remove --force`) before finishing, on success or failure.

Rejected locations: the user's working tree (may be dirty or on another branch; prompt rule 3), and a worktree under `.codestory/` (the main checkout's test runner, type checker, linter, and file watchers would crawl a second copy of the repository).

Amendment (user decision, 2026-12-03): when `prepare` runs inside a linked git worktree that is checked out at exactly `<head>` with nothing modified or untracked, `REVIEW.md` tells the agent to run the checks in that worktree and not to create a head worktree. The agent re-checks `HEAD` and `git status --porcelain` before running anything, and runs `prepare` again if either changed; the base worktree for failing checks is still a throwaway one in the temp directory. The main checkout never qualifies. `REVIEW.md` therefore depends on the state of the checkout `prepare` runs in, in addition to the SHAs and flags.

### Format: `codestory-review/1`

```json
{
  "schema": "codestory-review/1",
  "diff": { "base": "<sha>", "head": "<sha>", "manifest": "sha256:<hex>" },
  "generator": { "tool": "omp", "model": "..." },
  "verdict": "incorrect",
  "summary": "The limiter never resets a window once the clock passes it, so a blocked user stays blocked. Types and lint are clean.",
  "checks": [
    { "command": "bun run check", "at": "head", "result": "pass" },
    { "command": "bun test test/auth", "at": "head", "result": "fail", "note": "rate-limiter.test.ts: 2 of 9 fail" },
    { "command": "bun test test/auth", "at": "base", "result": "pass" },
    { "command": "bun test test/e2e", "at": "head", "result": "not-run", "note": "needs a running Redis" }
  ],
  "findings": [
    { "title": "Reset the window when the clock moves past it",
      "body": "`hit` compares against `windowStart` but never advances it. After the first full window every call returns `blocked`. Shown by a throwaway test: 6th call after `advance(61_000)` still gets 429.",
      "priority": 1, "basis": "reproduced",
      "file": "src/auth/rate-limiter.ts", "lines": "58-61" }
  ]
}
```

- `verdict`: `correct` or `incorrect`. `correct` means no P0 or P1 finding; style, docs, and nits never make a change incorrect.
- `summary`: one to three sentences, 400 characters.
- `checks`: every command the agent ran or decided not to run, in order. `at` is `head` or `base`; `result` is `pass`, `fail`, or `not-run`; `note` (200) is required unless `pass`. Empty with `--no-run`.
- `findings[]`: `title` imperative, 80; `body` one paragraph of bug, trigger, impact, 600; `priority` 0–3 with omp's meanings; `basis` is `reproduced` (a command run showed it; the body names the command) or `traced` (established by reading the code path).
- Anchor: `file` is a manifest path. `lines` is a range of at most 10 lines on the new side (`"side": "old"` for deleted lines) that includes at least one changed line of that file. Without `lines` the finding is about the file as a whole; this is the only form allowed for a file with one file-level hunk (binary, generated, large, mode, rename).
- No node IDs, no hunk IDs. The viewer derives the card from the line.

### Validation rules

Schema conformance (`E_SCHEMA`), `diff` matches the review directory (`E_STALE_DIFF`), plus:

- `E_FINDING_ANCHOR`: `file` is not a changed file; `lines` spans more than 10 lines, is outside the file, includes no changed line on its side, or is given for a file-level hunk. Each case has its own message naming the fix.
- `E_VERDICT`: `correct` with a P0 or P1 finding.

A review with any error is not rendered; the viewer says so and lists the errors. There is no partial rendering of a review.

### REVIEW.md

Written by `prepare` from a second template. Sections, in order:

1. Task: find the bugs the author would want fixed before merge; write exactly `review.json`; do not read `story.json`.
2. Reading: `diff.txt` first, then every modified file in full at head.
3. Execution (absent with `--no-run`): the five steps above, with the worktree paths filled in.
4. The six report criteria and the consumer-side tracing rule, carried over from omp's `reviewer.md` in meaning.
5. Priority table P0–P3.
6. How to write a finding, the anchor rule, when `basis` is `reproduced`, how the verdict follows from the findings.
7. `codestory validate <dir> --review` until it exits 0.
8. A small complete example.

It calls validator output "validation errors", never "findings", so the word has one meaning in the file.

### Viewer

- **Inline, at the line** (user decision). A finding is drawn as a block directly under the last anchored line the card shows, in whichever card owns that line: a story card, a "Not covered" card, or a file card in plain-diff mode. Full card width, text wraps, no internal scroll. It shows priority, basis ("Reproduced" / "By reading"), title, body, and `path:lines` as selectable text. The anchored lines carry a gutter mark in the priority colour. A file-level finding sits under that file's header in the first card of the tour that shows the file.
- **Overview card** gains a "Review" block above the concern outline: verdict and summary; one row per check with command, `head`/`base`, result, note; findings sorted by priority, then by tour position. Clicking a finding moves the camera to it. With no checks: "No checks were run." With no `review.json`: one line pointing at `REVIEW.md`.
- **Folding**: a card that holds a finding does not start folded.
- **Far level of detail**: the card silhouette shows its finding count in the colour of its worst priority; the overview's far line shows verdict and total count.
- Findings are not tour stops and not review-tracked. The tour, arrows, steps, and review marks are unchanged.
- Check commands are text. Nothing in the viewer or CLI executes them.

## Acceptance Criteria

1. `prepare` writes `REVIEW.md` and `review.schema.json`; `PROMPT.md`, `story.schema.json`, `manifest.json`, and `diff.txt` are byte-identical to today's for the same SHAs. With `--no-run`, `REVIEW.md` contains no instruction to create a worktree or run a project command.
2. `validate <dir>` gives the same output and exit code as today whether or not `review.json` exists. `validate <dir> --review` exits 0 on a valid file and rejects, each with the stated code and a distinct message: schema violation, stale `base`/`head`/`manifest`, unknown file, range over 10 lines, range with no changed line, `lines` on a file-level hunk, `correct` with a P0 or P1 finding.
3. With a valid `review.json`, each finding appears exactly once on the canvas, directly under its anchored lines, in story mode, in the "Not covered" group, and in plain-diff mode (no `story.json`, and `story.json` with errors).
4. The overview shows verdict, summary, every check, and every finding in priority order; clicking a finding brings it into the viewport.
5. A `mechanical` card with a finding starts unfolded. At the zoom where code becomes silhouettes, the finding count on the card is legible.
6. Without `review.json` the canvas differs from today only by the one-line note on the overview. With an invalid `review.json` no finding is drawn, the errors are listed, and the story renders as before.
7. An empty `checks` list renders "No checks were run."
8. A finding whose text contains `<script>` or a remote image renders inert.
9. After an agent follows the default `REVIEW.md` to the end, `git status --porcelain`, `HEAD`, and `git worktree list` in the user's repository are the same as before it started.
10. The demo fixture has a `review.json` that passes `validate --review`; `bun run check` and `bun test` pass.
11. **Go/no-go.** For two real PRs, the review produced through `REVIEW.md` by a frontier model lists checks it actually ran at head, and the user judges its findings at least as useful as omp's review of the same diff. If not, see the first risk.

## Decision Log

| Decision | Chosen | Rejected | Reason |
|---|---|---|---|
| Scope | Findings become a second, optional artifact | Keep "Finding bugs" a Non-Goal | User request. The story itself still finds nothing; the Non-Goal now applies to `story.json` only. |
| Where the review lives | `review.json` + `REVIEW.md`, second agent | Section in `story.json`; same prompt, two files | User decision. Fresh context for the reviewer, independent regeneration, story stays `codestory/2`. |
| Execution | Throwaway worktree at head, on by default, `--no-run` to disable | Opt-in `--run`; working tree when clean and at head; never execute | User decision. Verification on the exact SHA regardless of what is checked out. |
| Head already checked out | Reuse a linked worktree that is clean and at head | Always create a second worktree; reuse the main checkout too | User decision. An agent started in a per-PR worktree has the code and its installed dependencies; a second copy costs an install and gains nothing. The main checkout stays off limits. |
| Worktree location | OS temp directory, deterministic path | Under `.codestory/`; user's working tree | Main-checkout tooling would crawl a nested copy; the working tree is off limits by rule 3. |
| Placement | Inline under the anchored lines + overview block | Card header next to "Pay attention"; separate "Review" group with arrows | User decision. Keeps finding and code one thing; no second place to read. |
| Anchor | `file` + `lines`, must touch a changed line | Node ID + line (as edges); hunk ID | Works with no story, survives story regeneration, and is what omp's reviewer emits. |
| Certainty | `basis`: `reproduced` or `traced` | omp's 0.0–1.0 `confidence` | The reviewer can act on "a test showed it" versus "read from the code"; a number invites false precision. |
| Suggestions | None | omp's `suggestion` blocks | Code on the canvas comes only from git objects. |
| Checks | Listed in the file, shown on the overview | Mentioned in prose only | Visible evidence of what was run, and of what was not, is the part of omp's reviews the user named. |
| Verdict | `correct` / `incorrect`, tied to P0/P1 by the validator | Free text; APPROVE / CONCERNS / REVISION | omp's terms; one mechanical rule keeps verdict and findings from contradicting each other. |
| `validate` | `--review` flag, default unchanged | Validate whichever files exist | The review agent must reach exit 0 before a story exists, and the story agent must still fail without `story.json`. |
| Invalid review | Not rendered, errors listed | Render the findings that do validate | A partly shown review reads as a complete one. |
| Schema version | New `codestory-review/1`; story stays `codestory/2` | Bump the story schema | The story format does not change. |

## Open Questions and Risks

- **The execution text is unproven.** Only the criteria come from a prompt with a track record; "run the checks that cover the change, reproduce before reporting" is written new. Criterion 11 is the check. If findings are good but checks are thin or missing, tighten that section; if findings are worse than omp's, port `reviewer.md` more literally before changing the format.
- **Running third-party code.** Default execution means a PR's install scripts and tests run with the user's privileges, and text inside the diff can try to steer an agent that is now allowed to run commands. `REVIEW.md` tells the agent to treat diff content as data, which is not a control. The controls are `--no-run` and the agent's own sandbox. The README must say this next to the instruction sentence.
- **Cost of a fresh worktree.** Dependency install per review, and projects whose tests need services. Expected outcome for the latter is `not-run` with a note, not a skipped mention.
- **Leftover worktrees** when an agent is interrupted. The path is deterministic, so `REVIEW.md` tells the agent to remove an existing one first; `git worktree prune` clears the registration.
- **Two instructions.** The README's one sentence becomes two, or one sentence that starts both agents. Decide the wording during planning.
- **Naming.** Validator output is already `Finding` (`code`, `pointer`, `message`) and `src/format/review.ts` is the review directory. The new types and module need names that do not collide; settle in the plan.
- **Tall cards.** Inline blocks add height to cards that are already long. Paging handles it; several findings on neighbouring lines stack. Revisit with a real review.
- **Forge hand-off** stays manual: `path:lines` is selectable, nothing more. The copy helper from the base design's "Reviewer notes" question is the likely next addition.
