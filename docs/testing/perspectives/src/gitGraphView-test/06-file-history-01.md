# Test Perspectives: src/gitGraphView.ts

> Source: `src/gitGraphView.ts`
> Generated: 2026-09-08T00:00:00Z
> Language: TypeScript
> Test Framework: Vitest
> Responsibility: file-history

## S34: fileHistory routing, requestId validation and response echo

> Origin: Feature 055-07 (light-spec-plan)
> Added: 2026-09-08
> Status: active
> Supersedes: -
> Signature: `case "fileHistory"` in `private respondToMessage()` (after `case "fetchAvatar"`)
> Target Path: `src/gitGraphView.ts` (message switch; to be updated to a line range after implementation)
> Test File: `tests/src/gitGraphView.test.ts`

Perspectives for the routing where only requests for registered repositories pass the leading filter (`src/gitGraphView.ts:161-170`), and only when `Number.isSafeInteger(requestId) && requestId > 0` holds is `dataSource.getFileHistory()` called once and `repo` / `requestId` / `anchorHash` / `filePath` echoed (implementation plan §4 Task 3, implementation items 2 to 3). Git arguments and entry computation belong to `src/dataSource-test/07-file-history-01.md` S49 to S50, and hash / path validation to the DataSource side; they are not in this table.

| Case ID | Input / Precondition                                                                                | Perspective (Normal / Validation / Exception / External / Boundary / Type) | Expected Result                                                                                                     | Notes                                      |
| ------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| TC-173  | Receive `{ command: "fileHistory", repo: <unregistered repo>, requestId: 1, anchorHash, filePath }` | Validation - unregistered repository                                       | The call counts of `dataSource.getFileHistory` and `postMessage` are 0 (no response)                                | Left to the existing leading filter        |
| TC-174  | A request with `requestId: 0`                                                                       | Boundary - requestId 0                                                     | The call counts of `getFileHistory` and `postMessage` are 0                                                         | Does not satisfy `> 0`                     |
| TC-175  | A request with `requestId: -1`                                                                      | Validation - negative number                                               | The call counts of `getFileHistory` and `postMessage` are 0                                                         | -                                          |
| TC-176  | A request with `requestId: 1.5`                                                                     | Type - non-integer                                                         | The call counts of `getFileHistory` and `postMessage` are 0                                                         | `Number.isSafeInteger` is false            |
| TC-177  | A request with `requestId: Number.MAX_SAFE_INTEGER + 1`                                             | Boundary - safe integer limit +1                                           | The call counts of `getFileHistory` and `postMessage` are 0                                                         | -                                          |
| TC-178  | A request with `requestId: 1` (the smallest valid value)                                            | Boundary - smallest valid value                                            | `getFileHistory` is called once, and `postMessage` is called with 1 response of `command: "fileHistory"`            | -                                          |
| TC-179  | A request with `requestId: Number.MAX_SAFE_INTEGER`                                                 | Boundary - safe integer limit                                              | `getFileHistory` is called once, and the response's `requestId` is the same value                                   | -                                          |
| TC-180  | A request with a registered repo, `requestId: 5`, `anchorHash: "abc"`, `filePath: "src/a.txt"`      | Normal - delegation to the DataSource                                      | `getFileHistory` is called once with `("<repo>", "abc", "src/a.txt")`                                               | Arguments are not modified                 |
| TC-181  | The response to the same request                                                                    | Normal - echo of the request identity                                      | The response's `viewId` / `repo` / `requestId` / `anchorHash` / `filePath` match the request values with `toBe`     | -                                          |
| TC-182  | `getFileHistory` returns an entries array                                                           | Normal - same reference for entries                                        | The response's `entries` is the same reference as the return value with `toBe` (not converted)                      | -                                          |
| TC-183  | `getFileHistory` returns `null`                                                                     | Normal - null passed through                                               | The response's `entries` is `null` (not folded into `[]` or `undefined`), and `postMessage` is called once          | Failures also get a response               |
| TC-184  | A request with a valid requestId and `anchorHash: "zz"` (invalid hash)                              | Normal - hash / path validation is delegated                               | `getFileHistory` is called once with `"zz"` passed as is, and the response's `entries` is the return value (`null`) | Validation belongs to the DataSource owner |

### Failure-source inventory (include-or-justify) — added by Feature 055-07 (S34)

| Failure source                                                                   | Covering case or reason for exclusion                                                                                                                                                                  |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Responding to an unregistered repository                                         | TC-173                                                                                                                                                                                                 |
| Responding to an invalid requestId (0 / negative / non-integer / over the limit) | TC-174 to TC-177                                                                                                                                                                                       |
| Missing a valid requestId (boundary)                                             | TC-178, TC-179                                                                                                                                                                                         |
| Missing echo fields or modified values                                           | TC-181, TC-182, TC-184                                                                                                                                                                                 |
| Folding `null` into `[]` or `undefined`                                          | TC-183                                                                                                                                                                                                 |
| Duplicate DataSource calls or modified arguments                                 | TC-180                                                                                                                                                                                                 |
| Boundary values (0 / minimum / maximum / +/-1 / empty / NULL)                    | 0: TC-174. minimum: TC-178. maximum: TC-179. +1: TC-177. NULL: TC-183. empty: excluded(requestId is a number, and the empty-string check of `anchorHash` / `filePath` belongs to the DataSource owner) |
| External dependency × failure mode                                               | excluded(`getFileHistory()` maps Git failures to `null`, and TC-183 pins that the routing passes it through)                                                                                           |
| Exception and error paths                                                        | excluded(no throw branch is added to the case clause)                                                                                                                                                  |
| Stale response / missing anchor / DOM re-creation / unload                       | excluded(belongs to the webview owner. The host responds per request)                                                                                                                                  |

**Failure-category coverage (diversity floor)**:

- Validation: TC-173, TC-175
- Exception: excluded(no throw path; see the table above)
- External: excluded(see the table above)
- Boundary: TC-174, TC-177 to TC-179
- Type: TC-176
- Normal: TC-180 to TC-184

**Failure/normal ratio (smoke detector)**: 5 normal cases, 7 failure cases. This section covers one routing case, its failure sources are limited to the document, repo and request ID checks, and they are all listed in the table above. No cases are added or removed just to adjust the ratio.

## S48: Own resource resolution and graph delivery

> Origin: Feature 063-01 (worktree file history)
> Added: 2026-12-05
> Updated: 2026-12-30
> Status: active
> Supersedes: -
> Signature: `GitKeizuView worktree history command and respondToMessage`
> Target Path: `src/gitGraphView.ts` (Own resource resolution and graph delivery)
> Test File: `tests/src/gitGraphView.test.ts`

W1/W2/W3/W8. Defer resource resolution, registration, panel readiness and graph application independently. Observe notifications, panel creation/reveal, Git calls, last active repo and watcher roots.

| Case ID | Input / Precondition                                                                                                                                | Perspective                                | Expected Result                                                                                                                                                        | Test method                                                             |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| TC-436  | Delay A, start B on an identical relative path in another worktree, then resolve or reject A.                                                       | Validation - superseded preflight          | Only B may register, open, notify or begin a walk. A's signal is aborted.                                                                                              | `supersedes the older invocation before it can open or notify`          |
| TC-437  | Repeat the same file, or launch an invalid gesture before the first lookup resolves.                                                                | Validation - new identity at handler entry | Each invocation owns a fresh identity before validation. An invalid B cancels A despite opening no graph.                                                              | `assigns a fresh owner even to duplicate and invalid launches`          |
| TC-438  | Resolve absence, unborn, changed, error and ineligible fixtures without an existing panel.                                                          | Normal - pre-panel outcomes                | The current invocation gets the appropriate localized outcome; absence names the path and HEAD for all absence causes. No repository or panel changes.                 | `reports pre-panel outcomes without opening a graph`                    |
| TC-439  | Resolve the nested or linked worktree root, delay registration, then supersede or return a registry with no exact key.                              | Validation - exact registration            | Only a current exact root can open. A colliding normalized path cannot reveal the registered neighbor.                                                                 | `checks the exact registered root after registration completes`         |
| TC-440  | Create a panel with a different saved repo; send ready, duplicate ready, wrong applied and duplicate target applied in either initialization order. | Normal - ready and applied handshake       | Only the live document receives the entry. The saved repo never starts its walk; the target starts one walk with the captured OID and path.                            | `waits for the target applied graph before walking exactly once`        |
| TC-441  | Start in a visible or hidden retained target panel.                                                                                                 | Normal - retained readiness                | Reuse the live panel and its ready document, reveal only within the current gesture and deliver a single entry.                                                        | `reuses ready retained panels without duplicate walks`                  |
| TC-442  | Move focus to another editor, tab, window or sidebar while registration is pending; separately send a manual interrupt after arming.                | Validation - launch context lost           | No delayed reveal, walk or error steals focus. A matching interrupt cancels only its armed invocation.                                                                 | `cancels a delayed reveal after the launch context changes`             |
| TC-443  | Close while preflight is unbound, or dispose and recreate HTML after begin or a historical details request.                                         | Validation - document lifetime             | No old open, entries, error or legacy history reply reaches the replacement document, even with the same repo and path.                                                | `invalidates pending and bound work on close or recreation`             |
| TC-449  | Fail preflight A in a ready graph, hide the retained panel, launch B, then return to the panel. Repeat with an interrupted launch.                  | Validation - retained arm ownership        | B re-arms the live document before delivering its file and starts exactly one walk. Late results and a re-delivery after a manual interruption cannot select anything. | `binds a hidden launch after a failed visible preflight`                |
| TC-450  | Delay the real repository manager's Git check for A, then launch B or an invalid gesture before releasing A's check.                                | Validation - pending registration          | Only the owning launch can add a root, save repository state and notify the view or status bar.                                                                        | `discards a superseded registration before publishing repository state` |

## S49: Guard branch watcher effects and proof lifetime

> Origin: Feature 063-01 (worktree file history)
> Added: 2026-12-05
> Status: active
> Supersedes: -
> Signature: `GitKeizuView.respondToMessage and panel disposal`
> Target Path: `src/gitGraphView.ts` (Guard branch watcher effects and proof lifetime)
> Test File: `tests/src/gitGraphView.test.ts`

W2/W3/W4/W8. Resolve deferred reads in reverse order while observing both persisted and externally installed state.

| Case ID | Input / Precondition                                                                                                | Perspective                        | Expected Result                                                                                                                                                                                                                                                                                                                                          | Test method                                                  |
| ------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| TC-444  | Select A, then B, then A again with different request identities; resolve old branch and watcher-root reads last.   | Validation - selection identity    | Only the current A response updates rows, the saved repository and watcher roots, including when the cancelled file lookup had already selected B. A later file-menu command supersedes pending SCM reveals and selections, including a second registration read. Closing and reopening the panel keeps the file command’s already displayed repository. | `rejects stale branch saves and watcher starts across A B A` |
| TC-445  | Run the same interleaving across restored, manual and command selection or a retained-panel watcher restart.        | Validation - selection source      | Startup keeps the saved repository until the ready document receives an owned invocation. After that invocation selects B, Escape during a branch or watcher-root read keeps B selected, saved and watched. A later manual selection supersedes both reads.                                                                                              | `gates restored manual and retained watcher writes by owner` |
| TC-446  | Probe or apply with a different view, invocation, root, origin, serial or proof, or unapproved supplementary start. | Validation - proof ownership       | No stale read is applied and no unowned start reaches Git. The valid request receives only its own result.                                                                                                                                                                                                                                               | `binds probes and graph proofs to the captured entry`        |
| TC-447  | Supersede a running scan, interrupt pending B while A is active, then send late results, errors, finish or leave.   | Validation - late operations       | B's cancelled reader closes and only its pending token is revoked. A's working starts persist until A's own leave.                                                                                                                                                                                                                                       | `releases only the matching pending proof or active starts`  |
| TC-448  | Finish successfully twice, deliberately close the panel, then send a late applied signal.                           | Boundary - completion and disposal | Success is observed once; pending proofs/controllers close on disposal and no walk restarts.                                                                                                                                                                                                                                                             | `closes outstanding work and ignores duplicate completion`   |
