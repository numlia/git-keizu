# Commit details and comparison

The user selects a commit row to open the commit details below it: hash, parents, author,
committer, date, message and changed files. With a second commit selected, the details turn into a
comparison of the two commits. A file in either view opens a diff editor in VS Code.

## Sub-features

- `cdv-open`: a click on a row opens its details.
- `cdv-compare`: Ctrl+click on a second row compares the two commits.
- `cdv-diff`: a click on a changed file opens the VS Code diff editor.
- `cdv-image-diff`: a marked binary image row opens the historical image or image comparison as
  raw committed content.
- `cdv-close`: the details close again.

## How to get to it (user POV)

- Click a commit row.
- Ctrl+click (Cmd+click on macOS) another row while details are open.
- Click a file name in the details' file list. For an image marked as binary in a normal commit,
  this uses the historical image path rather than the text diff path.
- Close with the details' close button or Escape.

## Driving it with keizu.mjs

Preconditions:

- Common prerequisites from the index. The graph is open (`node "$K" open`).

- **Open details.** Run `node "$K" click '.commit:has-text("Add trail difficulty legend")' --position 420,10`,
  then `node "$K" wait '#commitDetails'`.
  - `node "$K" text '#commitDetailsSummary'` contains `Commit: 071dca23612a74d597483d262a7057d1bf20871b`,
    `Author: Mika Sato <mika@example.com>` and the subject.
  - `node "$K" text '#commitDetailsFiles .gitFile' --all` prints `map.ts(+3|-0)`.
- **Compare.** Run `node "$K" click '.commit:has-text("Highlight the selected trail")' --position 420,10 --modifiers Control`.
  - `node "$K" text '#commitDetailsSummary'` reads
    `Displaying all changes from 071dca23… to 4f954200…`.
  - The file list holds `api.ts(+1|-0)`, `map.ts(+3|-0)` and `photos.ts`.
- **Open a diff.** Run `node "$K" click '#commitDetails .gitFile:has-text("map.ts")'`, wait about a
  second, then run `node "$K" text '.tabs-container .tab.active' --in workbench`. It prints
  `map.ts (071dca23 ↔ 4f954200)`.
- **Open an image diff in the binary-image fixture.** Click the commit that updates `image.png`, then
  `#commitDetails .gitFile:has-text("image.png")`. The editor compares the raw committed blobs even
  when the fixture's diff driver makes `git diff --textconv` differ from binary output. Decode both
  visible images and compare position and intrinsic dimensions (old left, new right); do not accept
  tab titles alone. Repeat the same check for `control.png` when judging whether the diff driver is
  the cause. Checksums or content reads of the dirty working copies before and after must match.
- **Single-side images.** An added image opens only its selected-revision path with `vscode.open`;
  a deleted image opens only its first-parent old path. Neither probes the absent side.
- **Close.** Bring the Git Keizu tab back (`node "$K" open`) and run
  `node "$K" click '#commitDetailsClose'`. Then `node "$K" count '#commitDetails'` is 0.
- **Evidence.** Take `node "$K" shot cdv-compare` and
  `node "$K" aria cdv-compare --selector '#commitDetails'` while the comparison is shown. Take
  `node "$K" shot cdv-diff` after the diff opens.

## Gotchas

- The full hashes are fixed by the deterministic demo. If they differ, the demo script changed:
  update this file and do not loosen the check.
- `photos.ts` was added between the two commits. Its entry has the classes `gitFile A`, and it shows
  no `(+n|-n)` count, while `git diff --stat 071dca2 4f95420` counts 2 lines for it. That is how the
  view showed added files on 2026-12-06. If you need to judge it, compare against the release build
  rather than assuming it is a regression.
- Clicking the row centre can hit a ref label and open its menu instead. Keep `--position 420,10`.
- The diff opens in another editor tab and the Git Keizu tab goes to the background. Commands with
  the default `--in view` then fail with `view is not open` until the tab is brought back.
- A textconv driver is deliberate fixture state, not an error. It must not alter the bytes served
  for `git-keizu-image` resources; if both sides report an image load error while the control image
  decodes, capture that as a regression rather than treating the driver as invalid input.
