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
