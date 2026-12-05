# Test Perspectives: src/dataSource.ts

> Source: `src/dataSource.ts`
> Generated: 2026-12-05T00:00:00Z
> Language: TypeScript
> Test Framework: Vitest
> Responsibility: file-history

## S58: Resolve the committed blob at the selected worktree HEAD

> Origin: Feature 063-01 (worktree file history)
> Added: 2026-12-05
> Status: active
> Supersedes: -
> Signature: `DataSource.resolveWorktreeFile(fsPath: string, signal: AbortSignal): Promise<FileResolution>`
> Target Path: `src/dataSource.ts` (Resolve the committed blob at the selected worktree HEAD)
> Test File: `tests/src/worktreeFileHistory.git.test.ts`

W1. Use disposable Git repositories. Inspect the root, full OID, symbolic attachment and exact relative path independently. Inject failures or deferred reads at the specific Git or filesystem boundary.

| Case ID | Input / Precondition                                                                                                                      | Perspective                              | Expected Result                                                                                                                      | Test method                                                   |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| TC-409  | Commit src/format.ts, then change only README at an unrelated tip and modify src/format.ts locally.                                       | Normal - committed identity              | Resolution returns the owning root, the unrelated tip's full OID and branch ref, and src/format.ts. The traversal starts there.      | `resolves a tracked edit at an unrelated tip`                 |
| TC-410  | Select same-named files in a containing repo, its nested repo and a linked worktree checked out elsewhere.                                | Normal - owning worktree                 | Each file resolves to its own root, HEAD, attachment and relative path.                                                              | `resolves nested and linked worktree origins independently`   |
| TC-411  | Select a tracked empty blob, literal bracket expression beside a similarly named file, mixed case, spaces, tabs or representable Unicode. | Normal - literal lookup                  | The entire path after the first record tab matches exactly, including an empty blob. Only the selected file's entries are returned.  | `accepts empty blobs and exact literal Git names`             |
| TC-412  | Select a tracked symlink leaf (including a dangling target) through an aliased parent directory.                                          | Normal - native identity                 | Resolution preserves the link's committed name and owning directory and walks the link's history.                                    | `preserves symlink leaves through directory aliases`          |
| TC-413  | Check an untracked file, staged addition, staged or unstaged rename destination, and a deleted path recreated locally.                    | Boundary - committed tree has no entry   | Each returns absent with the exact selected relative path, even when earlier history exists.                                         | `reports the same absence for every absent HEAD path`         |
| TC-414  | Read a tree or gitlink instead of a blob, or select a folder directly.                                                                    | Validation - ineligible entry            | Each result is ineligible and no committed-file walk begins.                                                                         | `rejects folders trees and gitlinks`                          |
| TC-415  | On POSIX use distinct repositories named a\b and a/b containing different x.ts files; also select a filename with a literal backslash.    | Validation - graph key collision         | Unrepresentable root and leaf are rejected before graph registration. The other repository is never used.                            | `rejects native paths that alias another graph key`           |
| TC-416  | Use a root ending in whitespace, native Windows separators, an escaping path or a path-bearing read with lossy decoding.                  | Validation - lossless path boundary      | Valid root whitespace survives and native separators map to the exact Git path. An escape or lossy decoding never yields an ok file. | `requires a lossless root and file path`                      |
| TC-417  | Capture an unborn branch with verified empty HEAD, then force an unreadable repository or failed revision read.                           | External - revision lookup               | Only verified unborn state returns unborn. A failed read returns error.                                                              | `distinguishes an unborn branch from a revision read failure` |
| TC-418  | Use a SHA-256 repository, then inject an abbreviated or malformed revision.                                                               | Type - revision format                   | A full 64-hex OID returns unsupported and a malformed revision returns error. Neither yields a file.                                 | `distinguishes unsupported hashes from malformed revisions`   |
| TC-419  | Between capture reads detach or attach at the same OID, switch branch at the same OID, or move HEAD.                                      | Validation - mixed checkout              | Each produces changed. A stable detached capture preserves branchRef null and the verified OID.                                      | `validates both revision and attachment at capture close`     |
| TC-420  | Fail ls-tree, append an extra record, omit its NUL, damage its header or return the wrong path.                                           | External - failed or malformed tree read | Each produces error, distinct from the successful empty lookup.                                                                      | `rejects unverified tree records`                             |

## S59: Captured-origin traversal and cancellation

> Origin: Feature 063-01 (worktree file history)
> Added: 2026-12-05
> Status: active
> Supersedes: -
> Signature: `DataSource.getFileHistory(repo, anchorHash, filePath, signal?, origin?)`
> Target Path: `src/dataSource.ts` (Captured-origin traversal and cancellation)
> Test File: `tests/src/worktreeFileHistory.git.test.ts`

W1/W3. Compare full hash membership and historical paths with real histories. Existing rename, path-reuse, deletion, qualifying-merge and diff suites remain regression checks.

| Case ID | Input / Precondition                                                                                        | Perspective                   | Expected Result                                                                                                        | Test method                                                   |
| ------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| TC-421  | Build a qualifying merge reachable from the captured HEAD and unreachable from the last single-path change. | Normal - full ancestry        | Traversal includes the qualifying merge from the captured OID. Traversal from the single-path change omits it.         | `traverses qualifying merges from the full worktree origin`   |
| TC-422  | Return a successful empty traversal and separately fail a rename, ancestry or lineage subprocess.           | External - walk outcome       | Successful emptiness yields [] and failed traversal yields null. Three-argument historical calls still work.           | `distinguishes an empty walk from a failed walk`              |
| TC-423  | Abort during resolution, a running rename query or ancestry traversal.                                      | External - cancelled child    | The running child terminates, subsequent Git reads do not start, and no usable result escapes the cancelled operation. | `stops the running Git child and all remaining history reads` |
| TC-439  | Add an identical empty or nonempty file beside its source and later rename it.                              | Boundary - copied destination | Worktree traversal includes the new path's addition and subsequent rename without any commits from its copy source.    | `ends a copied worktree lineage at the destination birth`     |

## S60: Verify candidate order and ordinary position

> Origin: Feature 063-01 (worktree file history)
> Added: 2026-12-05
> Status: active
> Supersedes: -
> Signature: `DataSource.probeFileHistory(input, hashes, signal): Promise<ProbeResult>`
> Target Path: `src/dataSource.ts` (Verify candidate order and ordinary position)
> Test File: `tests/src/worktreeFileHistory.git.test.ts`

W3/W4. For each query, obtain expected hashes and row types independently through getCommits at the candidate window and projected depth. Exercise each commit ordering and vary branches, authors and remote visibility.

| Case ID | Input / Precondition                                                                                                                                                              | Perspective                              | Expected Result                                                                                                                                                                        | Test method                                                       |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| TC-424  | Keep an older authored member in the current query while the newer member is filtered out.                                                                                        | Normal - current candidate               | The current candidate wins with the first eligible hash in displayed order, before any broader candidate.                                                                              | `prefers an older match retained by the current filter`           |
| TC-425  | Start with 300 verified ordinary rows and a first eligible match at position 925; insert extra display rows and include a skipped stash.                                          | Normal - ordinary position               | The result reports 925 regardless of display index. The reader closes at the match, even if an older record is unreadable.                                                             | `counts only ordinary positions beyond a verified prefix`         |
| TC-426  | Use a short verified ordinary prefix with more rows available, then remove the paging token.                                                                                      | Boundary - short or unpaged prefix       | Resume after the actual hash count. Only successful verified EOF proves end.                                                                                                           | `scans beyond short prefixes and missing page tokens`             |
| TC-427  | Remove the Bob author filter after 300 current rows; Alice's matching detached pin lies in the new initial window.                                                                | Normal - fresh candidate                 | Start the new query at its own first row. Its author-eligible pin wins at the graph position with null position and no extra depth.                                                    | `checks changed candidates from their own first row`              |
| TC-428  | Find a matching stash reachable from a named branch or pin; place an eligible match after it.                                                                                     | Validation - stash aliases               | The stash never wins. The later eligible hash and its ordinary position agree with the rendered query.                                                                                 | `skips branch-reachable stash hashes during the scan`             |
| TC-429  | Leave the stash as the only member.                                                                                                                                               | Boundary - no eligible member            | The probe returns end only after the full checked candidate reaches verified EOF.                                                                                                      | `exhausts stash-only membership without offering a reveal`        |
| TC-430  | Probe named branches, tags and remotes, then union the captured detached commit with explicit or all named starts.                                                                | Normal - supplementary traversal         | Named rows persist, including an unrelated branch. Captured-only ancestors appear once by full hash; winners agree with the actual graph.                                              | `unions detached ancestry with the candidate starts`              |
| TC-431  | Change an earlier exhausted candidate while a later candidate is scanned.                                                                                                         | Validation - preferred candidate changed | The later positive result is discarded as changed. It cannot authorize a reveal.                                                                                                       | `rechecks prior candidate exhaustion before offering a result`    |
| TC-432  | Move refs, grafts, effective replacement mode, a second worktree tip or stash classification across the scan.                                                                     | Validation - changed evidence            | Both a positive hit and apparent exhaustion yield changed if their checked inputs moved.                                                                                               | `rechecks ordinary and row evidence before reporting hits or end` |
| TC-433  | Fail or truncate detached-worktree, pin, stash or ordinary evidence; separately verify an absent stash ref.                                                                       | External - unavailable evidence          | Unknown input returns error, without a candidate offer. A positively absent stash is a known empty set. A normal graph still retains its visible refs.                                 | `distinguishes unavailable row evidence from an empty stash`      |
| TC-434  | Abort, fail parsing a batch, or reach verified EOF while scanning.                                                                                                                | External - reader lifetime               | Each closes the bounded reader. The terminal outcomes are cancelled, error and end respectively.                                                                                       | `closes the scan reader on every terminal path`                   |
| TC-440  | Use a linked branch containing U+3000 and ending in U+00A0, or a linked checkout path with embedded newlines. Select it from the main worktree and probe beyond a one-row window. | Normal - exact Git branch identity       | File capture returns the full ref. Both checkouts retain verified evidence and locate the older match. Newline paths are covered with NUL-delimited output and the older Git fallback. | `captures and probes a linked branch with Unicode whitespace`     |

## S61: Materialize a verified graph and continue the same union

> Origin: Feature 063-01 (worktree file history)
> Added: 2026-12-05
> Status: active
> Supersedes: -
> Signature: `DataSource.materializeFileHistory(proofId, depth, signal): Promise<FileGraphResult>`
> Target Path: `src/dataSource.ts` (Materialize a verified graph and continue the same union)
> Test File: `tests/src/worktreeFileHistory.git.test.ts`

W4/W5. Compare full row order and types against a fresh getCommits of the identical query and depth. Verify ordinary pagination remains usable after speculative reads.

| Case ID | Input / Precondition                                                                                              | Perspective                      | Expected Result                                                                                                                                           | Test method                                                  |
| ------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| TC-435  | Apply an owned proof after both consents without input changes.                                                   | Normal - staged full graph       | Ready rows and classifications match the independent full load at the accepted depth and effective sort.                                                  | `materializes the proven query at the accepted depth`        |
| TC-436  | Move another detached tip or change a named stash's classification during consent or the staged read.             | Validation - apply revalidation  | Return changed and discard the staged rows. Unreadable evidence, a failed graph load, or a failed working-tree status query returns error.                | `checks eligibility evidence around materialization`         |
| TC-437  | Start with unavailable applied row evidence, changed prefix hashes or legacy graph data with no checked snapshot. | Validation - applied evidence    | Fresh unavailable evidence gives a lookup error and mismatched evidence gives changed. A legacy miss needs a checked refresh before a scan can skip rows. | `requires checked evidence before reusing an applied miss`   |
| TC-438  | Paginate or refresh a supplementary union, then paginate an ordinary graph after a probe.                         | Normal - pagination independence | Supplementary reads retain the identical starts and match a fresh full load at the new depth. The ordinary query still advances its own page.             | `preserves query identity and ordinary paging across probes` |
