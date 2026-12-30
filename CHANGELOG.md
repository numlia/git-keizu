# Changelog

All notable changes to Git Keizu will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.14.0] - 2026-12-30

### Added

- **SHA-256 repositories**: You can now open commit details, compare commits, follow file history, and create branches from commits in repositories with 64-character commit IDs. The graph also shows detached worktree labels, and Branch Cleanup can show branch status in these repositories.

### Fixed

- **Long commit IDs**: Commit and parent IDs now wrap in the details panel instead of being cut off when space is limited.

## [1.13.1] - 2026-12-29

This release fixes **Push Tag**, which always pushed to a remote named `origin` ([#177](https://github.com/numlia/git-keizu/issues/177)).

### Fixed

- **Push Tag with a remote not named `origin`**: **Push Tag** always sent the tag to `origin`. It failed in a repository whose remote has another name, and it pushed to `origin` when you meant a different remote. It now shows the tag and its destination in one dialog before anything is sent. With one remote, you confirm the tag and that remote. With several, you choose from a list sorted by name with nothing preselected, and **Push** stays disabled until you pick one. The dialog is the same from a tag label and from the **+N** label list.
- **Only the selected tag is pushed**: The push sends exactly that tag to the remote you confirmed, including when a branch has the same name. `push.followTags` and a push refspec configured for the remote no longer add other refs. Git Keizu reads the remotes again just before pushing. If the remote or the tag is no longer there, or the remotes cannot be read, it stops with an error instead of trying another remote.
- **Push Tag errors**: A repository with no remotes and a remote list that could not be read now show different messages. A push that Git does not confirm for the selected remote is reported as an error. A result that arrives after you opened another dialog or switched repositories no longer closes that dialog. The error appears above the graph with the repository and tag name, and stays until the next full refresh or a successful retry.

## [1.13.0] - 2026-12-14

### Added

- **Image comparison in commit details**: Click a changed image in a commit's file list to see the previous version on the left and that commit's version on the right, without checking anything out. An added or deleted image opens on its own, a renamed image is compared across its old and new paths, and a merge commit is compared with its first parent. This works for PNG, JPEG, GIF, WebP, BMP, and ICO files that Git treats as binary.
- **Where image comparison applies**: Images open from the details of a single commit, in both the folder tree and the flat list. Binary images in stashes, two-commit comparisons, and **Uncommitted Changes** still cannot be opened as a diff. VS Code's built-in Git extension must be enabled, and Git Keizu does not download images stored with Git LFS.

## [1.12.0] - 2026-12-11

### Added

- **Optional file history shortcuts**: Turn off `git-keizu.menu.showFileHistory` to hide **Show File History in Git Keizu** from the editor and Explorer context menus the next time you open them. The setting is on by default and does not affect **Highlight File History** in commit details.

### Fixed

- **File history in Explorer on VS Code 1.74**: **Show File History in Git Keizu** now appears when you right-click a local or remote file in Explorer with the setting enabled. Folders remain excluded.

## [1.11.0] - 2026-12-06

### Added

- **File history from the editor and Explorer**: Right-click in an editor or on a file in Explorer and choose **Show File History in Git Keizu**. Git Keizu traces the file from its worktree’s HEAD and selects the first matching commit in graph order. Press `↑` or `↓` to follow the file across renames.
- **Older or filtered-out file history**: Git Keizu can load an older match or offer to temporarily show history hidden by filters or reachable only from a detached HEAD. It asks before loading more than 20,000 commits. **Exit** returns you to your previous graph view.

### Changed

- **Commit load settings**: `git-keizu.initialLoadCommits` and `git-keizu.loadMoreCommits` accept integers from 1 to 2,147,483,646. Git Keizu rounds existing fractional values down and clamps values outside that range.

### Fixed

- **Missing commits in file history**: File history includes root additions, merges that changed the file, and conversions between a file and a symlink. Git signature display settings and paths that share a name with a revision no longer interfere with the lookup.
- **Linked worktree updates**: The graph picks up changes when a linked worktree’s Git metadata lives outside the workspace. On older Git versions, readable worktrees remain visible when a sibling registration is broken.
- **Graph refresh and Find**: An ordinary refresh can show newly read commits when working-tree status is unavailable. If the commit log itself fails, Find can still search the rows already displayed for the same repository and filters. Results from unread history are discarded until a successful refresh verifies them.

## [1.10.1] - 2026-11-29

This release fixes the file diffs opened from a comparison between a commit and **Uncommitted Changes**, which could show two committed versions instead of your working-tree changes.

### Fixed

- **Comparing a commit with Uncommitted Changes**: The file list showed the working-tree changes, but opening a file could compare two committed versions. The diff now shows the selected commit on the left and the file as last saved on disk on the right, whichever row you select first, and the tab title follows the same order. An added file opens with an empty left side and a deleted file with an empty right side. A renamed file compares its old path in the commit with the saved file at its new path.
- **Saved contents in that comparison**: The right side is a read-only copy taken when the diff opens, so unsaved edits in the file's editor are neither shown nor changed. Save the file and open the diff again to see the new contents. A diff that is already open keeps the contents it captured.
- **Text encoding of the saved side**: The saved side is decoded with the encoding settings that apply to the original file, such as a folder-specific `files.encoding` or encoding guessing. On VS Code 1.100 or later, it also follows an encoding you chose for the open file.

## [1.10.0] - 2026-11-28

### Added

- **Full-history search**: Find searches loaded commits as you type. Choose **Search full history** to include older commits under the current branch, author, and remote settings. Find shows progress and pauses after 1,000 new matches if more history remains. Choose **Continue search** to keep going. Stashes are searchable once loaded.
- **Jump to a match and return**: Use **Next** or **Previous** to load an older match in the graph. Find asks for confirmation the first time a jump would load more than 20,000 commits in a search. Choose **Return to previous position** to restore your scroll position and reopen the original details or comparison if its commits are still in the graph.

### Changed

- **Commit ordering**: Changing the default commit order in VS Code settings updates an open graph that uses the default. An active full-history search ends when its filters or ordering change, or when a refresh detects that its history has changed.
- **Regular expression searches**: Find reports a zero-length match even when the matching commit is offscreen or has yet to load, so the result no longer depends on which rows are visible.

### Fixed

- **Commit comparisons**: If you request the same comparison again while it is loading, a late response from the earlier request can no longer replace the current file list or close the comparison.

## [1.9.0] - 2026-11-23

### Changed

- **Browsing long histories**: As you scroll, the graph draws the visible commit rows and their connecting lines together, including lines whose endpoints are both offscreen. Find, keyboard navigation, and path highlighting still work across all loaded commits.
- **Loading older commits**: Scrolling to the bottom with automatic loading enabled or choosing **Load More Commits** appends the next page in Git order and keeps your reading position. When the history and filters still match, Git Keizu fetches just the additional commits. If a branch moves or a shallow clone gains more history, the graph reloads the requested range. The button disappears when you reach the end, even if the last page is full.

### Fixed

- **Missing commits after an unusual subject**: A carriage return inside a commit subject could cut off the rest of the history. The graph now shows the complete subject and the commits that follow it.
- **Garbled history text**: Commit subjects and author names, including Japanese text, stay readable when Git uses a different log output encoding such as EUC-JP. This also covers stash messages and commit subjects from detached worktrees.
- **Author filters**: Names such as `dependabot[bot]` now match literally regardless of Git's pattern settings. When a Git mailmap changes, the author list and filtered history pick up the corrected names. A background refresh also preserves the boxes you have checked or unchecked in the open Authors menu.
- **Refresh and reopen**: If an automatic refresh overtakes a manual one, the commit table reappears even when the history is unchanged. Reopening the graph keeps the current branch filter and history if a reply from the previous view arrives late. Changes to a commit's displayed date, subject, or author also survive loading the next page.
- **Scroll position and keyboard focus**: Closing Branch Cleanup fills the newly visible rows without moving the graph. When the focused row has scrolled out of view, an unassigned key leaves your place alone. Menu shortcuts still reach the focused commit, branch label, or **+N** list.

## [1.8.0] - 2026-10-28

This release lets you choose where new worktrees go with `git-keizu.worktreePathTemplate` and adds Create Worktree to Branch Cleanup. It also fixes Highlight File History on Git 2.56, where a file's commits from before a rename could be missing.

### Added

- **Branch Cleanup can create a worktree**: Each row's actions include Create Worktree, which opens the same dialog as the branch menu. The button stays visible and is disabled when that branch is already checked out in a worktree, including the main checkout. Show in Graph, Create Worktree, and Delete are icons on one line; the action name appears on hover.

- **Suggested worktree path follows `worktreePathTemplate`**: Create Worktree and Create Worktree Here fill in the path from `git-keizu.worktreePathTemplate`. The default `${repoPath}/../${repoName}-${branch}` still places the worktree beside the repository. `${repoPath}` and `${repoName}` are the main worktree, including when the graph is open on a linked worktree, so `${repoPath}/.worktrees/${branch}` does not nest another worktree directory inside the checkout you have open. The remaining expansion matches [Better Worktrees](https://github.com/shivanshthapliyal/vscode-better-worktrees): `${branch}` is one directory, a leading `~` is the home directory, a relative template resolves against the main worktree, an unknown placeholder is left as written, including names such as `constructor`, and a blank setting uses the default. The suggestion stays editable. Changing the setting updates an open graph, and Create Worktree Here keeps updating the path as the branch name is typed until the path is edited. On Windows, a drive path without a root is resolved to an absolute path.

### Fixed

- **Highlight File History keeps the commits from before a rename on Git 2.56**: With Git 2.56, when a file was renamed on a branch that was then merged without Git detecting the rename, Highlight File History stopped at the rename and left out every earlier commit of the file. It now follows the file to its earlier path on every Git version, through any number of renames.

## [1.7.1] - 2026-10-17

This release makes the **+N** label list behave like the row for checkouts: double-clicking a branch in the list now checks it out, exactly as double-clicking the same label in the row does.

### Fixed

- **Double-clicking a branch in the +N list checks it out**: When a commit had more labels than fit in its row and a branch was folded into the **+N** list, double-clicking that branch in the list did nothing, while the same label in the row checked the branch out. The list now runs the same checkout as the row: a local branch is checked out at once, a remote branch — on its own or shown next to a local branch — first asks for the local branch name, and tag, stash, and worktree labels still check out nothing. The list stays open while the checkout starts and closes when the graph refreshes afterwards; a single click, a right-click, `ENTER`, and `SPACE` on a listed label work as before.

## [1.7.0] - 2026-10-08

This release makes the whole graph view usable from the keyboard: you can move through commits without opening their details, open any label's context menu, and reach every toolbar, Find, commit details, file, dialog, and panel control with `TAB`, `ENTER`, and `SPACE`. Focus returns to where you started after a menu, list, or dialog closes, and the focused control and the current row are always marked on screen.

### Added

- **Move through the commit table from the keyboard**: In the commit table, `TAB` now stops only at the current row, marked with a ▸ at the start of the row, followed by that row's labels and **+N** badge, and `TAB` returns to that row after you leave the table. `↑` / `↓` move the current row even when no commit details are open; while one commit's details are open, the details follow the move. `SHIFT + ↑` / `↓` move only the current row and leave the open details and any comparison unchanged, so you can move to a second commit and press `CTRL/CMD + ENTER` to compare it. `ENTER` opens the current row's details, ending a comparison if one is open, and `CTRL/CMD + ENTER` does the same as `CTRL/CMD + click`. `CTRL/CMD + ↑` / `↓` and `CTRL/CMD + SHIFT + ↑` / `↓` follow the first or alternative child and parent from the current row. While two commits are compared, `↑` / `↓` move only the current row. The keys never wrap at the ends or load more commits, and Highlight File History keeps its own `↑` / `↓` behavior.
- **Open context menus and label lists from the keyboard**: Press `CONTEXT MENU` or `SHIFT + F10` on a commit, the uncommitted changes row, a branch, tag, stash, or worktree label, a file, or the table header to open the same menu as a right-click. On a label, `ENTER` or `SPACE` also opens its menu; double-click still checks out a branch. In a menu, `↑` / `↓` skip headings and separators, `HOME` / `END` jump to the first or last item, `ENTER` or `SPACE` runs an item once, `→` opens a submenu, and `←` or `ESC` closes only the submenu. A **+N** badge opens its label list with `ENTER` or `SPACE`, where `↑` / `↓`, `HOME`, and `END` move between labels and `ESC` returns to the badge.
- **Every control is reachable with `TAB`**: The toolbar, Find, the commit details (parent links, close, file view toggle, folders, and each file's diff, **Open File**, and **Highlight File History** actions), Branch Cleanup, the file history and path highlight bars, and dialog buttons are now standard buttons that `ENTER` and `SPACE` activate. File actions that appeared only on hover are shown while a file row has focus. Dropdowns open with `ENTER`, `SPACE`, or `↓` and filter as you type; `↑` / `↓` move between options, `ENTER` selects or applies, `SPACE` toggles an option in a multi-select, and `ESC` cancels. Dialogs keep `TAB` inside the dialog, start on the first input or on the cancel button, and close with `ESC` without closing anything behind them.
- **Focus is shown and returned**: The focused control has a 2px outline in the theme's focus color in light, dark, and high contrast themes. Closing a menu, list, dropdown, Find, or dialog from the keyboard, or finishing its action, returns focus to the control that opened it, or to its row when that control is gone; focus also survives graph refreshes and loading more commits. Controls and rows have names for screen readers in English and Japanese, including whether a row is the current row, has its details open, or is part of a comparison, and loading results and empty results are announced politely.

### Changed

- **Keyboard shortcuts apply where the graph has focus**: The configurable Find, Refresh, Scroll to HEAD, and Scroll to Stash shortcuts now run only while focus is on a commit row, a label, or the graph background, so the toolbar, inputs, and panels keep those keys for their own use.
- **`ESC` closes on key press, one layer at a time**: `ESC` now acts when the key is pressed rather than released, and each press closes only one item in the existing order, so cancelling a dropdown no longer also closes Find or the commit details behind it. Keys used to confirm IME composition and held-down repeats no longer run `ENTER`, `SPACE`, or `ESC` actions.

### Fixed

- **Cancelling a comparison shows the original commit again**: Cancelling a comparison with `CTRL/CMD + click` or `CTRL/CMD + ENTER` on the compared commit left the commit details with an empty summary and the comparison's file list. The details of the commit you started from are now loaded again.

## [1.6.0] - 2026-10-03

This release lets you follow how a commit or branch connects through the graph: **Highlight path** draws the chosen path with thicker lines and outlined commits while the rest of the graph fades, so a merge's parents or a branch's whole history stand out from the lines around them.

### Added

- **Highlight path**: Right-click a commit and choose **Highlight path** to highlight its **Direct parents and children**, its **Ancestors and descendants**, or its **First-parent ancestors**; right-click a local or remote branch label, including one in a **+N** list, to highlight its **All ancestors** or **First-parent ancestors**. The selected lines are drawn thicker, each commit on the path gets an outline in the theme's focus color, and unrelated lines fade, so the path can be followed by line width and outline rather than color in light, dark, and high contrast themes. Commit text, row backgrounds, the HEAD marker, and the stash marker stay as they are. A bar above the graph shows the target name (the subject for a commit), its short hash with the full hash in a tooltip, a **Mode** selector for switching modes, and **Clear path highlight**; its controls can be reached with the keyboard, long names wrap, and the clear button stays visible in a narrow view. Only one target is highlighted at a time, and a branch is pinned to the commit it pointed to when you chose it, marked **Branch at selection**. The highlight is recalculated when the graph refreshes, loads more commits, or changes its filter or order; if the target is no longer loaded, the bar shows **Target is outside loaded history** until it comes back. Only loaded history is followed, so where a path reaches a parent that is not loaded yet, the loaded commit is marked with an unfilled square and the pairs are listed under **Outside loaded history**, without guessing what lies beyond. Highlight File History can be used at the same time: the selected path stays visible over its dimming, and clearing either highlight keeps the other. Highlighting never runs Git or changes the scroll position, filters, search, or open commit details.

## [1.5.1] - 2026-09-29

This release changes nothing about how the extension behaves. It republishes the marketplace listing so that it picks up the refreshed README.

### Changed

- **The README shows what Git Keizu does at a glance**: The README now opens with an animated walkthrough — inspecting a commit, comparing two commits, and creating a worktree from a branch label — followed by a short "Why Git Keizu" summary of what sets it apart: worktrees managed from the graph, Highlight File History, Branch Cleanup with explained deletion errors, and a graph that stays out of your way. Getting Started now suggests four things to try once the graph is open, and every screenshot in Highlights has been retaken from the current version, adding an animation of Highlight File History and screenshots of Branch Cleanup and the branch deletion explanation. Marketplace listings render the README bundled inside the extension package, so this release is what makes the refreshed README visible on the Marketplace and Open VSX pages.

## [1.5.0] - 2026-09-29

This release makes cleaning up worktrees quicker: once you have removed one, **Remove Worktree...** appears in the **Recent** section of the next worktree label's context menu. It also keeps error dialogs open when the graph refreshes, so the branch deletion error after a worktree removal no longer disappears before you can read it.

### Added

- **Remove Worktree in Recent actions**: Confirming **Remove Worktree...** on a branch label (under **More...**) or on a detached-HEAD worktree label now records it in the **Recent** section at the top of the context menu, so the next worktree can be removed without opening **More...**. Choosing it from **Recent** opens the usual confirmation for the worktree you right-clicked, with its own path and branch name; the previous target is never reused, and nothing is removed until you confirm. The action is recorded when the confirmation is accepted, before Git runs, so it stays in **Recent** even if Git refuses the removal or only the branch deletion fails. With **Also delete branch** checked, only **Remove Worktree...** is added and **Delete Branch...** is not. Labels that offer no removal, such as the checked-out branch, the main worktree, and branches without a worktree, do not show it. As with other recent actions, the removal is recorded even while `git-keizu.menu.showRecentActions` is off.

### Fixed

- **Error dialogs no longer vanish when the graph refreshes**: After removing a worktree with **Also delete branch** checked, the **Unable to Delete Branch** error (for example for an unmerged branch) appeared only for a moment, because the graph refresh that follows the removal closed every open dialog. Error dialogs now stay open through background refreshes until you dismiss them, press `ESC`, or open another dialog; confirmation and input dialogs and context menus still close when the graph changes. The **Unable to Pull** error, which is also shown while the graph refreshes, stays open in the same way.

## [1.4.0] - 2026-09-28

This release lets you walk a file's history from the keyboard: while **Highlight File History** is active, `↑` / `↓` step through the highlighted commits only, opening each one's details, and `ESC` leaves the highlight after first closing any open commit details.

### Added

- **Arrow keys move between highlighted commits**: While **Highlight File History** is active, `↑` / `↓` move to the previous or next matching commit in the table, skipping the dimmed commits in between. Each move marks the destination as the current match, updates the position shown on the file history bar (such as **3 of 12**), scrolls the commit into view, and opens its details with the file's row highlighted, just as clicking the commit does. The keys also work right after the highlight starts, when no commit details are open. If the details of a dimmed commit are open, a key press moves to the nearest matching commit in that direction. Only matching commits that are already loaded are visited; the keys stop at the first and last of them instead of wrapping around, and pressing `↓` at the end does not load more commits. When scrolling loads more commits, the new matches can then be reached with `↓`. While the highlight is active, `CTRL/CMD + ↑` / `↓` and `CTRL/CMD + SHIFT + ↑` / `↓` do nothing, so they cannot jump to a commit outside the history.
- **`ESC` ends Highlight File History**: After commit details are closed, pressing `ESC` again ends the file history with the same restore as its **Exit** button, returning to the commit details and scroll position from before the highlight started. While a file history is still loading, `ESC` cancels it. Items that `ESC` already closed keep their order, so open commit details are closed first, one press at a time.

### Changed

- **Previous match and Next match stop at the ends**: The buttons on the file history bar no longer wrap from the last match to the first or from the first to the last. Wrapping to the end used to trigger loading more commits, so the "last" match was not really the last one. The buttons now stop at the first and last loaded match, and with a single match they do nothing. As before, they highlight and scroll to the commit without opening its details.
- **Arrow keys wait while a file history is loading**: While a file history is being loaded, the arrow keys no longer move between commits, even when commit details are open. This applies both to starting a highlight and to switching it to another file. Moving resumes once the history has loaded, and other shortcuts such as Find keep working.

## [1.3.2] - 2026-09-27

This release makes every file in a commit's details readable to the end: long or deeply nested file rows now scroll sideways instead of being cut off, so their change counts and row actions are always within reach.

### Fixed

- **Long file rows in commit details are no longer cut off**: A file row that did not fit the width of the file list, such as a file several folders deep or one with a long name, was truncated with an ellipsis, hiding the rest of its change count (for example `(+91 | -123)` shown as `(+91 |...`) and the **Open File** and **Highlight File History** icons. The file list now scrolls horizontally when its content is wider than the list, so every file and folder row stays on one line and can be scrolled to its last icon, in both the folder tree and the flat list. The row actions still appear only on hover, and the history highlight of a file row extends to its last icon. A list whose rows all fit, an empty list, and long names inside a collapsed folder do not add horizontal scrolling, and the width of the commit summary is unchanged.

### Changed

- **The tree/list toggle sits below the close button**: The button that switches commit files between the folder tree and the flat list has moved from the top right of the file list to just below the close button of the commit details. It no longer scrolls with the files in either direction and does not take up a row of the list. The note shown in Highlight File History when a commit's change to the file is not part of its diff against the first parent now appears at the top of the file list and scrolls with the files.

## [1.3.1] - 2026-09-25

This release lets you act on a stash directly from its label: right-clicking the label now opens the stash menu, so you no longer have to aim for another part of the row.

### Fixed

- **Right-clicking a stash label opens the stash menu**: Right-clicking the icon, the text, or the padding of a stash label, whether in the commit row or in the **+N** list, did not open the stash menu; it was only available from the rest of the row. The label now opens the same menu as the row — **Apply**, **Pop**, **More** (**Create Branch**, **Drop**), **Copy Name**, and **Copy Hash** — with the same confirmations, and it always acts on the stash whose label was clicked. From the **+N** list the menu is shown once, and the list stays open while the menu is in use; closing the list closes the menu without running anything, while a confirmation dialog that is already open can still be confirmed or cancelled afterwards. If the stash behind a label can no longer be found in the loaded history, no menu is shown. Left-clicking and double-clicking a stash label, and right-clicking any other label, work as before.

## [1.3.0] - 2026-09-24

This release keeps every label on a busy commit reachable: when a commit carries more branches, worktrees, remotes, tags, or stash labels than fit in its row, the ones that do not fit are folded into a **+N** badge that opens the rest in a list, so several worktrees on the same commit no longer disappear off the end of the row.

### Added

- **Labels that do not fit are folded into a +N badge**: Labels on a commit row now take at most 60% of the space available in the Description column, leaving at least 40% for the commit message. When they need more, the labels are kept in their usual order from the start, the ones at the end that do not fit are hidden, and a **+N** badge showing how many are hidden is placed after the last visible label; the badge itself is never cut off. A combined local and remote label such as `main | origin` counts as one label, and a long label is never shortened or skipped over — if even the first label does not fit, all labels are folded into **+N**. Rows whose labels already fit look exactly as before, and the row height and the graph are unchanged. The fold is recalculated when the column or window is resized, the zoom or font changes, and when the graph is refreshed or more commits are loaded, so widening the column shows more labels and removes **+N** once everything fits.
- **Hidden labels open in a list with the same right-click actions**: Clicking **+N** opens a list below it with the hidden labels, one per line, in their original order and with their usual look. Right-clicking a label in the list shows the same context menu as the same label in the row, including the remote part of a combined label, and the list stays open while the menu is in use. Clicking **+N** does not select the commit or open its details, and clicking or double-clicking a label in the list does not check anything out. The list closes when you click outside it, click the same **+N** again, press Esc (after any open menu or dialog, one at a time), scroll the graph, or when the graph is redrawn; a background refresh that changes nothing leaves it open. Long names and long lists scroll inside the list, which is kept within the window.
- **Find highlights matches in hidden labels**: When a search term matches a label that is folded away, the row's **+N** badge is highlighted, and the matching text is marked when you open the list. The number on the badge still counts all hidden labels, the list is not opened automatically, and search results, their count, and navigation are unchanged. Changing or clearing the search updates the badge and an open list immediately.

### Changed

- **The Description column keeps a minimum width**: So that **+N** and part of the commit message always stay visible, the Description column can no longer be dragged, restored from a saved layout, or squeezed by a narrow window below the width those need. When the window is too narrow for all columns at that width, the graph and table scroll horizontally together instead of cutting the column off. Saved column widths are not overwritten by this adjustment.

## [1.2.0] - 2026-09-18

This release makes detached HEAD worktrees actionable: the worktree labels introduced in 0.9.0 now open a context menu, so a throwaway worktree can be opened, revealed, or removed from the graph instead of from a terminal.

### Added

- **Context menu on detached worktree labels**: Right-clicking the label of a detached-HEAD worktree now shows **Open in New Window**, **Reveal in File Manager**, **Open Terminal Here**, **Copy Worktree Path**, and **Remove Worktree...** — the same path-based actions available on branch-based worktrees. Recent actions are recorded and offered at the top of the menu in the same way as for other labels. **Remove Worktree...** asks for confirmation and then runs `git worktree remove` once, without `--force`: a worktree that still contains modified or untracked files, or is locked, is left in place and Git's reason is shown in the existing **Unable to Remove Worktree** dialog. Because a detached worktree has no branch, the menu never offers to delete one. The label itself is unchanged — double-click still performs no checkout.

## [1.1.3] - 2026-09-13

This release makes Highlight File History reachable from the file row itself, so the action is visible where you are already looking instead of only inside the right-click menu.

### Changed

- **Highlight File History can be started from the file row**: Hovering a file in a commit's details now shows a history icon next to **Open File**, which starts Highlight File History for that file — the same action, with the same result, as the context-menu entry. The icon appears only on rows where the action can actually run: not for uncommitted changes, stash entries, or a two-commit comparison, and only for added, modified, deleted, and renamed files. A deleted file shows the history icon on its own, since **Open File** does not apply to it. Both the folder tree and the flat list show the icon, and it keeps working after switching between them. If a two-commit comparison is started while an icon is still on screen, clicking it does nothing until the file list is redrawn, rather than starting a history that the comparison does not allow. The context menu is unchanged.

## [1.1.2] - 2026-09-12

This release makes Git Keizu work in a folder that is not itself a Git repository but contains several repositories side by side, such as a parent folder holding a few projects opened as one workspace.

### Fixed

- **The graph opens from the Source Control buttons in a multi-repository folder**: When VS Code listed several repositories under one workspace folder, every Git Keizu button in the Source Control view showed **Unable to load Git Keizu** instead of the graph (#49). The repository behind the pressed button was not registered before the view was first rendered, so the view saw no repositories at all. The button's repository is now registered before the panel is created or revealed, the graph opens with that repository selected, and the command palette and the repository dropdown work in the same folder. When several buttons are pressed in quick succession the most recently pressed repository ends up selected, and a view closed while a button press is still being processed is not reopened.

### Changed

- **Repositories directly under the workspace folder are discovered by default**: The default of `git-keizu.maxDepthOfRepoSearch` is now `1` instead of `0`, so a workspace whose root folder is not a repository lists the repositories one level below it in the repository dropdown as soon as the startup scan finishes. A root folder that is itself a repository is unaffected, and an explicit value in your settings is still respected. Repositories nested deeper than one level still need a higher value or can be opened from their Source Control button.

## [1.1.1] - 2026-09-12

This release fixes a hang that left the view on the loading spinner whenever a detached-HEAD worktree was checked out on a commit newer than the loaded history.

### Fixed

- **View no longer hangs on a detached worktree checked out above the loaded history**: Since 0.9.0 the HEAD of a detached-HEAD worktree is shown in the graph even when it lies outside the loaded history. When that HEAD was a child of a loaded commit — for example an unmerged pull request commit checked out on top of `main` — the pinned row was placed after its parent, and the graph layout never finished, so the view stayed on **Loading ...** with no error. Pinned rows are now placed directly before their parent, so the commit appears above `main` as expected. When two detached worktrees are stacked on each other outside the loaded history, the child is likewise kept above its parent regardless of the order Git reports them in. As a safety net, the graph layout now also finishes on any input where a parent precedes its child instead of looping forever.

## [1.1.0] - 2026-09-12

This release adds File History highlighting — pick a file in a commit's details and see every commit in that file's history, renames and merges included, highlighted on the graph you already have — and makes switching back to the Git Keizu tab instant by keeping the view alive while it is hidden.

### Added

- **Highlight File History**: Right-click a file in the details of a normal commit and choose **Highlight File History**. Git Keizu follows that file backwards from the selected commit — through renames, and including the merges that touched it — and highlights the matching commits on the existing graph. No rows are removed and the branch topology is unchanged; commits outside the file's history are dimmed instead. A bar above the graph shows the file path and your position among the highlighted commits, with **Previous** and **Next** buttons that wrap around and centre the commit, and an **Exit** button that restores the commit details and scroll position you started from. Selecting a highlighted commit opens its details as usual with the file's row at that point in history highlighted; when a merge's change to the file is not part of its diff against the first parent, the details say so instead of showing a row. The history only covers commits older than the selected one and tracks a single file at a time. A file that was deleted and later recreated under the same path is treated as a new history, so the older unrelated commits are not highlighted. The action is not offered for uncommitted changes, stash entries, or a two-commit comparison, and the mode ends when you exit it, switch repository, open Find, or the selected commit leaves the loaded history.
- **The view stays alive while its tab is hidden**: A new `git-keizu.retainContextWhenHidden` setting (default on) keeps the Git Keizu webview alive when its tab moves to the background — for example while a diff opened from the graph is in front. Switching back previously rebuilt the whole page and re-rendered the graph before anything appeared; it now shows the graph immediately and only refreshes its data in the background. If a Git Keizu setting changed, or the workspace went from having repositories to none (or back) in the meantime, the view is rebuilt on return so the change takes effect, and repositories discovered while the tab was hidden appear in the repository dropdown. Turn the setting off to return to the previous behaviour and memory footprint.

### Fixed

- **No redundant re-render after the view is restored from its saved state**: When the view is rebuilt from its saved state — on every tab switch before this release, and now only with `retainContextWhenHidden` off — its first background refresh always re-rendered the entire graph, because worktree information was not part of the saved state and so never matched the fresh result. Worktrees are now saved with the rest of the state, and the graph is left untouched when nothing has changed.

## [1.0.0] - 2026-08-30

This release marks Git Keizu as a stable release. Git Keizu does not aim to reproduce everything Git can do — it deliberately carries only the operations that belong in a history graph, and leaves out the rest. That scope is now settled, and this release begins adding capabilities the upstream project does not have, starting with Branch Cleanup: a panel that gathers the facts needed to decide whether a local branch can be deleted.

### Added

- **Branch Cleanup panel**: A new toolbar button opens a temporary panel above the graph listing every local branch in the repository, each with the facts needed to judge whether it is still needed: whether it is an ancestor of a comparison branch, how many commits it is ahead and behind that branch, whether its tree differs from the comparison branch's, its upstream state (not set, present, or gone), whether a worktree is using it, and its last commit date. The comparison branch is chosen from a dropdown; left on Automatic, it resolves to the branch `origin/HEAD` points at, then a local `main`, then `master`, then the current branch, and the dropdown shows which branch the automatic choice landed on. No single safe-or-unsafe verdict is given: the facts are shown side by side and the decision stays with you. The panel is closed by default, runs no Git commands until it is opened, and refreshes together with the graph while open.
- **Acting on a branch from the panel**: Each row offers **Show in Graph**, which filters the graph to that branch alone and scrolls to its tip, and **Delete...**, which opens the existing branch delete dialog — including its remote-deletion checkbox — with Force Delete off by default. Nothing is deleted automatically and no branch is deleted in bulk; every deletion still goes through that dialog one branch at a time. The delete action is not offered for the current branch, a branch a worktree is using, the branch selected for comparison, a row where any fact could not be determined, or while a refresh is in flight.
- **Partial results instead of a blank panel**: When a comparison fails for one branch, only that row's ancestry and ahead/behind values are reported as unknown; when the worktree lookup fails, only the worktree column is. The panel reports a load failure as a whole only when the branch list itself cannot be read, and the graph behind it is left untouched. When no comparison branch can be resolved — a detached HEAD with no `main` or `master`, or a repository with no commits yet — the comparison columns say so rather than guessing.

### Changed

- **The "not fully merged" explanation now names the reference Git actually checks**: The explanation shown when a normal branch deletion is rejected previously said Git could not confirm the branch was merged into "its upstream branch or the current branch", which reads as though the current branch were an alternative even when an upstream is configured. It now states that Git checks the upstream branch, and the current branch only when no upstream is configured. The explanation also notes that a deletion opened from Branch Cleanup can be rejected even though the panel shows the branch as merged, because the panel's comparison branch and the reference Git checks are not necessarily the same. The guidance about confirming the branch before enabling Force Delete, the collapsible original Git output, and the conditions under which the explanation appears are unchanged.

## [0.10.1] - 2026-08-25

This release fixes the overlay stacking order in the graph view: dialogs now always appear in front of the find widget instead of being partially hidden behind it.

### Fixed

- **Dialogs are no longer hidden behind the find widget**: Opening any dialog — error, confirmation, input, checkbox, or select — while the find widget was open previously rendered the find widget on top, covering part of the dialog title and leaving the find controls clickable. Dialogs now render above the find widget and the scroll shadow, and while a dialog is open, pointer clicks on the find widget are blocked just like on the rest of the view. Closing the dialog restores the find widget exactly as it was: its visibility, search text, current match position, and options are untouched.

## [0.10.0] - 2026-08-23

This release explains the "not fully merged" error when deleting a branch: instead of showing only the raw Git output, the error dialog now describes why the error occurs — including after squash merges and rebases — and what to verify before force-deleting, in English and Japanese.

### Added

- **Branch deletion explains "not fully merged" errors**: When a normal (non-force) branch deletion fails because Git could not confirm the branch is fully merged into its upstream or the current branch, the error dialog now shows a localized explanation instead of only the raw Git output. It summarises what Git could not confirm, explains why the error appears even when the changes were already incorporated — squash merges and rebases do not connect the original commits, and the same error also appears when unmerged commits genuinely remain — and lists what to check before enabling Force Delete in the delete dialog. The dialog never claims the branch is safe to delete, adds no new buttons, runs no extra Git commands, and Force Delete stays off by default.

### Changed

- **The original Git output moves into a collapsible section for this error**: For the explained error only, the full Git output is preserved verbatim — line breaks included — under an initially collapsed "Original Git output" section below the explanation. Only this exact, case-sensitive error message is recognised: any other deletion error, localized Git output, or the same text arriving from a different operation (such as removing a worktree) keeps the existing always-expanded raw display unchanged.

## [0.9.1] - 2026-08-09

This release changes nothing about how the extension behaves. It republishes the marketplace listing so that it picks up the rewritten README, and adds the changelog to the extension package.

### Changed

- **The README now leads with how to get started**: The README opens with a Getting Started section showing the two ways to open Git Keizu — the Source Control view and the Command Palette — with a screenshot of the Source Control entry point, and explains that the Status Bar item only appears once the extension has activated and detected a repository. The exhaustive feature list has been replaced with workflow-oriented Highlights, requirements now come before reference material, and the commands and settings tables are grouped under a single Reference section. Marketplace listings render the README bundled inside the extension package, so this release is what makes the rewrite visible on the Marketplace and Open VSX pages.
- **The changelog is included in the extension package**: `CHANGELOG.md` was missing from the package, leaving the Changelog tab of the marketplace listing empty. It is now bundled, so release notes can be read directly from the marketplace page and from the installed extension.

## [0.9.0] - 2026-08-08

This release makes detached HEAD worktrees visible: worktrees created without a branch — such as the throwaway worktrees AI coding tools create with `git worktree add <path> <commit>` — now appear in the graph, stay visible even when their commit is unreachable from any branch, and keep the graph up to date automatically as they come and go.

### Added

- **Detached HEAD worktrees are shown in the graph**: A worktree checked out directly at a commit (no branch) now displays a worktree label — the worktree icon plus the directory name, with the full path in the tooltip — on its HEAD commit row. Previously such worktrees were invisible: only branch-based worktrees got a label. Multiple detached worktrees pointing at the same commit each get their own label, ordered by path. The labels are display-only: they open no branch context menu and double-click performs no checkout, so a detached worktree can never be mistaken for a branch. When the repository's main worktree is itself in detached HEAD state, it is not given an extra label — the existing HEAD indicator already marks it.
- **Unreachable worktree HEADs are pinned into view**: When a detached worktree's HEAD commit cannot be reached from any branch or tag, or is older than the loaded commit window, the commit is now fetched separately and appended at the bottom of the graph so the worktree is always visible. The normal history is untouched — commit count, ordering, and "Load More" behave exactly as before, and the pinned commit is shown even when a branch filter is active. The author filter still applies: a pinned commit whose author does not match the filter stays hidden. If this extra lookup fails, the graph simply renders without the pinned commit instead of failing the whole load.
- **Worktree changes refresh the graph automatically**: Creating or removing a worktree and moving a worktree's HEAD (e.g. `git checkout` inside it) now trigger the same debounced auto refresh as other Git operations, by watching the `worktrees/` area of the Git directory. No manual Refresh needed to see worktrees appear and disappear.

## [0.8.4] - 2026-08-07

This release makes remote branch checkout usable when the local branch is simply out of date: checking out a remote branch into a same-named existing local branch now performs a checkout followed by an explicit pull.

### Changed

- **Remote branch checkout now updates a same-named existing local branch**: Checking out `origin/main` while a local `main` already existed previously stopped with "A branch with this name already exists." and changed nothing, leaving no way to bring the stale local branch up to date from the graph. When the entered local branch name is exactly the remote branch name, Git Keizu now checks that branch out and then runs `git pull <remote> <branch>` against the remote branch you right-clicked — the same result as checking out the old local branch and pulling manually. The branch reference is still never force-moved (`git checkout -B` remains unused), and the branch's upstream configuration (`branch.<name>.remote` / `branch.<name>.merge`) is neither consulted nor modified, so a branch tracking a different remote is not silently re-pointed. Entering a _different_ existing branch name (e.g. `develop` for `origin/main`) is still refused so history cannot be mixed in by mistake, names that differ only in letter case are not treated as the same branch, and an unused name still creates a tracking branch with `git checkout --track -b`.
- **Checkout dialog explains what will happen**: The remote branch checkout dialog no longer says only that a new branch will be created — it now states that entering an existing branch of the same name checks it out and pulls the selected remote branch, in both English and Japanese.
- **The selected remote is verified before anything runs**: On the same-name update path, the remote name is sent to the extension host as a separate value, validated so it can never be read as a git option, and checked against the repository's registered remotes before checkout. A remote that is no longer registered (e.g. removed after the graph was drawn) is reported with a dedicated message and runs no git command; a failure to list the remotes is reported as the usual git error. The new-branch path performs no remote lookup, exactly as before.
- **A failed pull is distinguished from a failed checkout**: If the checkout succeeds but the pull fails (conflict, disconnection, authentication failure, non-fast-forward, …), the graph is redrawn to match the repository's actual state — the checked-out branch is marked as current — and the git output is then shown under the "Unable to Pull" title instead of a checkout error. No automatic `reset`, `merge --abort`, or checkout back to the previous branch is performed, so a conflicted intermediate state is left intact for you to resolve. If the checkout itself fails, the pull is not attempted at all.

## [0.8.3] - 2026-08-04

This release makes remote branch checkout and Push safe: Git Keizu no longer moves existing branch references or rewrites upstream tracking as a side effect of these two actions.

### Fixed

- **Remote branch checkout no longer repoints an existing local branch**: Checking out a remote branch and entering a local branch name that already exists previously moved that branch's reference to the remote commit (via `git checkout -B`), which could leave commits that only existed on the branch hard to reach. Checkout is now a strictly safe creation: if the entered name is already taken, a message says the branch already exists and nothing is changed; only unused names create a branch (`git checkout --track -b`). Tracking is set explicitly, so the new branch follows its remote branch even when `branch.autoSetupMerge` is disabled.
- **Push no longer rewrites the upstream to `origin`**: Pushing the current branch previously always ran `git push --set-upstream origin HEAD`, silently switching branches that tracked a different remote over to `origin`. When an upstream is configured, the push now explicitly targets that remote and branch (`git push <remote> <local-branch>:<upstream-branch>`), so only the current branch is pushed — regardless of the `push.default` setting or a local/upstream name mismatch — and the tracking configuration is left untouched.
- **Branch and remote names are validated before git runs**: The extension host now validates the local branch name and remote tracking ref for checkout, and the selected remote name for Push, before any git command is spawned — invalid input (such as names starting with `-`) is rejected with an error and can never be interpreted as a git option.
- **Graph redraws reliably after a checkout, without a jarring reload**: Completing a checkout now always redraws the graph so the checked-out branch highlight is updated immediately — previously the redraw could be skipped when the commit data looked unchanged, leaving the old branch marked as current. The redraw happens in place without flashing the loading screen, and an open commit details panel or 2-commit comparison stays open as long as its commits are still in the graph (it closes only when a commit is no longer present). The redraw is also preserved when the checkout completes while another load is in flight.

### Added

- **Remote selection when pushing without an upstream**: If the current branch has no upstream (including detached HEAD), a dialog now lists the repository's registered remotes in alphabetical order, with `origin` preselected when present, and runs `git push --set-upstream` only after you confirm a choice. Repositories whose only remotes are not named `origin` can now push, which previously failed. Cancelling the dialog runs no git command and changes no configuration, and if the repository has no remotes at all, a message says so instead of attempting the push.

## [0.8.2] - 2026-07-19

This release fixes 15 defects confirmed in a follow-up audit of the extension host and webview (1 high, 3 medium, 11 low), covering activation robustness, error reporting, keyboard handling, git output parsing, resource lifecycles, and webview state.

### Fixed

- **Setting `git.path` to an array no longer crashes the extension**: VS Code's `git.path` setting officially accepts a list of candidate paths, but Git Keizu treated it as a single string and failed during activation with a `TypeError`, leaving the extension entirely unusable. Candidates are now probed in order with `git --version` and the first working executable is used; if none works, the extension falls back to `git` on the PATH and shows the usual "Git not found" experience.
- **Worktree "Open in New Window" and "Reveal in File Manager" failures are now reported**: When these actions failed (e.g. the worktree path no longer exists), the error was silently discarded and nothing happened. An error dialog with the git output is now shown, in both English and Japanese.
- **Arrow keys are no longer hijacked while typing**: With a commit's details open, pressing ArrowUp/ArrowDown inside the search box, a dialog input, or a dropdown filter no longer switches to another commit behind the scenes — the caret moves within the input as expected. Arrow navigation on the graph itself and shortcuts like Ctrl/Cmd+F while typing are unaffected.
- **Empty or fully invalid `graphColours` falls back to the default palette**: Setting `git-keizu.graphColours` to `[]` or to only invalid values previously produced `undefined` stroke/fill colours and broke the graph rendering; the default 12 colours are now used instead. A mix of valid and invalid values still keeps just the valid ones.
- **Removing a workspace folder during startup no longer breaks the view**: A folder removed while the extension was still scanning for repositories caused an internal exception that left the repository list stale; folder watcher start/stop is now idempotent and the view updates correctly.
- **"Also delete branch" checkbox no longer garbles branch names**: In the Remove Worktree dialog, branch names containing `/` or `&` (e.g. `feature/login`) were double-escaped and displayed as `feature&#x2F;login`; they now render correctly.
- **Untracked files with special characters display and open correctly**: Untracked file names containing quotes, tabs, newlines, or backslashes appeared mangled (e.g. `"tab\tname.txt"`) in the uncommitted changes view and could not be opened; they are now read with NUL-separated output and shown verbatim.
- **Cherry Pick / Revert works on root commits**: Right-clicking the repository's first commit no longer shows an empty parent-selection dropdown that always failed — root commits now use the normal single-parent flow. Merge commits keep their parent selector.
- **Tab characters in file names no longer drop change counts**: A file name containing a tab caused the additions/deletions of every subsequent file in the commit details to be lost; the numstat parser now preserves the full path and a malformed record only affects its own file.
- **Rename Branch validates the new name**: Renaming a branch to a name starting with `-` (e.g. `-D`) is now rejected upfront with "Invalid ref name." — consistent with Create Branch and Add Tag — instead of surfacing a confusing git usage error.
- **Extension shutdown no longer leaks resources**: The diff document provider and the avatar manager are now disposed with the extension, so event subscriptions are released and the periodic avatar fetch timer can no longer keep running (or re-create itself via retries) after the extension is deactivated.
- **Stash search matches what is displayed**: Searching for `@{0}` now matches and highlights the stash row. Previously the search matched the full internal selector (`stash@{0}`), so searching `stash` counted hits without any visible highlight; the hidden `stash` prefix is no longer searchable.
- **"Open commit details on match" search toggle is remembered**: The toggle in the search bar no longer resets to off every time the tab is switched or the view is restored.
- **Repository paths containing `</script>` no longer break the view**: JSON embedded in the webview bootstrap script now escapes `<`, so such a path can no longer terminate the script element and leave the view blank (script execution was already blocked by the CSP nonce).

## [0.8.1] - 2026-07-14

### Fixed

- **Checkbox labels now clickable in multi-input dialogs**: In dialogs that combine a checkbox with other inputs (Merge, Delete Branch, Rename Branch, Create/Remove Worktree, Stash, and other `commitMenu` actions), clicking the checkbox's label text now toggles the checkbox — previously only the small 15x15px checkbox icon itself was clickable, since the label text was rendered as plain text instead of an associated `<label>` element.

## [0.8.0] - 2026-07-04

This release is a codebase-wide correctness and robustness pass: 32 defects found in a full audit of the extension host and webview were fixed (2 high, 13 medium, 17 low), covering security, Windows regressions, multibyte handling, avatar reliability, and graph rendering.

### Fixed

- **Commit details tree view no longer breaks on special characters in names**: File and folder names containing HTML metacharacters (e.g. `<img src=x>.txt`) are now escaped in the commit details tree view — previously they were inserted unescaped, corrupting the panel markup (script execution was already blocked by the CSP nonce, but markup injection was possible). The list view was already safe.
- **Open File now works for renamed files**: Opening a file from a commit that predates a rename no longer always fails with "file does not exist" — the rename-tracking lookup that resolves the current path never returned a result and is now fixed, so renames are followed correctly.
- **Author filter handles names with special characters**: Filtering by an author whose name contains regex metacharacters (e.g. `dependabot[bot]`) now matches literally instead of returning zero commits or, for names with an unbalanced `[`, blanking the entire graph.
- **Multibyte characters no longer corrupt on large git output**: Japanese (and other multibyte) commit messages, author names, and file contents are no longer replaced with `�` when git output spans an internal buffer boundary — output is now decoded as a whole rather than chunk by chunk.
- **Detached HEAD detected more reliably**: `(HEAD detached from …)` states, tag names containing `.`, `-`, or `/` (e.g. `v1.2.3`), and non-English git output no longer leak a placeholder string into the branch list that would blank the graph when selected.
- **Windows auto-refresh restored**: The graph again refreshes automatically after commits, checkouts, and other git operations on Windows — a path-separator regression caused the file watcher glob to silently match nothing, leaving manual Refresh as the only option.
- **Auto-refresh no longer stops permanently after an error**: An exception while handling a webview action (such as opening a folder or revealing a file) no longer leaves the file watcher muted for the life of the panel; concurrent actions are also reference-counted so one finishing early can no longer unmute another still in progress.
- **Repository selection preserved when opening from the SCM panel**: Pressing the Git Keizu SCM button for one repository while a Git Keizu tab for another is in the background now reliably switches to the intended repository instead of staying on the previous one.
- **Avatar fetches no longer hang or leak on stalled connections**: Avatar requests that stall now time out, settle, and retry correctly instead of hanging forever and leaking a socket.
- **Avatar fetches no longer loop forever on header-less rate limits**: GitHub `403` / GitLab `429` responses that omit rate-limit headers (secondary rate limits, IP blocks) are now treated as normal failures that fall back to Gravatar, instead of re-requesting the API every 10 seconds indefinitely.
- **Diffs refresh after committing outside the extension**: Opening a `HEAD` or uncommitted-changes diff after committing in a terminal now shows the current content instead of a stale cached diff.
- **Diffs work for paths and repositories with special characters**: File names containing `#`, and repository paths containing `&`, `=`, or `%` (e.g. `C:\work\R&D\repo`), no longer produce broken or errored diff tabs.
- **Merge lines render correctly for off-screen parents**: A merge commit whose second parent is outside the loaded window and that has two or more loaded children now correctly draws the line indicating the branch continues below, instead of appearing as a single-parent commit.
- **Author dropdown stays complete after a tab switch**: Switching away from and back to the Git Keizu tab while an author filter is active no longer collapses the Author dropdown to only the selected author — the full author list is preserved so other authors can still be added.
- **File-to-directory replacement commits no longer freeze the details panel**: A commit that removes a file `a` and adds a directory `a/` no longer crashes tree construction and leaves the commit details view stuck on the loading spinner; if the tree cannot be built an error dialog is shown instead.
- **Details panel no longer hangs on repositories with many git warnings**: Large volumes of git `stderr` output (e.g. from damaged `refs/`) no longer stall the git process and leave the view spinning indefinitely.
- **Empty error messages fixed**: Git failures with output that has no trailing newline no longer drop the final (often only) line, so error dialogs no longer appear blank.
- **Branch and tag names starting with `-` are rejected**: Creating a branch or tag with a name such as `--list` is now refused with an error instead of being silently interpreted as a git option and reported as a success that created nothing.
- **Uncommitted files with quotes, backslashes, or control characters open correctly**: Opening or diffing uncommitted files and 2-commit comparisons whose paths contain `"`, `\`, or control characters now works, matching the behaviour already correct in commit details.
- **Simultaneous setting changes all take effect**: Saving `settings.json` with multiple Git Keizu settings changed at once (e.g. status bar item and date type together) now applies all of them instead of only the first.
- **Avatars load on the first view**: The avatar storage is now ready before the view evaluates whether avatars are available, so enabling avatars no longer requires a panel reload to take effect.
- **No error when closing a tab during a pending refresh**: Closing the Git Keizu tab while a refresh was debouncing no longer throws a "Webview is disposed" error when the timer fires.
- **No stray git processes after the extension is disabled**: Pending debounce timers are cleared on shutdown, so no git commands run against disposed resources after the extension deactivates.
- **Avatars load for remotes with short origin URLs**: An origin URL without a repository segment (e.g. `https://github.com/owner`) no longer throws and blocks all avatars for that repository — it now falls back to Gravatar.
- **Path-traversal guard hardened on Windows**: The file-path safety check now rejects `..\` (backslash) traversal and only permits paths that genuinely resolve inside the repository, closing a defence-in-depth gap.
- **Relative dates no longer overflow their unit**: Timestamps near a unit boundary now show `1 hour ago` / `1 day ago` instead of `60 minutes ago` / `24 hours ago`.
- **Ref input dialogs validate on mouse paste and delete**: The branch/tag name dialogs now re-validate on `input` as well as `keyup`, so right-click paste enables the button for valid input and right-click delete disables submission for empty input.
- **Avatars update live for emails with special characters**: Commit rows for authors whose email contains `&`, `'`, and similar characters (e.g. `o'brien@example.com`) now update as soon as the avatar arrives instead of waiting for the next full redraw.
- **Branch actions work for names containing entity-like characters**: Branch names such as `fix-&-bug` are no longer double-unescaped, so context-menu actions and double-click checkout send the correct name to git instead of a corrupted one.
- **Commit details reload after a tab restore**: If the details panel was mid-load when the webview state was saved, restoring the tab now re-requests the commit details instead of leaving the panel stuck on the loading spinner.

### Changed

- **Minimum Git version documented (Git 2.32+)**: A "Requirements" section in the README and the marketplace description now state that Git 2.32 or later is required, because viewing the contents of a stash entry uses `git stash show -u`, whose `-u` option was added in Git 2.32. No fallback for older Git versions is provided.

## [0.7.9] - 2026-05-28

### Fixed

- **Avatar remote source cache now works correctly**: The cache that maps repositories to their remote host (GitHub or GitLab) was not read correctly for cached non-string values, causing every avatar lookup to re-query the data source even when the result was already stored. The check is now correct, eliminating redundant data source calls.
- **Avatar fetches no longer fail silently on malformed provider responses**: When the GitHub or GitLab avatar API returns HTTP 200 with a body that cannot be parsed as JSON, the extension now falls back to Gravatar instead of letting the fetch pipeline fail silently. This makes avatar fetching resilient to transient or unexpected API responses.

## [0.7.8] - 2026-05-22

### Fixed

- **Refresh and filter changes are no longer silently dropped during a load**: Clicking Refresh, changing the branch filter or author filter, reordering commits, or triggering Load More while a `loadBranches` or `loadCommits` request was still in-flight would previously discard the action with no visible feedback. These requests are now queued and automatically re-sent once the current response arrives — the `hard` flag is OR-merged so no reload signal is lost, and all completion callbacks (including the one that re-enables auto Load More) are preserved and run on the queued response.
- **Dialog inputs with HTML characters no longer corrupt the form layout**: Labels, text defaults, placeholders, and select option names and values in form dialogs are now HTML-escaped before rendering, preventing commit messages or branch names containing `<`, `>`, `"`, `'`, or `&` from breaking the dialog appearance.

## [0.7.7] - 2026-05-17

### Added

- **RGBA colour support in `graphColours`**: The `git-keizu.graphColours` setting now accepts `rgba(r, g, b, a)` values with an explicit alpha channel (e.g. `rgba(0, 133, 217, 0.5)`), in addition to the existing `#RRGGBB`, `#RRGGBBAA`, and `rgb(r, g, b)` formats — useful for tuning graph line opacity without resorting to 8-digit hex. The setting description now reads "Colour (HEX, RGB or RGBA)".

### Fixed

- **Commit load counts no longer break with `0` or negative values**: `git-keizu.initialLoadCommits` and `git-keizu.loadMoreCommits` now declare a minimum of `1` in the setting schema and are clamped at runtime, so misconfigured values (`0`, negative numbers, or non-finite values) no longer cause an empty initial page or trigger an effectively unbounded `git log` read.
- **`rgba(r, g, b)` without alpha no longer slips through**: The 3-argument `rgba(...)` form (with no alpha) was previously accepted by the colour validator even though CSS requires an alpha component; the validator now requires alpha for `rgba(...)` and rejects the malformed form.
- **Japanese translation for "Create Branch from Commit" dialog**: The branch-name prompt shown when creating a branch from a commit's context menu is now fully translated in Japanese UI mode — previously the dialog text appeared in English because the `from commit {0}` i18n key was missing from the Japanese dictionary.

### Changed

- **Extension marketplace description shortened**: The VS Code Marketplace and Open VSX description has been trimmed further, dropping the "for VS Code" segment so the headline reads cleanly at narrow widths.

## [0.7.6] - 2026-05-10

### Changed

- **`showRecentActions` setting applies without restart**: Changing `git-keizu.menu.showRecentActions` in VS Code settings now takes effect in the currently open Git Keizu graph immediately — no window reload or restart required. The graph state (selected repository, branch, scroll position, commit details, and find widget) is fully preserved; only the context menu's Recent section visibility updates on the next context menu open.

## [0.7.5] - 2026-05-09

### Changed

- **Delete Branch and Delete Remote Branch now tracked in Recent actions**: Right-clicking a local branch and choosing "Delete Branch..." or a remote branch and choosing "Delete Remote Branch..." now records the action in the "Recent" section of the context menu — making frequently used delete operations one click away the next time. The action is recorded only after the confirmation dialog is accepted, so cancelling never pollutes the Recent list.

## [0.7.4] - 2026-05-07

### Changed

- **Extension marketplace description shortened**: The VS Code Marketplace and Open VSX description has been trimmed to a concise single line, making the extension easier to scan in search results.

## [0.7.3] - 2026-05-05

### Fixed

- **Context menu row height aligned with VS Code native menus**: Context menu items (including submenu entries) were taller than standard VS Code menus due to symmetric vertical padding. Item height is now set via `line-height: 28px` with no top/bottom padding, matching the compact, consistent look of VS Code's own context menus.

## [0.7.2] - 2026-05-04

### Changed

- **Reset to Commit now tracked in Recent actions**: "Reset current branch to this Commit" now appears in the Recent section of the commit context menu after it is used — making it one click away the next time you need to reset to the same commit. Previously, Reset was intentionally excluded from recent action tracking; it is now included alongside the other tracked commit actions.
- **Extension metadata updated for Japanese UI discoverability**: The VS Code Marketplace and Open VSX description now mentions Japanese UI support; `japanese` and `日本語` keywords have been added so Japanese-speaking developers can find the extension more easily.

## [0.7.1] - 2026-05-04

### Fixed

- **Japanese localization not applied in installed extension**: The packaged `.vsix` for v0.7.0 was missing every localization asset — `package.nls.json`, `package.nls.ja.json`, and the `l10n/` bundle directory — because the `.vscodeignore` whitelist did not include them, leaving the installed extension in English even when VS Code's display language was set to Japanese. The whitelist now explicitly includes `l10n/` and the manifest NLS files, so the i18n bundles ship with the extension as intended. Debug runs from the source tree were unaffected (the extension host loads files directly from disk), which is why the regression slipped past pre-release verification.

## [0.7.0] - 2026-05-04

### Added

- **Japanese UI localization (i18n)**: When VS Code's display language is set to Japanese, the entire Git Keizu interface — commands, configuration descriptions, toolbar labels, context menus, dialogs, error messages, and date/time display — automatically switches to Japanese. The manifest layer uses VS Code's standard `%key%` NLS mechanism (`package.nls.json` / `package.nls.ja.json`); webview translations are delivered via a dictionary-injection system with a `t()` helper that falls back to English for any unsupported locale. Relative dates adapt to Japanese conventions (e.g. `5分前` instead of `5 minutes ago`); absolute dates use ISO-style format (`2026-05-03 12:34`). Git operation terms follow standard katakana conventions (チェリーピック, リベース, リセット, etc.). The underlying i18n infrastructure (`src/i18n.ts`, `web/i18n.ts`, `l10n/` dictionary files) is designed to support additional locales through dictionary additions alone, without code changes.

## [0.6.0] - 2026-05-03

### Added

- **Recent actions in context menus**: Commit, branch, and file context menus now show a "Recent" section at the top listing the actions you have performed most recently in that repository — your most common operations are always one click away. The recent list is maintained per repository, deduplicates entries automatically, and is capped at 5 items. Only safe, frequently-used actions are tracked; destructive or low-frequency operations (Reset, Revert, Delete Branch, Rename Branch, and similar) are intentionally excluded. The section only appears when the current menu contains at least two trackable actions. Disable via `git-keizu.menu.showRecentActions` (default: on).

## [0.5.23] - 2026-05-02

### Changed

- **File watcher scoped to `.git` state files**: The background watcher that detects repository changes now monitors only the files that actually reflect Git state — `HEAD`, `index`, `config`, `packed-refs`, and `refs/*` — instead of watching every file in the repository. This eliminates spurious graph refreshes triggered by build artifacts, test outputs, and other working-tree changes, noticeably reducing visual noise in large repositories. Linked worktrees are also handled correctly: both the worktree's own `.git` directory and the shared common git directory are watched, so commits or branch changes in any linked worktree are still reflected in the graph immediately.

## [0.5.22] - 2026-04-30

### Changed

- **Context menus reorganized with "More…" submenu**: Commit, branch, and stash context menus have been restructured so the most-used actions appear at the top — Create Branch, Create Worktree Here, Cherry Pick, and Merge for commits; Checkout, Merge, Pull, and Push for branches; Apply Stash and Pop Stash for stashes. Less-used and destructive actions (Add Tag, Rename Branch, Delete Branch, Revert, Reset, Drop Stash, Create Branch from Stash, and Delete Remote Branch) are now grouped under a "More…" submenu that expands on hover. Dividers are placed only between groups of different roles; leading, trailing, and consecutive dividers have been removed throughout

## [0.5.21] - 2026-04-25

### Added

- **Open worktree in new window**: Right-clicking a worktree branch now shows "Open in New Window" — opens the worktree folder as a new VS Code window, so you can jump straight into it without any terminal commands
- **Reveal worktree in file manager**: Right-clicking a worktree branch now shows "Reveal in File Manager" — opens the OS file manager at the worktree path for quick file access without leaving VS Code

## [0.5.20] - 2026-04-10

### Fixed

- **Root commit file list now shows correctly**: Clicking the initial (root) commit in the graph now displays the files changed in that commit — previously the file list was always empty for root commits because an empty parent hash field (`%P`) was parsed as `[""]` instead of `[]`, causing `hasParents` to be incorrectly `true` and triggering the wrong diff command path

## [0.5.19] - 2026-04-07

### Fixed

- **Push works for new and renamed branches**: The Push action on the current branch now uses `git push --set-upstream origin HEAD`, so it succeeds even for newly created branches or branches that have just been renamed — previously, pushing without a configured upstream would fail with "fatal: The current branch … has no upstream branch"
- **Rename Branch updates upstream tracking automatically**: The Rename Branch dialog now includes an "Update upstream tracking" checkbox (on by default); when checked, renaming updates the git tracking config so the branch correctly follows the new remote name — for branches that have never been pushed, the remote is also configured so the next Push works without any extra steps

## [0.5.18] - 2026-04-06

### Added

- **Right-click context menu for commit detail files**: Right-clicking any file row in the commit details panel now opens a context menu with an "Open File" option — works in both Tree View and List View, and also appears for deleted files (opening a deleted file follows the existing error path). The existing left-click diff and hover "Open File" icon continue to work as before.

### Fixed

- **Push Tag dialog closes after success**: The "Pushing Tag…" loading dialog now dismisses automatically once the push completes — previously it would remain open indefinitely even after the tag had been successfully pushed.

## [0.5.17] - 2026-04-04

### Added

- **Open File from commit details**: Each file entry in the commit details panel now shows an "Open File" icon on hover (icon is hidden for deleted files); clicking it opens the current working-tree copy of that file in VS Code in preview mode. If the file has since been renamed, Git Keizu automatically resolves the new path via git rename tracking and opens it — if the file cannot be found or opened, an error dialog explains what went wrong.
- **Configurable editor group for Open File**: A new `git-keizu.openNewTabEditorGroup` setting lets you choose which editor group the opened file lands in — `Active` (default, same group as the current editor), `Beside` (opens to the side), or any numbered group `One` through `Nine`.

## [0.5.16] - 2026-04-04

### Changed

- **Commit details load noticeably faster**: A loading indicator appears immediately when you click a commit for instant visual feedback; the git commands that power the diff panel now run in parallel rather than sequentially, reducing perceived latency especially on large repositories or slower machines

## [0.5.15] - 2026-04-03

### Fixed

- **Merge commit file list now shows correct files**: Clicking a merge commit in the graph now shows only the files actually changed by that merge — previously, files changed in other parent diffs could appear alongside the real changes, producing an inflated or inaccurate file count; root commits continue to use `git diff-tree --root` while commits with parents now use `git diff <hash>^ <hash>`

## [0.5.14] - 2026-03-28

### Fixed

- **Worktree default path normalizes slash-containing branch names**: Branch names such as `feature/x` now produce `../repo-feature-x` as the default worktree path instead of the unintended `../repo-feature/x` (which would silently create a nested directory structure); the normalization covers `\`, `:`, `*`, `?`, `"`, `<`, `>`, `|`, and space in addition to `/` — consecutive unsafe characters collapse into a single `-`. Applies to both the "Create Worktree..." dialog (from branch context menu) and the "Create Worktree Here..." dialog (from commit context menu, where the path auto-updates as you type the branch name)

## [0.5.13] - 2026-03-25

### Fixed

- **Create Worktree "Open Terminal" default now consistent from both entry points**: When opening "Create Worktree Here..." from a commit's context menu, the "Open Terminal" checkbox now correctly reads its initial state from `git-keizu.dialog.createWorktree.openTerminal` — previously this entry point always showed the checkbox as checked regardless of the setting, while the branch label entry point already honored it correctly

## [0.5.12] - 2026-03-21

### Fixed

- **Config fallback values aligned with setting schema**: The `loadMoreCommits` fallback (used when VS Code cannot read the setting schema) has been corrected from 75 to 100, matching the documented default; the `graphColours` fallback palette has been expanded from 6 to 12 colours to match the full palette defined in the setting schema

## [0.5.11] - 2026-03-20

### Changed

- **CSS variable prefix**: Graph colour custom properties have been renamed from `--git-graph-color*` to `--git-keizu-color*` to align with the extension's branding; if you have custom CSS referencing `--git-graph-color-N`, update it to `--git-keizu-color-N` — no backward-compatible fallback is provided
- **Error screen wording**: The "unable to load repository" screen now reads "Unable to load Git Keizu" instead of "Unable to load Git Graph"

## [0.5.10] - 2026-03-18

### Added

- **Configurable "Open Terminal" default for Create Worktree**: The "Open Terminal" checkbox in the Create Worktree dialog now reads its initial state from `git-keizu.dialog.createWorktree.openTerminal` (default: on); set it to off if you prefer not to open a terminal after each worktree creation
- **Remove Worktree with branch co-deletion**: The Remove Worktree confirmation has been upgraded to a form dialog with an "Also delete branch" checkbox — when checked, the worktree's branch is deleted via `git branch -d` (safe delete) after the worktree is removed; unmerged branches are not affected. The checkbox default is configurable via `git-keizu.dialog.removeWorktree.deleteBranch` (default: on)

## [0.5.9] - 2026-03-15

### Fixed

- **2-commit comparison — consistent file diff direction**: File diffs in 2-commit comparison mode now always show changes from old to new, regardless of which commit was selected first. Previously, selecting a newer commit first and then Ctrl/Cmd+clicking an older one would display the diff in reverse chronological order

## [0.5.8] - 2026-03-14

### Fixed

- **Branch filter — remote-tracking branches excluded**: Remote-tracking branches (`origin/*`) no longer appear in the branch filter dropdown; only local branches are listed
- **Graph labels — `origin/HEAD` hidden**: The `origin/HEAD` symbolic ref (and any `*/HEAD` remote tracking pointer) is no longer shown as a label on commits in the graph

## [0.5.7] - 2026-03-13

### Changed

- **Icons**: All webview icons have been migrated from custom inline SVGs to VS Code's official [codicons](https://microsoft.github.io/vscode-codicons/) icon font — toolbar buttons (search, fetch, current, refresh), branch/stash/tag labels, commit detail panels, dialogs, and file tree entries now use native VS Code icons for consistent styling and proper theme adaptation

## [0.5.6] - 2026-03-13

### Added

- **Worktree support**: Git worktrees are now first-class in the graph — branches with an associated linked worktree show a dedicated worktree icon; hovering the label displays the worktree path in a tooltip
- **Create Worktree from branch**: Right-click any local branch without a worktree to create one — enter a path (default: `../repo-branchname`) with an "Open Terminal" checkbox to launch a VS Code terminal in the new worktree after creation
- **Create Worktree from commit**: Right-click any commit and choose "Create Worktree Here..." to create a new branch + worktree at that commit; the path field auto-fills as you type the branch name
- **Worktree actions on branch labels**: Right-click a branch with a linked worktree to open a terminal at its path, copy the path to clipboard, or remove the worktree (with confirmation; not available for the main worktree)

## [0.5.5] - 2026-03-10

### Added

- **Configurable commit display order**: Choose how commits are sorted in the graph — by committer date (default), topologically (same-branch commits appear consecutively), or by author date. Set the global default via `git-keizu.repository.commits.order` in VS Code settings; override per repository by right-clicking the table header and picking a sort order from the context menu. The per-repository choice is persisted and takes priority over the global setting
- **Screenshots in README**: The extension README now includes annotated screenshots showing the graph view, commit actions, branch filter, and 2-commit comparison

### Changed

- **Marketplace metadata**: Extension description rewritten to better convey the core value proposition; keywords expanded for improved discoverability in VS Code Marketplace and Open VSX

## [0.5.4] - 2026-03-10

### Fixed

- **Stash commit details — file list explosion with "Include Untracked"**: Stash entries created with "Include Untracked" no longer show an inflated list of unrelated files in the commit details panel; the diff now correctly reflects only the files actually changed in that stash

## [0.5.3] - 2026-03-09

### Added

- **Merge dialog: Squash Commits and No Commit options**: Merge operations (from both branch and commit context menus) now show three checkboxes — "Create a new commit even if fast-forward is possible" (on by default), "Squash Commits" (squashes all incoming commits into one), and "No Commit" (stages the merge result without auto-committing); when Squash is checked, No Fast Forward is automatically suppressed as required by Git. Tooltip icons on Squash and No Commit explain what each option does
- **Cherry-pick dialog: Record Origin and No Commit options**: Cherry-pick now shows a form dialog with two checkboxes — "Record Origin" (`-x`, appends a `(cherry picked from ...)` line to the commit message) and "No Commit" (stages the changes without auto-committing); merge-commit cherry-picks continue to show the parent selector alongside the new options. Both checkboxes include tooltip explanations
- **Configurable dialog defaults**: Six new settings under `git-keizu.dialog.*` let you set the initial checkbox state for Merge, Cherry-pick, and Stash dialogs — your preferred options are pre-selected each time a dialog opens (`git-keizu.dialog.merge.noFastForward` / `squashCommits` / `noCommit`, `git-keizu.dialog.cherryPick.recordOrigin` / `noCommit`, `git-keizu.dialog.stashUncommittedChanges.includeUntracked`)
- **Stash dialog default for Include Untracked**: The "Include Untracked" checkbox in the Stash Uncommitted Changes dialog now reads its initial state from `git-keizu.dialog.stashUncommittedChanges.includeUntracked` (default: off) instead of always starting unchecked

## [0.5.2] - 2026-03-08

### Added

- **Arrow key commit navigation**: With a commit's detail panel open, navigate between commits using Arrow keys — no modifier for table order (one row at a time), Ctrl/Cmd for branch-tracking (parent or child on the same branch), and Ctrl/Cmd+Shift to jump to an alternative branch (the merge source on a merge commit, or the alternate child at a branch point). Navigation is disabled in commit comparison mode; key events are consumed to prevent the graph from scrolling while navigating

## [0.5.1] - 2026-03-07

### Added

- **Scroll position restore on tab switch**: When you switch away from the Git Keizu tab and return, the graph now scrolls back to where you left off. The position is saved as part of the webview state whenever a user action triggers a state save (e.g. clicking a commit, expanding details, toggling a filter). Note: passively scrolling the list without performing any action does not trigger a save — if you scroll and immediately switch tabs, the position will revert to the last saved state. Backward-compatible with older saved states (defaults to top).

## [0.5.0] - 2026-03-07

### Added

- **Checkout on branch create**: The Create Branch dialog now includes a "Check out" checkbox (checked by default) — when checked, Git Keizu automatically checks out the new branch immediately after creating it; uncheck to create the branch without switching away from the current branch
- **Multi-select Branch filter**: The Branch dropdown now supports selecting multiple branches simultaneously; each item has a checkbox, "Show All" is the default state, and deselecting all individual branches automatically returns to "Show All"
- **Multi-select Author filter**: The Author dropdown now supports selecting multiple authors simultaneously; each item has a checkbox, "Show All" is the default state, and deselecting all individual authors automatically returns to "Show All"

## [0.2.12] - 2026-03-05

### Fixed

- **Author filter completeness**: The Author dropdown now lists all authors reachable from HEAD (via `git shortlog`) rather than only those in the currently visible commits — authors on older commits beyond the loaded page are no longer missing
- **Author filter excludes "Uncommitted Changes" entry**: The pseudo-commit for uncommitted changes (author `*`) is no longer included in the Author dropdown options

## [0.2.11] - 2026-03-05

### Changed

- **Marketplace metadata**: Extension categories updated from `"Other"` to `["SCM Providers", "Visualization"]` for better discoverability; keywords refreshed to more accurately represent the extension's functionality (`action`/`visualise` replaced with `branch`/`commit`/`history`/`visualize`)
- **Setting descriptions**: Remaining "Git Graph" references in setting descriptions replaced with "Git Keizu"
- **Activation events**: Removed redundant `onCommand:*` activation events — VS Code 1.74+ activates command contributions automatically without explicit declaration

## [0.2.10] - 2026-03-05

### Fixed

- **Muted commit branch label visibility**: Branch, remote, and tag labels on muted commits now render at full opacity; previously the mute opacity was applied to the entire commit row cell, causing reference labels to also appear faded
- **Muted commit column coverage**: The date, author, and commit hash columns now correctly dim when a commit is muted, matching the original behavior; previously only the commit message column was affected

## [0.2.9] - 2026-03-04

### Added

- **Mute merge commits**: Merge commits are displayed with muted text (50% opacity) by default, making non-merge commits easier to scan in a busy history. Can be disabled via `git-keizu.repository.commits.mute.mergeCommits` (default: true)
- **Mute non-ancestor commits**: A new opt-in setting `git-keizu.repository.commits.mute.commitsThatAreNotAncestorsOfHead` (default: false) dims commits that are not ancestors of the currently checked-out branch or commit

### Fixed

- **Graph line merging**: Merge commits whose second parent falls outside the loaded commit window now correctly draw the converging branch line instead of rendering as a single straight line
- **Commit color boundary**: The boundary between committed and uncommitted changes in the graph is now computed correctly in all cases

## [0.2.8] - 2026-03-01

### Fixed

- **2-commit comparison state persistence**: Switching away from the Git Keizu tab and returning while in compare mode no longer reverts to single-commit details — comparison state is now preserved across tab switches
- **2-commit comparison summary format**: The compare mode header now reads "Displaying all changes from [older commit] to [newer commit]." with commits shown in chronological order, instead of "Comparing X ↔ Y (N files)"

## [0.2.7] - 2026-03-01

### Fixed

- **Delete remote branch refresh timing**: When deleting a local branch with "Delete this branch on the remote" checked, the graph now refreshes after all remote branches are deleted instead of before, preventing the UI from briefly showing remote branches as still present after deletion

## [0.2.6] - 2026-03-01

### Added

- **Author filter**: New "Author" dropdown in the toolbar — select a commit author to show only their commits in the graph; choose "All Authors" to clear the filter. Author options are built from the currently loaded commits and passed as `--author` to `git log`
- **File view toggle**: A toggle icon button in the commit details panel switches between Tree View (folder hierarchy, default) and List View (flat alphabetical list of full paths); the chosen mode is saved per repository and restored across sessions
- **Delete Remote Branch**: Right-clicking a remote branch label now shows "Delete Remote Branch..." — a confirmation dialog runs `git push <remote> --delete <branch>` on confirmation
- **Merge remote branch**: Right-clicking a remote branch label now shows "Merge into current branch..." with the same confirmation dialog as for local branches
- **Rebase current branch**: Right-clicking any non-HEAD local branch now shows "Rebase current branch on Branch..." — confirms before running `git rebase <branch>`
- **Delete local + remote together**: When deleting a local branch that has a remote tracking counterpart, the Delete Branch dialog now includes a "Delete this branch on the remote" checkbox; when checked, the remote branch is also deleted after the local deletion succeeds (unchecked by default; only shown when a remote tracking branch exists)
- **Committer email in commit details**: The Committer field in the commit details panel now shows `Name <email>` format, matching the Author field
- **Clickable parent hashes**: Parent commit hashes in the commit details panel are now clickable — clicking one scrolls to and opens that commit's details panel

### Changed

- **Commit details field order**: Fields are now ordered Commit → Parents → Author → Committer → Date (previously ...Author → Date → Committer), aligning with the original layout
- **Custom checkboxes**: Native OS checkboxes in dialogs and the "Show Remote Branches" control are replaced with theme-aware styled checkboxes
- **Graph column auto-layout**: The auto-layout graph column is now capped at 40% of the viewport width to prevent the graph from dominating wide screens; column width adjusts smoothly when the panel is resized
- **Scroll to expanded commit**: Opening commit details now accounts for the sticky header height, so the selected commit row is never hidden behind the controls bar

## [0.2.4] - 2026-02-28

### Added

- **SCM panel button**: A "View Git Keizu" button now appears in the VS Code Source Control panel title bar; clicking it opens the graph and automatically selects the repository associated with the SCM provider. The button position can be set to Inline (title bar) or More Actions (`...` menu) via `git-keizu.sourceCodeProviderIntegrationLocation`
- **Keyboard shortcuts**: Four configurable shortcuts are now available — Find (Ctrl/Cmd+F), Refresh (Ctrl/Cmd+R), Scroll to HEAD (Ctrl/Cmd+H), and Scroll to Stash (Ctrl/Cmd+S); Shift+Stash shortcut moves to the previous stash. Each key can be rebound to any Ctrl/Cmd+letter combination or disabled via `git-keizu.keyboardShortcut.*` settings
- **Escape key staged dismissal**: Pressing Escape closes UI components one at a time in priority order — context menu → dialog → dropdown → find widget → commit details panel — so a single keypress always leaves you at the right state
- **Auto load more commits**: Additional commits load automatically when scrolling near the bottom of the commit list; can be disabled via the `git-keizu.loadMoreCommitsAutomatically` setting (default: enabled)
- **Dropdown overflow handling**: Branch and repository dropdowns are capped at 30% of the viewport width (multi-repo) or 40% (single-repo); names that exceed the width are truncated with an ellipsis and shown in full on hover

## [0.2.3] - 2026-02-26

### Changed

- **Smooth refresh after Git operations**: Branch deletions, fetches, pushes, merges, tags, resets, cherry-picks, and other Git actions now use a soft refresh — the commit table stays visible while new data loads in the background, eliminating the screen flash on every operation and preserving scroll position
- **Commit details panel height**: The panel height is now calculated dynamically from the available viewport space instead of being fixed at 250px; the height adjusts automatically when the VS Code panel is resized
- **Commit details scroll behavior**: When opening a commit's detail panel, the view only scrolls if the panel would extend outside the visible area, keeping your reading position stable; when scrolling is needed, only the minimum displacement to bring the panel into view is applied

### Removed

- **`git-keizu.autoCenterCommitDetailsView` setting**: Removed — the new scroll behavior (scroll only when the panel extends outside the viewport) replaces the old auto-center option

## [0.2.2] - 2026-02-25

### Added

- **Pull/Push for current branch**: Right-click the currently checked-out branch to run `git pull` or `git push`; git's output (success or error) is shown in an info/error dialog
- **Enter key confirmation**: Input dialogs (checkout branch, rename branch, etc.) now confirm on Enter key press

### Changed

- **Fetch uses `--prune`**: The Fetch button now always runs `git fetch --prune`, automatically removing stale remote-tracking references; the button tooltip reflects this
- **Icon redesign**: Extension icon (`icon.png`) and webview icons updated with a cleaner SVG graph layout

### Fixed

- **Context menu clipping**: Context menu now uses the full webview area as its bounding box, preventing items from being hidden behind the controls bar or cut off at screen edges
- **Stash label border color**: Stash label borders now correctly use the graph line color instead of always rendering grey
- **Remote branch checkout — branch name proposal**: Checking out `origin/feature/ebook` now correctly proposes `feature/ebook` as the local name instead of only the last path segment (`ebook`)
- **Remote branch checkout — existing local branch**: Checking out a remote branch when a same-named local branch already exists no longer fails with `fatal: a branch named '...' already exists`
- **Stash dialog auto-focus**: The Message field in the Stash dialog now receives focus automatically when the dialog opens
- **Find widget auto-focus**: The search text box in the Find widget now receives focus automatically when opened

## [0.2.1] - 2026-02-25

### Added

- **Stash support**: Stash entries are now displayed in the commit graph with a double-circle (ring) vertex style to distinguish them from regular commits
- **Stash context menu**: Right-click a stash entry to Apply, Pop, Drop, Create Branch from Stash, or copy the stash name/hash to clipboard
- **Uncommitted Changes context menu**: Right-click the Uncommitted Changes row to stash changes, reset (Mixed/Hard), or clean untracked files
- **Fetch button**: New toolbar button to run `git fetch --all` without a dialog
- **FindWidget**: Commit search bar (Ctrl/Cmd+F) with regex mode, case-sensitive mode, match counter (N of M), prev/next navigation, and state persistence across sessions
- **2-point commit comparison**: Ctrl/Cmd+click a second commit to compare it with the selected commit; click again to dismiss
- **Sticky header**: Menu bar and column headers remain fixed at the top while the commit list scrolls
- **Comprehensive test suite**: 211 tests across 8 test files covering stash operations, FindWidget, graph rendering, message handling, and commit comparison

### Changed

- Refactored `web/main.ts` into dedicated modules: `commitMenu.ts`, `refMenu.ts`, `stashMenu.ts`, `uncommittedMenu.ts`, and `messageHandler.ts`

## [0.2.0] - 2026-02-22

### Added

- Remote tracking information displayed in branch labels
- Vitest testing infrastructure with initial test coverage
- CI/CD publish workflow for VS Marketplace and Open VSX

### Changed

- Renamed extension from neo-git-graph to **Git Keizu**
- Migrated build system to esbuild with ES2020 target
- Refactored `web/main.ts` into submodules (dates, fileTree, contextMenu, dialogs, branchLabels)
- Migrated all `fs` callbacks to `async/await` using `node:fs/promises`
- Migrated all `Promise.then` chains to `async/await`

### Fixed

- XSS vulnerability and regex bug in webview
- Migrated all `cp.exec` calls to `cp.spawn` to prevent command injection
- Additional input validation and security hardening across backend

## [0.1.0] - 2026-02-18

Initial release as Git Keizu — forked from [neo-git-graph](https://github.com/asispts/neo-git-graph) (originally [Git Graph](https://github.com/mhutchie/vscode-git-graph) by mhutchie, MIT).

[Unreleased]: https://github.com/numlia/git-keizu/compare/v1.14.0...HEAD
[1.14.0]: https://github.com/numlia/git-keizu/compare/v1.13.1...v1.14.0
[1.13.1]: https://github.com/numlia/git-keizu/compare/v1.13.0...v1.13.1
[1.13.0]: https://github.com/numlia/git-keizu/compare/v1.12.0...v1.13.0
[1.12.0]: https://github.com/numlia/git-keizu/compare/v1.11.0...v1.12.0
[1.11.0]: https://github.com/numlia/git-keizu/compare/v1.10.1...v1.11.0
[1.10.1]: https://github.com/numlia/git-keizu/compare/v1.10.0...v1.10.1
[1.10.0]: https://github.com/numlia/git-keizu/compare/v1.9.0...v1.10.0
[1.9.0]: https://github.com/numlia/git-keizu/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/numlia/git-keizu/compare/v1.7.1...v1.8.0
[1.7.1]: https://github.com/numlia/git-keizu/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/numlia/git-keizu/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/numlia/git-keizu/compare/v1.5.1...v1.6.0
[1.5.1]: https://github.com/numlia/git-keizu/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/numlia/git-keizu/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/numlia/git-keizu/compare/v1.3.2...v1.4.0
[1.3.2]: https://github.com/numlia/git-keizu/compare/v1.3.1...v1.3.2
[1.3.1]: https://github.com/numlia/git-keizu/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/numlia/git-keizu/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/numlia/git-keizu/compare/v1.1.3...v1.2.0
[1.1.3]: https://github.com/numlia/git-keizu/compare/v1.1.2...v1.1.3
[1.1.2]: https://github.com/numlia/git-keizu/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/numlia/git-keizu/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/numlia/git-keizu/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/numlia/git-keizu/compare/v0.10.1...v1.0.0
[0.10.1]: https://github.com/numlia/git-keizu/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/numlia/git-keizu/compare/v0.9.1...v0.10.0
[0.9.1]: https://github.com/numlia/git-keizu/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/numlia/git-keizu/compare/v0.8.4...v0.9.0
[0.8.4]: https://github.com/numlia/git-keizu/compare/v0.8.3...v0.8.4
[0.8.3]: https://github.com/numlia/git-keizu/compare/v0.8.2...v0.8.3
[0.8.2]: https://github.com/numlia/git-keizu/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/numlia/git-keizu/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/numlia/git-keizu/compare/v0.7.9...v0.8.0
[0.7.9]: https://github.com/numlia/git-keizu/compare/v0.7.8...v0.7.9
[0.7.8]: https://github.com/numlia/git-keizu/compare/v0.7.7...v0.7.8
[0.7.7]: https://github.com/numlia/git-keizu/compare/v0.7.6...v0.7.7
[0.7.6]: https://github.com/numlia/git-keizu/compare/v0.7.5...v0.7.6
[0.7.5]: https://github.com/numlia/git-keizu/compare/v0.7.4...v0.7.5
[0.7.4]: https://github.com/numlia/git-keizu/compare/v0.7.3...v0.7.4
[0.7.3]: https://github.com/numlia/git-keizu/compare/v0.7.2...v0.7.3
[0.7.2]: https://github.com/numlia/git-keizu/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/numlia/git-keizu/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/numlia/git-keizu/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/numlia/git-keizu/compare/v0.5.23...v0.6.0
[0.5.23]: https://github.com/numlia/git-keizu/compare/v0.5.22...v0.5.23
[0.5.22]: https://github.com/numlia/git-keizu/compare/v0.5.21...v0.5.22
[0.5.21]: https://github.com/numlia/git-keizu/compare/v0.5.20...v0.5.21
[0.5.20]: https://github.com/numlia/git-keizu/compare/v0.5.19...v0.5.20
[0.5.19]: https://github.com/numlia/git-keizu/compare/v0.5.18...v0.5.19
[0.5.18]: https://github.com/numlia/git-keizu/compare/v0.5.17...v0.5.18
[0.5.17]: https://github.com/numlia/git-keizu/compare/v0.5.16...v0.5.17
[0.5.16]: https://github.com/numlia/git-keizu/compare/v0.5.15...v0.5.16
[0.5.15]: https://github.com/numlia/git-keizu/compare/v0.5.14...v0.5.15
[0.5.14]: https://github.com/numlia/git-keizu/compare/v0.5.13...v0.5.14
[0.5.13]: https://github.com/numlia/git-keizu/compare/v0.5.12...v0.5.13
[0.5.12]: https://github.com/numlia/git-keizu/compare/v0.5.11...v0.5.12
[0.5.11]: https://github.com/numlia/git-keizu/compare/v0.5.10...v0.5.11
[0.5.10]: https://github.com/numlia/git-keizu/compare/v0.5.9...v0.5.10
[0.5.9]: https://github.com/numlia/git-keizu/compare/v0.5.8...v0.5.9
[0.5.8]: https://github.com/numlia/git-keizu/compare/v0.5.7...v0.5.8
[0.5.7]: https://github.com/numlia/git-keizu/compare/v0.5.6...v0.5.7
[0.5.6]: https://github.com/numlia/git-keizu/compare/v0.5.5...v0.5.6
[0.5.5]: https://github.com/numlia/git-keizu/compare/v0.5.4...v0.5.5
[0.5.4]: https://github.com/numlia/git-keizu/compare/v0.5.3...v0.5.4
[0.5.3]: https://github.com/numlia/git-keizu/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/numlia/git-keizu/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/numlia/git-keizu/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/numlia/git-keizu/compare/v0.2.12...v0.5.0
[0.2.12]: https://github.com/numlia/git-keizu/compare/v0.2.11...v0.2.12
[0.2.11]: https://github.com/numlia/git-keizu/compare/v0.2.10...v0.2.11
[0.2.10]: https://github.com/numlia/git-keizu/compare/v0.2.9...v0.2.10
[0.2.9]: https://github.com/numlia/git-keizu/compare/v0.2.8...v0.2.9
[0.2.8]: https://github.com/numlia/git-keizu/compare/v0.2.7...v0.2.8
[0.2.7]: https://github.com/numlia/git-keizu/compare/v0.2.6...v0.2.7
[0.2.6]: https://github.com/numlia/git-keizu/compare/v0.2.5...v0.2.6
[0.2.4]: https://github.com/numlia/git-keizu/compare/v0.2.3...v0.2.4
[0.2.3]: https://github.com/numlia/git-keizu/compare/v0.2.2...v0.2.3
[0.2.2]: https://github.com/numlia/git-keizu/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/numlia/git-keizu/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/numlia/git-keizu/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/numlia/git-keizu/releases/tag/v0.1.0
