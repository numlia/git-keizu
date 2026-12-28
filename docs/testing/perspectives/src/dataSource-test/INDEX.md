# Test Perspectives Manifest: src/dataSource.ts

> Source: `src/dataSource.ts`
> Storage Mode: sharded
> Generated: 2026-12-28T15:02:00Z
> Language: TypeScript
> Test Framework: Vitest
> Total Shards: 11
> Total Sections: 59
> Total Cases: 416

## Shards

| Shard File                  | Responsibility     | Sections | Cases | Last Updated |
| --------------------------- | ------------------ | -------- | ----- | ------------ |
| 01-history-diff-01.md       | history-diff       | 11       | 70    | 2026-11-22   |
| 01-history-diff-02.md       | history-diff       | 2        | 19    | 2026-11-23   |
| 02-branch-worktree-01.md    | branch-worktree    | 9        | 47    | 2026-09-13   |
| 02-branch-worktree-02.md    | branch-worktree    | 5        | 49    | 2026-08-06   |
| 02-branch-worktree-03.md    | branch-worktree    | 2        | 38    | 2026-12-28   |
| 03-author-watch-paths-01.md | author-watch-paths | 8        | 38    | 2026-11-22   |
| 04-spawn-refname-diff-01.md | spawn-refname-diff | 11       | 58    | 2026-12-28   |
| 05-git-path-01.md           | git-path           | 1        | 3     | 2026-07-19   |
| 06-branch-cleanup-01.md     | branch-cleanup     | 1        | 14    | 2026-08-25   |
| 07-file-history-01.md       | file-history       | 4        | 47    | 2026-10-28   |
| 07-file-history-02.md       | file-history       | 5        | 33    | 2026-12-06   |

## Origin Coverage

| Origin                                                                 | Shard Files                                           |
| ---------------------------------------------------------------------- | ----------------------------------------------------- |
| Bug fix (git-2-56-follow-lineage)                                      | 07-file-history-01.md                                 |
| Feature 001 (menu-bar-enhancement) Task 3.2                            | 01-history-diff-01.md                                 |
| Feature 001 (menu-bar-enhancement) Task 4.2                            | 01-history-diff-01.md                                 |
| Feature 001 (menu-bar-enhancement) Task 5.2                            | 01-history-diff-01.md                                 |
| Feature 003 (ux-fixes-and-enhancements) Task 4.2                       | 01-history-diff-01.md                                 |
| Feature 006 (git-graph-parity) (aidd-spec-tasks-test)                  | 02-branch-worktree-01.md, 03-author-watch-paths-01.md |
| Feature 011 (author-filter-fix) (aidd-spec-tasks-test)                 | 03-author-watch-paths-01.md                           |
| Feature 012 (ui-enhancements) (aidd-spec-tasks-test)                   | 03-author-watch-paths-01.md                           |
| Feature 014 (dialog-defaults) (aidd-spec-tasks-test)                   | 02-branch-worktree-01.md                              |
| Feature 015 (commit-sort-order) (aidd-spec-tasks-test)                 | 02-branch-worktree-01.md                              |
| Feature 016 (worktree-support) (aidd-spec-tasks-test)                  | 02-branch-worktree-01.md                              |
| Feature 033 (watch-refresh-scope) Task 1                               | 03-author-watch-paths-01.md                           |
| Feature 045 (defensive-fixes) (light-spec-plan)                        | 04-spawn-refname-diff-01.md, 05-git-path-01.md        |
| Feature 047 (safe-remote-checkout-and-explicit-push) (light-spec-plan) | 02-branch-worktree-02.md                              |
| Feature 051 (remote-checkout-pull) (light-spec-plan)                   | 02-branch-worktree-02.md                              |
| Feature 052 (detached-worktree-display) (light-spec-plan)              | 02-branch-worktree-03.md                              |
| Feature 053 (detached-worktree-menu) (light-spec-plan)                 | 02-branch-worktree-01.md                              |
| Feature 055-03 (light-spec-plan)                                       | 06-branch-cleanup-01.md                               |
| Feature 055-07 (light-spec-plan)                                       | 07-file-history-01.md                                 |
| Feature 061-02 (full history search)                                   | 01-history-diff-02.md                                 |
| Feature 061-02 (large history browsing)                                | 01-history-diff-01.md                                 |
| Feature 063-01 (worktree file history)                                 | 07-file-history-02.md                                 |
| Feature 064-02 (historical image preview)                              | 04-spawn-refname-diff-01.md                           |
| Feature 065-01 (#177)                                                  | 02-branch-worktree-03.md, 04-spawn-refname-diff-01.md |
| test-plan (既存テスト)                                                 | 01-history-diff-01.md                                 |
| フェーズ1 修正 H2 (rename-tracking-repair)                             | 02-branch-worktree-01.md                              |
| フェーズ1 修正 M2 (spawn-buffer-concat)                                | 01-history-diff-01.md                                 |
| フェーズ2 修正 M1 (author-filter-regex-escape)                         | 03-author-watch-paths-01.md                           |
| フェーズ2 修正 M3 (detached-head-detection)                            | 01-history-diff-01.md                                 |
| フェーズ2 修正 M3 (spawn-locale-lc-all-c)                              | 01-history-diff-01.md                                 |
| フェーズ3 修正 L1 (spawn-stderr-drain)                                 | 04-spawn-refname-diff-01.md                           |
| フェーズ3 修正 L2 (spawn-conditional-trailing-slice)                   | 04-spawn-refname-diff-01.md                           |
| フェーズ3 修正 L4 (ref-name-option-injection-guard)                    | 04-spawn-refname-diff-01.md                           |
| フェーズ3 修正 L5 (diff-nul-delimited-parse)                           | 04-spawn-refname-diff-01.md                           |
