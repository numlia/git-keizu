# Test Perspectives: src/historicalImageFileSystem.ts

> Source: `src/historicalImageFileSystem.ts`
> Generated: 2026-12-13
> Language: TypeScript
> Test Framework: Vitest

## S1: Stateless raw historical image resources

> Origin: Feature 064-02 (historical image preview)
> Added: 2026-12-13
> Status: active
> Supersedes: -
> Signature: `historicalImageUri(repo: string, ref: string, filePath: string): vscode.Uri` / `HistoricalImageFileSystem`
> Target Path: `src/historicalImageFileSystem.ts`
> Test File: [`tests/src/historicalImageFileSystem.test.ts`](../../../../tests/src/historicalImageFileSystem.test.ts)

The URI path carries the canonical base64url repository, commit or first-parent reference and repository-relative image path. The provider retains no blob or tab state: each read delegates to Git and each stat uses Git's blob size query. Validation happens before Git so a corrupt or unregistered resource cannot address another repository or path.

| Case ID | Input / Precondition                                                                                                                                                | Perspective (Normal / Validation / Exception / External / Boundary / Type) | Expected Result                                                                                                                                                                                                   | Notes                                                                      |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| TC-871  | Build parent and selected resources for `pics/old #%.JPG` in one registered repository, then read and stat both.                                                    | Normal - exact resource round trip                                         | Both resources use `git-keizu-image`, remain distinct and preserve the special path. Reads delegate with `(repo, ref, filePath)` and return exact bytes; stats report exact sizes, file type and zero timestamps. | Include a literal space, `#` and `%`; no blob is retained by the provider. |
| TC-872  | Remove the repository from the registry or corrupt the repository encoding, reference, scheme, authority or path shape, including traversal and a non-image suffix. | Validation - untrusted resource                                            | Reads and stats reject with `FileNotFound` before either Git delegate runs.                                                                                                                                       | Canonical base64url re-encoding is part of repository identity.            |
| TC-873  | Construct a resource with a relative repository, invalid commit reference, escaping path or unsupported suffix.                                                     | Validation - factory boundary                                              | The factory throws before creating a URI.                                                                                                                                                                         | Host validation remains a separate upstream check.                         |
| TC-874  | Query a valid resource as a directory, mutate it, watch it and dispose the provider.                                                                                | Validation - read-only filesystem                                          | Directory access throws `FileNotADirectory`; writes, rename, delete and directory creation throw `NoPermissions`; watch disposal is harmless and disposal releases the change emitter.                            | No directory entries or write capabilities exist.                          |

### Test mapping

Use the mocked VS Code filesystem errors and a mocked `Pick<DataSource, "readHistoricalBlob" | "historicalBlobSize">`. Assert exact delegate operands and call absence for invalid resources. Raw-byte behavior against real Git, including textconv independence, belongs to [DataSource S64](dataSource-test/04-spawn-refname-diff-01.md#s64-raw-historical-image-blob-reads).
