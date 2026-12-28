# Test Perspectives Manifest: web/main.ts

> Source: `web/main.ts`
> Storage Mode: sharded
> Generated: 2026-12-28T11:17:38Z
> Language: TypeScript
> Test Framework: Vitest
> Total Shards: 21
> Total Sections: 77
> Total Cases: 547

## Shards

| Shard File                      | Responsibility         | Sections | Cases | Last Updated |
| ------------------------------- | ---------------------- | -------- | ----- | ------------ |
| 01-rendering-01.md              | rendering              | 7        | 35    | 2026-03-05   |
| 01-rendering-02.md              | rendering              | 0        | 0     | 2026-09-24   |
| 01-rendering-03.md              | rendering              | 3        | 40    | 2026-10-17   |
| 02-context-menu-01.md           | context-menu           | 5        | 40    | 2026-07-04   |
| 02-context-menu-02.md           | context-menu           | 0        | 0     | 2026-09-25   |
| 03-compare-find-01.md           | compare-find           | 4        | 27    | 2026-11-28   |
| 04-keyboard-selection-01.md     | keyboard-selection     | 1        | 8     | 2026-02-27   |
| 04-keyboard-selection-02.md     | keyboard-selection     | 0        | 0     | 2026-09-28   |
| 05-state-response-01.md         | state-response         | 10       | 38    | 2026-05-10   |
| 05-state-response-02.md         | state-response         | 6        | 39    | 2026-10-27   |
| 06-file-actions-01.md           | file-actions           | 4        | 39    | 2026-12-13   |
| 07-load-count-01.md             | load-count             | 4        | 23    | 2026-11-23   |
| 08-request-queue-01.md          | request-queue          | 4        | 32    | 2026-12-28   |
| 09-branch-cleanup-01.md         | branch-cleanup         | 2        | 12    | 2026-10-27   |
| 10-file-history-01.md           | file-history           | 3        | 34    | 2026-09-28   |
| 10-file-history-02.md           | file-history           | 3        | 25    | 2026-12-05   |
| 11-state-persistence-01.md      | state-persistence      | 1        | 3     | 2026-09-12   |
| 12-path-highlight-01.md         | path-highlight         | 1        | 15    | 2026-10-03   |
| 13-keyboard-accessibility-01.md | keyboard-accessibility | 4        | 55    | 2026-10-07   |
| 13-keyboard-accessibility-02.md | keyboard-accessibility | 10       | 53    | 2026-10-08   |
| 14-history-search-01.md         | history-search         | 5        | 29    | 2026-12-06   |

## Origin Coverage

| Origin                                                               | Shard Files                                                      |
| -------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Feature 001 (menu-bar-enhancement) Task 3.4                          | 01-rendering-01.md                                               |
| Feature 001 (menu-bar-enhancement) Task 4.4                          | 02-context-menu-01.md                                            |
| Feature 001 (menu-bar-enhancement) Task 5.4                          | 02-context-menu-01.md                                            |
| Feature 001 (menu-bar-enhancement) Task 6.2                          | 05-state-response-01.md                                          |
| Feature 002 (menubar-search-diff) Task 4.3                           | 03-compare-find-01.md                                            |
| Feature 004 (webview-ux-polish) (aidd-spec-tasks-test)               | 01-rendering-01.md                                               |
| Feature 005 (webview-ux-enhancements) (aidd-spec-tasks-test)         | 04-keyboard-selection-01.md, 05-state-response-01.md             |
| Feature 006 (git-graph-parity) (aidd-spec-tasks-test)                | 01-rendering-01.md, 02-context-menu-01.md, 03-compare-find-01.md |
| Feature 010 (mute-branch-label-fix) (aidd-spec-tasks-test)           | 01-rendering-01.md                                               |
| Feature 012 (ui-enhancements) (aidd-spec-tasks-test)                 | 05-state-response-01.md                                          |
| Feature 013 (scroll-position-restore) (aidd-spec-tasks-test)         | 05-state-response-01.md                                          |
| Feature 015 (commit-sort-order) (aidd-spec-tasks-test)               | 02-context-menu-01.md                                            |
| Feature 026 (commit-detail-open-file) (aidd-spec-tasks-test)         | 06-file-actions-01.md                                            |
| Feature 039 (show-recent-actions-runtime-sync) (light-spec-plan)     | 05-state-response-01.md                                          |
| Feature 040 (settings-and-copy-polish) (light-spec-plan)             | 07-load-count-01.md                                              |
| Feature 041 (refresh-contention-and-dialog-escape) (light-spec-plan) | 08-request-queue-01.md                                           |
| Feature 055-03 (light-spec-plan)                                     | 09-branch-cleanup-01.md                                          |
| Feature 055-07 (light-spec-plan)                                     | 10-file-history-01.md                                            |
| Feature 055-07 (light-spec-plan) Task 8                              | 06-file-actions-01.md                                            |
| Feature 055-09 (light-spec-plan)                                     | 06-file-actions-01.md                                            |
| Feature 056 (retain-context-when-hidden) issue #48                   | 11-state-persistence-01.md                                       |
| Feature 059-02 (light-spec-plan)                                     | 01-rendering-03.md, 05-state-response-02.md                      |
| Feature 060 (light-spec-plan)                                        | 01-rendering-03.md, 10-file-history-01.md                        |
| Feature 060-02 (light-spec-plan)                                     | 10-file-history-01.md                                            |
| Feature 060-03 addendum (light-spec-plan)                            | 08-request-queue-01.md                                           |
| Feature 061-01 (light-spec-plan)                                     | 12-path-highlight-01.md                                          |
| Feature 061-02 (full history search)                                 | 14-history-search-01.md                                          |
| Feature 061-02 (large history browsing)                              | 07-load-count-01.md                                              |
| Feature 061-05 (light-spec-plan)                                     | 13-keyboard-accessibility-01.md, 13-keyboard-accessibility-02.md |
| Feature 061-05 (light-spec-plan) review fix                          | 13-keyboard-accessibility-02.md                                  |
| Feature 061-05 (light-spec-plan) user follow-up                      | 13-keyboard-accessibility-02.md                                  |
| Feature 061-06 (light-spec-plan)                                     | 01-rendering-03.md                                               |
| Feature 061-07 (saved working-tree comparisons)                      | 03-compare-find-01.md                                            |
| Feature 062-01 (PR #114 follow-up)                                   | 05-state-response-02.md, 09-branch-cleanup-01.md                 |
| Feature 063-01 (worktree file history)                               | 10-file-history-02.md                                            |
| Feature 064-02 (historical image preview)                            | 06-file-actions-01.md                                            |
| Feature 065-01 (#177)                                                | 08-request-queue-01.md                                           |
| フェーズ2 修正 M12 (author-dropdown-merge-options)                   | 05-state-response-02.md                                          |
| フェーズ2 修正 M12 (author-dropdown-unconditional-rebuild)           | 05-state-response-02.md                                          |
| フェーズ3 修正 L15 (avatar-raw-email-compare)                        | 05-state-response-02.md                                          |
| フェーズ3 修正 L16 (ref-dataset-raw-read)                            | 02-context-menu-01.md                                            |
| フェーズ3 修正 L17 (restore-loading-resend-commit-details)           | 05-state-response-02.md                                          |
| 回帰修正 (checkout-active-branch-force-render)                       | 08-request-queue-01.md                                           |
