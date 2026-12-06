# Create a branch

The user right-clicks a commit, chooses `Create Branch…`, names the branch and decides whether to
check it out. The branch is created in the repository and its label appears on the commit. If the
checkout fails, an error dialog says the branch exists but was not checked out.

## Sub-features

- `branch-menu`: the commit context menu offers `Create Branch…`.
- `branch-dialog`: the dialog asks for a name, has `Check out` ticked by default, and disables
  `Create Branch` while the name is empty.
- `branch-create`: the branch is created without checkout and the label appears.
- `branch-checkout-blocked`: checkout fails on uncommitted changes, which the dialog explains.

## How to get to it (user POV)

- Right-click a commit row and choose `Create Branch…`.
- After one use, the same action also appears in the menu's per-repository recent actions.

## Driving it with keizu.mjs

Preconditions:

- Common prerequisites from the index. The graph is open (`node "$K" open`).
- The demo still has its uncommitted changes to `src/map.ts` and `CHANGELOG.md` (true on a fresh
  run).
- Branches `verify/retry` and `verify/legend` do not exist yet:
  `git -C "$R" branch --list 'verify/*'` prints nothing.

- **Record the before state.** Run `git -C "$R" branch --list > "$E/branches-before.txt"`.
- **Open the dialog.** Run `node "$K" click '.commit:has-text("Retry trail requests on network errors")' --position 420,10 --button right`,
  then `node "$K" click '.contextMenuItem:has-text("Create Branch")'` and `node "$K" wait '#dialog'`.
  Run `node "$K" aria branch-dialog --selector '#dialog'`. It shows the textbox `Name:`, the checkbox
  `Check out [checked]`, and the button `Create Branch [disabled]`.
- **Untick Check out.** Run `node "$K" click '#dialog .dialogFormCheckbox .customCheckbox'`. A fresh
  `aria` snapshot shows `checkbox "Check out"` without `[checked]`.
- **Create.** Run `node "$K" fill '#dialogInput0' verify/retry`, `node "$K" shot branch-filled`,
  `node "$K" click '#dialogAction'`, then `node "$K" wait '.gitRef.head:has-text("verify/retry")'` and
  `node "$K" shot branch-created`.
- **Repository side effect.** Run `git -C "$R" branch --list > "$E/branches-after.txt"` and
  `diff "$E/branches-before.txt" "$E/branches-after.txt"`. The diff adds exactly `verify/retry`.
  `git -C "$R" rev-parse verify/retry` gives `11f91fa4…`, the commit you right-clicked.
  `git -C "$R" branch --show-current` is still `main`.
- **Checkout blocked.** Open the dialog on `Add trail difficulty legend` and leave `Check out` ticked.
  Fill `verify/legend` and click `#dialogAction`. `node "$K" text '#dialog'` starts with
  `Error: Unable to Create Branch` and reads `Branch 'verify/legend' was created, but checkout failed`,
  naming `src/map.ts`. `git -C "$R" branch --list verify/legend` shows the branch;
  `branch --show-current` is still `main`. Dismiss with `node "$K" click '#dialog >> text=Dismiss'`.

## Gotchas

- The `Check out` input is a styled checkbox. Clicking `#dialogInput1` or the label cell does not
  untick it. Click `.customCheckbox`, then confirm with an `aria` snapshot, not with
  `attr #dialogInput1 checked`, which reflects the initial HTML attribute.
- With `Check out` ticked on the fresh demo, checkout always fails, because of the uncommitted
  `src/map.ts`. That is real behaviour. Do not stash or discard the demo's changes to make it pass.
- After `Dismiss` on that error, the new `verify/legend` label is not on the graph even 9 seconds later.
  It appears only after `node "$K" click '#refreshBtn'` or the next repository action. Reproduced
  twice on 2026-12-06 (build 6115afe); this may be a bug and is not yet triaged. Prove this path with
  Git, and if you show the label, say that a manual refresh was needed.
- The menu lists `Create Branch…` with a Unicode ellipsis. `:has-text("Create Branch")` matches it.
  Do not type three dots.
