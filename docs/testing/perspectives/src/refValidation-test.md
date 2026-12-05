# Test Perspectives: src/refValidation.ts

> Source: `src/refValidation.ts`
> Generated: 2026-08-03T00:00:00Z
> Language: TypeScript
> Test Framework: Vitest
> Storage Mode: single-file

## S1: isValidRefName() / isSafeRemoteName() pure validation

> Origin: Feature 047 (safe-remote-checkout-and-explicit-push) (light-spec-plan)
> Added: 2026-08-03
> Status: active
> Supersedes: -
> Signature: `isValidRefName(refName: string): boolean` / `isSafeRemoteName(remoteName: string): boolean`
> Target Path: `src/refValidation.ts` (new file; to be updated to a line range after implementation)
> Test File: `tests/src/refValidation.test.ts`

Perspectives for the pure functions that check, before starting a Git process, the ref names and remote names the host passes to checkout / Push. `isValidRefName()` rejects structures that break the Git ref rules (empty string, leading `-` / `/` / `.`, trailing `.` / `/` / `.lock`, empty segment, segment starting with `.`, `..`, `@{`, whitespace, control characters, characters forbidden by Git). `isSafeRemoteName()` rejects only the empty string and a leading `-` (mistaken for an option); matching against the list of registered remotes is the host's responsibility (`src/gitGraphView-test/01-message-routing-03.md` S28). Input validation on the webview side (`refInvalid` in `web/utils.ts`) is outside this owner; UI validation and host validation have separate responsibilities.

| Case ID | Input / Precondition                                                                             | Perspective (Normal / Validation / Exception / External / Boundary / Type) | Expected Result                                                                                                 | Notes                                                         |
| ------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| TC-001  | `isValidRefName("feature/login")`                                                                | Normal - hierarchical ref                                                  | Returns `true`                                                                                                  | Ordinary branch name separated by a slash                     |
| TC-002  | `isValidRefName("a")`                                                                            | Boundary - minimum (1 character)                                           | Returns `true`                                                                                                  | Smallest valid ref                                            |
| TC-003  | `isValidRefName("")`                                                                             | Boundary - empty                                                           | Returns `false`                                                                                                 | An empty string is not passed to Git                          |
| TC-004  | `isValidRefName("-delete")`                                                                      | Validation - leading option prefix                                         | Returns `false`                                                                                                 | A leading `-` is mistaken by Git for an option                |
| TC-005  | `isValidRefName("/feature")`                                                                     | Validation - leading slash                                                 | Returns `false`                                                                                                 | Breaks the Git ref rules                                      |
| TC-006  | `isValidRefName(".feature")`                                                                     | Validation - leading dot                                                   | Returns `false`                                                                                                 | Breaks the Git ref rules                                      |
| TC-007  | `isValidRefName("feature.")`                                                                     | Validation - trailing dot                                                  | Returns `false`                                                                                                 | A separate branch from the leading dot (TC-006)               |
| TC-008  | `isValidRefName("feature/")`                                                                     | Validation - trailing slash                                                | Returns `false`                                                                                                 | A separate branch from the leading slash (TC-005)             |
| TC-009  | `isValidRefName("feature.lock")`                                                                 | Validation - `.lock` suffix                                                | Returns `false`                                                                                                 | Suffix reserved by Git                                        |
| TC-010  | `isValidRefName("feature//login")`                                                               | Validation - empty segment                                                 | Returns `false`                                                                                                 | Consecutive slashes                                           |
| TC-011  | `isValidRefName("feature/.hidden")`                                                              | Validation - segment starting with `.`                                     | Returns `false`                                                                                                 | A separate branch from the leading dot (TC-006) (2nd segment) |
| TC-012  | `isValidRefName("feature..login")`                                                               | Validation - consecutive dots                                              | Returns `false`                                                                                                 | `..` is revision range notation                               |
| TC-013  | `isValidRefName("feature@{1}")`                                                                  | Validation - `@{` sequence                                                 | Returns `false`                                                                                                 | reflog notation                                               |
| TC-014  | `isValidRefName("feature login")`                                                                | Validation - whitespace character                                          | Returns `false`                                                                                                 | Contains an ASCII space                                       |
| TC-015  | Pass refName = `"feature"` + `String.fromCharCode(0x7f)` (DEL) + `"login"` to `isValidRefName()` | Type - control character                                                   | Returns `false`                                                                                                 | Character code of an invalid format                           |
| TC-016  | Run `isValidRefName(name)` for each of the 7 characters `~` / `^` / `:` / `?` / `*` / `[` / `\`  | Validation - characters forbidden by Git                                   | Returns `false` for all 7 inputs (verifies the single branch of the forbidden character set with every element) | The character set check is one branch                         |
| TC-017  | `isSafeRemoteName("origin")`                                                                     | Normal - remote name                                                       | Returns `true`                                                                                                  | Default remote                                                |
| TC-018  | `isSafeRemoteName("")`                                                                           | Boundary - empty                                                           | Returns `false`                                                                                                 | Empty remote name                                             |
| TC-019  | `isSafeRemoteName("-upstream")`                                                                  | Validation - leading option prefix                                         | Returns `false`                                                                                                 | A leading `-` is mistaken by Git for an option                |

### Failure-source inventory (include-or-justify) - added by Feature 047 (S1)

| Failure source                                                                                      | Covering cases or reason for exclusion                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Input validation × mistaken for an option (leading `-`)                                             | TC-004 (ref), TC-019 (remote)                                                                                                                                                             |
| Input validation × structure breaking the Git ref rules (leading, trailing, segment, `..`, `@{`)    | TC-005 to TC-013                                                                                                                                                                          |
| Input validation × invalid characters (whitespace, control characters, characters forbidden by Git) | TC-014, TC-015, TC-016                                                                                                                                                                    |
| Negative side of each branch (a valid value rejected by mistake)                                    | TC-001, TC-002, TC-017                                                                                                                                                                    |
| Boundary value (empty)                                                                              | TC-003 (ref), TC-018 (remote)                                                                                                                                                             |
| Boundary value (minimum)                                                                            | TC-002                                                                                                                                                                                    |
| Boundary values (0 / maximum / +/-1 / NULL)                                                         | excluded(the arguments are only of type `string` with no numeric boundary, and TypeScript types keep `null` / `undefined` from reaching them. The spec has no length limit)               |
| Failure of an external dependency (Git process, files, network)                                     | excluded(pure functions with no external dependency. That Git is not started at all is covered by `src/dataSource-test/02-branch-worktree-02.md` TC-231 to TC-233 with a call count of 0) |
| Thrown exceptions                                                                                   | excluded(by spec there is no throw path; the contract is to return a boolean)                                                                                                             |
| Invalid type or format                                                                              | TC-015 (invalid format containing a control character)                                                                                                                                    |
| Mismatch with the list of registered remotes                                                        | excluded(`isSafeRemoteName()` only checks the format. Re-checking membership belongs to `src/gitGraphView-test/01-message-routing-03.md` S28 TC-116 / TC-119)                             |

**Failure-category coverage (diversity floor)**:

- Validation: TC-004 to TC-014, TC-016, TC-019
- Exception: excluded(no throw path exists)
- External: excluded(no external dependency; pure functions)
- Boundary: TC-002, TC-003, TC-018
- Type: TC-015

**Failure/normal ratio (smoke detector)**: 2 normal cases (TC-001, TC-017), 17 failure cases (TC-002 to TC-016, TC-018, TC-019). The ratio is 8.5:1, the result of splitting the rejection conditions into one case per branch.

## S2: Ref arguments for existing graph history

> Origin: Feature 063-01 (worktree file history)
> Added: 2026-12-05
> Status: active
> Supersedes: -
> Signature: `isSafeGitRefArgument(refName: string): boolean`
> Target Path: `src/refValidation.ts`
> Test File: `tests/src/refValidation.test.ts`

| Case ID | Input / Precondition                                                                                                            | Perspective                 | Expected Result                                                                                                                                              | Test method                                               |
| ------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| TC-020  | Supply Unicode whitespace inside or at the end of a ref, ASCII whitespace, a reserved component, an option or a revision range. | Boundary - Git ref argument | Graph history accepts the Unicode names verbatim and rejects the malformed arguments. Checkout and push input validation retains its whitespace restriction. | `validates Git ref arguments with ASCII whitespace rules` |
