# Open the graph

The user opens the Git Keizu editor tab for the workspace repository. It shows a toolbar, a commit
table with the graph, ref labels (branches, remote branches, tags, stash, worktrees) and an
`Uncommitted Changes` row when the working tree is dirty.

## Sub-features

- `open-palette`: open from the command palette.
- `open-statusbar`: open from the `Git Keizu` status bar item.
- `open-scm`: open from the Source Control title bar button.
- `graph-render`: rows, ref labels and the `+N` overflow badge render for the demo history.

## How to get to it (user POV)

- Command palette: `Git Keizu: View Git Keizu (git log)`.
- The `Git Keizu` item at the left of the status bar.
- The Git Keizu icon in the Source Control view title bar (tooltip `View Git Keizu (git log)`).

## Driving it with keizu.mjs

Preconditions:

- Common prerequisites from the index. No Git Keizu tab is open: `node "$K" palette "View: Close All Editors"`.

- **Command palette.** Run `node "$K" open`. On the demo repository it prints
  `view open, 32 commit rows`.
- **Status bar.** Close all editors, then run
  `node "$K" click '.statusbar-item:has-text("Git Keizu")' --in workbench` and
  `node "$K" wait .commit`. The graph tab opens and rows appear.
- **Source Control.** Close all editors, then run `node "$K" palette "View: Show Source Control"` and
  `node "$K" click '.actions-container a[aria-label="View Git Keizu (git log)"]' --in workbench`,
  followed by `node "$K" wait .commit`. The graph tab opens.
- **What the graph shows.**
  - `node "$K" text 'tr.unsavedChanges'` starts with `Uncommitted Changes (2)`. The row has the
    class `unsavedChanges`, not `.commit`.
  - `node "$K" count '.gitRef.head:has-text("main")'` is at least 1.
  - `node "$K" count .refOverflowCounter` is 1: the `Rename renderer module to map` commit carries
    `+2`.
  - `node "$K" text '.commit:has-text("WIP: trail difficulty colors")'` shows the `stash@{0}` row.
- **Evidence.** Run `node "$K" shot open-graph` and
  `node "$K" aria open-graph-toolbar --selector '#controls'`.

## Gotchas

- `count '#commitTable' --in workbench` is always 0. The table lives in the webview frame, so use the
  default scope.
- Clicking the status bar item while the tab is already open only reveals it. Close all editors first,
  or the step proves nothing.
- The status bar item only appears after the extension has found a repository. If it is missing,
  `doctor` fails on `extension`. Do not work around that by opening from the palette.
- The window title starts with `[Extension Development Host]`. That is expected for a development
  build.
