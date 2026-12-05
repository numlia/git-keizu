# Test Perspectives: web/worktreeHistorySession.ts

> Source: `web/worktreeHistorySession.ts`
> Generated: 2026-12-05T00:00:00Z
> Language: TypeScript
> Test Framework: Vitest

## S1: Attempt ownership and one target base

> Origin: Feature 063-01 (worktree file history)
> Added: 2026-12-05
> Status: active
> Supersedes: -
> Signature: `WorktreeHistorySession.begin(key), owns(key), cancel(key), exit()`
> Target Path: `web/worktreeHistorySession.ts` (Attempt ownership and one target base)
> Test File: `tests/web/worktreeHistorySession.test.ts`

W2/W3/W5/W6/W8. Give original base, active A, pending B and a later manual selection distinguishable rows, scroll, controls and details.

| Case ID | Input / Precondition                                                                             | Perspective                           | Expected Result                                                                                                                              | Test method                                                      |
| ------- | ------------------------------------------------------------------------------------------------ | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| TC-001  | With A active on a temporary graph, begin same-repo B then supersede B before its probe returns. | Validation - replacement lifetime     | The latest attempt owns the key. A's current view and the first base survive cancellation, late results and errors.                          | `supersedes a replacement while retaining the active file base`  |
| TC-002  | Reuse the applied target, refresh that target, or open it after another repository was restored. | Normal - target capture point         | Reuse needs no reselection. A refresh captures target state before clearing it. When switching, only the applied target supplies the base.   | `captures only the target before its first temporary change`     |
| TC-003  | Complete a replacement from A's temporary-only row, then exit twice.                             | Normal - one base                     | File-level exit runs before the single base restore. A replacement cannot overwrite the original depth, controls, target, scroll or details. | `restores the original base once across successful replacements` |
| TC-004  | Exit while B is pending, then deliver its result or an old restore after manual navigation.      | Validation - restored state ownership | The old callbacks cannot resurrect B, reselect a stale row, or restore a snapshot over the newer action.                                     | `releases pending replacement and stale restore ownership`       |
| TC-005  | During a depth-only session, request current rows, persist, then exit.                           | Normal - depth-only return            | Active reads use the temporary depth. Saved and restored views use the original depth and base rows, selection, scroll and details.          | `restores depth-only sessions from the original base`            |

## S2: Candidate staging and consent

> Origin: Feature 063-01 (worktree file history)
> Added: 2026-12-05
> Status: active
> Supersedes: -
> Signature: `WorktreeHistorySession candidate selection, depth projection and completion`
> Target Path: `web/worktreeHistorySession.ts` (Candidate staging and consent)
> Test File: `tests/web/worktreeHistorySession.test.ts`

W3/W4. Supply deferred typed results for each serial and preserve distinct pre-attempt and mode-level snapshots. A null position denotes a candidate-window hit.

| Case ID | Input / Precondition                                                                                                                                               | Perspective                        | Expected Result                                                                                                                                                           | Test method                                                      |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| TC-006  | Return verified exhaustion successively for current, all refs and current plus detached, then a hit for all refs plus detached. Repeat with equivalent candidates. | Normal - candidate precedence      | Offers begin only after finding a destination. The candidate sequence preserves order, skips duplicates and includes the two changes in the final offer.                  | `tries distinct candidates in order and discloses their changes` |
| TC-007  | Project depth from an ordinary hit using the effective load increment so the result equals 20,000.                                                                 | Boundary - exact consent threshold | Apply without a depth prompt at exactly 20,000. A pin in the candidate window uses current depth.                                                                         | `applies a depth of 20000 without prompting`                     |
| TC-008  | Project a depth of 20,001, accept, then repeat with dismissal.                                                                                                     | Boundary - threshold plus one      | A single depth consent precedes any load. Acceptance uses 20,001; dismissal preserves the pre-attempt state.                                                              | `requires consent above 20000`                                   |
| TC-009  | Dismiss the filter/detached reveal, or accept it and dismiss a subsequent depth prompt.                                                                            | Validation - staged consent        | Neither path changes rows, controls, cursor, depth, scroll or details, including when an older file is active.                                                            | `rolls back both first and second prompt dismissal`              |
| TC-010  | Deliver failed, changed, cancelled or fully exhausted results with a pending, incomplete or legacy applied snapshot.                                               | Validation - verified outcomes     | Only verified exhaustion advances candidates or reports no displayable match. Changed and failed reads stop; cancellation is silent, and a legacy miss waits for refresh. | `distinguishes changed unknown cancelled and exhausted probes`   |
| TC-011  | After consent repeat the reply or vary key, serial, generation, proof or query while an owned read is pending.                                                     | Validation - exact staged apply    | Only the matching operation can commit once, after the final graph and its eligible row are ready.                                                                        | `commits a staged result once to its owning generation`          |
| TC-012  | Lose graph focus while consent is pending, repaint compatibly, or revoke an older dialog after a newer one opens.                                                  | Validation - consent ownership     | Focus loss cancels consent. Compatible repaint retains the same dialog; an older cancellation affects only its own dialog.                                                | `keeps or dismisses only the owned confirmation`                 |
| TC-013  | Apply a branch, author or remote edit while temporary state is active, or cancel an uncommitted edit.                                                              | Normal - committed edit            | Applying overlays only the edited value on the original controls and leaves history. Cancelling keeps the active graph and base.                                          | `overlays only a committed control on the base`                  |
