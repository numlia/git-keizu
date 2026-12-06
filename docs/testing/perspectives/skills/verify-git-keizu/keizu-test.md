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
