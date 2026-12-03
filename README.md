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
codestory prepare <base> <head>          # writes .codestory/<base>-<head>/
codestory validate <reviewDir> [--json]  # checks story.json against the diff
codestory open [<reviewDir>] [--port N] [--no-browser]
```

`prepare` writes `manifest.json`, `diff.txt`, `story.schema.json` and `PROMPT.md` into the review directory. It also adds `.codestory/` to the repository's local `info/exclude`. `open` starts a viewer on `127.0.0.1`; with no directory it opens the most recently prepared review. Without a valid `story.json` the viewer shows the diff one file per card.

Whitespace and line-ending differences are not treated as changes (`git diff --ignore-all-space`), so a reformatted file shows only the lines whose code changed. The viewer counts the ignored lines per file (`~N whitespace`) and marks each with `~` in the gutter. A file that changed only in whitespace is one folded note.

To have an agent write the story, give it this one sentence:

> Run `codestory prepare <base> <head>`, follow the PROMPT.md it writes, and run `codestory validate` until it passes.

Review progress is saved in `state.json` in the review directory.

## Keys

| Key | Action |
|---|---|
| → / PageDown, ← / PageUp | Next / previous card or page |
| R | Mark the current card reviewed and move on |
| F | Fit everything |
| Home | Back to the overview |
| + / − | Zoom |
| Drag, scroll | Pan |
| ⌘ + scroll, pinch | Zoom at the pointer |
| Click an arrow or its label | Jump to the arrow's other end |

## Develop

```sh
bun run check   # tsc
bun test
```
