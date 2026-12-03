# codestory

Review a pull request as a story. A coding agent groups the diff into concerns, tells each concern in steps (a short caption over a few cards of code), and draws arrows between related lines. You read the result on one canvas, step by step from left to right, and mark code as reviewed.

codestory makes no model calls and no network requests. Every line it shows comes from git objects at the two commits under review.

## Install

Requires [Bun](https://bun.sh) and git.

```sh
bun install
bun link        # puts `codestory` on your PATH
```

## Use

Run these inside any git repository:

```sh
codestory prepare <base> <head> [--no-run]          # writes .codestory/<base>-<head>/
codestory validate <reviewDir> [--review] [--json]  # checks story.json (or review.json) against the diff
codestory open [<reviewDir>] [--port N] [--no-browser]
```

`prepare` writes `manifest.json`, `diff.txt`, `story.schema.json`, `PROMPT.md`, `review.schema.json` and `REVIEW.md` into the review directory. It also adds `.codestory/` to the repository's local `info/exclude`. `open` starts a viewer on `127.0.0.1`, port 7421 unless `--port` names another; with no directory it opens the most recently prepared review. Without a valid `story.json` the viewer shows the diff one file per card.

Whitespace and line-ending differences are not treated as changes (`git diff --ignore-all-space`), so a reformatted file shows only the lines whose code changed. The viewer counts the ignored lines per file (`~N whitespace`) and marks each with `~` in the gutter. A file that changed only in whitespace is one folded note.

To have an agent write the story, give it this one sentence:

> Run `codestory prepare <base> <head>`, follow the PROMPT.md it writes, and run `codestory validate` until it passes.

To have a second agent review the diff for bugs, give it this one:

> Run `codestory prepare <base> <head>`, follow the REVIEW.md it writes, and run `codestory validate <dir> --review` until it passes.

The two agents do not depend on each other and can run at the same time. The review agent writes `review.json`: a verdict, the checks it ran, and findings. The viewer lists them on the overview and shows each finding under the lines it is about. An invalid `review.json` shows its errors and no finding.

**The default review prompt tells the agent to install and run the PR's code**, with your user's privileges. It runs in a temporary git worktree outside the repository that the agent creates and removes. The exception: when `prepare` is run inside a linked git worktree (`git worktree add`) that is clean and checked out at `<head>`, the code is already there, so the prompt tells the agent to run the checks in that worktree and not to create another one. On a PR you do not trust, either run the agent in a sandbox, or use `codestory prepare <base> <head> --no-run`: that prompt tells the agent to review by reading only. codestory itself never runs anything from the diff or from `review.json`.

Review progress is saved in `state.json` in the review directory: the lines marked reviewed, your decision on each finding (Agree, Disagree, Later), the attention points you checked, and your own notes. An attention point that names a line is shown under that line. To write a note on a changed line, hover the line and press `+` in the gutter. Enter saves the note, Shift+Enter starts a new line, and Escape cancels.

After the last card comes the **wrap-up**. It lists the cards not reviewed yet, the findings grouped by your decision, the attention points not checked, and your notes. **Copy as Markdown** copies a summary for the PR: the agreed findings and your notes. Marking a card reviewed first goes to any undecided P0 or P1 finding on it.

**Export** in the viewer's control strip downloads the page as one HTML file, `codestory-<base>-<head>.html`, to share with people who do not run codestory. It holds the story, the findings and the full text of every file shown, opens from disk with no network access, and is read-only: it has no review marks and no progress.

**Settings** in the control strip choose the theme: Default or Catppuccin Mocha. The browser keeps the choice for the viewer's address, so it holds for every review opened on the same port. If port 7421 is in use, `open` serves on a free port, and the viewer there keeps its own settings. An exported page keeps its settings apart from the viewer's.

## Agent skill

`skills/codestory/SKILL.md` is a skill that teaches an agent the whole flow: prepare, write the story, review, validate, open the viewer. Link it into your agent's skill directory, for example:

```sh
ln -s "$PWD/skills/codestory" ~/.claude/skills/codestory
```

## Keys

| Key | Action |
|---|---|
| → / PageDown, ← / PageUp | Next / previous card or page |
| R | Mark the current card reviewed and move on |
| U | Next unreviewed card |
| A / D / L | Agree, disagree, or later on the current finding, then go to the next undecided one |
| End | The wrap-up |
| N / Shift+N | Next / previous review finding |
| Backspace | Back to where you were before the last jump |
| F | Fit everything |
| Home | Back to the overview |
| + / − | Zoom |
| ? | Keys and the arrow legend |
| Drag, scroll | Pan |
| ⌘ + scroll, pinch | Zoom at the pointer |
| Click an arrow or its label | Jump to the arrow's other end |

## Develop

```sh
bun run check   # tsc
bun test
```

## License

Copyright (C) 2026 Vadym Prosianiuk

codestory is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

codestory is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See [LICENSE](LICENSE) for the full text.

The dependencies installed by `bun install` keep their own licenses (MIT, ISC, Apache-2.0, and SIL OFL 1.1 for the Inter and JetBrains Mono fonts).
