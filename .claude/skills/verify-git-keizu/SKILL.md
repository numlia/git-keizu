---
name: verify-git-keizu
description: Launch the Git Keizu VS Code extension the way a user meets it (a separate VS Code with this checkout's development build, opened on a deterministic demo repository) and drive the graph webview over CDP with Playwright, saving screenshots, ARIA snapshots and an action log as evidence. Use to reproduce a reported bug before fixing it, and to confirm a user-visible change in the running extension before reporting it done.
---

# verify-git-keizu

Git Keizu is a VS Code extension. Users meet it inside VS Code: they open the graph from the
command palette, the status bar item or the Source Control title bar, then click, right-click and
type inside a webview. This skill reproduces that path. It starts a separate VS Code (its own
profile, extensions folder and CDP port) that loads this checkout through
`--extensionDevelopmentPath`, opens a freshly generated demo repository, and drives the window with
Playwright over the Chrome DevTools Protocol. For a disposable HOME as well, follow the [isolated WSL procedure](wsl-ja.md).

Read [`features/README.md`](features/README.md) before driving anything; it is the maintained map
of user-visible features and how to prove each one.

All scripts live in `scripts/` next to this file. Paths below are relative to the repository root;
`$V` stands for `.claude/skills/verify-git-keizu/scripts` (Codex sees the same files through
`.agents/skills/verify-git-keizu`).

## Requirements and environment

- Linux with a display. For Xvfb, a reusable tools cache and Japanese launch, follow [Isolated WSL runs](wsl-ja.md) **instead of** the default start below. Never push from the ordinary demo.
- **Run `start.sh`, `keizu.mjs` and `stop.sh` outside the command sandbox.** Inside Claude Code's
  sandbox, Electron cannot connect to the X11/D-Bus sockets and VS Code fails to start. Running
  outside the sandbox needs the user's explicit approval; ask for it, do not route around it.
- `node_modules` must exist (`pnpm install` is the user's call in this repository).
- Check that `jq` is on PATH before starting. Both startup and cleanup use it to handle run metadata.
- Use a trusted local machine. Other accounts sharing its loopback network can reach the debug port.
- If you set `KEIZU_VERIFY_HOME`, use an absolute path so the demo worktrees stay beside the main
  checkout. Quote the full `--prefix` path when copying the install command if it contains spaces.
- `bash $V/setup.sh` prepares the cache under `.tmp/verify-git-keizu/cache/` (gitignored):
  - VS Code `1.149.0` for linux-x64, downloaded and extracted (~400 MB). Override the version with
    `KEIZU_VERIFY_VSCODE_VERSION` (for example `1.74.3`, the minimum engine), or point
    `KEIZU_VERIFY_VSCODE` at any extracted `VSCode-linux-x64/code`.
  - `playwright-core 1.65.2`. setup.sh does **not** install it; it prints the `npm install --prefix …`
    command and exits 2. The Cedar Sentinel hook sends package installs to manual review, so hand
    that line to the user to run with `!`. `KEIZU_VERIFY_PLAYWRIGHT` may point at another
    `playwright/index.mjs` or `playwright-core/index.mjs` instead.
- The Cedar Sentinel hook also blocks inline interpreters (`node -e`) and download-then-run in one
  command. Use the scripts as they are; if a legitimate step is blocked, give the user a one-line
  command to run with `!` rather than disabling the hook.

## Start

```bash
bash $V/start.sh                 # compiles (pnpm run compile), builds a demo repo, starts VS Code
export KEIZU_VERIFY_RUN=<id>     # copy the last line start.sh prints
```

Options: `--run-id ID` (default `<timestamp>-<pid>`), `--repo PATH` (open an existing repository
instead of the demo; anything you do will change it), `--port N` (default: a free port),
`--locale en` (default; `--locale ja` requires manual staging as linked above), `--build-root PATH` (trusted alternate source checkout, not the demo; runs its build unless `--no-build`), `--no-build`.

Use a fresh run ID starting with a letter, digit, underscore or hyphen, followed by those
characters or dots. Japanese staging requires a new evidence folder.
If you supply a port, choose an unused one: the readiness check connects to the listener on that port.

start.sh is ready only when it prints `ready: run <id>, pid <pid>, CDP 127.0.0.1:<port>`. Behind that
line, `keizu.mjs wait-ready` has seen the VS Code workbench **and** the `Git Keizu` status bar item,
which appears only after the extension has activated and discovered the repository. It takes about
10–20 seconds. If it does not get there within 90 seconds, start.sh stops the instance itself and
keeps `vscode.log` in the evidence folder.

The demo repository comes from `scripts/readme-media/make-demo-repo.sh` and is the same every time.
It is `.tmp/verify-git-keizu/runs/<id>/demo/trailmap` (run `node $V/keizu.mjs info` for the exact
path). Its contents:

- **Branches:** `main` (checked out), `release/1.2`, `feature/offline-mode`, `feature/dark-theme`
  (also checked out in the linked worktree `../trailmap-dark-theme`), `feature/trail-photos`
  (squash-merged), `fix/search-debounce` (merged), and `support/1.1`, `hotfix/gps-drift`,
  `backport/1.0` (all on one commit).
- **Remotes:** remote-tracking `origin/*` refs, with no reachable remote (fetch fails).
- **Tags:** `v1.0.0`, `v1.1.0`, `v1.1.0-rc.2`, `nightly-0926`, `v1.2.0-rc.1`. The commit with three
  branches and two tags folds its labels into a `+N` badge.
- **Other state:** a detached-HEAD worktree `../trailmap-review` at `v1.1.0`, one stash
  `WIP: trail difficulty colors`, and uncommitted changes to `src/map.ts` and `CHANGELOG.md`.
- **Authors:** Mika Sato, Daniel Park and Lena Fischer. Dates are fixed around 2026-09-26.

## Health check

```bash
node $V/keizu.mjs doctor
```

It is read-only and exits 1 on any `FAIL`. It checks that:

- the recorded pid still runs with this run's `--user-data-dir` (`process`);
- the CDP port is held by that pid when `ss` can identify its owner (`port`);
- the window title names the demo repository (`window`);
- the `Git Keizu` status bar item exists (`extension`);
- the modification time of `out/extension.js`, in whole seconds, matches the startup record (`build-loaded`);
- the newest TypeScript source under `src/` or `web/` is at or before that whole second (`build-fresh`);
- whether HEAD moved since start (`head`, reported for information only).

Run it whenever something looks off, and before trusting a result after editing code. Code changes
need a new run, because the running VS Code keeps the build it loaded: `stop.sh`, then `start.sh`.
Never drive an instance whose `process` check fails. It is not yours.

The checks use the host bundle's timestamp for both source trees. After rebuilding either bundle
independently, start a new run with the default full build. If a fresh build fails `build-fresh`
after a same-second edit, restarting with the full build updates the timestamp.

Several runs can live side by side (separate run ids, profiles and ports). Each command acts only
on the run named by `KEIZU_VERIFY_RUN`.

## Drive

`node $V/keizu.mjs <command>` connects over CDP, does one thing, appends it to
`<evidence>/actions.jsonl` and disconnects. VS Code keeps running between calls. Selectors are
Playwright selectors. They resolve inside the Git Keizu webview by default (`--in view`, the frame
that holds `#commitTable`); `--in workbench` targets the VS Code window itself (explorer, palette,
native-looking menus). `node $V/keizu.mjs help` lists everything:

| Command                                                                          | Use                                                                                                                            |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `open`                                                                           | F1 → localized Git Keizu view command, wait for .commit rows, print the count                                                  |
| `palette TEXT`                                                                   | F1, type TEXT, run the first match                                                                                             |
| `click SEL [--button right] [--modifiers Control] [--position X,Y]`              | Mouse click (`dblclick`, `hover` too)                                                                                          |
| `fill SEL VALUE` / `type TEXT` / `press KEY`                                     | Text input and keys (`press` goes to the focused element: `Escape`, `Control+f`, `ArrowDown`)                                  |
| `wait SEL [--state hidden]` / `count SEL` / `text SEL [--all]` / `attr SEL NAME` | Observe state                                                                                                                  |
| `shot NAME` / `aria NAME [--selector SEL]`                                       | Evidence: full-window PNG / ARIA snapshot YAML                                                                                 |
| `run FILE.mjs`                                                                   | Multi-step scenario: `export default async ({ page, view, evidence, instance }) => …` where `view()` returns the webview frame |

Stable handles used across the feature files are listed below. They come from the `web/` sources;
ids are stable, while visible labels follow the UI language, which is English with `--locale en`.

- **Commit rows:** `.commit`; one row by subject: `.commit:has-text("Add trail difficulty legend")`.
  Click a row at `--position 420,10` to stay clear of the graph and the ref labels.
- **Ref labels:** `.gitRef.head:has-text("feature/dark-theme")`, `.gitRef.tag`, and the overflow
  badge `.refOverflowCounter`.
- **Context menus:** `.contextMenuItem:has-text("Create Branch")`. Submenus open on `hover`.
- **Dialogs:** `#dialog`, inputs `#dialogInput0`, `#dialogInput1` and so on, confirm `#dialogAction`,
  cancel with `press Escape`.
- **Toolbar:** `#searchBtn`, `#branchCleanupBtn`, `#fetchBtn`, `#currentBtn`, `#refreshBtn`, and the
  branch filter `#branchControl`.
- **Commit details:** `#commitDetails`, its file list `#commitDetailsFiles .gitFile`, and the close
  button `#commitDetailsClose`.
- **Find:** `#findInput`, `#findPosition`, `#findStatus`, `#findPrev`, `#findNext`, `#findClose`.
- **File history:** `#fileHistoryBar`, `#fileHistoryPath`, `#fileHistoryExit`, and the current row
  `tr.fileHistoryCurrent`.

## Evidence

Everything goes to `.tmp/verify-git-keizu/evidence/<run-id>/` and survives `stop.sh`:

- `actions.jsonl`: readiness and drive commands with their arguments and result or error, including
  connection failures after the run metadata has been read
- `<name>.png` from `shot`, `<name>.aria.yaml` from `aria`
- `instance.json` (build HEAD, VS Code path and version, port) and `vscode.log`, copied there by
  `stop.sh`

What counts as proof:

- Drive the real user path: palette, status bar, toolbar, mouse and keyboard in the webview. Do not
  post messages into the webview or call extension internals.
- Capture the action and the resulting state. Take a `shot` before and after, plus an `aria`
  snapshot of the area that changed.
- Check side effects outside the UI. A branch, tag, stash or worktree operation is proven by the
  repository, not by the graph. For example, run `git -C <repo> branch --list` (path from
  `keizu.mjs info`) and save the output next to the screenshots, e.g.
  `git -C <repo> branch --list > .tmp/verify-git-keizu/evidence/<id>/branches-after.txt`.
- No mocks. The demo repository is local and real, and Git runs for real. The ordinary demo has an
  example HTTPS URL: do not send anything to it. Only [Push Tag](features/push-tag.md) uses
  disposable local bare destinations.
- Report the build you verified: `buildHead`, plus `buildDirty` when it was taken from uncommitted
  `src/` or `web/` edits.

## Clean up

```bash
bash $V/stop.sh "$KEIZU_VERIFY_RUN"
```

It signals only the process group that start.sh created, and only after checking that the leader
still runs with this run's profile. It never matches processes by name. It then removes
`runs/<id>/` (profile, demo repository, worktrees) and keeps `evidence/<id>/`. Run it after failed
attempts too.

From an interactive terminal, `rm` can ask for confirmation to remove read-only demo Git objects.

The cache under `.tmp/verify-git-keizu/cache/` is checkout-local by default and shared across
checkouts only when `KEIZU_VERIFY_CACHE` points at a common directory. stop.sh retains it either
way. Delete it by hand only to reclaim disk space.

## Pitfalls

- `--locale en` keeps labels English. Without it VS Code follows the OS locale, and the menu text in
  the feature files will not match.
- A ref label or the graph column swallows clicks meant for the row. Use `--position 420,10` on
  `.commit` rows.
- Dialog checkboxes (for example `Check out` in Create Branch) are styled. A click on the input or
  its label cell changes nothing; click `#dialog .dialogFormCheckbox .customCheckbox`. Confirm the
  state with an `aria` snapshot (`checkbox "Check out" [checked]`). `attr … checked` only reflects
  the initial HTML attribute.
- Right after a webview takes focus it can swallow F1. `palette` and `open` press it again until
  the palette appears. If you send keys yourself, check that the expected UI actually opened.
- Uncommitted changes in the demo block checkout and similar operations. That is real behaviour;
  report it rather than cleaning the demo to make a step pass.
- Webview content is not reachable with `--in workbench`, and VS Code chrome (explorer, palette, editor
  context menus) is not reachable with the default `--in view`.
