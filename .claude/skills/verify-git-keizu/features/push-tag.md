# Push a tag

The tag menu sends one tag. A legacy build (main `0149cce4`) confirms the name and uses `origin`; the destination-aware build (PR #178 `5e8f4387`) names a single remote or asks the user to choose one. Record which build you actually ran.

## Sub-features

- `tag-menu`: open Push Tag from a tag badge.
- `tag-confirm`: confirm or cancel a single destination.
- `tag-select`: choose or cancel among multiple destinations on supporting builds.
- `tag-result`: prove delivery or capture a rejected push.

## How to get to it (user POV)

Right-click the tag itself, not its commit, and choose `タグをプッシュ…` (Push Tag). A focused badge also opens its menu with Enter, Space, Shift+F10 or the context-menu key. For a hidden tag, expand `+N` first.

## Driving it with keizu.mjs

Preconditions:

- Complete [Japanese staging](../wsl-ja.md#one-shell-per-run) through warm-up and shutdown, **before** starting the graph. Use only the fresh `$D` below. Never use a real project or send to the default demo URL.
- Prepare one empty local bare destination by hand. Stop on any error. For a separate trusted prebuilt snapshot append `--build-root /absolute/path/to/checkout` to the start command; the skill and evidence stay in this worktree.

```bash
bash scripts/readme-media/make-demo-repo.sh "$D/demo" >/dev/null
git init --bare -q --template= "$D/origin.git"
git -C "$R" remote set-url origin "$D/origin.git"
git -C "$R" remote get-url --push --all origin  # exactly $D/origin.git
bash "$V/start.sh" --run-id "$KEIZU_VERIFY_RUN" --locale ja --no-build --repo "$R"
```

- **Check isolation.** Run the entire evidence block in [Check and close](../wsl-ja.md#check-and-close) before any cleanup, leaving the session open. `bash "$V/tag-targets.sh" > "$E/before.txt"` must succeed and list only the fresh `origin.git`, no tags. Repeat the guard immediately before **every** send. Never continue if any effective push URL is unexpected.
- **Menu.** `node "$K" click '.gitRef.tag[data-name="v1.0.0"] button' --button right` then `node "$K" shot menu`. Alternatively click the button and `node "$K" press Enter`, or `node "$K" click '.refOverflowCounter:visible'` then `node "$K" click '#refOverflowPopup .gitRef.tag:visible' --button right` for a folded tag (cancel that one).
- **Confirm.** `node "$K" click '.contextMenuItem:has-text("タグをプッシュ")'`, `node "$K" wait '#dialog'`, `node "$K" text '#dialogMessage'`, `node "$K" aria confirm --selector '#dialog'` and `node "$K" shot confirm`. Expect `タグ v1.0.0 をプッシュしますか?` on legacy builds or `タグv1.0.0をoriginにプッシュしますか？` with one remote on destination-aware builds.
- **Cancel.** `node "$K" click '#dialogDismiss'` (いいえ) or `node "$K" press Escape`, then `node "$K" wait '#dialog' --state hidden` and `node "$K" shot cancelled`. `bash "$V/tag-targets.sh" > "$E/cancelled.txt" && cmp "$E/before.txt" "$E/cancelled.txt"` must show no change.
- **Send.** Reopen for `v1.0.0` on legacy builds, or `v1.1.0` on destination-aware builds to leave `v1.0.0` for selection. Verify the exact dialog prompt, then send with the `send_tag` shell function below, invoked standalone (never under `if` or `&&`): `send_tag origin v1.0.0 pushed` on legacy builds, `send_tag origin v1.1.0 pushed` on destination-aware builds. It re-guards the destination set immediately before the click, clicks `#dialogAction` (はい) once, and proves delivery by polling the bare repositories for the exact annotated tag object — never the closing dialog. Any failure (guard failure, destination drift, unexpected tag, timeout) stops further action and produces no success evidence.

  ```bash
  send_tag() (
    set -euo pipefail
    local remote=$1 tag=$2 label=$3 before oid expected current deadline
    oid=$(git -C "$R" rev-parse --verify "refs/tags/$tag") || exit 1
    [[ $(git -C "$R" cat-file -t "$oid") == tag ]] || exit 1
    before=$(bash "$V/tag-targets.sh") || exit 1
    # Each success case starts with an empty selected target.
    expected=$(awk -v target="$remote:" -v entry="$oid refs/tags/$tag" '
      { print }
      $1 == target { found = 1; print entry }
      END { if (!found) exit 1 }
    ' <<< "$before") || exit 1
    printf '%s\n' "$before" > "$E/$label-before.txt" || exit 1
    current=$(bash "$V/tag-targets.sh") || exit 1
    [[ "$current" == "$before" ]] || exit 1
    node "$K" click '#dialogAction' || exit 1
    deadline=$((SECONDS + 15))
    while (( SECONDS < deadline )); do
      current=$(bash "$V/tag-targets.sh") || exit 1
      if [[ "$current" == "$expected" ]]; then
        printf '%s\n' "$current" > "$E/$label.txt" || exit 1
        node "$K" shot "$label" || exit 1
        exit 0
      fi
      if [[ "$current" != "$before" ]]; then
        echo 'Unexpected tag or destination change' >&2
        exit 1
      fi
      sleep 0.25 || exit 1
    done
    echo "Timed out waiting for $tag on $remote" >&2
    exit 1
  )
  ```

- **Multiple remotes (destination-aware only).** `git init --bare -q --template= "$D/backup.git" && git -C "$R" remote add backup "$D/backup.git"`. Save `bash "$V/tag-targets.sh" > "$E/multi-before.txt"`. Reopen Push Tag for `v1.0.0`. `node "$K" aria choose --selector '#dialog'` shows `タグv1.0.0のプッシュ先を選択してください。`, `リモートを選択` selected, `backup`, `origin` and `プッシュ` disabled. `node "$K" press ArrowDown`, `node "$K" aria selected --selector '#dialog'` and `node "$K" shot selected` show `backup` selected and the action enabled. Cancel with `#dialogDismiss` (キャンセル) and compare both bare repositories against `multi-before.txt` as above. Reopen, select again, verify `node "$K" text '#dialogInput0 option:checked'` prints `backup`, then send standalone with `send_tag backup v1.0.0 multi-pushed`. This click sends immediately, **no second confirmation**. Only `backup` gains `v1.0.0` with the matching object ID. Save distinct before/after evidence.
- **Rejection.** On the disposable target only, set `git -C "$D/backup.git" config receive.hideRefs refs/tags/` (legacy: use `origin.git`). Attempt a new tag, `v1.2.0-rc.1`, using the same checks, then `bash "$V/tag-targets.sh" && node "$K" click '#dialogAction'` directly — never `send_tag`, which is for successful sends only. `node "$K" wait '#dialog:has-text("タグをプッシュできません")'`, `node "$K" shot failure` and `node "$K" aria failure --selector '#dialog'` capture the Japanese error and Git's rejection. The bare tag lists must not change. Close with `node "$K" click '#dialogDismiss'` and follow [cleanup](../wsl-ja.md#check-and-close).

## Gotchas

- A closed dialog or refreshed graph is not proof of a push. Compare the exact annotated tag object, not its peeled commit. The Git diagnostic can be English even when the error heading is Japanese.
- Keep the isolated Git environment for the entire session. The read-only guard rejects additional push URLs, non-local paths and unexpected remote names. Never bypass a failed check.
