# Find

The user searches the loaded commits by subject, author, hash and other fields. A find widget shows
`n of m`, highlights the matches, steps through them, and reports `No Results` when nothing matches.

## Sub-features

- `find-open`: open the find widget.
- `find-match`: typing highlights the matches and shows the position counter.
- `find-step`: Enter, Shift+Enter, `#findNext` and `#findPrev` move between matches.
- `find-none`: a query without matches shows `No Results`.
- `find-close`: Escape or the close button closes the widget.

## How to get to it (user POV)

- The magnifier button in the toolbar (`Search`).
- Ctrl+F (Cmd+F) while the commit list has focus. The shortcut is set by
  `git-keizu.keyboardShortcutFind`, `CTRL/CMD + F` by default.

## Driving it with keizu.mjs

Preconditions:

- Common prerequisites from the index. The graph is open (`node "$K" open`).

- **Open from the toolbar.** Run `node "$K" click '#searchBtn'`, then `node "$K" wait '#findInput'`.
  `node "$K" attr .findWidget class` contains `active`.
- **Open with the keyboard.** Close the widget (`node "$K" press Escape`). Click a row
  (`node "$K" click '.commit:has-text("Add trail difficulty legend")' --position 420,10`), press
  Escape to close its details, then run `node "$K" press Control+f`. `attr .findWidget class` contains
  `active` again.
- **Match.** Run `node "$K" fill '#findInput' trail` and wait one second.
  - `node "$K" text '#findPosition'` prints `1 of 12`.
  - `node "$K" count '.commit:has(.findMatch)'` prints `12`.
- **Step.** Run `node "$K" press Enter`. `#findPosition` becomes `2 of 12`, and
  `node "$K" count '.commit.findCurrentCommit'` is 1.
- **No match.** Run `node "$K" fill '#findInput' zzznomatch` and wait one second.
  `node "$K" text '#findPosition'` prints `No Results`.
- **Close.** Run `node "$K" press Escape`. `attr .findWidget class` no longer contains `active`.
- **Evidence.** Take `node "$K" shot find-match` with `trail` typed, `node "$K" shot find-none`, and
  `node "$K" aria find-widget --selector '.findWidget'`.

## Gotchas

- `.findMatch` marks highlighted text spans, not rows. One row can hold several, so count rows with
  `.commit:has(.findMatch)`.
- The counter updates after a short debounce. Read it after about a second, not right after `fill`.
- Ctrl+F only works while the commit list has focus. If focus is in VS Code's own UI, VS Code's
  editor find opens instead.
- The scope row reads `Searching loaded commits (32)` and offers `Search full history`
  (`#findStart`). That search goes beyond the loaded commits and is not covered here. The demo's
  history is fully loaded, so it adds no rows. Verifying it needs a repository with more commits
  than `git-keizu.initialLoadCommits`.
