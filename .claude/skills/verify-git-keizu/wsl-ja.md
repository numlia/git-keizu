# Isolated WSL runs

Use the [skill's permission rules](SKILL.md#requirements-and-environment). These are manual steps in Bash, not an installer. Use a trusted Linux x64 host, keep Electron sandboxing on and obtain approval for package installation and running outside a command sandbox. Do not use Windows Code, your normal profile, or a public CDP listener.

## Tools across worktrees

Use the existing project dependencies. On Ubuntu check `command -v Xvfb xvfb-run xauth xkbcomp mcookie jq ss unzip rg flock cmp` and `fc-list :lang=ja family` (Noto CJK JP). If missing, have the owner install the missing packages (notably `xvfb`, `xauth`, `fonts-noto-cjk`); check the Linux binary with `ldd` for missing runtime libraries. Only cache tools, not `KEIZU_VERIFY_HOME` or profiles. A healthy cached tool is reused as-is; if setup reports an incomplete cache, inspect it or use a fresh cache instead of repairing it in place.

```bash
export V=.claude/skills/verify-git-keizu/scripts
export KEIZU_VERIFY_CACHE="$HOME/.cache/verify-git-keizu/cache"
bash "$V/setup.sh"
```

On exit 2 have the owner run the printed `playwright-core` install once and repeat setup. For Japanese only, save the official [MS-CEINTL Japanese VSIX](https://marketplace.visualstudio.com/_apis/public/gallery/publishers/MS-CEINTL/vsextensions/vscode-language-pack-ja/latest/vspackage) as `$KEIZU_VERIFY_CACHE/ja.vsix` without overwriting an existing download. Inspect it separately before installation:

```bash
unzip -tq "$KEIZU_VERIFY_CACHE/ja.vsix"
unzip -p "$KEIZU_VERIFY_CACHE/ja.vsix" extension/package.json | jq '{publisher,name,version,engines,language:.contributes.localizations[0].languageId}'
```

Require `MS-CEINTL`, `vscode-language-pack-ja`, `ja` and a compatible engine. Verified: pack 1.148.2026122615 (`^1.148.0`), VS Code 1.149.0, playwright-core 1.65.2. Recheck if the download changes.

## One shell per run

From the project root, build the intended checkout first (`pnpm run compile` if needed). Use the **real** Linux Node bin directory, not a version-manager shim that may read or modify settings under another HOME: replace `/absolute/path/to/node/bin` with it. Keep the virtual display alive until cleanup. Use the default checkout-local state root.

Set `HISTFILE` on the launch command because interactive Bash opens the history file before you change `HOME`. This keeps the child from reading or writing your normal shell history.

```bash
unset KEIZU_VERIFY_HOME
export KEIZU_VERIFY_RUN="ja-$(date +%Y%m%d-%H%M%S)-$$"
HISTFILE=/dev/null PATH="/absolute/path/to/node/bin:/usr/bin:/bin" xvfb-run -a -s '-screen 0 1600x1000x24' bash --noprofile --norc -i
```

In that child shell only, isolate VS Code's shared storage as well as Git and the X11 display. Do not continue on an error or reuse an ID.

```bash
umask 077
unset VSCODE_IPC_HOOK_CLI WAYLAND_DISPLAY "${!GIT_@}"
ROOT="$(git rev-parse --show-toplevel)"
K=$V/keizu.mjs
D="$ROOT/.tmp/verify-git-keizu/runs/$KEIZU_VERIFY_RUN"
E="$ROOT/.tmp/verify-git-keizu/evidence/$KEIZU_VERIFY_RUN"
R="$D/demo/trailmap"
CODE="$KEIZU_VERIFY_CACHE/vscode-1.149.0/VSCode-linux-x64"
export HOME="$D/home" GIT_ALLOW_PROTOCOL=file GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export XDG_CONFIG_HOME="$HOME/.config" XDG_CACHE_HOME="$HOME/.cache" XDG_DATA_HOME="$HOME/.local/share"
```

For **English**, skip staging, run `bash "$V/start.sh" --run-id "$KEIZU_VERIFY_RUN" --no-build` once and go directly to [Check and close](#check-and-close). Do not push. For **Japanese**, install only in this fresh directory. Confirm the WSL prompt interactively for this Linux copy. A first window without a folder populates `languagepacks.json`; the CLI install alone may not. Never signal a process unless its PID still owns the staged profile.

```bash
mkdir -p "$(dirname "$D")"
mkdir "$D" && mkdir "$D/home"
opts=(--user-data-dir="$D/profile" --extensions-dir="$D/extensions" --disable-telemetry)
"$CODE/bin/code" "${opts[@]}" --install-extension "$KEIZU_VERIFY_CACHE/ja.vsix"
```

Wait for the CLI to report a successful installation before starting the warm-up:

```bash
"$CODE/code" "${opts[@]}" --skip-welcome --skip-release-notes --locale=ja --new-window >"$D/warmup.log" 2>&1 </dev/null & warm=$!
```

Wait for the Japanese pack to appear in `jq '.ja.extensions' "$D/profile/languagepacks.json"`, then close just the warm-up window and wait for it to exit:

```bash
rg -aFq -- "--user-data-dir=$D/profile" "/proc/$warm/cmdline" && kill -TERM "$warm" && wait "$warm"
```

For **Push Tag**, continue at [its manual fixture steps](features/push-tag.md#driving-it-with-keizumjs) instead of starting the ordinary demo. Otherwise run `bash "$V/start.sh" --run-id "$KEIZU_VERIFY_RUN" --no-build --locale ja`.

## Check and close

```bash
(
  node "$K" doctor || exit 1
  node "$K" text '.menubar' --in workbench || exit 1
  node "$K" shot workbench || exit 1
  node "$K" open || exit 1
  node "$K" aria toolbar --selector '#controls' || exit 1
  node "$K" shot graph || exit 1
  locale="$(jq -er '.locale' "$D/instance.json")" || exit 1
  if [[ "$locale" == ja ]]; then
    pack="$(jq -e '.ja.extensions | select(any(.[]; (.extensionIdentifier.id | ascii_downcase) == "ms-ceintl.vscode-language-pack-ja"))' "$D/profile/languagepacks.json")" || exit 1
    printf '%s\n' "$pack" > "$E/pack.json"
  fi
)
```

Run the block as a unit. The first failure stops the checks and leaves the interactive shell open. On failure, go directly to cleanup below.

For Japanese, require `ファイル`, `編集` in the workbench and `ブランチ`, `リモートブランチを表示` in the graph. Inspect both PNGs for missing glyphs. `--locale` or `lang` alone cannot prove translated strings. The demo's `Uncommitted Changes (2)` row remains English on the checked builds. Check `port=$(node "$K" info | jq -er .port) && ss -lntpH "sport = :$port"` for this process on 127.0.0.1 only. Record the build SHA, ARIA, actions and screenshots in `$E`; for Japanese also record the pack version.

After verification, including failures, run `bash "$V/stop.sh" "$KEIZU_VERIFY_RUN" </dev/null` then `exit` to release Xvfb. Check `$D` is gone and `$E` survives. A failure before `instance.json` needs manual inspection: close any owned warm-up first and clean only that fresh staging directory, never the cache or evidence.
