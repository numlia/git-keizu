# Git Keizu verification map

This directory is the maintained reference for verifying what Git Keizu users can see and do.
Read this index before driving the extension, then use the matching feature file as the procedure.
Start, health check and clean-up are in [`../SKILL.md`](../SKILL.md).

## Common prerequisites

- A run started with `bash .claude/skills/verify-git-keizu/scripts/start.sh` from the repository
  root, outside the command sandbox, on the fresh demo repository (no `--repo`).
- These shell variables are set:

  ```bash
  export KEIZU_VERIFY_RUN=<id printed by start.sh>
  K=.claude/skills/verify-git-keizu/scripts/keizu.mjs
  R="$(node "$K" info | jq -r .repo)"          # demo repository
  E="$(node "$K" info | jq -r .evidenceDir)"   # evidence folder for this run
  ```

- `node "$K" doctor` exits 0. Never drive an instance this run did not start.
- English is the default. [Push Tag](./push-tag.md) uses its own [Japanese setup](../wsl-ja.md) and
  fresh local targets instead; do not use the English reset command there.

## Driving rules

- Every procedure starts from the common prerequisites unless it names other preconditions. To get
  back to a clean graph, run `node "$K" palette "View: Close All Editors"` and then `node "$K" open`.
- Selectors run in the Git Keizu webview by default. VS Code's own UI (explorer, editor, status bar,
  Source Control, native context menus) needs `--in workbench`.
- Click commit rows with `--position 420,10` so the click lands on the description, clear of the
  graph and the ref labels.
- Treat quoted command titles, menu labels and selectors exactly as written.
- An operation that changes the repository changes this run's demo copy only. Do not repair the demo
  to make a step pass: start a new run instead.

## Evidence and skip reporting

- Capture the user action and the resulting state, not only the final screen: `shot` before and
  after, plus `aria` of the area that changed.
- Prove repository side effects with Git on `$R`, saved into `$E` (for example
  `git -C "$R" branch --list > "$E/branches-after.txt"`).
- `actions.jsonl` in `$E` records readiness checks and drive commands. Mention the feature id and the entry point
  you used for each piece of evidence.
- If an entry point cannot be reached, report the commands you tried and the precondition that was
  missing.
- Never report an entry point as verified because a different entry point worked.

## Feature file format

Each feature file starts with an H1 title and one paragraph describing the user-visible behaviour.
Four H2 sections follow, in this order:

1. `Sub-features`: a short id and a one-line description per behaviour.
2. `How to get to it (user POV)`: every user entry point.
3. `Driving it with keizu.mjs`: starts with `Preconditions:`, then one bullet per user action,
   pairing the exact command with the observable result.
4. `Gotchas`: traps that waste verification effort or invalidate a result.

Keep implementation details out. Write only user paths, stable handles, required state, commands and
observable evidence.

## Features

- [Open the graph](./open-graph.md): the command palette, status bar and Source Control entry
  points, and what the rendered graph shows.
- [Commit details and comparison](./commit-details.md): one commit's details, two-commit comparison,
  and opening a file diff.
- [Find](./find.md): the toolbar button and Ctrl+F, the match counter and navigation, no-match
  state, and closing.
- [Create a branch](./create-branch.md): the commit context menu, the dialog, the Check out option,
  and the branch it leaves in the repository.
- [File history](./file-history.md): opening a file's history from the explorer and the editor,
  stepping through it, and exiting.
- [Push a tag](./push-tag.md): tag badge menu, Japanese confirmation, destination selection on
  supporting builds, cancellation and rejection.
