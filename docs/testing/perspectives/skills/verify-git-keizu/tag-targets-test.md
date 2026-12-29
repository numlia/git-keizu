# Test Perspectives: Push Tag verification destinations

> Source: `.claude/skills/verify-git-keizu/scripts/tag-targets.sh`
> Language: Bash
> Test Framework: Vitest
> Storage Mode: single-file

## S1: Compare the complete push destination for each remote

> Origin: PR #179 verification safeguards
> Added: 2026-12-29
> Status: active
> Supersedes: -
> Signature: `bash tag-targets.sh`
> Target Path: `.claude/skills/verify-git-keizu/scripts/tag-targets.sh`
> Test File: `tests/scripts/verify-git-keizu/tag-targets.test.ts`

| Case ID | Input / Precondition                                                                           | Perspective                        | Expected Result                                             | Notes                                            |
| ------- | ---------------------------------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------- | ------------------------------------------------ |
| TC-001  | Origin has a separate fetch URL and an explicit local push URL. Backup has a single local URL. | Normal - effective paths           | Exit 0 and list backup then origin with their exact paths.  | Local Git only.                                  |
| TC-002  | The origin push URL ends in a literal newline.                                                 | Validation - path mismatch         | Exit 1 with the unsafe origin error and no accepted target. | The expected bare repository exists.             |
| TC-003  | The exact origin push URL is followed by an empty value. The fallback differs.                 | Boundary - empty final URL         | Exit 1 with the unsafe origin error and no accepted target. | Git can emit the empty record or reset the list. |
| TC-004  | Origin has two nonempty push URLs.                                                             | Validation - multiple destinations | Exit 1 with the unsafe origin error and no accepted target. | No push is attempted.                            |
| TC-005  | A nested Git file points to another bare repository.                                           | Validation - Git directory         | Exit 1 with the unsafe origin error and no accepted target. | Resolve the actual Git directory.                |
| TC-006  | Origin stores its common files in a different bare repository.                                 | Validation - common directory      | Exit 1 with the unsafe origin error and no accepted target. | Refs must belong to the expected target.         |
| TC-007  | Origin is a symlink to a different bare repository.                                            | Validation - physical path         | Exit 1 with the unsafe origin error and no accepted target. | The URL itself still matches.                    |
| TC-008  | The demo locale is English.                                                                    | Validation - locale                | Exit 1 with the Japanese demo error and no accepted target. | Real metadata file.                              |
| TC-009  | The demo repository path differs from the current run.                                         | Validation - repository            | Exit 1 with the Japanese demo error and no accepted target. | Locale is Japanese.                              |
