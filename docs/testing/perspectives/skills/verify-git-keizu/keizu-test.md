# Test Perspectives: Git Keizu verification CLI

> Source: `.claude/skills/verify-git-keizu/scripts/keizu.mjs`
> Language: JavaScript
> Test Framework: Vitest
> Storage Mode: single-file

## S1: Evidence for a failed connection

> Origin: PR #163 verification action log
> Added: 2026-12-07
> Status: active
> Supersedes: -
> Signature: `keizu.mjs wait-ready --timeout MS`
> Target Path: `.claude/skills/verify-git-keizu/scripts/keizu.mjs`
> Test File: `tests/scripts/verify-git-keizu/keizu.test.ts`

| Case ID | Input / Precondition                                          | Perspective | Expected Result                                                                                                            |
| ------- | ------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------- |
| TC-001  | Run metadata exists and CDP refuses the readiness connection. | External    | The CLI exits 1, prints the connection error, and writes one failed action with the command, arguments, options and error. |

## S2: Run ID validation before metadata lookup

> Origin: PR #179 verification safeguards
> Added: 2026-12-29
> Status: active
> Supersedes: -
> Signature: `keizu.mjs info`
> Target Path: `.claude/skills/verify-git-keizu/scripts/keizu.mjs` (`loadInstance`)
> Test File: `tests/scripts/verify-git-keizu/keizu.test.ts`

| Case ID | Input / Precondition                                                             | Perspective                 | Expected Result                                         | Notes                           |
| ------- | -------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------- | ------------------------------- |
| TC-002  | A run named `ja-1.0` has metadata.                                               | Normal - embedded dot       | Exit 0 and return the run's metadata.                   | No connection needed.           |
| TC-003  | The ID points at a saved evidence record, starts with a dot or contains a slash. | Validation - invalid run ID | Exit 1 with the run ID error and no metadata on stdout. | Include an existing closed run. |

## S3: Ignore inherited Git paths when locating the checkout

> Origin: PR #179 verification safeguards
> Added: 2026-12-29
> Status: active
> Supersedes: -
> Signature: `source env.sh` and standalone `keizu.mjs doctor`
> Target Path: `.claude/skills/verify-git-keizu/scripts/keizu.mjs:45-68` (`revParse`, `stateRoot`), `.claude/skills/verify-git-keizu/scripts/keizu.mjs:276-282` (`doctor`) and `.claude/skills/verify-git-keizu/scripts/env.sh:6-13`
> Test File: `tests/scripts/verify-git-keizu/git-environment.test.ts`

In both cases, the shell resolves the target checkout's run directory and stages `new target` in the target's index. The standalone CLI reads the target's run metadata and reports the first 12 characters of its HEAD. No VS Code process is running, so `doctor` reports `FAIL process:` and exits 1 even though the HEAD check passes.

After each invocation, the other repository's HEAD, all refs, index bytes, staged contents and working file must match their initial values. All four Git calls must retain `verify.policy=retained` and the file-only transport restriction (`GIT_ALLOW_PROTOCOL=file`).

| Case ID | Input / Precondition                             | Perspective                 | Expected Result                                                                    | Notes           |
| ------- | ------------------------------------------------ | --------------------------- | ---------------------------------------------------------------------------------- | --------------- |
| TC-004  | Only `GIT_DIR` points to the other repository.   | Normal - single override    | The shell and CLI use the target's working tree and Git directory.                 | `GIT_DIR`       |
| TC-005  | All six Git paths point to the other repository. | Normal - combined overrides | Both use the target's common directory, index and object store with no alternates. | `all six paths` |

TC-005 adds `GIT_WORK_TREE`, `GIT_COMMON_DIR`, `GIT_INDEX_FILE`, `GIT_OBJECT_DIRECTORY` and `GIT_ALTERNATE_OBJECT_DIRECTORIES` to `GIT_DIR`.
