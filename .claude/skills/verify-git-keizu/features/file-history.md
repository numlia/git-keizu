# File history

The user asks for one file's history. Git Keizu switches the graph into file-history mode: a bar
shows the path and `n of m`, commits that touched the file stay bright, and the rest are dimmed. The
current entry is highlighted, with the file marked in its commit details. The user steps through
the entries with the arrow keys and leaves with `Exit`.

## Sub-features

- `fh-explorer`: open from the explorer context menu.
- `fh-editor`: open from the editor context menu.
- `fh-step`: ArrowDown and ArrowUp, or `#fileHistoryNext` and `#fileHistoryPrev`, move through the
  entries and open the details.
- `fh-exit`: `Exit` leaves file-history mode.

## How to get to it (user POV)

- Explorer: right-click a file, then `Show File History in Git Keizu`.
- Editor: right-click inside an open file, then `Show File History in Git Keizu`.

## Driving it with keizu.mjs

Preconditions:

- Common prerequisites from the index. Run `node "$K" palette "View: Close All Editors"` and
  `node "$K" palette "View: Show Explorer"`.

- **Explorer entry.** If `node "$K" count '.explorer-folders-view .monaco-list-row:has-text("map.ts")' --in workbench`
  is 0, expand `src` with `node "$K" click '.explorer-folders-view .monaco-list-row:has-text("src")' --in workbench`.
  Then run `node "$K" click '.explorer-folders-view .monaco-list-row:has-text("map.ts")' --in workbench --button right`
  and `node "$K" click 'role=menuitem[name="Show File History in Git Keizu"]' --in workbench`, followed
  by `node "$K" wait '#fileHistoryBar'`.
  - `node "$K" text '#fileHistoryPath'` prints `src/map.ts` and `node "$K" text '#fileHistoryPosition'`
    prints `1 of 7`.
  - `node "$K" text 'tr.fileHistoryCurrent'` is the `Highlight the selected trail` row.
  - `node "$K" count 'tr.fileHistoryMatch'` prints `7`, and the last line of
    `node "$K" text 'tr.fileHistoryMatch' --all` is the `Add map tile renderer` row. Count with
    `count`, not with `text --all | wc -l`: the current row carries an extra `Navigation target`
    line.
- **Step.** Run `node "$K" press ArrowDown`. `tr.fileHistoryCurrent` becomes
  `Add trail difficulty legend`, and `node "$K" text '#commitDetails .gitFile.fileHistoryCurrent'`
  prints `map.ts(+3|-0)`.
- **Exit.** In file-history mode, `node "$K" count .fileHistoryDim` is 52. Run
  `node "$K" click '#fileHistoryExit'`. Then both `node "$K" count '#fileHistoryBar:visible'` and
  `count .fileHistoryDim` are 0.
- **Editor entry.** Close all editors and open the file with
  `node "$K" dblclick '.explorer-folders-view .monaco-list-row:has-text("map.ts")' --in workbench`.
  Then run `node "$K" click '.monaco-editor .view-lines' --in workbench --button right` and the same
  `menuitem` click. `#fileHistoryPosition` again prints `1 of 7`.
- **Cross-check with Git.** `git -C "$R" log --follow --format='%h %s' -- src/map.ts` lists the five
  non-merge entries: `4f95420`, `071dca2`, `1335db8`, `d57ddd2` and `cf381ad`. The other two entries are
  the merges `a5a2483b` (`Merge branch 'feature/elevation-profile'`) and `79a35e9a`
  (`Merge branch 'fix/tile-cache'`).
- **Evidence.** Take `node "$K" shot file-history`,
  `node "$K" aria file-history-bar --selector '#fileHistoryBar'`, and the Git output saved into `$E`.

## Gotchas

- `src` in the explorer is a toggle. Clicking it while it is expanded collapses it, and the `map.ts`
  row disappears. Check the count first.
- `git log --follow` without `-m` omits merge commits, so it prints 5 lines while Git Keizu shows 7.
  The difference is the two merges, not a bug.
- The uncommitted change and the stash both touch `src/map.ts`, but neither is an entry in the
  `n of m` count.
- The VS Code context menu is native-looking workbench UI. Address it with
  `role=menuitem[...] --in workbench`, not the webview's `.contextMenuItem`.
