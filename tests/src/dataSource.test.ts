import * as cp from "node:child_process";
import { EventEmitter } from "node:events";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import japanese from "../../l10n/bundle.l10n.ja.json";

const translate = vi.hoisted(() => vi.fn((message: string) => message));

vi.mock("vscode", () => ({
  l10n: { t: translate },
  workspace: {
    getConfiguration: vi.fn(() => ({
      get: vi.fn()
    }))
  }
}));

vi.mock("../../src/config", () => ({
  getConfig: vi.fn(() => ({
    gitPath: () => ["git"],
    dateType: () => "Author Date",
    showUncommittedChanges: () => false
  }))
}));

vi.mock("node:child_process", () => ({
  spawn: vi.fn()
}));

const resolveGitExecutableMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/gitExecutable", () => ({
  DEFAULT_GIT_PATH: "git",
  resolveGitExecutable: resolveGitExecutableMock
}));

import { getConfig } from "../../src/config";
import { COMMIT_ORDER_FLAGS, DataSource } from "../../src/dataSource";
import {
  applyLineageRules,
  applyMergeRules,
  buildAncestryQueryArgs,
  buildLineageQueryArgs,
  buildMergeQueryArgs,
  parseAncestryGraph,
  parseFileHistoryRecords,
  resolveFileHistoryEntries
} from "../../src/fileHistory";
import { type CommitOrdering, type GitStash, UNCOMMITTED_CHANGES_HASH } from "../../src/types";

const SEP = "XX7Nal-YARtTpjCikii9nJxER19D6diSyk-AWkPb";
const REPO = "/test/repo";
const SPAWN_OPTS = { cwd: REPO, env: { ...process.env, LC_ALL: "C" } };

type DataSourceWithPrivate = DataSource & {
  getStashes: (repo: string) => Promise<GitStash[]>;
  getAuthors: (repo: string) => Promise<string[]>;
};

function createMockProcess(stdoutData: string | Buffer, exitCode = 0, emitError = false) {
  const stdoutEmitter = new EventEmitter();
  const stderrEmitter = new EventEmitter();
  const proc = new EventEmitter();
  Object.assign(proc, { stdout: stdoutEmitter, stderr: stderrEmitter });

  queueMicrotask(() => {
    if (emitError) {
      proc.emit("error", new Error("spawn error"));
      return;
    }
    if (stdoutData) {
      stdoutEmitter.emit("data", stdoutData);
    }
    proc.emit("close", exitCode);
  });

  return proc as unknown as cp.ChildProcess;
}

function makeStashLine(
  hash: string,
  baseHash: string,
  indexHash: string,
  untrackedHash: string | null,
  selector: string,
  author: string,
  email: string,
  date: number,
  message: string
): string {
  const parents = untrackedHash
    ? `${baseHash} ${indexHash} ${untrackedHash}`
    : `${baseHash} ${indexHash}`;
  return [hash, parents, selector, author, email, String(date), message].join(SEP);
}

function makeCommitLine(
  hash: string,
  parentHash: string,
  author: string,
  email: string,
  date: number,
  message: string
): string {
  return [hash, parentHash, author, email, String(date), message].join(SEP);
}

function setupSpawnForStash(stdoutData: string, exitCode = 0, emitError = false) {
  const mock = cp.spawn as unknown as ReturnType<typeof vi.fn>;
  mock.mockImplementation(() => createMockProcess(stdoutData, exitCode, emitError));
}

function setupSpawnForCommits(options: {
  logOutput: string;
  refOutput?: string;
  stashOutput: string;
  authorsOutput?: string;
}) {
  const mock = cp.spawn as unknown as ReturnType<typeof vi.fn>;
  mock.mockImplementation((_cmd: unknown, args: unknown) => {
    const argArray = args as string[];
    const subcommand = argArray[0];
    if (subcommand === "log") {
      return createMockProcess(options.logOutput);
    }
    if (subcommand === "show-ref") {
      return createMockProcess(options.refOutput ?? "");
    }
    if (subcommand === "reflog") {
      return createMockProcess(options.stashOutput);
    }
    if (subcommand === "shortlog") {
      return createMockProcess(options.authorsOutput ?? "");
    }
    return createMockProcess("");
  });
}

describe("getStashes", () => {
  let ds: DataSourceWithPrivate;

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource() as DataSourceWithPrivate;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses 3 stash entries from git reflog output (TC-001)", async () => {
    // Given: Repository has 3 stashes (mocked reflog output)
    const output = [
      makeStashLine(
        "aaa111",
        "base111",
        "idx111",
        "utr111",
        "stash@{0}",
        "Alice",
        "alice@test.com",
        1700000003,
        "WIP: feature A"
      ),
      makeStashLine(
        "aaa222",
        "base222",
        "idx222",
        null,
        "stash@{1}",
        "Bob",
        "bob@test.com",
        1700000002,
        "WIP: feature B"
      ),
      makeStashLine(
        "aaa333",
        "base333",
        "idx333",
        "utr333",
        "stash@{2}",
        "Alice",
        "alice@test.com",
        1700000001,
        "WIP: feature C"
      ),
      ""
    ].join("\n");
    setupSpawnForStash(output);

    // When: getStashes(repo) is called
    const result = await ds.getStashes(REPO);

    // Then: 3 GitStash objects are returned with all required fields
    expect(result).toHaveLength(3);

    expect(result[0]).toEqual({
      hash: "aaa111",
      baseHash: "base111",
      untrackedFilesHash: "utr111",
      selector: "stash@{0}",
      author: "Alice",
      email: "alice@test.com",
      date: 1700000003,
      message: "WIP: feature A"
    });

    expect(result[1]).toEqual({
      hash: "aaa222",
      baseHash: "base222",
      untrackedFilesHash: null,
      selector: "stash@{1}",
      author: "Bob",
      email: "bob@test.com",
      date: 1700000002,
      message: "WIP: feature B"
    });

    expect(result[2]).toEqual({
      hash: "aaa333",
      baseHash: "base333",
      untrackedFilesHash: "utr333",
      selector: "stash@{2}",
      author: "Alice",
      email: "alice@test.com",
      date: 1700000001,
      message: "WIP: feature C"
    });
  });

  it("returns empty array when no stashes exist (TC-002)", async () => {
    // Given: refs/stash does not exist (git exits with code 128)
    setupSpawnForStash("", 128);

    // When: getStashes(repo) is called
    const result = await ds.getStashes(REPO);

    // Then: Empty array is returned (not an error)
    expect(result).toEqual([]);
  });

  it("parses single stash entry (TC-003)", async () => {
    // Given: Repository has exactly 1 stash (minimum valid count)
    const output = [
      makeStashLine(
        "sss111",
        "base111",
        "idx111",
        null,
        "stash@{0}",
        "Alice",
        "alice@test.com",
        1700000001,
        "single stash"
      ),
      ""
    ].join("\n");
    setupSpawnForStash(output);

    // When: getStashes(repo) is called
    const result = await ds.getStashes(REPO);

    // Then: 1 GitStash object is returned
    expect(result).toHaveLength(1);
    expect(result[0].hash).toBe("sss111");
    expect(result[0].selector).toBe("stash@{0}");
    expect(result[0].message).toBe("single stash");
  });

  it("returns empty array when git command fails (TC-004)", async () => {
    // Given: spawn emits an error event (simulating process spawn failure)
    setupSpawnForStash("", 0, true);

    // When: getStashes(repo) is called
    const result = await ds.getStashes(REPO);

    // Then: Empty array is returned (graceful fallback)
    expect(result).toEqual([]);
  });

  it("skips malformed lines with incorrect field count (TC-005)", async () => {
    // Given: Output contains a malformed line (3 fields) mixed with a valid line
    const malformedLine = ["hash_only", "parents", "selector"].join(SEP);
    const validLine = makeStashLine(
      "aaa111",
      "base111",
      "idx111",
      null,
      "stash@{0}",
      "Alice",
      "alice@test.com",
      1700000001,
      "valid stash"
    );
    const output = [malformedLine, validLine, ""].join("\n");
    setupSpawnForStash(output);

    // When: getStashes(repo) is called
    const result = await ds.getStashes(REPO);

    // Then: Only the valid line is parsed; malformed line is skipped
    expect(result).toHaveLength(1);
    expect(result[0].hash).toBe("aaa111");
  });

  it("skips lines with empty parent hashes (TC-006)", async () => {
    // Given: Output contains a line with empty parent hashes (line[1] === "")
    const emptyParentLine = [
      "hash111",
      "",
      "stash@{0}",
      "Author",
      "a@t.com",
      "1700000001",
      "msg"
    ].join(SEP);
    const validLine = makeStashLine(
      "aaa222",
      "base222",
      "idx222",
      null,
      "stash@{1}",
      "Bob",
      "bob@test.com",
      1700000002,
      "valid stash"
    );
    const output = [emptyParentLine, validLine, ""].join("\n");
    setupSpawnForStash(output);

    // When: getStashes(repo) is called
    const result = await ds.getStashes(REPO);

    // Then: Only the line with non-empty parents is parsed
    expect(result).toHaveLength(1);
    expect(result[0].hash).toBe("aaa222");
  });
});

describe("stash integration in getCommits", () => {
  let ds: DataSource;

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("attaches stash info when stash hash matches commit hash (TC-007)", async () => {
    // Given: Commit array has a commit whose hash matches a stash hash
    const commitHash = "abc123def456";
    const baseHash = "000111222333";
    const logOutput = [
      makeCommitLine(commitHash, baseHash, "Author", "a@t.com", 1700000002, "stash commit"),
      makeCommitLine(baseHash, "root000", "Author", "a@t.com", 1700000001, "base commit"),
      ""
    ].join("\n");
    const stashOutput = [
      makeStashLine(
        commitHash,
        baseHash,
        "idx111",
        null,
        "stash@{0}",
        "Author",
        "a@t.com",
        1700000002,
        "WIP"
      ),
      ""
    ].join("\n");
    setupSpawnForCommits({ logOutput, stashOutput });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: The matching commit node has stash info attached
    const stashCommit = result.commits.find((c) => c.hash === commitHash);
    expect(stashCommit).toBeDefined();
    expect(stashCommit!.stash).toEqual({
      selector: "stash@{0}",
      baseHash: baseHash,
      untrackedFilesHash: null
    });
  });

  it("inserts stash node before base commit when baseHash matches (TC-008)", async () => {
    // Given: Stash's baseHash matches a commit, but stash hash is not in commits
    const baseHash = "base111222333";
    const stashHash = "sss111222333";
    const logOutput = [
      makeCommitLine("newer111", baseHash, "Author", "a@t.com", 1700000003, "newer"),
      makeCommitLine(baseHash, "root000", "Author", "a@t.com", 1700000001, "base"),
      ""
    ].join("\n");
    const stashOutput = [
      makeStashLine(
        stashHash,
        baseHash,
        "idx111",
        null,
        "stash@{0}",
        "Author",
        "a@t.com",
        1700000002,
        "WIP on main"
      ),
      ""
    ].join("\n");
    setupSpawnForCommits({ logOutput, stashOutput });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: Stash node is inserted before the base commit
    expect(result.commits).toHaveLength(3);
    const stashIdx = result.commits.findIndex((c) => c.hash === stashHash);
    const baseIdx = result.commits.findIndex((c) => c.hash === baseHash);
    expect(stashIdx).toBeGreaterThanOrEqual(0);
    expect(stashIdx).toBeLessThan(baseIdx);
    expect(result.commits[stashIdx].stash).toEqual({
      selector: "stash@{0}",
      baseHash: baseHash,
      untrackedFilesHash: null
    });
    expect(result.commits[stashIdx].parentHashes).toEqual([baseHash]);
    expect(result.commits[stashIdx].message).toBe("WIP on main");
  });

  it("skips stash when neither hash nor baseHash is in commits (TC-009)", async () => {
    // Given: Stash hash and baseHash are both absent from the commit array
    const logOutput = [
      makeCommitLine("commit111", "root000", "Author", "a@t.com", 1700000001, "only commit"),
      ""
    ].join("\n");
    const stashOutput = [
      makeStashLine(
        "sss999",
        "notincommits",
        "idx111",
        null,
        "stash@{0}",
        "Author",
        "a@t.com",
        1700000002,
        "orphan stash"
      ),
      ""
    ].join("\n");
    setupSpawnForCommits({ logOutput, stashOutput });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: Commit array is unchanged (stash is skipped)
    expect(result.commits).toHaveLength(1);
    expect(result.commits[0].hash).toBe("commit111");
    expect(result.commits[0].stash).toBeNull();
  });

  it("orders stashes with same baseHash by date descending (TC-010)", async () => {
    // Given: Two stashes with the same baseHash (newer date > older date)
    const baseHash = "base111";
    const newerHash = "stash_new";
    const olderHash = "stash_old";
    const logOutput = [
      makeCommitLine(baseHash, "root000", "Author", "a@t.com", 1700000001, "base commit"),
      ""
    ].join("\n");
    const stashOutput = [
      makeStashLine(
        olderHash,
        baseHash,
        "idx111",
        null,
        "stash@{1}",
        "Author",
        "a@t.com",
        1700000002,
        "older stash"
      ),
      makeStashLine(
        newerHash,
        baseHash,
        "idx222",
        null,
        "stash@{0}",
        "Author",
        "a@t.com",
        1700000003,
        "newer stash"
      ),
      ""
    ].join("\n");
    setupSpawnForCommits({ logOutput, stashOutput });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: Newer stash appears before older stash (date descending)
    expect(result.commits).toHaveLength(3);
    const newerIdx = result.commits.findIndex((c) => c.hash === newerHash);
    const olderIdx = result.commits.findIndex((c) => c.hash === olderHash);
    expect(newerIdx).toBeLessThan(olderIdx);
  });

  it("returns commits unchanged when zero stashes exist (TC-011)", async () => {
    // Given: getStashes returns empty array (no stashes)
    const logOutput = [
      makeCommitLine("commit111", "root000", "Author", "a@t.com", 1700000002, "first"),
      makeCommitLine("commit222", "commit111", "Author", "a@t.com", 1700000001, "second"),
      ""
    ].join("\n");
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: Commits are returned as-is with no stash info
    expect(result.commits).toHaveLength(2);
    expect(result.commits[0].stash).toBeNull();
    expect(result.commits[1].stash).toBeNull();
  });

  it("inserts stashes at correct positions for different baseHashes (TC-012)", async () => {
    // Given: 3 stashes with different baseHashes matching different commits
    const commitA = "commit_aaa";
    const commitB = "commit_bbb";
    const commitC = "commit_ccc";
    const stashA = "stash_for_a";
    const stashB = "stash_for_b";
    const stashC = "stash_for_c";

    const logOutput = [
      makeCommitLine(commitA, commitB, "Author", "a@t.com", 1700000003, "commit A"),
      makeCommitLine(commitB, commitC, "Author", "a@t.com", 1700000002, "commit B"),
      makeCommitLine(commitC, "root000", "Author", "a@t.com", 1700000001, "commit C"),
      ""
    ].join("\n");
    const stashOutput = [
      makeStashLine(
        stashA,
        commitA,
        "idx111",
        null,
        "stash@{0}",
        "Author",
        "a@t.com",
        1700000006,
        "stash for A"
      ),
      makeStashLine(
        stashB,
        commitB,
        "idx222",
        null,
        "stash@{1}",
        "Author",
        "a@t.com",
        1700000005,
        "stash for B"
      ),
      makeStashLine(
        stashC,
        commitC,
        "idx333",
        null,
        "stash@{2}",
        "Author",
        "a@t.com",
        1700000004,
        "stash for C"
      ),
      ""
    ].join("\n");
    setupSpawnForCommits({ logOutput, stashOutput });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: Each stash is inserted before its respective base commit
    expect(result.commits).toHaveLength(6);

    const idxStashA = result.commits.findIndex((c) => c.hash === stashA);
    const idxCommitA = result.commits.findIndex((c) => c.hash === commitA);
    const idxStashB = result.commits.findIndex((c) => c.hash === stashB);
    const idxCommitB = result.commits.findIndex((c) => c.hash === commitB);
    const idxStashC = result.commits.findIndex((c) => c.hash === stashC);
    const idxCommitC = result.commits.findIndex((c) => c.hash === commitC);

    expect(idxStashA).toBeLessThan(idxCommitA);
    expect(idxStashB).toBeLessThan(idxCommitB);
    expect(idxStashC).toBeLessThan(idxCommitC);

    expect(result.commits[idxStashA].stash).not.toBeNull();
    expect(result.commits[idxStashB].stash).not.toBeNull();
    expect(result.commits[idxStashC].stash).not.toBeNull();
  });
});

describe("root commit parentHashes parsing", () => {
  let ds: DataSource;

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns empty parentHashes array for root commit (TC-120)", async () => {
    // Given: A root commit with no parent (empty parentHash field from git log %P)
    const logOutput =
      makeCommitLine("abc111", "", "Alice", "a@t.com", 1700000001, "initial commit") + "\n";
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: Root commit has empty parentHashes array (not [""])
    expect(result.commits).toHaveLength(1);
    expect(result.commits[0].parentHashes).toEqual([]);
  });

  it("returns single-element parentHashes for normal commit (TC-121)", async () => {
    // Given: A normal commit with one parent
    const logOutput = [
      makeCommitLine("abc222", "abc111", "Alice", "a@t.com", 1700000002, "second commit"),
      makeCommitLine("abc111", "", "Alice", "a@t.com", 1700000001, "initial commit"),
      ""
    ].join("\n");
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: Normal commit has single parent, root commit has empty array
    expect(result.commits).toHaveLength(2);
    expect(result.commits[0].parentHashes).toEqual(["abc111"]);
    expect(result.commits[1].parentHashes).toEqual([]);
  });
});

describe("getCommitFile", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns file content for a valid commit hash (TC-013)", async () => {
    // Given: git show succeeds with file content
    const fileContent = "@extends('layouts.default')\n@section('title')";
    spawnMock.mockImplementation(() => createMockProcess(fileContent));

    // When: getCommitFile is called with a valid hash
    const result = await ds.getCommitFile(REPO, "abc123def456", "src/file.ts");

    // Then: returns the file content and passes correct args to git
    expect(result).toBe(fileContent);
    expect(spawnMock).toHaveBeenCalledWith("git", ["show", "abc123def456:src/file.ts"], SPAWN_OPTS);
  });

  it("returns file content for commit hash with ^ suffix (TC-014)", async () => {
    // Given: git show succeeds for parent commit
    const fileContent = "parent version content";
    spawnMock.mockImplementation(() => createMockProcess(fileContent));

    // When: getCommitFile is called with hash^ (parent commit syntax)
    const result = await ds.getCommitFile(REPO, "abc123def456^", "src/file.ts");

    // Then: passes the ^ suffix through to git show
    expect(result).toBe(fileContent);
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["show", "abc123def456^:src/file.ts"],
      SPAWN_OPTS
    );
  });

  it("returns empty string for invalid commit hash (TC-015)", async () => {
    // Given: an invalid commit hash containing non-hex characters
    // When: getCommitFile is called
    const result = await ds.getCommitFile(REPO, "not-a-valid-hash!", "src/file.ts");

    // Then: returns empty without spawning git
    expect(result).toBe("");
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("returns empty string for path with .. traversal (TC-016)", async () => {
    // Given: a file path containing directory traversal
    // When: getCommitFile is called
    const result = await ds.getCommitFile(REPO, "abc123def456", "src/../../etc/passwd");

    // Then: returns empty without spawning git
    expect(result).toBe("");
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("returns empty string when git show fails (TC-017)", async () => {
    // Given: git show exits with non-zero code (file doesn't exist at commit)
    spawnMock.mockImplementation(() => createMockProcess("", 128));

    // When: getCommitFile is called
    const result = await ds.getCommitFile(REPO, "abc123def456", "nonexistent/file.ts");

    // Then: returns empty string
    expect(result).toBe("");
  });

  it("rejects hash with only ^ (no base hash) (TC-018)", async () => {
    // Given: commit hash is just "^" (stripping ^ leaves empty string)
    // When: getCommitFile is called
    const result = await ds.getCommitFile(REPO, "^", "src/file.ts");

    // Then: returns empty without spawning git (empty string fails validation)
    expect(result).toBe("");
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("returns file content for HEAD ref (TC-019)", async () => {
    // Given: git show HEAD:path succeeds with file content
    const fileContent = "content at HEAD";
    spawnMock.mockImplementation(() => createMockProcess(fileContent));

    // When: getCommitFile is called with "HEAD"
    const result = await ds.getCommitFile(REPO, "HEAD", "src/file.ts");

    // Then: returns the file content and passes correct args to git
    expect(result).toBe(fileContent);
    expect(spawnMock).toHaveBeenCalledWith("git", ["show", "HEAD:src/file.ts"], SPAWN_OPTS);
  });

  it("returns file content for HEAD^ ref (TC-020)", async () => {
    // Given: git show HEAD^:path succeeds with file content
    const fileContent = "content at HEAD parent";
    spawnMock.mockImplementation(() => createMockProcess(fileContent));

    // When: getCommitFile is called with "HEAD^"
    const result = await ds.getCommitFile(REPO, "HEAD^", "src/file.ts");

    // Then: returns the file content with HEAD^ passed through to git
    expect(result).toBe(fileContent);
    expect(spawnMock).toHaveBeenCalledWith("git", ["show", "HEAD^:src/file.ts"], SPAWN_OPTS);
  });
});

function createCommandMockProcess(
  options: {
    stdout?: string;
    stderr?: string;
    exitCode?: number;
    emitError?: boolean;
  } = {}
) {
  const { stdout = "", stderr = "", exitCode = 0, emitError = false } = options;
  const stdoutEmitter = new EventEmitter();
  const stderrEmitter = new EventEmitter();
  const proc = new EventEmitter();
  Object.assign(proc, { stdout: stdoutEmitter, stderr: stderrEmitter });

  queueMicrotask(() => {
    if (emitError) {
      proc.emit("error", new Error("spawn error"));
      return;
    }
    if (stdout) stdoutEmitter.emit("data", stdout);
    if (stderr) stderrEmitter.emit("data", stderr);
    proc.emit("close", exitCode);
  });

  return proc as unknown as cp.ChildProcess;
}

describe("stash commands", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("applyStash passes correct args without --index (TC-021)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: applyStash(repo, "stash@{0}", false)
    const result = await ds.applyStash(REPO, "stash@{0}", false);

    // Then: spawn is called with ["stash", "apply", "stash@{0}"]
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["stash", "apply", "stash@{0}"], SPAWN_OPTS);
  });

  it("applyStash passes --index flag when reinstateIndex is true (TC-022)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: applyStash(repo, "stash@{0}", true)
    const result = await ds.applyStash(REPO, "stash@{0}", true);

    // Then: spawn is called with --index flag
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["stash", "apply", "--index", "stash@{0}"],
      SPAWN_OPTS
    );
  });

  it("popStash passes correct args without --index (TC-023)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: popStash(repo, "stash@{1}", false)
    const result = await ds.popStash(REPO, "stash@{1}", false);

    // Then: spawn is called with ["stash", "pop", "stash@{1}"]
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["stash", "pop", "stash@{1}"], SPAWN_OPTS);
  });

  it("popStash passes --index flag when reinstateIndex is true (TC-024)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: popStash(repo, "stash@{1}", true)
    const result = await ds.popStash(REPO, "stash@{1}", true);

    // Then: spawn is called with --index flag
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["stash", "pop", "--index", "stash@{1}"],
      SPAWN_OPTS
    );
  });

  it("dropStash passes correct args (TC-025)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: dropStash(repo, "stash@{2}")
    const result = await ds.dropStash(REPO, "stash@{2}");

    // Then: spawn is called with ["stash", "drop", "stash@{2}"]
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["stash", "drop", "stash@{2}"], SPAWN_OPTS);
  });

  it("branchFromStash passes correct args (TC-026)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: branchFromStash(repo, "my-branch", "stash@{0}")
    const result = await ds.branchFromStash(REPO, "my-branch", "stash@{0}");

    // Then: spawn is called with ["stash", "branch", "my-branch", "stash@{0}"]
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["stash", "branch", "my-branch", "stash@{0}"],
      SPAWN_OPTS
    );
  });

  it("returns error message when applyStash encounters a conflict (TC-027)", async () => {
    // Given: spawn outputs conflict message on stderr with non-zero exit
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({
        stderr: "CONFLICT (content): Merge conflict in file.txt\n",
        exitCode: 1
      })
    );

    // When: applyStash is executed
    const result = await ds.applyStash(REPO, "stash@{0}", false);

    // Then: Error message string is returned (not null)
    expect(result).not.toBeNull();
    expect(result).toContain("CONFLICT");
  });

  it("returns error message when dropStash receives invalid selector (TC-028)", async () => {
    // Given: spawn outputs error on stderr with non-zero exit
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({
        stderr: "error: stash@{99} is not a valid reference\n",
        exitCode: 1
      })
    );

    // When: dropStash is executed
    const result = await ds.dropStash(REPO, "stash@{99}");

    // Then: Error message string is returned
    expect(result).not.toBeNull();
    expect(result).toContain("error");
  });
});

describe("uncommitted commands", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // --- pushStash ---

  it("pushStash passes full options: message + includeUntracked (TC-029)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: pushStash(repo, "WIP message", true)
    const result = await ds.pushStash(REPO, "WIP message", true);

    // Then: spawn is called with ["stash", "push", "--message", "WIP message", "--include-untracked"]
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["stash", "push", "--message", "WIP message", "--include-untracked"],
      SPAWN_OPTS
    );
  });

  it("pushStash passes message only when includeUntracked is false (TC-030)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: pushStash(repo, "WIP message", false)
    const result = await ds.pushStash(REPO, "WIP message", false);

    // Then: spawn is called with ["stash", "push", "--message", "WIP message"]
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["stash", "push", "--message", "WIP message"],
      SPAWN_OPTS
    );
  });

  it("pushStash passes --include-untracked only when message is empty (TC-031)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: pushStash(repo, "", true)
    const result = await ds.pushStash(REPO, "", true);

    // Then: spawn is called with ["stash", "push", "--include-untracked"] (no --message flag)
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["stash", "push", "--include-untracked"],
      SPAWN_OPTS
    );
  });

  it("pushStash passes minimal args when message is empty and includeUntracked is false (TC-032)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: pushStash(repo, "", false)
    const result = await ds.pushStash(REPO, "", false);

    // Then: spawn is called with ["stash", "push"] only
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["stash", "push"], SPAWN_OPTS);
  });

  // --- resetUncommitted ---

  it("resetUncommitted passes correct args for mixed mode (TC-033)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: resetUncommitted(repo, "mixed")
    const result = await ds.resetUncommitted(REPO, "mixed");

    // Then: spawn is called with ["reset", "--mixed", "HEAD"]
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["reset", "--mixed", "HEAD"], SPAWN_OPTS);
  });

  it("resetUncommitted passes correct args for hard mode (TC-034)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: resetUncommitted(repo, "hard")
    const result = await ds.resetUncommitted(REPO, "hard");

    // Then: spawn is called with ["reset", "--hard", "HEAD"]
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["reset", "--hard", "HEAD"], SPAWN_OPTS);
  });

  it("resetUncommitted rejects soft mode (TC-035)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: resetUncommitted(repo, "soft")
    const result = await ds.resetUncommitted(REPO, "soft");

    // Then: Error is returned and git command is NOT executed
    expect(result).toBe("Invalid reset mode.");
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("resetUncommitted rejects arbitrary invalid mode (TC-036)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: resetUncommitted(repo, "invalid")
    const result = await ds.resetUncommitted(REPO, "invalid");

    // Then: Error is returned and git command is NOT executed
    expect(result).toBe("Invalid reset mode.");
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("resetUncommitted rejects empty string mode (TC-037)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: resetUncommitted(repo, "")
    const result = await ds.resetUncommitted(REPO, "");

    // Then: Error is returned and git command is NOT executed
    expect(result).toBe("Invalid reset mode.");
    expect(spawnMock).not.toHaveBeenCalled();
  });

  // --- cleanUntrackedFiles ---

  it("cleanUntrackedFiles passes -f without -d when directories is false (TC-038)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: cleanUntrackedFiles(repo, false)
    const result = await ds.cleanUntrackedFiles(REPO, false);

    // Then: spawn is called with ["clean", "-f"]
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["clean", "-f"], SPAWN_OPTS);
  });

  it("cleanUntrackedFiles passes -f -d when directories is true (TC-039)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: cleanUntrackedFiles(repo, true)
    const result = await ds.cleanUntrackedFiles(REPO, true);

    // Then: spawn is called with ["clean", "-f", "-d"]
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["clean", "-f", "-d"], SPAWN_OPTS);
  });

  // --- Error handling ---

  it("pushStash returns error message when git command fails (TC-040)", async () => {
    // Given: spawn outputs error on stderr with non-zero exit
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({
        stderr: "error: no local changes to save\n",
        exitCode: 1
      })
    );

    // When: pushStash is executed
    const result = await ds.pushStash(REPO, "", false);

    // Then: Error message string is returned (not null)
    expect(result).not.toBeNull();
    expect(result).toContain("no local changes to save");
  });

  it("cleanUntrackedFiles returns error message when git command fails (TC-041)", async () => {
    // Given: spawn outputs error on stderr with non-zero exit
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({
        stderr: "fatal: clean.requireForce defaults to true\n",
        exitCode: 128
      })
    );

    // When: cleanUntrackedFiles is executed
    const result = await ds.cleanUntrackedFiles(REPO, false);

    // Then: Error message string is returned (not null)
    expect(result).not.toBeNull();
    expect(result).toContain("clean.requireForce");
  });
});

describe("fetch command", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fetch passes correct args: ['fetch', '--all', '--prune'] (TC-042)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: fetch(repo) is called
    const result = await ds.fetch(REPO);

    // Then: spawn is called with ["fetch", "--all", "--prune"]
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["fetch", "--all", "--prune"], SPAWN_OPTS);
  });

  it("fetch returns null on success (TC-043)", async () => {
    // Given: spawn completes successfully (exit code 0)
    spawnMock.mockImplementation(() => createCommandMockProcess({ stdout: "From origin\n" }));

    // When: fetch(repo) is called
    const result = await ds.fetch(REPO);

    // Then: null is returned (GitCommandStatus success)
    expect(result).toBeNull();
  });

  it("fetch returns error message when network error occurs (TC-044)", async () => {
    // Given: spawn outputs error on stderr with non-zero exit
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({
        stderr: "fatal: unable to access 'https://github.com/repo.git/': Could not resolve host\n",
        exitCode: 128
      })
    );

    // When: fetch is executed
    const result = await ds.fetch(REPO);

    // Then: Error message string is returned (not null)
    expect(result).not.toBeNull();
    expect(result).toContain("Could not resolve host");
  });

  it("fetch returns error message when spawn emits error event (TC-045)", async () => {
    // Given: spawn emits an error event (process spawn failure)
    spawnMock.mockImplementation(() => createCommandMockProcess({ emitError: true }));

    // When: fetch is executed
    const result = await ds.fetch(REPO);

    // Then: Error message string is returned (not null)
    expect(result).not.toBeNull();
  });
});

describe("getCommitComparison", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupSpawnForComparison(nameStatusOutput: string, numStatOutput: string) {
    spawnMock.mockImplementation((_cmd: unknown, args: unknown) => {
      const argArray = args as string[];
      if (argArray.includes("--name-status")) {
        return createMockProcess(nameStatusOutput);
      }
      if (argArray.includes("--numstat")) {
        return createMockProcess(numStatOutput);
      }
      return createMockProcess("");
    });
  }

  // Case: TC-201
  it("parses a single modified file from NUL-delimited diff output (TC-201)", async () => {
    // Given: NUL-delimited name-status and numstat for one modified file
    const nameStatus = "M\0src/a.ts\0";
    const numStat = "3\t1\tsrc/a.ts\0";
    setupSpawnForComparison(nameStatus, numStat);

    // When: getCommitComparison is called with two valid hashes
    const result = await ds.getCommitComparison(REPO, "abc123def456", "def456abc123");

    // Then: the -z option is present and the file change is parsed via +2 / +1 cursors
    expect(result).toEqual([
      {
        oldFilePath: "src/a.ts",
        newFilePath: "src/a.ts",
        type: "M",
        additions: 3,
        deletions: 1
      }
    ]);
    const nameStatusCall = spawnMock.mock.calls.find((call) =>
      (call[1] as string[]).includes("--name-status")
    );
    expect((nameStatusCall![1] as string[]).includes("-z")).toBe(true);
  });

  // Case: TC-202
  it("parses a rename as a NUL triple-token in name-status and numstat (TC-202)", async () => {
    // Given: rename tokens R\0old\0new and numstat with an empty path field then old/new tokens
    const nameStatus = "R\0old.ts\0new.ts\0";
    const numStat = "2\t2\t\0old.ts\0new.ts\0";
    setupSpawnForComparison(nameStatus, numStat);

    // When: getCommitComparison is called
    const result = await ds.getCommitComparison(REPO, "abc123def456", "def456abc123");

    // Then: name-status advances +3 and numstat reads old/new via +3
    expect(result).toEqual([
      {
        oldFilePath: "old.ts",
        newFilePath: "new.ts",
        type: "R",
        additions: 2,
        deletions: 2
      }
    ]);
  });

  // Case: TC-203
  it("classifies all change types A/M/D/R from NUL tokens (TC-203)", async () => {
    // Given: one entry of each change type with matching numstat tokens
    const nameStatus = "A\0a.ts\0M\0m.ts\0D\0d.ts\0R\0o.ts\0r.ts\0";
    const numStat = "1\t0\ta.ts\0" + "2\t3\tm.ts\0" + "0\t5\td.ts\0" + "4\t4\t\0o.ts\0r.ts\0";
    setupSpawnForComparison(nameStatus, numStat);

    // When: getCommitComparison is called
    const result = await ds.getCommitComparison(REPO, "abc123def456", "def456abc123");

    // Then: each type is classified and counts come from numstat
    expect(result).toEqual([
      { oldFilePath: "a.ts", newFilePath: "a.ts", type: "A", additions: 1, deletions: 0 },
      { oldFilePath: "m.ts", newFilePath: "m.ts", type: "M", additions: 2, deletions: 3 },
      { oldFilePath: "d.ts", newFilePath: "d.ts", type: "D", additions: 0, deletions: 5 },
      { oldFilePath: "o.ts", newFilePath: "r.ts", type: "R", additions: 4, deletions: 4 }
    ]);
  });

  // Case: TC-204
  it("sets additions/deletions null for a non-numeric (binary) numstat row (TC-204)", async () => {
    // Given: a binary file whose numstat counts are "-" (non-numeric)
    const nameStatus = "M\0binary.png\0";
    const numStat = "-\t-\tbinary.png\0";
    setupSpawnForComparison(nameStatus, numStat);

    // When: getCommitComparison is called
    const result = await ds.getCommitComparison(REPO, "abc123def456", "def456abc123");

    // Then: parseInt("-") is NaN so additions/deletions become null
    expect(result).toEqual([
      {
        oldFilePath: "binary.png",
        newFilePath: "binary.png",
        type: "M",
        additions: null,
        deletions: null
      }
    ]);
  });

  // Case: TC-206
  it("breaks the parse loop on an invalid name-status status char (TC-206)", async () => {
    // Given: the first name-status token has a status char outside VALID_FILE_CHANGE_TYPES
    const nameStatus = "X\0src/x.ts\0M\0src/after.ts\0";
    const numStat = "";
    setupSpawnForComparison(nameStatus, numStat);

    // When: getCommitComparison is called
    const result = await ds.getCommitComparison(REPO, "abc123def456", "def456abc123");

    // Then: the cursor loop breaks immediately and no later entries are parsed
    expect(result).toEqual([]);
  });

  // Case: TC-207
  it("leaves additions/deletions null when numstat has no matching path (TC-207)", async () => {
    // Given: two name-status entries but numstat references an unrelated file
    const nameStatus = "M\0src/file1.ts\0A\0src/file2.ts\0";
    const numStat = "10\t5\tsrc/unrelated.ts\0";
    setupSpawnForComparison(nameStatus, numStat);

    // When: getCommitComparison is called
    const result = await ds.getCommitComparison(REPO, "abc123def456", "def456abc123");

    // Then: entries come from name-status with null counts (numstat orphan is ignored)
    expect(result).toEqual([
      {
        oldFilePath: "src/file1.ts",
        newFilePath: "src/file1.ts",
        type: "M",
        additions: null,
        deletions: null
      },
      {
        oldFilePath: "src/file2.ts",
        newFilePath: "src/file2.ts",
        type: "A",
        additions: null,
        deletions: null
      }
    ]);
  });

  // Case: TC-209
  it("returns null when git spawn throws an exception (TC-209)", async () => {
    // Given: cp.spawn throws synchronously (e.g., binary not found)
    spawnMock.mockImplementation(() => {
      throw new Error("spawn ENOENT");
    });

    // When: getCommitComparison is called
    const result = await ds.getCommitComparison(REPO, "abc123def456", "def456abc123");

    // Then: null is returned (caught by the try-catch block)
    expect(result).toBeNull();
  });

  it("returns null for invalid fromHash (non-hex characters)", async () => {
    // Given: fromHash contains invalid characters (not a valid commit hash)
    // When: getCommitComparison is called with invalid fromHash
    const result = await ds.getCommitComparison(REPO, "not-valid!", "abc123def456");

    // Then: Returns null without spawning git
    expect(result).toBeNull();
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("returns null for invalid toHash (non-hex characters)", async () => {
    // Given: toHash contains invalid characters (not a valid commit hash)
    // When: getCommitComparison is called with invalid toHash
    const result = await ds.getCommitComparison(REPO, "abc123def456", "not-valid!");

    // Then: Returns null without spawning git
    expect(result).toBeNull();
    expect(spawnMock).not.toHaveBeenCalled();
  });

  /* ---------------------------------------------------------------- */
  /* Untracked files integration (bugfix 27d2b61)                     */
  /* ---------------------------------------------------------------- */

  function setupSpawnForComparisonWithUntracked(
    nameStatusOutput: string,
    numStatOutput: string,
    untrackedOutput: string
  ) {
    spawnMock.mockImplementation((_cmd: unknown, args: unknown) => {
      const argArray = args as string[];
      if (argArray.includes("--name-status")) {
        return createMockProcess(nameStatusOutput);
      }
      if (argArray.includes("--numstat")) {
        return createMockProcess(numStatOutput);
      }
      if (argArray.includes("ls-files")) {
        return createMockProcess(untrackedOutput);
      }
      return createMockProcess("");
    });
  }

  // Case: TC-205
  it("runs ls-files and includes untracked files for a working-tree comparison (TC-205)", async () => {
    // Given: toHash is empty (working tree) with one modified file and one untracked file
    const nameStatus = "M\0src/a.ts\0";
    const numStat = "3\t1\tsrc/a.ts\0";
    const untracked = "src/new.ts\0";
    setupSpawnForComparisonWithUntracked(nameStatus, numStat, untracked);

    // When: getCommitComparison is called with an empty toHash
    const result = await ds.getCommitComparison(REPO, "abc123def456", "");

    // Then: 3 spawns run and the result includes the diff file plus the untracked file
    expect(result).toEqual([
      {
        oldFilePath: "src/a.ts",
        newFilePath: "src/a.ts",
        type: "M",
        additions: 3,
        deletions: 1
      },
      {
        oldFilePath: "src/new.ts",
        newFilePath: "src/new.ts",
        type: "A",
        additions: null,
        deletions: null
      }
    ]);
    expect(spawnMock).toHaveBeenCalledTimes(3);
  });

  // Case: TC-208
  it("deduplicates an untracked file already present in the diff output (TC-208)", async () => {
    // Given: working-tree comparison where an untracked file matches a diff newFilePath
    const nameStatus = "M\0src/file.ts\0";
    const numStat = "3\t1\tsrc/file.ts\0";
    const untracked = "src/file.ts\0";
    setupSpawnForComparisonWithUntracked(nameStatus, numStat, untracked);

    // When: getCommitComparison is called with UNCOMMITTED_CHANGES_HASH
    const result = await ds.getCommitComparison(REPO, UNCOMMITTED_CHANGES_HASH, "abc123def456");

    // Then: the file appears only once (fileLookup skips the duplicate)
    expect(result).toHaveLength(1);
    expect(result![0].type).toBe("M");
  });
});

/* ------------------------------------------------------------------ */
/* Tests: getUncommittedDetails (bugfix 27d2b61)                      */
/* ------------------------------------------------------------------ */

describe("getUncommittedDetails", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupSpawnForUncommitted(
    nameStatusOutput: string,
    numStatOutput: string,
    untrackedOutput: string
  ) {
    spawnMock.mockImplementation((_cmd: unknown, args: unknown) => {
      const argArray = args as string[];
      if (argArray.includes("--name-status")) {
        return createMockProcess(nameStatusOutput);
      }
      if (argArray.includes("--numstat")) {
        return createMockProcess(numStatOutput);
      }
      if (argArray.includes("ls-files")) {
        return createMockProcess(untrackedOutput);
      }
      return createMockProcess("");
    });
  }

  // Case: TC-210
  it("parses NUL-delimited diff plus untracked files with 3 parallel spawns (TC-210)", async () => {
    // Given: staged/unstaged change and an untracked file (name-status/numstat are NUL-delimited)
    const nameStatus = "M\0src/modified.ts\0";
    const numStat = "10\t3\tsrc/modified.ts\0";
    const untracked = "src/newfile.ts\0";
    setupSpawnForUncommitted(nameStatus, numStat, untracked);

    // When: getUncommittedDetails is called
    const result = await ds.getUncommittedDetails(REPO);

    // Then: fileChanges holds the parsed diff file and the untracked file; 3 spawns ran
    expect(result).not.toBeNull();
    expect(result!.hash).toBe(UNCOMMITTED_CHANGES_HASH);
    expect(result!.fileChanges).toEqual([
      {
        oldFilePath: "src/modified.ts",
        newFilePath: "src/modified.ts",
        type: "M",
        additions: 10,
        deletions: 3
      },
      {
        oldFilePath: "src/newfile.ts",
        newFilePath: "src/newfile.ts",
        type: "A",
        additions: null,
        deletions: null
      }
    ]);
    expect(spawnMock).toHaveBeenCalledTimes(3);
  });

  // Case: TC-211
  it("parses a rename as a NUL triple-token in both name-status and numstat (TC-211)", async () => {
    // Given: a renamed file, numstat rename form has an empty path field then old/new tokens
    const nameStatus = "R\0a/old\0a/new\0";
    const numStat = "5\t0\t\0a/old\0a/new\0";
    const untracked = "";
    setupSpawnForUncommitted(nameStatus, numStat, untracked);

    // When: getUncommittedDetails is called
    const result = await ds.getUncommittedDetails(REPO);

    // Then: the rename entry carries distinct old/new paths and numstat counts
    expect(result).not.toBeNull();
    expect(result!.fileChanges).toEqual([
      {
        oldFilePath: "a/old",
        newFilePath: "a/new",
        type: "R",
        additions: 5,
        deletions: 0
      }
    ]);
  });

  // Case: TC-212
  it("returns diff changes only when there are no untracked files (TC-212)", async () => {
    // Given: NUL-delimited diff with no untracked files
    const nameStatus = "M\0src/file.ts\0";
    const numStat = "5\t2\tsrc/file.ts\0";
    const untracked = "";
    setupSpawnForUncommitted(nameStatus, numStat, untracked);

    // When: getUncommittedDetails is called
    const result = await ds.getUncommittedDetails(REPO);

    // Then: fileChanges contains only the diff file
    expect(result).not.toBeNull();
    expect(result!.fileChanges).toEqual([
      {
        oldFilePath: "src/file.ts",
        newFilePath: "src/file.ts",
        type: "M",
        additions: 5,
        deletions: 2
      }
    ]);
  });

  // Case: TC-213
  it("sets additions/deletions null for a binary rename with non-numeric numstat (TC-213)", async () => {
    // Given: a binary rename whose numstat counts are "-" (non-numeric)
    const nameStatus = "R\0old\0new\0";
    const numStat = "-\t-\t\0old\0new\0";
    const untracked = "";
    setupSpawnForUncommitted(nameStatus, numStat, untracked);

    // When: getUncommittedDetails is called
    const result = await ds.getUncommittedDetails(REPO);

    // Then: the rename is read via +3 and additions/deletions are null (NaN -> null)
    expect(result).not.toBeNull();
    expect(result!.fileChanges).toEqual([
      {
        oldFilePath: "old",
        newFilePath: "new",
        type: "R",
        additions: null,
        deletions: null
      }
    ]);
  });

  // Case: TC-214
  it("deduplicates an untracked file already present in the diff output (TC-214)", async () => {
    // Given: diff has a file, ls-files also lists the same file
    const nameStatus = "A\0src/file.ts\0";
    const numStat = "10\t0\tsrc/file.ts\0";
    const untracked = "src/file.ts\0";
    setupSpawnForUncommitted(nameStatus, numStat, untracked);

    // When: getUncommittedDetails is called
    const result = await ds.getUncommittedDetails(REPO);

    // Then: the file appears only once (fileLookup prevents the duplicate)
    expect(result).not.toBeNull();
    expect(result!.fileChanges).toHaveLength(1);
    expect(result!.fileChanges[0].type).toBe("A");
    expect(result!.fileChanges[0].additions).toBe(10);
  });

  // Case: TC-215
  it("breaks the parse loop on an invalid name-status status char (TC-215)", async () => {
    // Given: the first name-status token has a status char outside VALID_FILE_CHANGE_TYPES
    const nameStatus = "X\0foo\0";
    const numStat = "";
    const untracked = "";
    setupSpawnForUncommitted(nameStatus, numStat, untracked);

    // When: getUncommittedDetails is called
    const result = await ds.getUncommittedDetails(REPO);

    // Then: the cursor loop breaks and no file changes are parsed
    expect(result).not.toBeNull();
    expect(result!.fileChanges).toEqual([]);
  });

  // Case: TC-216
  it("skips empty tokens in ls-files output (TC-216)", async () => {
    // Given: ls-files output contains an empty token between valid paths
    const nameStatus = "M\0src/a.ts\0";
    const numStat = "1\t0\tsrc/a.ts\0";
    const untracked = "src/new1.ts\0\0src/new2.ts\0";
    setupSpawnForUncommitted(nameStatus, numStat, untracked);

    // When: getUncommittedDetails is called
    const result = await ds.getUncommittedDetails(REPO);

    // Then: the empty path is skipped, only valid untracked files are added
    expect(result).not.toBeNull();
    expect(result!.fileChanges).toHaveLength(3);
    expect(result!.fileChanges[1].newFilePath).toBe("src/new1.ts");
    expect(result!.fileChanges[2].newFilePath).toBe("src/new2.ts");
  });

  // Case: TC-217
  it("returns null when spawn throws an exception (TC-217)", async () => {
    // Given: cp.spawn throws synchronously
    spawnMock.mockImplementation(() => {
      throw new Error("spawn ENOENT");
    });

    // When: getUncommittedDetails is called
    const result = await ds.getUncommittedDetails(REPO);

    // Then: null is returned (caught by the try-catch block)
    expect(result).toBeNull();
  });
});

interface GitProcessSpec {
  stdout?: string;
  stderr?: string;
  exitCode?: number;
}

interface SpawnRoute {
  matches: (args: string[]) => boolean;
  spec: GitProcessSpec;
}

/**
 * Route each mocked git invocation by its argument list, so a test can give the
 * read-only query and the mutating command different outcomes and still assert
 * which of them actually ran.
 */
function setupSpawnRoutes(routes: SpawnRoute[]) {
  const mock = cp.spawn as unknown as ReturnType<typeof vi.fn>;
  mock.mockImplementation((_command: unknown, args: unknown) => {
    const argArray = args as string[];
    const route = routes.find((candidate) => candidate.matches(argArray));
    if (route === undefined) {
      throw new Error(`unexpected git invocation: ${argArray.join(" ")}`);
    }
    return createCommandMockProcess(route.spec);
  });
}

function spawnedArgs(): string[][] {
  const mock = cp.spawn as unknown as ReturnType<typeof vi.fn>;
  return mock.mock.calls.map((call) => call[1] as string[]);
}

function spawnedArgsFor(subcommand: string): string[][] {
  return spawnedArgs().filter((args) => args[0] === subcommand);
}

function isSubcommand(subcommand: string) {
  return (args: string[]) => args[0] === subcommand;
}

function isExactArgs(expected: string[]) {
  return (args: string[]) =>
    args.length === expected.length && args.every((arg, i) => arg === expected[i]);
}

function isConfigGet(configKey: string) {
  return (args: string[]) => args[0] === "config" && args[2] === configKey;
}

// S46: checkoutBranch() 同名 remote checkout の checkout＋pull
// @see docs/testing/perspectives/src/dataSource-test/02-branch-worktree-02.md
describe("checkoutBranch", () => {
  let ds: DataSource;

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects an invalid local ref without spawning git (TC-267)", async () => {
    // Case: TC-267
    // Given: a local branch name git would read as an option
    setupSpawnRoutes([]);

    // When: checkoutBranch is called for a remote branch
    const result = await ds.checkoutBranch(REPO, "-delete", {
      remoteName: "origin",
      branchName: "main"
    });

    // Then: the invalid ref is reported and no git process is started
    expect(result).toEqual({ kind: "invalidRef" });
    expect(cp.spawn).toHaveBeenCalledTimes(0);
  });

  it("rejects an empty local ref without spawning git (TC-268)", async () => {
    // Case: TC-268
    // Given: an empty local branch name
    setupSpawnRoutes([]);

    // When: local checkout is requested
    const result = await ds.checkoutBranch(REPO, "", null);

    // Then: the invalid local ref is reported before git starts
    expect(result).toEqual({ kind: "invalidRef" });
    expect(cp.spawn).toHaveBeenCalledTimes(0);
  });

  it("rejects an unsafe remote name without spawning git (TC-269)", async () => {
    // Case: TC-269
    // Given: a remote name git would read as an option
    setupSpawnRoutes([]);

    // When: remote checkout is requested
    const result = await ds.checkoutBranch(REPO, "main", {
      remoteName: "-evil",
      branchName: "main"
    });

    // Then: the invalid target is reported before any query
    expect(result).toEqual({ kind: "invalidRef" });
    expect(cp.spawn).toHaveBeenCalledTimes(0);
  });

  it("rejects an empty remote name without spawning git (TC-270)", async () => {
    // Case: TC-270
    // Given: an empty remote name
    setupSpawnRoutes([]);

    // When: remote checkout is requested
    const result = await ds.checkoutBranch(REPO, "main", { remoteName: "", branchName: "main" });

    // Then: the invalid target is reported before any query
    expect(result).toEqual({ kind: "invalidRef" });
    expect(cp.spawn).toHaveBeenCalledTimes(0);
  });

  it("rejects an invalid remote branch ref without spawning git (TC-271)", async () => {
    // Case: TC-271
    // Given: a remote branch containing a revision range
    setupSpawnRoutes([]);

    // When: remote checkout is requested
    const result = await ds.checkoutBranch(REPO, "main", {
      remoteName: "origin",
      branchName: "main..x"
    });

    // Then: the invalid target is reported before any query
    expect(result).toEqual({ kind: "invalidRef" });
    expect(cp.spawn).toHaveBeenCalledTimes(0);
  });

  it("rejects an empty remote branch ref without spawning git (TC-272)", async () => {
    // Case: TC-272
    // Given: an empty remote branch name
    setupSpawnRoutes([]);

    // When: remote checkout is requested
    const result = await ds.checkoutBranch(REPO, "main", { remoteName: "origin", branchName: "" });

    // Then: the invalid target is reported before any query
    expect(result).toEqual({ kind: "invalidRef" });
    expect(cp.spawn).toHaveBeenCalledTimes(0);
  });

  it("checks out a local branch with the plain checkout args (TC-273)", async () => {
    // Case: TC-273
    // Given: git succeeds for the local checkout
    setupSpawnRoutes([{ matches: isSubcommand("checkout"), spec: {} }]);

    // When: checkoutBranch is called without a remote branch
    const result = await ds.checkoutBranch(REPO, "main", null);

    // Then: exactly one checkout runs with the unchanged local args
    expect(cp.spawn).toHaveBeenCalledTimes(1);
    expect(cp.spawn).toHaveBeenCalledWith("git", ["checkout", "main"], SPAWN_OPTS);
    expect(result).toEqual({ kind: "completed", status: null });
  });

  it("surfaces a failing local checkout and skips pull (TC-274)", async () => {
    // Case: TC-274
    // Given: local checkout fails with a pathspec error
    setupSpawnRoutes([
      { matches: isSubcommand("checkout"), spec: { stderr: "error: pathspec\n", exitCode: 1 } }
    ]);

    // When: local checkout is requested
    const result = await ds.checkoutBranch(REPO, "main", null);

    // Then: the status is preserved and no pull is attempted
    expect(result).toEqual({ kind: "completed", status: "error: pathspec" });
    expect(cp.spawn).toHaveBeenCalledTimes(1);
    expect(spawnedArgsFor("pull")).toEqual([]);
  });

  it("creates a tracking branch for an unused name without querying remotes or pulling (TC-275)", async () => {
    // Case: TC-275
    // Given: the existence query finds nothing and checkout succeeds
    setupSpawnRoutes([
      { matches: isSubcommand("branch"), spec: { stdout: "" } },
      { matches: isSubcommand("checkout"), spec: {} }
    ]);

    // When: checkoutBranch is called for a remote branch
    const result = await ds.checkoutBranch(REPO, "feature/new", {
      remoteName: "origin",
      branchName: "feature/new"
    });

    // Then: only existence and tracking checkout run, with no remote query, pull, or -B
    expect(spawnedArgsFor("checkout")).toEqual([
      ["checkout", "--track", "-b", "feature/new", "origin/feature/new"]
    ]);
    expect(cp.spawn).toHaveBeenCalledWith(
      "git",
      ["checkout", "--track", "-b", "feature/new", "origin/feature/new"],
      SPAWN_OPTS
    );
    expect(spawnedArgsFor("remote")).toEqual([]);
    expect(spawnedArgsFor("pull")).toEqual([]);
    expect(spawnedArgs().flat()).not.toContain("-B");
    expect(result).toEqual({ kind: "completed", status: null });
  });

  it("surfaces a failing tracking checkout without querying remotes or pulling (TC-276)", async () => {
    // Case: TC-276
    // Given: the name is unused but the tracking checkout fails
    setupSpawnRoutes([
      { matches: isSubcommand("branch"), spec: { stdout: "" } },
      {
        matches: isSubcommand("checkout"),
        spec: { stderr: "fatal: invalid reference\n", exitCode: 128 }
      }
    ]);

    // When: remote checkout is requested
    const result = await ds.checkoutBranch(REPO, "feature/new", {
      remoteName: "origin",
      branchName: "feature/new"
    });

    // Then: the checkout error is preserved and later commands are skipped
    expect(result).toEqual({ kind: "completed", status: "fatal: invalid reference" });
    expect(spawnedArgsFor("remote")).toEqual([]);
    expect(spawnedArgsFor("pull")).toEqual([]);
  });

  it("preserves a branch existence query failure and skips later git commands (TC-287)", async () => {
    // Case: TC-287
    // Given: the local branch existence query fails before it can determine whether main exists
    setupSpawnRoutes([
      {
        matches: isExactArgs(["branch", "--list", "main"]),
        spec: { stderr: "fatal: not a git repository\n", exitCode: 128 }
      }
    ]);

    // When: matching origin/main checkout is requested
    const result = await ds.checkoutBranch(REPO, "main", {
      remoteName: "origin",
      branchName: "main"
    });

    // Then: the query status is returned after the exact query and all later commands are skipped
    expect(result).toEqual({ kind: "completed", status: "fatal: not a git repository" });
    expect(cp.spawn).toHaveBeenCalledTimes(1);
    expect(cp.spawn).toHaveBeenCalledWith("git", ["branch", "--list", "main"], SPAWN_OPTS);
    expect(spawnedArgsFor("remote")).toEqual([]);
    expect(spawnedArgsFor("checkout")).toEqual([]);
    expect(spawnedArgsFor("pull")).toEqual([]);
  });

  it("rejects a differently named existing local branch before later git commands (TC-277)", async () => {
    // Case: TC-277
    // Given: the requested local name exists but differs from the remote branch name
    setupSpawnRoutes([{ matches: isSubcommand("branch"), spec: { stdout: "  develop\n" } }]);

    // When: origin/main is requested as existing local develop
    const result = await ds.checkoutBranch(REPO, "develop", {
      remoteName: "origin",
      branchName: "main"
    });

    // Then: the mismatch is refused after only the existence query
    expect(result).toEqual({ kind: "branchExists" });
    expect(cp.spawn).toHaveBeenCalledTimes(1);
    expect(spawnedArgsFor("remote")).toEqual([]);
    expect(spawnedArgsFor("checkout")).toEqual([]);
    expect(spawnedArgsFor("pull")).toEqual([]);
  });

  it("checks out and pulls a matching existing branch in order (TC-278)", async () => {
    // Case: TC-278
    // Given: local main exists, origin is registered, and checkout and pull succeed
    setupSpawnRoutes([
      { matches: isExactArgs(["branch", "--list", "main"]), spec: { stdout: "* main\n" } },
      { matches: isExactArgs(["remote"]), spec: { stdout: "origin\n" } },
      { matches: isExactArgs(["checkout", "main"]), spec: {} },
      { matches: isExactArgs(["pull", "origin", "main"]), spec: {} }
    ]);

    // When: the matching remote branch is requested
    const result = await ds.checkoutBranch(REPO, "main", {
      remoteName: "origin",
      branchName: "main"
    });

    // Then: all four commands run exactly once in semantic order with explicit pull args
    expect(spawnedArgs()).toEqual([
      ["branch", "--list", "main"],
      ["remote"],
      ["checkout", "main"],
      ["pull", "origin", "main"]
    ]);
    expect(cp.spawn).toHaveBeenCalledTimes(4);
    expect(result).toEqual({ kind: "completed", status: null });
  });

  it("returns remoteNotFound and skips checkout and pull (TC-279)", async () => {
    // Case: TC-279
    // Given: local main exists but only upstream is registered
    setupSpawnRoutes([
      { matches: isSubcommand("branch"), spec: { stdout: "* main\n" } },
      { matches: isSubcommand("remote"), spec: { stdout: "upstream\n" } }
    ]);

    // When: origin/main is requested
    const result = await ds.checkoutBranch(REPO, "main", {
      remoteName: "origin",
      branchName: "main"
    });

    // Then: the missing remote is reported before mutating commands
    expect(result).toEqual({ kind: "remoteNotFound" });
    expect(cp.spawn).toHaveBeenCalledTimes(2);
    expect(spawnedArgsFor("checkout")).toEqual([]);
    expect(spawnedArgsFor("pull")).toEqual([]);
  });

  it("preserves a remote query failure and skips checkout and pull (TC-280)", async () => {
    // Case: TC-280
    // Given: local main exists but git remote fails
    setupSpawnRoutes([
      { matches: isSubcommand("branch"), spec: { stdout: "* main\n" } },
      { matches: isSubcommand("remote"), spec: { stderr: "fatal: remote fail\n", exitCode: 128 } }
    ]);

    // When: origin/main is requested
    const result = await ds.checkoutBranch(REPO, "main", {
      remoteName: "origin",
      branchName: "main"
    });

    // Then: the query status is returned and mutating commands are skipped
    expect(result).toEqual({ kind: "completed", status: "fatal: remote fail" });
    expect(cp.spawn).toHaveBeenCalledTimes(2);
    expect(spawnedArgsFor("checkout")).toEqual([]);
    expect(spawnedArgsFor("pull")).toEqual([]);
  });

  it("preserves a matching checkout failure and skips pull (TC-281)", async () => {
    // Case: TC-281
    // Given: remote validation succeeds but checkout main fails
    setupSpawnRoutes([
      { matches: isSubcommand("branch"), spec: { stdout: "* main\n" } },
      { matches: isSubcommand("remote"), spec: { stdout: "origin\n" } },
      {
        matches: isSubcommand("checkout"),
        spec: { stderr: "fatal: checkout failed\n", exitCode: 1 }
      }
    ]);

    // When: matching origin/main is requested
    const result = await ds.checkoutBranch(REPO, "main", {
      remoteName: "origin",
      branchName: "main"
    });

    // Then: checkout status is returned and pull never runs
    expect(result).toEqual({ kind: "completed", status: "fatal: checkout failed" });
    expect(cp.spawn).toHaveBeenCalledTimes(3);
    expect(spawnedArgsFor("pull")).toEqual([]);
  });

  it("returns pullFailed without invoking reset or rollback commands (TC-282)", async () => {
    // Case: TC-282
    // Given: checkout main succeeds but the explicit pull reports a conflict
    setupSpawnRoutes([
      { matches: isSubcommand("branch"), spec: { stdout: "* main\n" } },
      { matches: isSubcommand("remote"), spec: { stdout: "origin\n" } },
      { matches: isSubcommand("checkout"), spec: {} },
      { matches: isSubcommand("pull"), spec: { stderr: "CONFLICT\n", exitCode: 1 } }
    ]);

    // When: matching origin/main is requested
    const result = await ds.checkoutBranch(REPO, "main", {
      remoteName: "origin",
      branchName: "main"
    });

    // Then: partial success keeps the pull status and no destructive recovery is attempted
    expect(result).toEqual({ kind: "pullFailed", status: "CONFLICT" });
    expect(spawnedArgsFor("pull")).toEqual([["pull", "origin", "main"]]);
    expect(spawnedArgsFor("reset")).toEqual([]);
    expect(spawnedArgs().flat()).not.toContain("-B");
  });

  it("rejects an undefined remote target without spawning git (TC-288)", async () => {
    // Case: TC-288
    // Given: the runtime payload omits remoteBranch entirely
    setupSpawnRoutes([]);

    // When: checkoutBranch receives the malformed webview value
    const result = await ds.checkoutBranch(
      REPO,
      "main",
      undefined as unknown as Parameters<DataSource["checkoutBranch"]>[2]
    );

    // Then: the malformed target is rejected before any property access or git process
    expect(result).toEqual({ kind: "invalidRef" });
    expect(cp.spawn).toHaveBeenCalledTimes(0);
  });

  it("rejects a non-object remote target without spawning git (TC-289)", async () => {
    // Case: TC-289
    // Given: the runtime payload contains a remote ref string instead of an object
    setupSpawnRoutes([]);

    // When: checkoutBranch receives the malformed webview value
    const result = await ds.checkoutBranch(
      REPO,
      "main",
      "origin/main" as unknown as Parameters<DataSource["checkoutBranch"]>[2]
    );

    // Then: the malformed target is rejected before any property access or git process
    expect(result).toEqual({ kind: "invalidRef" });
    expect(cp.spawn).toHaveBeenCalledTimes(0);
  });

  it("rejects a remote target with a missing field without spawning git (TC-290)", async () => {
    // Case: TC-290
    // Given: the runtime payload omits branchName from the remote target object
    setupSpawnRoutes([]);

    // When: checkoutBranch receives the malformed webview value
    const result = await ds.checkoutBranch(REPO, "main", {
      remoteName: "origin"
    } as unknown as Parameters<DataSource["checkoutBranch"]>[2]);

    // Then: the incomplete target is rejected before any git process
    expect(result).toEqual({ kind: "invalidRef" });
    expect(cp.spawn).toHaveBeenCalledTimes(0);
  });

  it("rejects a remote target with a non-string field without spawning git (TC-291)", async () => {
    // Case: TC-291
    // Given: the runtime payload contains a numeric remoteName
    setupSpawnRoutes([]);

    // When: checkoutBranch receives the malformed webview value
    const result = await ds.checkoutBranch(REPO, "main", {
      remoteName: 1,
      branchName: "main"
    } as unknown as Parameters<DataSource["checkoutBranch"]>[2]);

    // Then: the invalid field type is rejected before any git process
    expect(result).toEqual({ kind: "invalidRef" });
    expect(cp.spawn).toHaveBeenCalledTimes(0);
  });
});

// S44: pull() 既存挙動の維持
// @see docs/testing/perspectives/src/dataSource-test/02-branch-worktree-02.md
describe("pull command", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("pull passes correct args: ['pull'] (TC-263)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: pull(repo) is called
    const result = await ds.pull(REPO);

    // Then: spawn is called exactly once with ["pull"] and correct cwd
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(spawnMock).toHaveBeenCalledWith("git", ["pull"], SPAWN_OPTS);
    expect(result).toBeNull();
  });

  it("pull returns null on success (TC-264)", async () => {
    // Given: spawn completes successfully (exit code 0)
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({ stdout: "Already up to date.\n" })
    );

    // When: pull(repo) is called
    const result = await ds.pull(REPO);

    // Then: null is returned (GitCommandStatus success)
    expect(result).toBeNull();
  });

  it("pull returns error message on merge conflict (TC-265)", async () => {
    // Given: spawn outputs a merge conflict on stderr with non-zero exit
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({
        stderr: "CONFLICT (content): Merge conflict\n",
        exitCode: 1
      })
    );

    // When: pull is executed
    const result = await ds.pull(REPO);

    // Then: the git conflict message is returned verbatim
    expect(result).toBe("CONFLICT (content): Merge conflict");
  });
});

const UPSTREAM_QUERY_FAILURE: GitProcessSpec = { exitCode: 1 };

// S42: preparePush() / getRemotes() Push 先の解決
// @see docs/testing/perspectives/src/dataSource-test/02-branch-worktree-02.md
describe("preparePush", () => {
  let ds: DataSource;

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the configured upstream target (TC-243)", async () => {
    // Case: TC-243
    // Given: feature/local tracks upstream/main
    setupSpawnRoutes([
      { matches: isSubcommand("branch"), spec: { stdout: "feature/local\n" } },
      { matches: isConfigGet("branch.feature/local.remote"), spec: { stdout: "upstream\n" } },
      { matches: isConfigGet("branch.feature/local.merge"), spec: { stdout: "refs/heads/main\n" } }
    ]);

    // When: preparePush is called
    const result = await ds.preparePush(REPO);

    // Then: the non-origin upstream is returned as the push target
    expect(result).toEqual({
      kind: "upstream",
      target: {
        remoteName: "upstream",
        localBranchName: "feature/local",
        upstreamBranchName: "main"
      }
    });
  });

  it("falls back to a sorted remote list when no upstream is configured (TC-244)", async () => {
    // Case: TC-244
    // Given: a current branch without upstream configuration and two remotes
    setupSpawnRoutes([
      { matches: isSubcommand("branch"), spec: { stdout: "main\n" } },
      { matches: isSubcommand("config"), spec: UPSTREAM_QUERY_FAILURE },
      { matches: isSubcommand("remote"), spec: { stdout: "upstream\norigin\n" } }
    ]);

    // When: preparePush is called
    const result = await ds.preparePush(REPO);

    // Then: the remotes are offered for selection in ascending order
    expect(result).toEqual({ kind: "selectRemote", remotes: ["origin", "upstream"] });
  });

  it("treats an empty current branch as a detached HEAD (TC-245)", async () => {
    // Case: TC-245
    // Given: branch --show-current prints nothing
    setupSpawnRoutes([
      { matches: isSubcommand("branch"), spec: { stdout: "" } },
      { matches: isSubcommand("remote"), spec: { stdout: "origin\n" } }
    ]);

    // When: preparePush is called
    const result = await ds.preparePush(REPO);

    // Then: the remotes are offered and no upstream configuration is read
    expect(result).toEqual({ kind: "selectRemote", remotes: ["origin"] });
    expect(spawnedArgsFor("config")).toEqual([]);
  });

  it("returns an empty remote list rather than an error (TC-246)", async () => {
    // Case: TC-246
    // Given: no upstream and no registered remotes
    setupSpawnRoutes([
      { matches: isSubcommand("branch"), spec: { stdout: "main\n" } },
      { matches: isSubcommand("config"), spec: UPSTREAM_QUERY_FAILURE },
      { matches: isSubcommand("remote"), spec: { stdout: "" } }
    ]);

    // When: preparePush is called
    const result = await ds.preparePush(REPO);

    // Then: the empty list is reported as a selection, not as an error
    expect(result).toEqual({ kind: "selectRemote", remotes: [] });
  });

  it("returns an error when the remote lookup fails (TC-247)", async () => {
    // Case: TC-247
    // Given: git remote exits non-zero
    setupSpawnRoutes([
      { matches: isSubcommand("branch"), spec: { stdout: "main\n" } },
      { matches: isSubcommand("config"), spec: UPSTREAM_QUERY_FAILURE },
      {
        matches: isSubcommand("remote"),
        spec: { stderr: "fatal: remote fail\n", exitCode: 128 }
      }
    ]);

    // When: preparePush is called
    const result = await ds.preparePush(REPO);

    // Then: the failure is reported with its message instead of an empty selection
    expect(result).toEqual({ kind: "error", status: "fatal: remote fail" });
  });

  it("returns an error when the current branch lookup fails (TC-248)", async () => {
    // Case: TC-248
    // Given: branch --show-current exits non-zero
    setupSpawnRoutes([
      {
        matches: isSubcommand("branch"),
        spec: { stderr: "fatal: not a git repository\n", exitCode: 128 }
      }
    ]);

    // When: preparePush is called
    const result = await ds.preparePush(REPO);

    // Then: the failure is reported instead of being treated as a detached HEAD
    expect(result).toEqual({ kind: "error", status: "fatal: not a git repository" });
  });

  // S45: readUpstreamTarget() upstream merge 設定の形式検証
  // @see docs/testing/perspectives/src/dataSource-test/02-branch-worktree-02.md
  it("never treats a merge ref outside refs/heads/ as a push target (TC-266)", async () => {
    // Case: TC-266
    // Given: the upstream remote is safe but the merge ref is not a local branch ref
    setupSpawnRoutes([
      { matches: isSubcommand("branch"), spec: { stdout: "main\n" } },
      { matches: isConfigGet("branch.main.remote"), spec: { stdout: "origin\n" } },
      {
        matches: isConfigGet("branch.main.merge"),
        spec: { stdout: "refs/remotes/origin/main\n" }
      },
      { matches: isSubcommand("remote"), spec: { stdout: "origin\n" } }
    ]);

    // When: preparePush is called
    const result = await ds.preparePush(REPO);

    // Then: the setting is not promoted to an upstream target and selection is requested
    expect(result).toEqual({ kind: "selectRemote", remotes: ["origin"] });
    expect(spawnedArgs()).toContainEqual(["config", "--get", "branch.main.merge"]);
    expect(spawnedArgsFor("remote")).toEqual([["remote"]]);
  });

  it("never treats an unsafe upstream remote as a push target (TC-249)", async () => {
    // Case: TC-249
    // Given: the configured upstream remote name looks like an option
    setupSpawnRoutes([
      { matches: isSubcommand("branch"), spec: { stdout: "main\n" } },
      { matches: isConfigGet("branch.main.remote"), spec: { stdout: "-evil\n" } },
      { matches: isConfigGet("branch.main.merge"), spec: { stdout: "refs/heads/main\n" } },
      { matches: isSubcommand("remote"), spec: { stdout: "origin\n" } }
    ]);

    // When: preparePush is called
    const result = await ds.preparePush(REPO);

    // Then: selection is requested and the unsafe name is absent from the result
    expect(result).toEqual({ kind: "selectRemote", remotes: ["origin"] });
  });
});

describe("getRemotes", () => {
  let ds: DataSource;

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the remote names in ascending order (TC-250)", async () => {
    // Case: TC-250
    // Given: git remote prints two names out of order
    setupSpawnRoutes([{ matches: isSubcommand("remote"), spec: { stdout: "upstream\norigin\n" } }]);

    // When: getRemotes is called
    const result = await ds.getRemotes(REPO);

    // Then: the names come back sorted
    expect(result).toEqual(["origin", "upstream"]);
  });

  it("returns an empty array when no remote is registered (TC-251)", async () => {
    // Case: TC-251
    // Given: git remote prints nothing
    setupSpawnRoutes([{ matches: isSubcommand("remote"), spec: { stdout: "" } }]);

    // When: getRemotes is called
    const result = await ds.getRemotes(REPO);

    // Then: an empty array is returned rather than null
    expect(result).toEqual([]);
  });

  it("returns null when the remote lookup fails (TC-252)", async () => {
    // Case: TC-252
    // Given: git remote exits non-zero
    setupSpawnRoutes([
      {
        matches: isSubcommand("remote"),
        spec: { stderr: "fatal: not a git repository\n", exitCode: 128 }
      }
    ]);

    // When: getRemotes is called
    const result = await ds.getRemotes(REPO);

    // Then: null distinguishes the failure from an empty list
    expect(result).toBeNull();
  });

  it("drops unsafe remote names from the successful result (TC-253)", async () => {
    // Case: TC-253
    // Given: git remote prints a name that looks like an option
    setupSpawnRoutes([{ matches: isSubcommand("remote"), spec: { stdout: "origin\n-evil\n" } }]);

    // When: getRemotes is called
    const result = await ds.getRemotes(REPO);

    // Then: only the safe name is returned
    expect(result).toEqual(["origin"]);
  });
});

// S43: pushToUpstream() / pushWithUpstream() 明示 Push の実行
// @see docs/testing/perspectives/src/dataSource-test/02-branch-worktree-02.md
describe("push commands", () => {
  let ds: DataSource;

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("pushes the local branch explicitly to a differently named upstream branch (TC-254)", async () => {
    // Case: TC-254
    // Given: git succeeds
    setupSpawnRoutes([{ matches: isSubcommand("push"), spec: {} }]);

    // When: pushToUpstream is called with the resolved target
    const result = await ds.pushToUpstream(REPO, {
      remoteName: "upstream",
      localBranchName: "feature/local",
      upstreamBranchName: "main"
    });

    // Then: the local source and upstream destination are explicit in the refspec
    expect(cp.spawn).toHaveBeenCalledTimes(1);
    expect(cp.spawn).toHaveBeenCalledWith(
      "git",
      ["push", "upstream", "feature/local:main"],
      SPAWN_OPTS
    );
    expect(spawnedArgs()[0]).not.toContain("--set-upstream");
    expect(spawnedArgs()[0]).not.toContain("HEAD");
    expect(result).toBeNull();
  });

  it("surfaces a failing upstream push (TC-255)", async () => {
    // Case: TC-255
    // Given: git rejects the push
    setupSpawnRoutes([
      { matches: isSubcommand("push"), spec: { stderr: "fatal: rejected\n", exitCode: 1 } }
    ]);

    // When: pushToUpstream is called
    const result = await ds.pushToUpstream(REPO, {
      remoteName: "upstream",
      localBranchName: "main",
      upstreamBranchName: "main"
    });

    // Then: the git error message is returned
    expect(result).toBe("fatal: rejected");
  });

  it("registers the upstream when pushing to a selected remote (TC-256)", async () => {
    // Case: TC-256
    // Given: git succeeds
    setupSpawnRoutes([{ matches: isSubcommand("push"), spec: {} }]);

    // When: pushWithUpstream is called with the selected remote
    const result = await ds.pushWithUpstream(REPO, "origin");

    // Then: --set-upstream is used exactly once with the selected remote
    expect(cp.spawn).toHaveBeenCalledTimes(1);
    expect(cp.spawn).toHaveBeenCalledWith(
      "git",
      ["push", "--set-upstream", "origin", "HEAD"],
      SPAWN_OPTS
    );
    expect(result).toBeNull();
  });

  it("surfaces a failing upstream-registering push (TC-257)", async () => {
    // Case: TC-257
    // Given: git rejects the push
    setupSpawnRoutes([
      { matches: isSubcommand("push"), spec: { stderr: "fatal: no such remote\n", exitCode: 128 } }
    ]);

    // When: pushWithUpstream is called
    const result = await ds.pushWithUpstream(REPO, "origin");

    // Then: the git error message is returned
    expect(result).toBe("fatal: no such remote");
  });

  it("guards an unsafe remote name before spawning git (TC-258)", async () => {
    // Case: TC-258
    // Given: a remote name git would read as an option
    setupSpawnRoutes([]);

    // When: pushToUpstream is called
    const result = await ds.pushToUpstream(REPO, {
      remoteName: "-evil",
      localBranchName: "main",
      upstreamBranchName: "main"
    });

    // Then: no git process starts and the rejection message is returned
    expect(cp.spawn).toHaveBeenCalledTimes(0);
    expect(result).toBe("Invalid remote name.");
  });

  it("guards invalid local and upstream branch names before spawning git (TC-259)", async () => {
    // Case: TC-259
    // Given: a branch name containing a revision range
    setupSpawnRoutes([]);

    // When: pushToUpstream is called
    const invalidLocalResult = await ds.pushToUpstream(REPO, {
      remoteName: "origin",
      localBranchName: "feature..local",
      upstreamBranchName: "main"
    });
    const invalidUpstreamResult = await ds.pushToUpstream(REPO, {
      remoteName: "origin",
      localBranchName: "feature/local",
      upstreamBranchName: "feature..upstream"
    });

    // Then: neither invalid side reaches git and both return the ref-name error
    expect(cp.spawn).toHaveBeenCalledTimes(0);
    expect(invalidLocalResult).toBe("Invalid ref name.");
    expect(invalidUpstreamResult).toBe("Invalid ref name.");
  });

  it("guards an empty remote name before spawning git (TC-260)", async () => {
    // Case: TC-260
    // Given: an empty selected remote name
    setupSpawnRoutes([]);

    // When: pushWithUpstream is called
    const result = await ds.pushWithUpstream(REPO, "");

    // Then: no git process starts and the rejection message is returned
    expect(cp.spawn).toHaveBeenCalledTimes(0);
    expect(result).toBe("Invalid remote name.");
  });
});

describe("deleteRemoteBranch", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("deletes remote branch with correct args: git push origin --delete feature/x (TC-078)", async () => {
    // Given: spawn completes successfully
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: deleteRemoteBranch is called with origin and feature/x
    const result = await ds.deleteRemoteBranch(REPO, "origin", "feature/x");

    // Then: spawn is called with correct args and returns null (success)
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["push", "origin", "--delete", "feature/x"],
      SPAWN_OPTS
    );
  });

  it("returns error message when git push --delete fails (TC-079)", async () => {
    // Given: spawn outputs error on stderr with non-zero exit
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({
        stderr: "error: unable to delete 'feature/x': remote ref does not exist\n",
        exitCode: 1
      })
    );

    // When: deleteRemoteBranch is called
    const result = await ds.deleteRemoteBranch(REPO, "origin", "feature/x");

    // Then: error message string is returned (not null)
    expect(result).not.toBeNull();
    expect(result).toContain("remote ref does not exist");
  });

  it("deletes branch on non-origin remote: git push upstream --delete fix/bug-123 (TC-080)", async () => {
    // Given: spawn completes successfully
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: deleteRemoteBranch is called with upstream remote
    const result = await ds.deleteRemoteBranch(REPO, "upstream", "fix/bug-123");

    // Then: spawn is called with upstream as remote name and returns null
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["push", "upstream", "--delete", "fix/bug-123"],
      SPAWN_OPTS
    );
  });
});

describe("rebaseBranch", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rebases with correct args: git rebase main (TC-081)", async () => {
    // Given: spawn completes successfully
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: rebaseBranch is called with main
    const result = await ds.rebaseBranch(REPO, "main");

    // Then: spawn is called with correct args and returns null (success)
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["rebase", "main"], SPAWN_OPTS);
  });

  it("returns error message with abort hint on conflict (TC-082)", async () => {
    // Given: rebase encounters a conflict
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({
        stderr:
          'CONFLICT (content): Merge conflict in src/file.ts\nerror: could not apply abc1234... commit message\nhint: Resolve all conflicts manually, mark them as resolved with\nhint: "git add/rm <conflicted_files>", then run "git rebase --continue".\nhint: You can instead skip this commit: "git rebase --skip"\nhint: To abort and get back to the state before "git rebase", run "git rebase --abort".\n',
        exitCode: 1
      })
    );

    // When: rebaseBranch is called
    const result = await ds.rebaseBranch(REPO, "main");

    // Then: error message contains conflict and abort guidance
    expect(result).not.toBeNull();
    expect(result).toContain("CONFLICT");
  });

  it("returns error message when working tree is dirty (TC-083)", async () => {
    // Given: working tree has uncommitted changes
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({
        stderr:
          "error: cannot rebase: You have unstaged changes.\nerror: Please commit or stash them.\n",
        exitCode: 1
      })
    );

    // When: rebaseBranch is called
    const result = await ds.rebaseBranch(REPO, "main");

    // Then: error message about unstaged changes is returned
    expect(result).not.toBeNull();
    expect(result).toContain("unstaged changes");
  });
});

describe("getCommits authorFilter", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("passes --author=John Doe when authorFilter is specified (TC-084)", async () => {
    // Given: authorFilter is "John Doe"
    const logOutput = [
      makeCommitLine("abc123def456", "parent1aaa", "John Doe", "j@t.com", 1700000000, "msg"),
      ""
    ].join("\n");
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called with authorFilter
    await ds.getCommits(REPO, [], 10, false, ["John Doe"], "date");

    // Then: git log args include --author=John Doe
    const logCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "log");
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs).toContain("--author=John Doe");
  });

  it("does not include --author when authorFilter is undefined (TC-085)", async () => {
    // Given: authorFilter is not specified
    const logOutput = [
      makeCommitLine("abc123def456", "parent1aaa", "Author", "a@t.com", 1700000000, "msg"),
      ""
    ].join("\n");
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called without authorFilter
    await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: git log args do not include --author
    const logCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "log");
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs.some((a) => a.startsWith("--author"))).toBe(false);
  });

  it("does not include --author when authorFilter is empty string (TC-086)", async () => {
    // Given: authorFilter is an empty string
    const logOutput = [
      makeCommitLine("abc123def456", "parent1aaa", "Author", "a@t.com", 1700000000, "msg"),
      ""
    ].join("\n");
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called with empty authorFilter
    await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: git log args do not include --author
    const logCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "log");
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs.some((a) => a.startsWith("--author"))).toBe(false);
  });

  it("safely passes special characters in authorFilter via spawnGit (TC-087)", async () => {
    // Given: authorFilter contains special characters
    const logOutput = [
      makeCommitLine("abc123def456", "parent1aaa", "Jane O'Brien", "j@t.com", 1700000000, "msg"),
      ""
    ].join("\n");
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called with special character authorFilter
    await ds.getCommits(REPO, [], 10, false, ["Jane O'Brien"], "date");

    // Then: --author flag contains the exact string (no escaping needed with spawn)
    const logCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "log");
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs).toContain("--author=Jane O'Brien");
  });
});

describe("commitDetails stash diff handling", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses stash show -u for stash commits and returns untracked diff (TC-100)", async () => {
    // Given: commitHash exists in refs/stash and stash has untracked files
    const stashHash = "abc123def456";
    const detailsLine = [
      stashHash,
      "parent111 parent222 parent333",
      "Author Name",
      "author@example.com",
      "1700000000",
      "Committer Name",
      "committer@example.com"
    ].join(SEP);
    const detailsOutput = `${detailsLine}\nWIP on main: abc message\n`;
    const nameStatusOutput = "A\0untracked.txt\0";
    const numStatOutput = "1\t0\tuntracked.txt\0";

    spawnMock.mockImplementation((_cmd: unknown, args: unknown) => {
      const argArray = args as string[];
      if (argArray[0] === "show") return createMockProcess(detailsOutput);
      if (argArray[0] === "stash" && argArray.includes("--name-status")) {
        return createMockProcess(nameStatusOutput);
      }
      if (argArray[0] === "stash" && argArray.includes("--numstat")) {
        return createMockProcess(numStatOutput);
      }
      return createMockProcess("");
    });

    // When: commitDetails is called for a stash hash
    const result = await ds.commitDetails(REPO, stashHash, true, true);

    // Then: stash show output is parsed (single untracked file only)
    expect(result).not.toBeNull();
    expect(result!.fileChanges).toEqual([
      {
        oldFilePath: "untracked.txt",
        newFilePath: "untracked.txt",
        type: "A",
        additions: 1,
        deletions: 0
      }
    ]);

    const stashShowCalls = spawnMock.mock.calls.filter((call) => {
      const argArray = call[1] as string[];
      return argArray[0] === "stash" && argArray[1] === "show";
    });
    expect(stashShowCalls).toHaveLength(2);
    expect(stashShowCalls[0][1] as string[]).toContain("-u");
    expect(stashShowCalls[0][1] as string[]).toContain("-z");
    expect(stashShowCalls[1][1] as string[]).toContain("-u");
    expect(stashShowCalls[1][1] as string[]).toContain("-z");

    const diffTreeCalls = spawnMock.mock.calls.filter((call) => {
      const argArray = call[1] as string[];
      return argArray[0] === "diff-tree";
    });
    expect(diffTreeCalls).toHaveLength(0);
  });

  it("uses diff-tree for non-stash commits and ignores commit hash header lines (TC-101)", async () => {
    // Given: commitHash is not in refs/stash
    const commitHash = "def456abc123";
    const detailsLine = [
      commitHash,
      "parent111",
      "Author Name",
      "author@example.com",
      "1700000000",
      "Committer Name",
      "committer@example.com"
    ].join(SEP);
    const detailsOutput = `${detailsLine}\nregular commit\n`;
    const nameStatusOutput = commitHash + "\0M\0tracked.txt\0";
    const numStatOutput = commitHash + "\x001\t1\ttracked.txt\0";

    spawnMock.mockImplementation((_cmd: unknown, args: unknown) => {
      const argArray = args as string[];
      if (argArray[0] === "show") return createMockProcess(detailsOutput);
      if (argArray[0] === "diff-tree" && argArray.includes("--name-status")) {
        return createMockProcess(nameStatusOutput);
      }
      if (argArray[0] === "diff-tree" && argArray.includes("--numstat")) {
        return createMockProcess(numStatOutput);
      }
      return createMockProcess("");
    });

    // When: commitDetails is called for a regular (root) commit
    const result = await ds.commitDetails(REPO, commitHash, false, false);

    // Then: diff-tree output is parsed, while hash header is skipped
    expect(result).not.toBeNull();
    expect(result!.fileChanges).toEqual([
      {
        oldFilePath: "tracked.txt",
        newFilePath: "tracked.txt",
        type: "M",
        additions: 1,
        deletions: 1
      }
    ]);

    const diffTreeCalls = spawnMock.mock.calls.filter((call) => {
      const argArray = call[1] as string[];
      return argArray[0] === "diff-tree";
    });
    expect(diffTreeCalls).toHaveLength(2);
    expect(diffTreeCalls[0][1] as string[]).toContain("-z");
    expect(diffTreeCalls[1][1] as string[]).toContain("-z");

    const stashShowCalls = spawnMock.mock.calls.filter((call) => {
      const argArray = call[1] as string[];
      return argArray[0] === "stash" && argArray[1] === "show";
    });
    expect(stashShowCalls).toHaveLength(0);
  });

  it("returns empty parents array for root commit in commitDetails (TC-122)", async () => {
    // Given: A root commit with no parent (empty parents field from git show %P)
    const commitHash = "aaa111bbb222";
    const detailsLine = [
      commitHash,
      "", // empty parents field for root commit
      "Author Name",
      "author@example.com",
      "1700000000",
      "Committer Name",
      "committer@example.com"
    ].join(SEP);
    const detailsOutput = `${detailsLine}\ninitial commit\n`;
    const nameStatusOutput = commitHash + "\0A\0README.md\0";
    const numStatOutput = commitHash + "\x001\t0\tREADME.md\0";

    spawnMock.mockImplementation((_cmd: unknown, args: unknown) => {
      const argArray = args as string[];
      if (argArray[0] === "show") return createMockProcess(detailsOutput);
      if (argArray[0] === "diff-tree") {
        if (argArray.includes("--name-status")) return createMockProcess(nameStatusOutput);
        if (argArray.includes("--numstat")) return createMockProcess(numStatOutput);
      }
      return createMockProcess("");
    });

    // When: commitDetails is called for a root commit (hasParents=false)
    const result = await ds.commitDetails(REPO, commitHash, false, false);

    // Then: parents is empty array (not [""])
    expect(result).not.toBeNull();
    expect(result!.parents).toEqual([]);
  });
});

describe("commitDetails committerEmail", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupSpawnForDetails(detailsOutput: string) {
    spawnMock.mockImplementation((_cmd: unknown, args: unknown) => {
      const argArray = args as string[];
      if (argArray[0] === "show") {
        return createMockProcess(detailsOutput);
      }
      return createMockProcess("");
    });
  }

  it("parses committerEmail from %ce field at index 6 (TC-088)", async () => {
    // Given: git show output includes committer email at index 6
    const detailsLine = [
      "abc123def456",
      "parent111bbb",
      "Author Name",
      "author@example.com",
      "1700000000",
      "Committer Name",
      "committer@example.com"
    ].join(SEP);
    const detailsOutput = `${detailsLine}\nCommit body message\n`;
    setupSpawnForDetails(detailsOutput);

    // When: commitDetails is called
    const result = await ds.commitDetails(REPO, "abc123def456", false, false);

    // Then: committerEmail is correctly parsed
    expect(result).not.toBeNull();
    expect(result!.committerEmail).toBe("committer@example.com");
  });

  it("sets committerEmail to empty string when field is empty (TC-089)", async () => {
    // Given: git show output has empty committer email
    const detailsLine = [
      "abc123def456",
      "parent111bbb",
      "Author Name",
      "author@example.com",
      "1700000000",
      "Committer Name",
      ""
    ].join(SEP);
    const detailsOutput = `${detailsLine}\nCommit body\n`;
    setupSpawnForDetails(detailsOutput);

    // When: commitDetails is called
    const result = await ds.commitDetails(REPO, "abc123def456", false, false);

    // Then: committerEmail is an empty string
    expect(result).not.toBeNull();
    expect(result!.committerEmail).toBe("");
  });

  it("preserves existing fields while adding committerEmail (TC-090)", async () => {
    // Given: git show output with all 7 fields
    const detailsLine = [
      "abc123def456",
      "parent111bbb parent222ccc",
      "Author Name",
      "author@example.com",
      "1700000000",
      "Committer Name",
      "committer@example.com"
    ].join(SEP);
    const detailsOutput = `${detailsLine}\nCommit body message\nSecond line\n`;
    setupSpawnForDetails(detailsOutput);

    // When: commitDetails is called
    const result = await ds.commitDetails(REPO, "abc123def456", false, false);

    // Then: all fields are correctly parsed including committerEmail
    expect(result).not.toBeNull();
    expect(result!.hash).toBe("abc123def456");
    expect(result!.parents).toEqual(["parent111bbb", "parent222ccc"]);
    expect(result!.author).toBe("Author Name");
    expect(result!.email).toBe("author@example.com");
    expect(result!.date).toBe(1700000000);
    expect(result!.committer).toBe("Committer Name");
    expect(result!.committerEmail).toBe("committer@example.com");
    expect(result!.body).toContain("Commit body message");
  });
});

describe("getAuthors", () => {
  let ds: DataSourceWithPrivate;

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource() as DataSourceWithPrivate;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns 5 authors in alphabetical order (TC-091)", async () => {
    // Given: Repository has 5 authors in git shortlog output (unsorted)
    const output = "     3\tCharlie\n    12\tAlice\n     1\tEve\n     5\tBob\n     2\tDave\n";
    setupSpawnForStash(output);

    // When: getAuthors is called
    const result = await ds.getAuthors(REPO);

    // Then: 5 author names are returned in alphabetical order
    expect(result).toEqual(["Alice", "Bob", "Charlie", "Dave", "Eve"]);
  });

  it("returns empty array when HEAD is absent (TC-092)", async () => {
    // Given: Empty repository where git shortlog fails (exit code 128)
    setupSpawnForStash("", 128);

    // When: getAuthors is called
    const result = await ds.getAuthors(REPO);

    // Then: Empty array is returned via spawnGit errorValue fallback
    expect(result).toEqual([]);
  });

  it("returns single-element array for 1 author (TC-093)", async () => {
    // Given: Repository has only 1 author
    const output = "    42\tAlice\n";
    setupSpawnForStash(output);

    // When: getAuthors is called
    const result = await ds.getAuthors(REPO);

    // Then: 1-element array is returned
    expect(result).toEqual(["Alice"]);
  });

  it("returns empty array when git shortlog command fails (TC-094)", async () => {
    // Given: git shortlog command exits with non-zero code
    setupSpawnForStash("", 1);

    // When: getAuthors is called
    const result = await ds.getAuthors(REPO);

    // Then: Empty array is returned via spawnGit errorValue fallback
    expect(result).toEqual([]);
  });

  it("parses tab-separated count and author name correctly (TC-095)", async () => {
    // Given: shortlog output with tab-separated count and name
    const output = "     5\tAlice\n    12\tBob\n";
    setupSpawnForStash(output);

    // When: getAuthors is called
    const result = await ds.getAuthors(REPO);

    // Then: Count prefix is removed, only author names returned
    expect(result).toEqual(["Alice", "Bob"]);
  });

  it("returns empty array when shortlog output is empty (TC-096)", async () => {
    // Given: shortlog output is empty string (zero commits)
    setupSpawnForStash("");

    // When: getAuthors is called
    const result = await ds.getAuthors(REPO);

    // Then: Empty array is returned
    expect(result).toEqual([]);
  });

  it("preserves special characters in author names (TC-097)", async () => {
    // Given: Author names contain spaces and special characters
    const output = "     3\tJane O'Brien\n     1\tJohn Doe Jr.\n     2\tName With  Extra Spaces\n";
    setupSpawnForStash(output);

    // When: getAuthors is called
    const result = await ds.getAuthors(REPO);

    // Then: Special characters are preserved in author names
    expect(result).toEqual(["Jane O'Brien", "John Doe Jr.", "Name With  Extra Spaces"]);
  });

  it("returns empty array when spawn emits error event (TC-094 variant)", async () => {
    // Given: spawn emits an error event (e.g., git binary not found)
    setupSpawnForStash("", 0, true);

    // When: getAuthors is called
    const result = await ds.getAuthors(REPO);

    // Then: Empty array is returned via spawnGit errorValue fallback
    expect(result).toEqual([]);
  });

  it("calls spawnGit with correct arguments (TC-095 variant)", async () => {
    // Given: A valid repository path
    const spawnMock = cp.spawn as unknown as ReturnType<typeof vi.fn>;
    setupSpawnForStash("");

    // When: getAuthors is called
    await ds.getAuthors(REPO);

    // Then: author names are requested in the encoding used by the extension.
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["shortlog", "--encoding=UTF-8", "-s", "HEAD", "--"],
      SPAWN_OPTS
    );
  });
});

describe("getCommits authors integration", () => {
  let ds: DataSource;

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("includes authors field in getCommits return value (TC-098)", async () => {
    // Given: getAuthors returns a list of authors via shortlog output
    const logOutput =
      makeCommitLine("abc111", "", "Alice", "alice@test.com", 1700000001, "initial") + "\n";
    const authorsOutput = "     3\tAlice\n     1\tBob\n     2\tCharlie\n";
    setupSpawnForCommits({ logOutput, stashOutput: "", authorsOutput });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: Return value contains authors field with sorted author list
    expect(result.authors).toEqual(["Alice", "Bob", "Charlie"]);
  });

  it("returns empty authors without affecting other results (TC-099)", async () => {
    // Given: getAuthors returns empty array (error fallback) while other data is valid
    const logOutput =
      makeCommitLine("abc111", "", "Alice", "alice@test.com", 1700000001, "initial") + "\n";
    const spawnMock = cp.spawn as unknown as ReturnType<typeof vi.fn>;
    spawnMock.mockImplementation((_cmd: unknown, args: unknown) => {
      const argArray = args as string[];
      const subcommand = argArray[0];
      if (subcommand === "log") {
        return createMockProcess(logOutput);
      }
      if (subcommand === "shortlog") {
        // Simulate error: non-zero exit code
        return createMockProcess("", 128);
      }
      return createMockProcess("");
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: commits/head/moreCommitsAvailable are normal, authors is empty array
    expect(result.commits).toHaveLength(1);
    expect(result.commits[0].hash).toBe("abc111");
    expect(result.moreCommitsAvailable).toBe(false);
    expect(result.authors).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* S17: getGitLog branches array parameter                             */
/* ------------------------------------------------------------------ */

describe("getGitLog branches array parameter (S17)", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("passes multiple branch names as git log arguments (TC-100)", async () => {
    // Given: branches=["main","dev"]
    const logOutput = makeCommitLine("abc111", "", "Alice", "a@t.com", 1700000001, "msg") + "\n";
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called with multiple branches
    await ds.getCommits(REPO, ["main", "dev"], 10, false, [], "date");

    // Then: git log args contain "main" and "dev" but not --branches/--tags
    const logCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "log");
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs).toContain("main");
    expect(logArgs).toContain("dev");
    expect(logArgs).not.toContain("--branches");
    expect(logArgs).not.toContain("--tags");
  });

  it("uses --branches --tags for empty branches array (TC-101)", async () => {
    // Given: branches=[]
    const logOutput = makeCommitLine("abc111", "", "Alice", "a@t.com", 1700000001, "msg") + "\n";
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called with empty branches
    await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: git log args contain --branches --tags
    const logCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "log");
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs).toContain("--branches");
    expect(logArgs).toContain("--tags");
  });

  it("passes single branch name as git log argument (TC-102)", async () => {
    // Given: branches=["feature/x"]
    const logOutput = makeCommitLine("abc111", "", "Alice", "a@t.com", 1700000001, "msg") + "\n";
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called with single branch
    await ds.getCommits(REPO, ["feature/x"], 10, false, [], "date");

    // Then: git log args contain "feature/x"
    const logCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "log");
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs).toContain("feature/x");
  });

  it("does not include --remotes when branches are specified (TC-103)", async () => {
    // Given: branches=["main","dev"], showRemoteBranches=true
    const logOutput = makeCommitLine("abc111", "", "Alice", "a@t.com", 1700000001, "msg") + "\n";
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called with branches and showRemoteBranches=true
    await ds.getCommits(REPO, ["main", "dev"], 10, true, [], "date");

    // Then: git log args contain branch names but NOT --remotes
    const logCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "log");
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs).toContain("main");
    expect(logArgs).toContain("dev");
    expect(logArgs).not.toContain("--remotes");
  });

  it("includes --remotes for empty branches with showRemoteBranches=true (TC-104)", async () => {
    // Given: branches=[], showRemoteBranches=true
    const logOutput = makeCommitLine("abc111", "", "Alice", "a@t.com", 1700000001, "msg") + "\n";
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called with empty branches and showRemoteBranches=true
    await ds.getCommits(REPO, [], 10, true, [], "date");

    // Then: git log args contain --branches --tags --remotes
    const logCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "log");
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs).toContain("--branches");
    expect(logArgs).toContain("--tags");
    expect(logArgs).toContain("--remotes");
  });

  it("does not include --remotes for empty branches with showRemoteBranches=false (TC-105)", async () => {
    // Given: branches=[], showRemoteBranches=false
    const logOutput = makeCommitLine("abc111", "", "Alice", "a@t.com", 1700000001, "msg") + "\n";
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called with empty branches and showRemoteBranches=false
    await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: git log args contain --branches --tags but NOT --remotes
    const logCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "log");
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs).toContain("--branches");
    expect(logArgs).toContain("--tags");
    expect(logArgs).not.toContain("--remotes");
  });
});

/* ------------------------------------------------------------------ */
/* S18: getGitLog/getCommits authors array parameter                   */
/* ------------------------------------------------------------------ */

describe("getGitLog/getCommits authors array parameter (S18)", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("passes multiple --author flags for multiple authors (TC-106)", async () => {
    // Given: authors=["Alice","Bob"]
    const logOutput = makeCommitLine("abc111", "", "Alice", "a@t.com", 1700000001, "msg") + "\n";
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called with multiple authors
    await ds.getCommits(REPO, [], 10, false, ["Alice", "Bob"], "date");

    // Then: git log args contain both --author=Alice and --author=Bob
    const logCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "log");
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs).toContain("--author=Alice");
    expect(logArgs).toContain("--author=Bob");
  });

  it("omits author and matching mode arguments when authors is empty (TC-107)", async () => {
    // Given: authors=[]
    const logOutput = makeCommitLine("abc111", "", "Alice", "a@t.com", 1700000001, "msg") + "\n";
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called with empty authors
    await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: git log args do not contain --author
    const logCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "log");
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs.some((a) => a.startsWith("--author"))).toBe(false);
    expect(logArgs).not.toContain("--fixed-strings");
  });

  it("safely passes special characters via spawnGit (TC-108)", async () => {
    // Given: authors=["Jane O'Brien"]
    const logOutput =
      makeCommitLine("abc111", "", "Jane O'Brien", "j@t.com", 1700000001, "msg") + "\n";
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called with special character author
    await ds.getCommits(REPO, [], 10, false, ["Jane O'Brien"], "date");

    // Then: --author flag contains exact string (no shell injection via spawn)
    const logCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "log");
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs).toContain("--author=Jane O'Brien");
  });

  it("passes single --author flag for single author (TC-109)", async () => {
    // Given: authors=["Alice"]
    const logOutput = makeCommitLine("abc111", "", "Alice", "a@t.com", 1700000001, "msg") + "\n";
    setupSpawnForCommits({ logOutput, stashOutput: "" });

    // When: getCommits is called with single author
    await ds.getCommits(REPO, [], 10, false, ["Alice"], "date");

    // Then: git log args contain exactly one --author=Alice
    const logCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "log");
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs).toContain("--author=Alice");
    expect(logArgs.filter((a) => a.startsWith("--author")).length).toBe(1);
  });
});

describe("mergeBranch/mergeCommit squash/noCommit", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);
  const BRANCH = "feature/test";

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("mergeBranch: createNewCommit=true, squash=false, noCommit=false → --no-ff (TC-110)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: mergeBranch with createNewCommit=true, no squash, no noCommit
    const result = await ds.mergeBranch(REPO, BRANCH, true, false, false);

    // Then: git merge --no-ff <branch>
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["merge", BRANCH, "--no-ff"], SPAWN_OPTS);
  });

  it("mergeBranch: createNewCommit=false, squash=false, noCommit=false → no flags (TC-111)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: mergeBranch with all flags false
    const result = await ds.mergeBranch(REPO, BRANCH, false, false, false);

    // Then: git merge <branch> (no flags)
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["merge", BRANCH], SPAWN_OPTS);
  });

  it("mergeBranch: createNewCommit=true, squash=true → --squash overrides --no-ff (TC-112)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: mergeBranch with squash=true overriding createNewCommit=true
    const result = await ds.mergeBranch(REPO, BRANCH, true, true, false);

    // Then: git merge --squash <branch> (no --no-ff)
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["merge", BRANCH, "--squash"], SPAWN_OPTS);
  });

  it("mergeBranch: createNewCommit=false, squash=true → --squash only (TC-113)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: mergeBranch with squash=true, createNewCommit=false
    const result = await ds.mergeBranch(REPO, BRANCH, false, true, false);

    // Then: git merge --squash <branch>
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["merge", BRANCH, "--squash"], SPAWN_OPTS);
  });

  it("mergeBranch: createNewCommit=true, noCommit=true → --no-ff --no-commit (TC-114)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: mergeBranch with createNewCommit=true, noCommit=true
    const result = await ds.mergeBranch(REPO, BRANCH, true, false, true);

    // Then: git merge --no-ff --no-commit <branch>
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["merge", BRANCH, "--no-ff", "--no-commit"],
      SPAWN_OPTS
    );
  });

  it("mergeBranch: createNewCommit=false, noCommit=true → --no-commit only (TC-115)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: mergeBranch with noCommit=true only
    const result = await ds.mergeBranch(REPO, BRANCH, false, false, true);

    // Then: git merge --no-commit <branch>
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["merge", BRANCH, "--no-commit"], SPAWN_OPTS);
  });

  it("mergeBranch: createNewCommit=true, squash=true, noCommit=true → --squash --no-commit (TC-116)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: mergeBranch with all flags true
    const result = await ds.mergeBranch(REPO, BRANCH, true, true, true);

    // Then: git merge --squash --no-commit <branch> (no --no-ff)
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["merge", BRANCH, "--squash", "--no-commit"],
      SPAWN_OPTS
    );
  });

  it("mergeBranch: squash=true, noCommit=true, createNewCommit=false → --squash --no-commit (TC-117)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: mergeBranch with squash + noCommit, createNewCommit=false
    const result = await ds.mergeBranch(REPO, BRANCH, false, true, true);

    // Then: git merge --squash --no-commit <branch>
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["merge", BRANCH, "--squash", "--no-commit"],
      SPAWN_OPTS
    );
  });

  it("mergeCommit: invalid commit hash with squash=true returns error (TC-118)", async () => {
    // Given: DataSource instance with invalid commit hash
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: mergeCommit with invalid hash
    const result = await ds.mergeCommit(REPO, "not-a-valid-hash!", true, true, true);

    // Then: Returns INVALID_COMMIT_HASH_MESSAGE without calling spawn
    expect(result).toBe("Invalid commit hash.");
    expect(spawnMock).not.toHaveBeenCalled();
  });
});

describe("cherrypickCommit recordOrigin/noCommit", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);
  const COMMIT = "abc123def456";

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parentIndex=0, recordOrigin=false, noCommit=false → basic cherry-pick (TC-119)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: cherrypickCommit with all defaults
    const result = await ds.cherrypickCommit(REPO, COMMIT, 0, false, false);

    // Then: git cherry-pick <hash>
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["cherry-pick", COMMIT], SPAWN_OPTS);
  });

  it("parentIndex=0, recordOrigin=true → -x flag (TC-120)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: cherrypickCommit with recordOrigin=true
    const result = await ds.cherrypickCommit(REPO, COMMIT, 0, true, false);

    // Then: git cherry-pick -x <hash>
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["cherry-pick", COMMIT, "-x"], SPAWN_OPTS);
  });

  it("parentIndex=0, noCommit=true → --no-commit flag (TC-121)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: cherrypickCommit with noCommit=true
    const result = await ds.cherrypickCommit(REPO, COMMIT, 0, false, true);

    // Then: git cherry-pick --no-commit <hash>
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["cherry-pick", COMMIT, "--no-commit"],
      SPAWN_OPTS
    );
  });

  it("parentIndex=0, recordOrigin=true, noCommit=true → both flags (TC-122)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: cherrypickCommit with both flags true
    const result = await ds.cherrypickCommit(REPO, COMMIT, 0, true, true);

    // Then: git cherry-pick -x --no-commit <hash>
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["cherry-pick", COMMIT, "-x", "--no-commit"],
      SPAWN_OPTS
    );
  });

  it("parentIndex=2, recordOrigin=true, noCommit=true → merge commit full flags (TC-123)", async () => {
    // Given: DataSource instance
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: cherrypickCommit with merge commit (parentIndex=2) and all flags
    const result = await ds.cherrypickCommit(REPO, COMMIT, 2, true, true);

    // Then: git cherry-pick -m 2 -x --no-commit <hash>
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["cherry-pick", COMMIT, "-m", "2", "-x", "--no-commit"],
      SPAWN_OPTS
    );
  });

  it("invalid commit hash with recordOrigin=true returns error (TC-124)", async () => {
    // Given: DataSource instance with invalid commit hash
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: cherrypickCommit with invalid hash
    const result = await ds.cherrypickCommit(REPO, "not-valid!", 0, true, false);

    // Then: Returns INVALID_COMMIT_HASH_MESSAGE without calling spawn
    expect(result).toBe("Invalid commit hash.");
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("parentIndex=-1 returns invalid parent index error (TC-125)", async () => {
    // Given: DataSource instance with negative parentIndex
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: cherrypickCommit with parentIndex=-1
    const result = await ds.cherrypickCommit(REPO, COMMIT, -1, false, false);

    // Then: Returns "Invalid parent index." without calling spawn
    expect(result).toBe("Invalid parent index.");
    expect(spawnMock).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ */
/* S21: getGitLog() コミット表示順序（commitOrdering パラメータ）      */
/* ------------------------------------------------------------------ */

describe("getGitLog() commit ordering parameter (S21)", () => {
  let ds: DataSource;

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  it('commitOrdering="date" passes --date-order to git log (TC-126)', async () => {
    // Given: DataSource with commitOrdering="date"
    const commitLine = makeCommitLine("abc1234", "", "Alice", "alice@test.com", 1000, "commit 1");
    setupSpawnForCommits({
      logOutput: `${commitLine}\n`,
      stashOutput: ""
    });

    // When: getCommits is called with commitOrdering="date"
    await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: spawn is called with --date-order in args
    const spawnMock = cp.spawn as unknown as ReturnType<typeof vi.fn>;
    const logCall = spawnMock.mock.calls.find(
      (call: unknown[]) => (call[1] as string[])[0] === "log"
    );
    expect(logCall).toBeDefined();
    expect(logCall![1] as string[]).toContain("--date-order");
  });

  it('commitOrdering="topo" passes --topo-order to git log (TC-127)', async () => {
    // Given: DataSource with commitOrdering="topo"
    const commitLine = makeCommitLine("abc1234", "", "Alice", "alice@test.com", 1000, "commit 1");
    setupSpawnForCommits({
      logOutput: `${commitLine}\n`,
      stashOutput: ""
    });

    // When: getCommits is called with commitOrdering="topo"
    await ds.getCommits(REPO, [], 10, false, [], "topo");

    // Then: spawn is called with --topo-order in args
    const spawnMock = cp.spawn as unknown as ReturnType<typeof vi.fn>;
    const logCall = spawnMock.mock.calls.find(
      (call: unknown[]) => (call[1] as string[])[0] === "log"
    );
    expect(logCall).toBeDefined();
    expect(logCall![1] as string[]).toContain("--topo-order");
  });

  it('commitOrdering="author-date" passes --author-date-order to git log (TC-128)', async () => {
    // Given: DataSource with commitOrdering="author-date"
    const commitLine = makeCommitLine("abc1234", "", "Alice", "alice@test.com", 1000, "commit 1");
    setupSpawnForCommits({
      logOutput: `${commitLine}\n`,
      stashOutput: ""
    });

    // When: getCommits is called with commitOrdering="author-date"
    await ds.getCommits(REPO, [], 10, false, [], "author-date");

    // Then: spawn is called with --author-date-order in args
    const spawnMock = cp.spawn as unknown as ReturnType<typeof vi.fn>;
    const logCall = spawnMock.mock.calls.find(
      (call: unknown[]) => (call[1] as string[])[0] === "log"
    );
    expect(logCall).toBeDefined();
    expect(logCall![1] as string[]).toContain("--author-date-order");
  });

  it("COMMIT_ORDER_FLAGS covers all CommitOrdering values (TC-129)", () => {
    // Given: All valid CommitOrdering values
    const allOrderings: CommitOrdering[] = ["date", "topo", "author-date"];

    // When: Checking COMMIT_ORDER_FLAGS keys
    // Then: All CommitOrdering values are present as keys with correct flag values
    expect(Object.keys(COMMIT_ORDER_FLAGS).sort()).toEqual(allOrderings.sort());
    expect(COMMIT_ORDER_FLAGS["date"]).toBe("--date-order");
    expect(COMMIT_ORDER_FLAGS["topo"]).toBe("--topo-order");
    expect(COMMIT_ORDER_FLAGS["author-date"]).toBe("--author-date-order");
  });

  it("getCommits passes commitOrdering to getGitLog (TC-130)", async () => {
    // Given: DataSource instance
    const commitLine = makeCommitLine("abc1234", "", "Alice", "alice@test.com", 1000, "commit 1");
    setupSpawnForCommits({
      logOutput: `${commitLine}\n`,
      stashOutput: ""
    });

    // When: getCommits is called with commitOrdering="topo"
    await ds.getCommits(REPO, [], 10, false, [], "topo");

    // Then: git log spawn args contain --topo-order (proving passthrough)
    const spawnMock = cp.spawn as unknown as ReturnType<typeof vi.fn>;
    const logCall = spawnMock.mock.calls.find(
      (call: unknown[]) => (call[1] as string[])[0] === "log"
    );
    expect(logCall).toBeDefined();
    expect(logCall![1] as string[]).toContain("--topo-order");
    expect(logCall![1] as string[]).not.toContain("--date-order");
  });

  it('commitOrdering="date" produces same args as previous hardcoded --date-order (TC-131)', async () => {
    // Given: DataSource with default commitOrdering="date"
    const commitLine = makeCommitLine("abc1234", "", "Alice", "alice@test.com", 1000, "commit 1");
    setupSpawnForCommits({
      logOutput: `${commitLine}\n`,
      stashOutput: ""
    });

    // When: getCommits is called with commitOrdering="date"
    await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: git log args include --date-order (backward compatible with v0.5.4)
    const spawnMock = cp.spawn as unknown as ReturnType<typeof vi.fn>;
    const logCall = spawnMock.mock.calls.find(
      (call: unknown[]) => (call[1] as string[])[0] === "log"
    );
    expect(logCall).toBeDefined();
    const logArgs = logCall![1] as string[];
    expect(logArgs).toContain("--date-order");
    expect(logArgs).not.toContain("--topo-order");
    expect(logArgs).not.toContain("--author-date-order");
  });
});

// S47: getWorktrees() collection 化と pinned detached commit の取得・統合
// @see docs/testing/perspectives/src/dataSource-test/02-branch-worktree-03.md
describe("getWorktrees collection and pinned detached commits (S47)", () => {
  const NO_WALK_SORTED = "--no-walk=sorted";
  const WORKTREE_LIST_ARGS = ["worktree", "list", "--porcelain", "-z"];
  const GIT_LOG_FORMAT = `%H${SEP}%P${SEP}%an${SEP}%ae${SEP}%at${SEP}%s`;
  const HASH_A = "aaa1111";
  const HASH_B = "bbb2222";
  const HASH_C = "ccc3333";
  const HASH_D = "ddd4444";
  const DEFAULT_CONFIG = {
    gitPath: () => ["git"],
    dateType: () => "Author Date",
    showUncommittedChanges: () => false
  } as unknown as ReturnType<typeof getConfig>;

  const BRANCH_AND_DETACHED_PORCELAIN = [
    "worktree /home/user/project",
    `HEAD ${HASH_A}`,
    "branch refs/heads/main",
    "",
    "worktree /home/user/wt8",
    `HEAD ${HASH_D}`,
    "detached",
    "",
    ""
  ].join("\0");
  const BRANCH_AND_DETACHED_COLLECTION = {
    branches: { main: { path: "/home/user/project", isMain: true } },
    detached: [{ path: "/home/user/wt8", isMain: false, head: HASH_D }]
  };
  const BRANCH_ONLY_PORCELAIN = [
    "worktree /home/user/project",
    `HEAD ${HASH_A}`,
    "branch refs/heads/main",
    "",
    ""
  ].join("\0");

  function detachedPorcelain(entries: { path: string; head: string }[]): string {
    return entries
      .map((entry) =>
        [`worktree ${entry.path}`, `HEAD ${entry.head}`, "detached", "", ""].join("\0")
      )
      .join("");
  }

  function makeLogOutput(...lines: string[]): string {
    return [...lines, ""].join("\n");
  }

  interface DetachedSpawnConfig {
    porcelain?: string;
    porcelainExitCode?: number;
    logOutput?: string;
    pinnedOutput?: string;
    pinnedExitCode?: number;
    refOutput?: string;
    stashOutput?: string;
    statusOutput?: string;
  }

  function isPinnedArgs(args: string[]): boolean {
    return args[0] === "log" && args[1] === NO_WALK_SORTED;
  }

  function setupDetachedSpawn(config: DetachedSpawnConfig) {
    const spawnArgs: string[][] = [];
    let worktreeQueryClosed = false;
    let worktreeQueryClosedAtPinnedSpawn: boolean | null = null;

    vi.mocked(cp.spawn).mockImplementation(((_cmd: string, args: string[]) => {
      spawnArgs.push(args);
      if (args[0] === "worktree") {
        const proc = createMockProcess(config.porcelain ?? "", config.porcelainExitCode ?? 0);
        proc.on("close", () => {
          worktreeQueryClosed = true;
        });
        return proc;
      }
      if (isPinnedArgs(args)) {
        worktreeQueryClosedAtPinnedSpawn = worktreeQueryClosed;
        return createMockProcess(config.pinnedOutput ?? "", config.pinnedExitCode ?? 0);
      }
      if (args[0] === "log") return createMockProcess(config.logOutput ?? "");
      if (args[0] === "show-ref") return createMockProcess(config.refOutput ?? "");
      if (args[0] === "reflog") return createMockProcess(config.stashOutput ?? "");
      if (args[0] === "status") return createMockProcess(config.statusOutput ?? "");
      return createMockProcess("");
    }) as unknown as typeof cp.spawn);

    return {
      spawnArgs,
      pinnedCalls: () => spawnArgs.filter(isPinnedArgs),
      normalLogArgs: () => spawnArgs.find((args) => args[0] === "log" && !isPinnedArgs(args)),
      worktreeQueryClosedAtPinnedSpawn: () => worktreeQueryClosedAtPinnedSpawn
    };
  }

  let ds: DataSource;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getConfig).mockReturnValue(DEFAULT_CONFIG);
    ds = new DataSource();
  });

  afterEach(() => {
    vi.mocked(getConfig).mockReset();
    vi.restoreAllMocks();
  });

  it("returns the parsed collection on a successful worktree query (TC-292)", async () => {
    // Case: TC-292
    // Given: the porcelain output holds one branch record and one detached record
    setupDetachedSpawn({ porcelain: BRANCH_AND_DETACHED_PORCELAIN });

    // When: getWorktrees is called
    const result = await ds.getWorktrees(REPO);

    // Then: both sides of the parsed collection are returned by the documented query
    expect(result).toEqual(BRANCH_AND_DETACHED_COLLECTION);
    expect(vi.mocked(cp.spawn)).toHaveBeenCalledWith("git", WORKTREE_LIST_ARGS, SPAWN_OPTS);
  });

  it("falls back to an empty collection when the worktree query fails (TC-293)", async () => {
    // Case: TC-293
    // Given: the worktree query exits with a non-zero code
    setupDetachedSpawn({ porcelainExitCode: 1 });

    // When: getWorktrees is called
    const result = await ds.getWorktrees(REPO);

    // Then: the fallback keeps the collection shape instead of an empty flat map
    expect(result).toEqual({ branches: {}, detached: [] });
  });

  it("completes the worktree query before spawning the pinned query (TC-294)", async () => {
    // Case: TC-294
    // Given: the repository has one detached worktree
    const spawn = setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 1, "a")),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, "", "D", "d@t.com", 2, "d"))
    });

    // When: getCommits is called
    await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: the worktree query is spawned first and has already closed when the pinned query starts
    const worktreeIndex = spawn.spawnArgs.findIndex((args) => args[0] === "worktree");
    const pinnedIndex = spawn.spawnArgs.findIndex(isPinnedArgs);
    expect(worktreeIndex).toBeGreaterThanOrEqual(0);
    expect(pinnedIndex).toBeGreaterThan(worktreeIndex);
    expect(spawn.worktreeQueryClosedAtPinnedSpawn()).toBe(true);
  });

  it("does not spawn the pinned query without a detached worktree (TC-295)", async () => {
    // Case: TC-295
    // Given: the porcelain output holds only a branch record
    const spawn = setupDetachedSpawn({
      porcelain: BRANCH_ONLY_PORCELAIN,
      logOutput: makeLogOutput(makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 1, "a"))
    });

    // When: getCommits is called
    await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: no pinned query is spawned at all
    expect(spawn.pinnedCalls()).toHaveLength(0);
  });

  it("passes a shared head only once to the pinned query (TC-296)", async () => {
    // Case: TC-296
    // Given: two detached worktrees at different paths share the same head
    const spawn = setupDetachedSpawn({
      porcelain: detachedPorcelain([
        { path: "/wt/a", head: HASH_D },
        { path: "/wt/b", head: HASH_D }
      ]),
      logOutput: makeLogOutput(makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 1, "a")),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, "", "D", "d@t.com", 2, "d"))
    });

    // When: getCommits is called
    await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: the duplicated head appears exactly once in the pinned revision arguments
    const pinnedArgs = spawn.pinnedCalls()[0];
    expect(pinnedArgs.filter((arg) => arg === HASH_D)).toHaveLength(1);
    expect(pinnedArgs).toEqual([
      "log",
      NO_WALK_SORTED,
      "--no-show-signature",
      "--encoding=UTF-8",
      `--format=${GIT_LOG_FORMAT}`,
      HASH_D,
      "--"
    ]);
  });

  it("reads pinned revisions in UTF-8 without filtering the history window (TC-297)", async () => {
    // Case: TC-297
    // Given: two detached worktrees with different heads and no author filter
    const spawn = setupDetachedSpawn({
      porcelain: detachedPorcelain([
        { path: "/wt/a", head: HASH_C },
        { path: "/wt/b", head: HASH_D }
      ]),
      logOutput: makeLogOutput(makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 1, "a")),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_C, "", "C", "c@t.com", 2, "c"))
    });

    // When: getCommits is called
    await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: the pinned query runs once with no window, ordering or ref-selection flags
    const pinnedCalls = spawn.pinnedCalls();
    expect(pinnedCalls).toHaveLength(1);
    expect(pinnedCalls[0]).toEqual([
      "log",
      NO_WALK_SORTED,
      "--no-show-signature",
      "--encoding=UTF-8",
      `--format=${GIT_LOG_FORMAT}`,
      HASH_C,
      HASH_D,
      "--"
    ]);
    expect(pinnedCalls[0]).not.toContain("--max-count=11");
    expect(pinnedCalls[0]).not.toContain("--date-order");
    expect(pinnedCalls[0]).not.toContain("--branches");
    expect(pinnedCalls[0]).not.toContain("--tags");
    expect(pinnedCalls[0]).not.toContain("--remotes");
  });

  it("applies the author filter to the pinned query (TC-298)", async () => {
    // Case: TC-298
    // Given: one detached worktree and an author filter
    const spawn = setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 1, "a")),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, "", "D", "d@t.com", 2, "d"))
    });

    // When: getCommits is called with authors=["Alice"]
    await ds.getCommits(REPO, [], 10, false, ["Alice"], "date");

    // Then: the pinned query carries the same --author value as the normal log
    const pinnedAuthorArgs = spawn.pinnedCalls()[0].filter((arg) => arg.startsWith("--author="));
    const normalAuthorArgs = spawn.normalLogArgs()!.filter((arg) => arg.startsWith("--author="));
    expect(pinnedAuthorArgs).toEqual(["--author=Alice"]);
    expect(pinnedAuthorArgs).toEqual(normalAuthorArgs);
  });

  it("uses the same literal author filter for pinned and ordinary commits (TC-299)", async () => {
    // Case: TC-299
    // Given: one detached worktree and an author name containing regex metacharacters
    const spawn = setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 1, "a")),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, "", "D", "d@t.com", 2, "d"))
    });

    // When: getCommits is called with authors=["a.b+c"]
    await ds.getCommits(REPO, [], 10, false, ["a.b+c"], "date");

    const isAuthorArg = (arg: string) => arg === "--fixed-strings" || arg.startsWith("--author=");
    const expected = ["--fixed-strings", "--author=a.b+c"];
    expect(spawn.pinnedCalls()[0].filter(isAuthorArg)).toEqual(expected);
    expect(spawn.normalLogArgs()!.filter(isAuthorArg)).toEqual(expected);
  });

  it("never applies the branch filter to the pinned query (TC-300)", async () => {
    // Case: TC-300
    // Given: one detached worktree and a branch filter
    const spawn = setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 1, "a")),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, "", "D", "d@t.com", 2, "d"))
    });

    // When: getCommits is called with branches=["feature/x"]
    await ds.getCommits(REPO, ["feature/x"], 10, false, [], "date");

    // Then: neither the branch name nor the ref-selection flags reach the pinned query
    const pinnedArgs = spawn.pinnedCalls()[0];
    expect(pinnedArgs).not.toContain("feature/x");
    expect(pinnedArgs).not.toContain("--branches");
    expect(pinnedArgs).not.toContain("--tags");
    expect(pinnedArgs).not.toContain("--remotes");
  });

  it("keeps an unvalidated head out of the Git arguments (TC-301)", async () => {
    // Case: TC-301
    // Given: the collection carries a detached entry whose head is not a valid hash
    const spawn = setupDetachedSpawn({
      logOutput: makeLogOutput(makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 1, "a"))
    });
    vi.spyOn(ds, "getWorktrees").mockResolvedValue({
      branches: {},
      detached: [{ path: "/wt/bad", isMain: false, head: "zzzz" }]
    });

    // When: getCommits is called
    await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: no pinned query runs and the invalid value never reaches a Git argument
    expect(spawn.pinnedCalls()).toHaveLength(0);
    expect(spawn.spawnArgs.flat()).not.toContain("zzzz");
  });

  it("appends a pinned commit that is outside the normal window (TC-302)", async () => {
    // Case: TC-302
    // Given: the pinned commit hash is absent from the normal log result
    setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(
        makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 3, "a"),
        makeCommitLine(HASH_B, "", "B", "b@t.com", 2, "b")
      ),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, "", "D", "d@t.com", 1, "d"))
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: the pinned commit is the last row and appears exactly once
    expect(result.commits[result.commits.length - 1].hash).toBe(HASH_D);
    expect(result.commits.filter((commit) => commit.hash === HASH_D)).toHaveLength(1);
  });

  it("skips a pinned commit already present in the normal window (TC-303)", async () => {
    // Case: TC-303
    // Given: the pinned commit hash is already in the normal log result
    setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(
        makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 3, "a"),
        makeCommitLine(HASH_D, "", "D", "d@t.com", 2, "d")
      ),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, "", "D", "d@t.com", 2, "d"))
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: the row count matches the normal log and the hash is not duplicated
    expect(result.commits).toHaveLength(2);
    expect(result.commits.filter((commit) => commit.hash === HASH_D)).toHaveLength(1);
  });

  it("renders one row for two worktrees on the same head (TC-304)", async () => {
    // Case: TC-304
    // Given: two detached worktrees share an out-of-window head
    setupDetachedSpawn({
      porcelain: detachedPorcelain([
        { path: "/wt/a", head: HASH_D },
        { path: "/wt/b", head: HASH_D }
      ]),
      logOutput: makeLogOutput(makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 3, "a")),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, "", "D", "d@t.com", 1, "d"))
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: the commit appears once while both worktrees survive in the response
    expect(result.commits.filter((commit) => commit.hash === HASH_D)).toHaveLength(1);
    expect(result.worktrees.detached).toHaveLength(2);
  });

  it("keeps the pinned commit out of the more-commits decision (TC-305)", async () => {
    // Case: TC-305
    // Given: the normal log returns maxCommits + 1 rows and one pinned commit is out of window
    setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(
        makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 4, "a"),
        makeCommitLine(HASH_B, HASH_C, "B", "b@t.com", 3, "b"),
        makeCommitLine(HASH_C, "", "C", "c@t.com", 2, "c")
      ),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, "", "D", "d@t.com", 1, "d"))
    });

    // When: getCommits is called with maxCommits=2
    const result = await ds.getCommits(REPO, [], 2, false, [], "date");

    // Then: the extra normal row drives the flag and the pinned row is added on top of the window
    expect(result.moreCommitsAvailable).toBe(true);
    expect(result.commits).toHaveLength(3);
  });

  it("does not set the more-commits flag because of a pinned commit (TC-306)", async () => {
    // Case: TC-306
    // Given: the normal log stays below maxCommits and one pinned commit is out of window
    setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(
        makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 3, "a"),
        makeCommitLine(HASH_B, "", "B", "b@t.com", 2, "b")
      ),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, "", "D", "d@t.com", 1, "d"))
    });

    // When: getCommits is called with maxCommits=5
    const result = await ds.getCommits(REPO, [], 5, false, [], "date");

    // Then: the flag stays false even though a pinned row was appended
    expect(result.moreCommitsAvailable).toBe(false);
  });

  it("preserves the normal commit order while appending the pinned commit (TC-307)", async () => {
    // Case: TC-307
    // Given: the normal log returns A, B, C in that order and D is pinned
    setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(
        makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 4, "a"),
        makeCommitLine(HASH_B, HASH_C, "B", "b@t.com", 3, "b"),
        makeCommitLine(HASH_C, "", "C", "c@t.com", 2, "c")
      ),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, "", "D", "d@t.com", 1, "d"))
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: the normal sequence is untouched and the pinned commit follows it
    expect(result.commits.map((commit) => commit.hash)).toEqual([HASH_A, HASH_B, HASH_C, HASH_D]);
  });

  it("returns the normal commits when the pinned query fails (TC-308)", async () => {
    // Case: TC-308
    // Given: the pinned query exits non-zero
    setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(
        makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 3, "a"),
        makeCommitLine(HASH_B, "", "B", "b@t.com", 2, "b")
      ),
      pinnedExitCode: 1
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: the normal result is returned unchanged and the fetched collection is kept
    expect(result.commits.map((commit) => commit.hash)).toEqual([HASH_A, HASH_B]);
    expect(result.worktrees).toEqual(BRANCH_AND_DETACHED_COLLECTION);
  });

  it("returns the normal commits when the worktree query fails (TC-309)", async () => {
    // Case: TC-309
    // Given: the worktree query exits non-zero so the pinned input is the empty fallback
    const spawn = setupDetachedSpawn({
      porcelainExitCode: 1,
      logOutput: makeLogOutput(
        makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 3, "a"),
        makeCommitLine(HASH_B, "", "B", "b@t.com", 2, "b")
      )
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: no pinned query runs and the failure is reported as "no worktrees"
    expect(spawn.pinnedCalls()).toHaveLength(0);
    expect(result.commits.map((commit) => commit.hash)).toEqual([HASH_A, HASH_B]);
    expect(result.worktrees).toEqual({ branches: {}, detached: [] });
  });

  it("merges the pinned commit before uncommitted, stash and ref processing (TC-310)", async () => {
    // Case: TC-310
    // Given: uncommitted changes, a stash based on a normal commit and a tag on the pinned commit
    vi.mocked(getConfig).mockReturnValue({
      gitPath: () => ["git"],
      dateType: () => "Author Date",
      showUncommittedChanges: () => true
    } as unknown as ReturnType<typeof getConfig>);
    const stashHash = "eee5555";
    setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(
        makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 4, "a"),
        makeCommitLine(HASH_B, "", "B", "b@t.com", 3, "b")
      ),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, "", "D", "d@t.com", 1, "d")),
      refOutput: `${HASH_A} HEAD\n${HASH_D} refs/tags/v1\n`,
      stashOutput: [
        makeStashLine(
          stashHash,
          HASH_B,
          "idx111",
          null,
          "stash@{0}",
          "S",
          "s@t.com",
          2,
          "WIP on main"
        ),
        ""
      ].join("\n"),
      statusOutput: "## main\n M a.ts\n?? b.ts\n"
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: the uncommitted row leads, the stash sits before its base commit and the tag is attached
    expect(result.commits[0].hash).toBe(UNCOMMITTED_CHANGES_HASH);
    const stashIndex = result.commits.findIndex((commit) => commit.hash === stashHash);
    const baseIndex = result.commits.findIndex((commit) => commit.hash === HASH_B);
    expect(stashIndex).toBeGreaterThanOrEqual(0);
    expect(stashIndex).toBeLessThan(baseIndex);
    const pinnedNode = result.commits[result.commits.length - 1];
    expect(pinnedNode.hash).toBe(HASH_D);
    expect(pinnedNode.refs).toEqual([{ hash: HASH_D, name: "v1", type: "tag" }]);
  });

  it("pins the head of a detached main worktree (TC-311)", async () => {
    // Case: TC-311
    // Given: the only detached entry is the main worktree
    const spawn = setupDetachedSpawn({
      porcelain: ["worktree /home/user/project", `HEAD ${HASH_D}`, "detached", "", ""].join("\0"),
      logOutput: makeLogOutput(makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 3, "a")),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, "", "D", "d@t.com", 1, "d"))
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: the main worktree head is still a pinned revision even though it renders no label
    expect(result.worktrees.detached[0].isMain).toBe(true);
    expect(spawn.pinnedCalls()[0]).toContain(HASH_D);
  });

  it("returns the worktree collection in the getCommits response (TC-312)", async () => {
    // Case: TC-312
    // Given: the porcelain output holds one branch record and one detached record
    setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 3, "a")),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, "", "D", "d@t.com", 1, "d"))
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: the response field carries both sides of the porcelain-derived collection
    expect(result.worktrees).toEqual(BRANCH_AND_DETACHED_COLLECTION);
  });

  it("inserts a pinned commit before its parent at the head of the window (TC-364)", async () => {
    // Case: TC-364
    // Given: the pinned commit D is a child of A, the first row of the normal log
    setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(
        makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 3, "a"),
        makeCommitLine(HASH_B, "", "B", "b@t.com", 2, "b")
      ),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, HASH_A, "D", "d@t.com", 4, "d"))
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: D precedes A so that every parent still follows its child
    expect(result.commits.map((commit) => commit.hash)).toEqual([HASH_D, HASH_A, HASH_B]);
  });

  it("inserts a pinned commit directly before a parent inside the window (TC-365)", async () => {
    // Case: TC-365
    // Given: the pinned commit D is a child of B, the second row of the normal log
    setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(
        makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 3, "a"),
        makeCommitLine(HASH_B, HASH_C, "B", "b@t.com", 2, "b"),
        makeCommitLine(HASH_C, "", "C", "c@t.com", 1, "c")
      ),
      pinnedOutput: makeLogOutput(makeCommitLine(HASH_D, HASH_B, "D", "d@t.com", 4, "d"))
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: D sits between A and B, and the normal rows keep their relative order
    expect(result.commits.map((commit) => commit.hash)).toEqual([HASH_A, HASH_D, HASH_B, HASH_C]);
  });

  it("inserts a pinned merge commit before the earliest of its loaded parents (TC-366)", async () => {
    // Case: TC-366
    // Given: the pinned merge commit D has parents B and A, and A is the first row
    setupDetachedSpawn({
      porcelain: BRANCH_AND_DETACHED_PORCELAIN,
      logOutput: makeLogOutput(
        makeCommitLine(HASH_A, HASH_C, "A", "a@t.com", 3, "a"),
        makeCommitLine(HASH_B, HASH_C, "B", "b@t.com", 2, "b"),
        makeCommitLine(HASH_C, "", "C", "c@t.com", 1, "c")
      ),
      pinnedOutput: makeLogOutput(
        makeCommitLine(HASH_D, `${HASH_B} ${HASH_A}`, "D", "d@t.com", 4, "d")
      )
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: D precedes A (the earliest loaded parent), not only B
    expect(result.commits.map((commit) => commit.hash)).toEqual([HASH_D, HASH_A, HASH_B, HASH_C]);
    expect(result.commits[0].parentHashes).toEqual([HASH_B, HASH_A]);
  });

  it("keeps a pinned child before its pinned parent when the child is listed first (TC-367)", async () => {
    // Case: TC-367
    // Given: two detached heads C (child of D) and D (child of A), both outside the window,
    // and the pinned query lists the child C before its parent D
    setupDetachedSpawn({
      porcelain: detachedPorcelain([
        { path: "/home/user/wt-c", head: HASH_C },
        { path: "/home/user/wt-d", head: HASH_D }
      ]),
      logOutput: makeLogOutput(
        makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 3, "a"),
        makeCommitLine(HASH_B, "", "B", "b@t.com", 2, "b")
      ),
      pinnedOutput: makeLogOutput(
        makeCommitLine(HASH_C, HASH_D, "C", "c@t.com", 5, "c"),
        makeCommitLine(HASH_D, HASH_A, "D", "d@t.com", 4, "d")
      )
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: the chain C -> D -> A keeps every child before its parent
    expect(result.commits.map((commit) => commit.hash)).toEqual([HASH_C, HASH_D, HASH_A, HASH_B]);
  });

  it("keeps a pinned child before its pinned parent when the parent is listed first (TC-368)", async () => {
    // Case: TC-368
    // Given: the same two detached heads, with the pinned query listing the parent D first
    setupDetachedSpawn({
      porcelain: detachedPorcelain([
        { path: "/home/user/wt-c", head: HASH_C },
        { path: "/home/user/wt-d", head: HASH_D }
      ]),
      logOutput: makeLogOutput(
        makeCommitLine(HASH_A, HASH_B, "A", "a@t.com", 3, "a"),
        makeCommitLine(HASH_B, "", "B", "b@t.com", 2, "b")
      ),
      pinnedOutput: makeLogOutput(
        makeCommitLine(HASH_D, HASH_A, "D", "d@t.com", 4, "d"),
        makeCommitLine(HASH_C, HASH_D, "C", "c@t.com", 5, "c")
      )
    });

    // When: getCommits is called
    const result = await ds.getCommits(REPO, [], 10, false, [], "date");

    // Then: the result does not depend on the pinned query order
    expect(result.commits.map((commit) => commit.hash)).toEqual([HASH_C, HASH_D, HASH_A, HASH_B]);
  });
});

describe("getRepositoryStateWatchPaths", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  type RevParsePlan = {
    emitError?: boolean;
    exitCode?: number;
    stdout?: string;
  };

  function setupRevParse(plans: { gitCommonDir?: RevParsePlan; gitDir?: RevParsePlan }) {
    spawnMock.mockImplementation((_cmd, args) => {
      const argList = args as string[];
      if (argList[0] !== "rev-parse") {
        return createMockProcess("");
      }
      if (argList[1] === "--git-dir") {
        const plan = plans.gitDir ?? { stdout: "" };
        return createMockProcess(plan.stdout ?? "", plan.exitCode ?? 0, plan.emitError ?? false);
      }
      if (argList[1] === "--git-common-dir") {
        const plan = plans.gitCommonDir ?? { stdout: "" };
        return createMockProcess(plan.stdout ?? "", plan.exitCode ?? 0, plan.emitError ?? false);
      }
      return createMockProcess("");
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns one absolute watch path for a main worktree with duplicate relative git dirs (TC-150)", async () => {
    // Case: TC-150
    // Given: rev-parse returns the same relative .git path for git-dir and git-common-dir
    setupRevParse({
      gitDir: { stdout: ".git\n" },
      gitCommonDir: { stdout: ".git\n" }
    });

    // When: getRepositoryStateWatchPaths(repo) is called
    const result = await ds.getRepositoryStateWatchPaths(REPO);

    // Then: One deduplicated absolute watch path is returned and both rev-parse commands are executed once
    expect(result).toEqual([`${REPO}/.git`]);
    expect(spawnMock).toHaveBeenCalledTimes(2);
    expect(spawnMock).toHaveBeenNthCalledWith(1, "git", ["rev-parse", "--git-dir"], SPAWN_OPTS);
    expect(spawnMock).toHaveBeenNthCalledWith(
      2,
      "git",
      ["rev-parse", "--git-common-dir"],
      SPAWN_OPTS
    );
  });

  it("returns both linked worktree git-dir and shared common-dir in call order (TC-151)", async () => {
    // Case: TC-151
    // Given: rev-parse returns distinct absolute paths for linked worktree and shared common-dir
    setupRevParse({
      gitDir: { stdout: "/main/.git/worktrees/feature-x\n" },
      gitCommonDir: { stdout: "/main/.git\n" }
    });

    // When: getRepositoryStateWatchPaths(repo) is called
    const result = await ds.getRepositoryStateWatchPaths(REPO);

    // Then: Both absolute paths are returned with the worktree-specific git-dir first
    expect(result).toEqual(["/main/.git/worktrees/feature-x", "/main/.git"]);
  });

  it("normalises mixed relative and absolute rev-parse outputs to absolute paths (TC-152)", async () => {
    // Case: TC-152
    // Given: rev-parse returns a relative git-dir and an absolute git-common-dir
    setupRevParse({
      gitDir: { stdout: "./.git/worktrees/feature-x\n" },
      gitCommonDir: { stdout: "/shared/repo/.git\n" }
    });

    // When: getRepositoryStateWatchPaths(repo) is called
    const result = await ds.getRepositoryStateWatchPaths(REPO);

    // Then: The relative value is resolved from repo and the absolute value is preserved
    expect(result).toEqual([`${REPO}/.git/worktrees/feature-x`, "/shared/repo/.git"]);
  });

  it("falls back to the git-dir path when git-common-dir resolution fails (TC-153)", async () => {
    // Case: TC-153
    // Given: git-dir succeeds and git-common-dir exits non-zero
    setupRevParse({
      gitDir: { stdout: ".git\n" },
      gitCommonDir: { exitCode: 128, stdout: "" }
    });

    // When: getRepositoryStateWatchPaths(repo) is called
    const result = await ds.getRepositoryStateWatchPaths(REPO);

    // Then: Only the resolved git-dir path is returned
    expect(result).toEqual([`${REPO}/.git`]);
  });

  it("falls back to the git-common-dir path when git-dir resolution fails (TC-154)", async () => {
    // Case: TC-154
    // Given: git-dir emits an error and git-common-dir succeeds
    setupRevParse({
      gitDir: { emitError: true },
      gitCommonDir: { stdout: "/main/.git\n" }
    });

    // When: getRepositoryStateWatchPaths(repo) is called
    const result = await ds.getRepositoryStateWatchPaths(REPO);

    // Then: Only the git-common-dir path is returned
    expect(result).toEqual(["/main/.git"]);
  });

  it("returns an empty array when both rev-parse commands fail (TC-155)", async () => {
    // Case: TC-155
    // Given: Both rev-parse commands fail to resolve watch paths
    setupRevParse({
      gitDir: { exitCode: 128 },
      gitCommonDir: { emitError: true }
    });

    // When: getRepositoryStateWatchPaths(repo) is called
    const result = await ds.getRepositoryStateWatchPaths(REPO);

    // Then: An empty watch root array is returned as the fallback
    expect(result).toEqual([]);
  });
});

describe("addWorktree", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('passes ["worktree", "add", path, branchName] when commitHash is undefined (TC-135)', async () => {
    // Given: addWorktree called with existing branch (no commitHash)
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: addWorktree(repo, path, branchName) is called without commitHash
    const result = await ds.addWorktree(REPO, "/tmp/wt", "feature/x");

    // Then: spawn is called with correct args for existing branch
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["worktree", "add", "/tmp/wt", "feature/x"],
      SPAWN_OPTS
    );
  });

  it('passes ["worktree", "add", "-b", branchName, path, commitHash] when commitHash is provided (TC-136)', async () => {
    // Given: addWorktree called with new branch from commit
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: addWorktree(repo, path, branchName, commitHash) is called
    const result = await ds.addWorktree(REPO, "/tmp/wt", "new-branch", "abc1234");

    // Then: spawn is called with -b flag and commitHash
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["worktree", "add", "-b", "new-branch", "/tmp/wt", "abc1234"],
      SPAWN_OPTS
    );
  });

  it("returns null on success (TC-137)", async () => {
    // Given: spawn completes successfully (exit code 0)
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({ stdout: "Preparing worktree\n" })
    );

    // When: addWorktree is called
    const result = await ds.addWorktree(REPO, "/tmp/wt", "feature/y");

    // Then: null is returned (GitCommandStatus success)
    expect(result).toBeNull();
  });

  it("returns error message for duplicate branch name (TC-138)", async () => {
    // Given: git worktree add fails because branch already exists
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({
        stderr: "fatal: a branch named 'feature/x' already exists\n",
        exitCode: 128
      })
    );

    // When: addWorktree is called with an existing branch name
    const result = await ds.addWorktree(REPO, "/tmp/wt", "feature/x", "abc1234");

    // Then: error message string is returned
    expect(result).not.toBeNull();
    expect(result).toContain("already exists");
  });

  it("returns error message for existing path (TC-139)", async () => {
    // Given: git worktree add fails because path already exists
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({
        stderr: "fatal: '/tmp/wt' already exists\n",
        exitCode: 128
      })
    );

    // When: addWorktree is called with an existing path
    const result = await ds.addWorktree(REPO, "/tmp/wt", "feature/z");

    // Then: error message string is returned
    expect(result).not.toBeNull();
    expect(result).toContain("already exists");
  });
});

describe("removeWorktree", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('passes ["worktree", "remove", worktreePath] and returns null on success (TC-140)', async () => {
    // Given: removeWorktree called with a valid worktree path
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: removeWorktree(repo, worktreePath) is called
    const result = await ds.removeWorktree(REPO, "/tmp/wt");

    // Then: spawn is called with correct args and null is returned
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledWith("git", ["worktree", "remove", "/tmp/wt"], SPAWN_OPTS);
  });

  it("returns error message when worktree has uncommitted changes (TC-141)", async () => {
    // Given: git worktree remove fails due to uncommitted changes
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({
        stderr: "fatal: '/tmp/wt' contains modified or untracked files, use --force to delete it\n",
        exitCode: 128
      })
    );

    // When: removeWorktree is called on a dirty worktree
    const result = await ds.removeWorktree(REPO, "/tmp/wt");

    // Then: error message string is returned
    expect(result).not.toBeNull();
    expect(result).toContain("modified or untracked");
  });
});

// S51: removeWorktree() の非 force・非再試行
// @see docs/testing/perspectives/src/dataSource-test/02-branch-worktree-01.md
describe("removeWorktree non-force single spawn (S51)", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("spawns git once without --force and returns null on success (TC-369)", async () => {
    // Case: TC-369
    // Given: git worktree remove succeeds
    spawnMock.mockImplementation(() => createCommandMockProcess());

    // When: removeWorktree is called
    const result = await ds.removeWorktree(REPO, "/tmp/wt");

    // Then: exactly one non-force command runs
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(spawnMock.mock.calls[0][1]).toEqual(["worktree", "remove", "/tmp/wt"]);
    expect(result).toBeNull();
  });

  it("returns the Git refusal without retrying or running another command (TC-370)", async () => {
    // Case: TC-370
    // Given: git refuses to remove a locked worktree
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({
        stderr: "fatal: '/tmp/wt' is locked\n",
        exitCode: 128
      })
    );

    // When: removeWorktree is called
    const result = await ds.removeWorktree(REPO, "/tmp/wt");

    // Then: the refusal is returned after a single attempt
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(result).toContain("is locked");
  });
});

// S27: getNewPathOfRenamedFile() リネーム追跡（pathspec 除去 + name-status カーソルパース）
describe("getNewPathOfRenamedFile (S27)", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);
  const VALID_HASH = "abc123def456";

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the new path for a single matching rename record (TC-156)", async () => {
    // Case: TC-156
    // Given: name-status output with one R record whose old path matches
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({ stdout: "R100\0old.ts\0new.ts\0" })
    );

    // When: getNewPathOfRenamedFile is called for old.ts
    const result = await ds.getNewPathOfRenamedFile(REPO, VALID_HASH, "old.ts");

    // Then: the new path from fields[2] is returned
    expect(result).toBe("new.ts");
  });

  it("invokes git diff with --name-status and no pathspec (TC-157)", async () => {
    // Case: TC-157
    // Given: valid inputs and empty git diff output
    spawnMock.mockImplementation(() => createCommandMockProcess({ stdout: "" }));

    // When: getNewPathOfRenamedFile is called
    await ds.getNewPathOfRenamedFile(REPO, VALID_HASH, "old.ts");

    // Then: spawn is called with name-status args and no trailing "--"/oldFilePath pathspec
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      ["diff", "--name-status", "--diff-filter=R", "--find-renames", "-z", VALID_HASH, "HEAD"],
      SPAWN_OPTS
    );
    const passedArgs = spawnMock.mock.calls[0][1] as string[];
    expect(passedArgs).not.toContain("--");
    expect(passedArgs).not.toContain("old.ts");
  });

  it("advances the cursor past non-matching records to find a later match (TC-158)", async () => {
    // Case: TC-158
    // Given: two R records where only the second one matches oldFilePath
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({ stdout: "R100\0a.ts\0b.ts\0R100\0old.ts\0new.ts\0" })
    );

    // When: getNewPathOfRenamedFile is called for old.ts
    const result = await ds.getNewPathOfRenamedFile(REPO, VALID_HASH, "old.ts");

    // Then: the cursor advances past a.ts and returns the second record's new path
    expect(result).toBe("new.ts");
  });

  it("returns null when no record's old path matches (TC-159)", async () => {
    // Case: TC-159
    // Given: an R record whose old path does not match oldFilePath
    spawnMock.mockImplementation(() =>
      createCommandMockProcess({ stdout: "R100\0other.ts\0renamed.ts\0" })
    );

    // When: getNewPathOfRenamedFile is called for old.ts
    const result = await ds.getNewPathOfRenamedFile(REPO, VALID_HASH, "old.ts");

    // Then: the cursor reaches the end with no match and null is returned
    expect(result).toBeNull();
  });

  it("returns null for empty git diff output (TC-160)", async () => {
    // Case: TC-160
    // Given: empty stdout so fields is [""] and the while condition is false
    spawnMock.mockImplementation(() => createCommandMockProcess({ stdout: "" }));

    // When: getNewPathOfRenamedFile is called
    const result = await ds.getNewPathOfRenamedFile(REPO, VALID_HASH, "old.ts");

    // Then: null is returned
    expect(result).toBeNull();
  });

  it("breaks and returns null on an unexpected status char (TC-161)", async () => {
    // Case: TC-161
    // Given: a status char "X" that is not in VALID_FILE_CHANGE_TYPES
    spawnMock.mockImplementation(() => createCommandMockProcess({ stdout: "X\0a.ts\0b.ts\0" }));

    // When: getNewPathOfRenamedFile is called for a.ts
    const result = await ds.getNewPathOfRenamedFile(REPO, VALID_HASH, "a.ts");

    // Then: the loop breaks defensively and null is returned
    expect(result).toBeNull();
  });

  it("returns null for an invalid commit hash without spawning git (TC-162)", async () => {
    // Case: TC-162
    // Given: a commit hash containing non-hex characters
    // When: getNewPathOfRenamedFile is called with the invalid hash
    const result = await ds.getNewPathOfRenamedFile(REPO, "not-a-hex-hash", "old.ts");

    // Then: null is returned and git is never invoked
    expect(result).toBeNull();
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("returns null for a path-traversal old path without spawning git (TC-163)", async () => {
    // Case: TC-163
    // Given: an old file path containing a ".." segment
    // When: getNewPathOfRenamedFile is called with the traversal path
    const result = await ds.getNewPathOfRenamedFile(REPO, VALID_HASH, "../secret.ts");

    // Then: null is returned and git is never invoked
    expect(result).toBeNull();
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("returns null via error fallback when git diff exits non-zero (TC-164)", async () => {
    // Case: TC-164
    // Given: git diff exits with a non-zero code
    spawnMock.mockImplementation(() => createCommandMockProcess({ exitCode: 128 }));

    // When: getNewPathOfRenamedFile is called
    const result = await ds.getNewPathOfRenamedFile(REPO, VALID_HASH, "old.ts");

    // Then: the spawnGit errorValue (null) is returned
    expect(result).toBeNull();
  });

  it("returns an empty string when the new path field is missing (TC-165)", async () => {
    // Case: TC-165
    // Given: a truncated R record missing the new-path field
    spawnMock.mockImplementation(() => createCommandMockProcess({ stdout: "R100\0old.ts\0" }));

    // When: getNewPathOfRenamedFile is called for the matching old path
    const result = await ds.getNewPathOfRenamedFile(REPO, VALID_HASH, "old.ts");

    // Then: the missing field falls back to "" via getPathFromStr("" ?? "")
    expect(result).toBe("");
  });
});

function createChunkedMockProcess(
  options: {
    stdoutChunks?: (Buffer | string)[];
    stderrChunks?: (Buffer | string)[];
    exitCode?: number | null;
    emitError?: boolean | Error;
  } = {}
) {
  const { stdoutChunks = [], stderrChunks = [], exitCode = 0, emitError = false } = options;
  const stdoutEmitter = new EventEmitter();
  const stderrEmitter = new EventEmitter();
  const proc = new EventEmitter();
  Object.assign(proc, { stdout: stdoutEmitter, stderr: stderrEmitter });

  queueMicrotask(() => {
    if (emitError) {
      proc.emit("error", emitError instanceof Error ? emitError : new Error("spawn error"));
      return;
    }
    for (const chunk of stdoutChunks) {
      stdoutEmitter.emit("data", chunk);
    }
    for (const chunk of stderrChunks) {
      stderrEmitter.emit("data", chunk);
    }
    proc.emit("close", exitCode);
  });

  return proc as unknown as cp.ChildProcess;
}

// S28: runGitCommandSpawn() / spawnGit() 出力バッファの結合デコード
describe("spawn output buffer concat decoding (S28)", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);
  const VALID_HASH = "abc123def456";
  const REPLACEMENT_CHAR = "�";

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("restores a multibyte char split across chunk boundaries in spawnGit (TC-166)", async () => {
    // Case: TC-166
    // Given: the UTF-8 bytes of "あ" (E3 81 82) emitted as [E3,81] then [82]
    spawnMock.mockImplementation(() =>
      createChunkedMockProcess({
        stdoutChunks: [Buffer.from([0xe3, 0x81]), Buffer.from([0x82])]
      })
    );

    // When: getCommitFile drives spawnGit with an identity successValue
    const result = await ds.getCommitFile(REPO, VALID_HASH, "file.ts");

    // Then: Buffer.concat restores "あ" with no U+FFFD replacement char
    expect(result).toBe("あ");
    expect(result).not.toContain(REPLACEMENT_CHAR);
  });

  it("decodes a single ASCII chunk in spawnGit (TC-167)", async () => {
    // Case: TC-167
    // Given: ASCII "abc" emitted in a single data event
    spawnMock.mockImplementation(() => createChunkedMockProcess({ stdoutChunks: ["abc"] }));

    // When: getCommitFile drives spawnGit
    const result = await ds.getCommitFile(REPO, VALID_HASH, "file.ts");

    // Then: the identity successValue receives "abc"
    expect(result).toBe("abc");
  });

  it("yields an empty string in spawnGit when no data events fire (TC-168)", async () => {
    // Case: TC-168
    // Given: exit 0 with no stdout data events
    spawnMock.mockImplementation(() => createChunkedMockProcess({ stdoutChunks: [] }));

    // When: getCommitFile drives spawnGit
    const result = await ds.getCommitFile(REPO, VALID_HASH, "file.ts");

    // Then: Buffer.concat([]) decodes to "" and successValue receives ""
    expect(result).toBe("");
  });

  it("resolves errorValue and skips successValue on non-zero exit in spawnGit (TC-169)", async () => {
    // Case: TC-169
    // Given: stdout "abc" is emitted but the process exits with code 1
    spawnMock.mockImplementation(() =>
      createChunkedMockProcess({ stdoutChunks: ["abc"], exitCode: 1 })
    );

    // When: getCommitFile drives spawnGit
    const result = await ds.getCommitFile(REPO, VALID_HASH, "file.ts");

    // Then: the errorValue "" is returned, proving successValue was not applied to "abc"
    expect(result).toBe("");
  });

  it("restores multibyte stdout across chunks in runGitCommandSpawn error path (TC-170)", async () => {
    // Case: TC-170
    // Given: non-zero exit with "あ\n" (E3 81 82 0A) split as [E3,81] then [82,0A]
    spawnMock.mockImplementation(() =>
      createChunkedMockProcess({
        stdoutChunks: [Buffer.from([0xe3, 0x81]), Buffer.from([0x82, 0x0a])],
        exitCode: 1
      })
    );

    // When: fetch drives runGitCommandSpawn
    const result = await ds.fetch(REPO);

    // Then: the concat-decoded stdout minus the trailing line resolves as "あ" without U+FFFD
    expect(result).toBe("あ");
    expect(result).not.toContain(REPLACEMENT_CHAR);
  });

  it("falls back to concat-decoded stderr when stdout is empty in runGitCommandSpawn (TC-171)", async () => {
    // Case: TC-171
    // Given: non-zero exit, empty stdout, and stderr "err\n" split across two chunks
    spawnMock.mockImplementation(() =>
      createChunkedMockProcess({ stderrChunks: ["er", "r\n"], exitCode: 1 })
    );

    // When: fetch drives runGitCommandSpawn
    const result = await ds.fetch(REPO);

    // Then: the stderr-derived "err" is resolved because stdout is empty
    expect(result).toBe("err");
  });

  it("resolves null on a successful exit in runGitCommandSpawn (TC-172)", async () => {
    // Case: TC-172
    // Given: the process exits with code 0
    spawnMock.mockImplementation(() => createChunkedMockProcess({ exitCode: 0 }));

    // When: fetch drives runGitCommandSpawn
    const result = await ds.fetch(REPO);

    // Then: null is resolved (success)
    expect(result).toBeNull();
  });
});

describe("literal Git author filters (S29)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Case: TC-173, TC-174, TC-175, TC-176, TC-177, TC-178
  it.each([
    ["TC-173", "dependabot[bot]"],
    ["TC-174", "Jane O'Brien"],
    ["TC-175", "a.b*c"],
    ["TC-176", "a\\b"],
    ["TC-177", ""],
    ["TC-178", "(a|b)"]
  ])("passes the selected name to Git as a fixed string (%s)", async (_id, author) => {
    setupSpawnForCommits({ logOutput: "\n", stashOutput: "" });
    await new DataSource().getCommits(REPO, [], 10, false, [author], "date");

    const logCall = vi
      .mocked(cp.spawn)
      .mock.calls.find((call) => (call[1] as string[])[0] === "log");
    expect(logCall?.[1]).toEqual(expect.arrayContaining(["--fixed-strings", `--author=${author}`]));
  });
});

describe("getBranches detached HEAD pseudo-branch detection (S30)", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupBranchOutput(output: string) {
    spawnMock.mockImplementation(() => createMockProcess(output));
  }

  it("skips a 'detached at <hash>' pseudo-branch line (TC-179)", async () => {
    // Case: TC-179
    // Given: git branch output has a detached-at line and a real branch
    setupBranchOutput("* (HEAD detached at 1a2b3c4)\n  main\n");

    // When: getBranches parses the output
    const result = await ds.getBranches(REPO, false);

    // Then: the detached line is not added; only main remains
    expect(result).toEqual({ branches: ["main"], head: null, error: false });
  });

  it("skips a 'detached from <ref>' pseudo-branch line (TC-180)", async () => {
    // Case: TC-180
    // Given: git branch output uses the "from" detached variant
    setupBranchOutput("* (HEAD detached from origin/main)\n  main\n");

    // When: getBranches parses the output
    const result = await ds.getBranches(REPO, false);

    // Then: the detached-from line is skipped; only main remains
    expect(result).toEqual({ branches: ["main"], head: null, error: false });
  });

  it("skips a detached line whose ref contains non-alphanumeric chars (TC-181)", async () => {
    // Case: TC-181
    // Given: the detached ref contains . and -
    setupBranchOutput("* (HEAD detached at v1.0-rc.1)\n  main\n");

    // When: getBranches parses the output
    const result = await ds.getBranches(REPO, false);

    // Then: .+ matches the ref so the line is skipped
    expect(result).toEqual({ branches: ["main"], head: null, error: false });
  });

  it("retains a normal branch name (TC-182)", async () => {
    // Case: TC-182
    // Given: git branch output has only a normal branch
    setupBranchOutput("  main\n");

    // When: getBranches parses the output
    const result = await ds.getBranches(REPO, false);

    // Then: main is added to branches
    expect(result).toEqual({ branches: ["main"], head: null, error: false });
  });

  it("does not over-match a real branch containing the detached phrase (TC-183)", async () => {
    // Case: TC-183
    // Given: a real branch name embeds the detached phrase but does not start with (
    setupBranchOutput("  feature/(HEAD detached at x)\n");

    // When: getBranches parses the output
    const result = await ds.getBranches(REPO, false);

    // Then: the ^ anchor prevents a match, so the branch is retained
    expect(result).toEqual({
      branches: ["feature/(HEAD detached at x)"],
      head: null,
      error: false
    });
  });
});

describe("spawn options locale env LC_ALL=C (S31)", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);
  let originalPath: string | undefined;
  let originalLcAll: string | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
    originalPath = process.env.PATH;
    originalLcAll = process.env.LC_ALL;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalPath === undefined) {
      delete process.env.PATH;
    } else {
      process.env.PATH = originalPath;
    }
    if (originalLcAll === undefined) {
      delete process.env.LC_ALL;
    } else {
      process.env.LC_ALL = originalLcAll;
    }
  });

  it("passes LC_ALL=C env to runGitCommandSpawn spawn (TC-184)", async () => {
    // Case: TC-184
    // Given: pull drives runGitCommandSpawn
    spawnMock.mockImplementation(() => createMockProcess("", 0));

    // When: pull is called for the repo
    await ds.pull(REPO);

    // Then: cp.spawn is called with cwd=repo and env.LC_ALL="C"
    expect(spawnMock).toHaveBeenCalledWith("git", ["pull"], {
      cwd: REPO,
      env: expect.objectContaining({ LC_ALL: "C" })
    });
  });

  it("passes LC_ALL=C env to spawnGit spawn (TC-185)", async () => {
    // Case: TC-185
    // Given: getBranches drives spawnGit
    spawnMock.mockImplementation(() => createMockProcess("  main\n"));

    // When: getBranches is called for the repo
    await ds.getBranches(REPO, false);

    // Then: the branch spawn options carry cwd=repo and env.LC_ALL="C"
    const branchCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "branch");
    expect(branchCall).toBeDefined();
    const opts = branchCall![2] as { cwd: string; env: NodeJS.ProcessEnv };
    expect(opts.cwd).toBe(REPO);
    expect(opts.env.LC_ALL).toBe("C");
  });

  it("preserves existing env variables alongside LC_ALL (TC-186)", async () => {
    // Case: TC-186
    // Given: PATH is set before spawning
    process.env.PATH = "/usr/bin";
    spawnMock.mockImplementation(() => createMockProcess("  main\n"));

    // When: getBranches drives spawnGit
    await ds.getBranches(REPO, false);

    // Then: env.PATH is preserved and env.LC_ALL is "C"
    const branchCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "branch");
    expect(branchCall).toBeDefined();
    const opts = branchCall![2] as { cwd: string; env: NodeJS.ProcessEnv };
    expect(opts.env.PATH).toBe("/usr/bin");
    expect(opts.env.LC_ALL).toBe("C");
  });

  it("overrides an inherited LC_ALL with C (TC-187)", async () => {
    // Case: TC-187
    // Given: LC_ALL is pre-set to a non-C locale
    process.env.LC_ALL = "ja_JP.UTF-8";
    spawnMock.mockImplementation(() => createMockProcess("  main\n"));

    // When: getBranches drives spawnGit
    await ds.getBranches(REPO, false);

    // Then: env.LC_ALL is overridden to "C" (not the inherited value)
    const branchCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "branch");
    expect(branchCall).toBeDefined();
    const opts = branchCall![2] as { cwd: string; env: NodeJS.ProcessEnv };
    expect(opts.env.LC_ALL).toBe("C");
  });
});

/* ------------------------------------------------------------------ */
/* S32: spawnGit() stderr stream drain                                */
/* ------------------------------------------------------------------ */

describe("spawnGit stderr drain", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function createDrainMockProcess(options: {
    stdout?: string;
    stderrChunks?: string[];
    exitCode?: number;
  }): { proc: cp.ChildProcess; stderrEmitter: EventEmitter } {
    const stdoutEmitter = new EventEmitter();
    const stderrEmitter = new EventEmitter();
    const proc = new EventEmitter();
    Object.assign(proc, { stdout: stdoutEmitter, stderr: stderrEmitter });

    queueMicrotask(() => {
      for (const chunk of options.stderrChunks ?? []) {
        stderrEmitter.emit("data", chunk);
      }
      if (options.stdout) stdoutEmitter.emit("data", options.stdout);
      proc.emit("close", options.exitCode ?? 0);
    });

    return { proc: proc as unknown as cp.ChildProcess, stderrEmitter };
  }

  // Case: TC-188
  it("registers exactly one data listener on the stderr stream (TC-188)", async () => {
    // Given: a spawned process whose stderr emitter is observable
    const handle = createDrainMockProcess({ stdout: "abc123\n", exitCode: 0 });
    spawnMock.mockReturnValue(handle.proc);

    // When: a spawnGit-backed method runs to completion
    await ds.resolveRefToHash(REPO, "HEAD");

    // Then: spawnGit registered a single "data" listener that drains stderr
    expect(handle.stderrEmitter.listenerCount("data")).toBe(1);
  });

  // Case: TC-189
  it("resolves without hanging when large stderr is emitted before close (TC-189)", async () => {
    // Given: several large stderr chunks emitted before a successful close(0)
    const largeChunk = "x".repeat(100_000);
    const handle = createDrainMockProcess({
      stdout: "abc123\n",
      stderrChunks: [largeChunk, largeChunk, largeChunk],
      exitCode: 0
    });
    spawnMock.mockReturnValue(handle.proc);

    // When: the spawnGit-backed method runs
    const result = await ds.resolveRefToHash(REPO, "HEAD");

    // Then: the promise resolves with the stdout-derived value (stderr did not stall it)
    expect(result).toBe("abc123");
  });

  // Case: TC-190
  it("uses stdout for the success value and ignores drained stderr (TC-190)", async () => {
    // Given: both stderr and stdout are emitted before a successful close(0)
    const handle = createDrainMockProcess({
      stdout: "def4567\n",
      stderrChunks: ["warning: some noise\n"],
      exitCode: 0
    });
    spawnMock.mockReturnValue(handle.proc);

    // When: the spawnGit-backed method runs
    const result = await ds.resolveRefToHash(REPO, "HEAD");

    // Then: the resolved value derives from stdout only, not from stderr
    expect(result).toBe("def4567");
  });
});

/* ------------------------------------------------------------------ */
/* S33: runGitCommandSpawn() conditional trailing-line removal        */
/* ------------------------------------------------------------------ */

describe("runGitCommandSpawn trailing line handling", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Case: TC-191
  it("pops only the trailing empty line when output ends with a newline (TC-191)", async () => {
    // Given: a non-zero exit whose stdout ends with a trailing newline
    spawnMock.mockReturnValue(createCommandMockProcess({ stdout: "error line\n", exitCode: 1 }));

    // When: a runGitCommandSpawn-backed command runs
    const result = await ds.deleteTag(REPO, "v1");

    // Then: the resolved string drops only the trailing empty line
    expect(result).toBe("error line");
  });

  // Case: TC-192
  it("preserves the last line when output has no trailing newline (TC-192)", async () => {
    // Given: a non-zero exit whose stdout has no trailing newline
    spawnMock.mockReturnValue(
      createCommandMockProcess({ stdout: "fatal: bad revision", exitCode: 1 })
    );

    // When: a runGitCommandSpawn-backed command runs
    const result = await ds.deleteTag(REPO, "v1");

    // Then: the whole message is preserved (old unconditional slice dropped it)
    expect(result).toBe("fatal: bad revision");
  });

  // Case: TC-193
  it("keeps intermediate lines while removing only the trailing empty one (TC-193)", async () => {
    // Given: a non-zero exit with multiple lines and a trailing newline
    spawnMock.mockReturnValue(createCommandMockProcess({ stdout: "line1\nline2\n", exitCode: 1 }));

    // When: a runGitCommandSpawn-backed command runs
    const result = await ds.deleteTag(REPO, "v1");

    // Then: intermediate lines are kept and only the trailing empty line is removed
    expect(result).toBe("line1\nline2");
  });

  // Case: TC-194
  it("resolves to an empty string when both stdout and stderr are empty (TC-194)", async () => {
    // Given: a non-zero exit with empty stdout and empty stderr
    spawnMock.mockReturnValue(createCommandMockProcess({ stdout: "", stderr: "", exitCode: 1 }));

    // When: a runGitCommandSpawn-backed command runs
    const result = await ds.deleteTag(REPO, "v1");

    // Then: split yields [""], the empty element is popped, and the join is ""
    expect(result).toBe("");
  });
});

/* ------------------------------------------------------------------ */
/* S34: addTag()/createBranch() leading-hyphen ref name rejection     */
/* ------------------------------------------------------------------ */

describe("ref name option-injection guard", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);
  const INVALID_REF_NAME_MESSAGE = "Invalid ref name.";
  const VALID_HASH = "abc123def456";

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Case: TC-195
  it("runs git tag for a valid tag name (TC-195)", async () => {
    // Given: spawn succeeds for a normal (non-hyphen) tag name
    spawnMock.mockReturnValue(createCommandMockProcess({ exitCode: 0 }));

    // When: addTag is called with a valid tag name
    const result = await ds.addTag(REPO, "v1.0.0", VALID_HASH, true, "");

    // Then: the git tag command runs and the ref-name error is not returned
    expect(result).not.toBe(INVALID_REF_NAME_MESSAGE);
    const tagCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "tag");
    expect(tagCall).toBeDefined();
  });

  // Case: TC-196
  it("runs git branch for a valid branch name (TC-196)", async () => {
    // Given: spawn succeeds for a normal branch name
    spawnMock.mockReturnValue(createCommandMockProcess({ exitCode: 0 }));

    // When: createBranch is called with a valid branch name and hash
    const result = await ds.createBranch(REPO, "feature/x", VALID_HASH);

    // Then: the git branch command runs and the ref-name error is not returned
    expect(result).not.toBe(INVALID_REF_NAME_MESSAGE);
    const branchCall = spawnMock.mock.calls.find((c) => (c[1] as string[])[0] === "branch");
    expect(branchCall).toBeDefined();
  });

  // Case: TC-197
  it("rejects a tag name starting with a hyphen without spawning git (TC-197)", async () => {
    // Given: a tag name that would be parsed as an option
    // When: addTag is called with "--delete"
    const result = await ds.addTag(REPO, "--delete", VALID_HASH, true, "");

    // Then: the ref-name error is returned and git is not spawned
    expect(result).toBe(INVALID_REF_NAME_MESSAGE);
    expect(spawnMock).not.toHaveBeenCalled();
  });

  // Case: TC-198
  it("rejects a hyphen branch name before the commit-hash check (TC-198)", async () => {
    // Given: a hyphen branch name paired with an invalid commit hash
    // When: createBranch is called with "-D" and a non-hash value
    const result = await ds.createBranch(REPO, "-D", "not-a-hash");

    // Then: the ref-name guard short-circuits (not the commit-hash message) and git is not spawned
    expect(result).toBe(INVALID_REF_NAME_MESSAGE);
    expect(spawnMock).not.toHaveBeenCalled();
  });

  // Case: TC-199
  it("rejects a lone hyphen tag name (TC-199)", async () => {
    // Given: the minimal invalid input "-"
    // When: addTag is called with "-"
    const result = await ds.addTag(REPO, "-", VALID_HASH, true, "");

    // Then: the ref-name error is returned
    expect(result).toBe(INVALID_REF_NAME_MESSAGE);
    expect(spawnMock).not.toHaveBeenCalled();
  });

  // Case: TC-200
  it("passes an empty branch name through the hyphen guard to the hash check (TC-200)", async () => {
    // Given: spawn succeeds and the branch name is empty (not hyphen-prefixed)
    spawnMock.mockReturnValue(createCommandMockProcess({ exitCode: 0 }));

    // When: createBranch is called with an empty name and a valid hash
    const result = await ds.createBranch(REPO, "", VALID_HASH);

    // Then: the hyphen guard is bypassed and the command reaches spawn (not the ref-name error)
    expect(result).not.toBe(INVALID_REF_NAME_MESSAGE);
    expect(spawnMock).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------------------------------------------ */
/* S37: registerGitPath() 解決完了後の単一 path 一括代入               */
/* @see docs/testing/perspectives/src/dataSource-test/05-git-path-01.md */
/* ------------------------------------------------------------------ */

describe("registerGitPath resolved path assignment (S37)", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Case: TC-218
  it("spawns later git commands with the resolved single path (TC-218)", async () => {
    // Given: the resolver resolves to a concrete executable path
    resolveGitExecutableMock.mockResolvedValue("/opt/git/bin/git");
    await ds.registerGitPath();
    spawnMock.mockImplementation(() => createMockProcess(""));

    // When: a git command runs after registerGitPath has been awaited
    await ds.getBranches(REPO, false);

    // Then: the spawn command is the resolved single string
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(spawnMock.mock.calls[0][0]).toBe("/opt/git/bin/git");
  });

  // Case: TC-219
  it("keeps the safe single-string default while the resolver is pending (TC-219)", async () => {
    // Given: the resolver returns a promise that stays pending
    resolveGitExecutableMock.mockReturnValue(new Promise<string>(() => {}));
    void ds.registerGitPath();
    spawnMock.mockImplementation(() => createMockProcess(""));

    // When: a git command runs before the resolution completes
    await ds.getBranches(REPO, false);

    // Then: the spawn command is the pre-resolution single-string default, never an array or undefined
    expect(spawnMock).toHaveBeenCalledTimes(1);
    const spawnCommand = spawnMock.mock.calls[0][0];
    expect(typeof spawnCommand).toBe("string");
    expect(spawnCommand).toBe("git");
  });

  // Case: TC-220
  it("resolves registerGitPath and falls back to git when all candidates failed (TC-220)", async () => {
    // Given: the resolver reports the final fallback "git" after every candidate failed
    resolveGitExecutableMock.mockResolvedValue("git");

    // When: registerGitPath is awaited and a git command runs
    await expect(ds.registerGitPath()).resolves.toBeUndefined();
    spawnMock.mockImplementation(() => createMockProcess(""));
    await ds.getBranches(REPO, false);

    // Then: no rejection occurred and the spawn command is "git"
    expect(spawnMock.mock.calls[0][0]).toBe("git");
  });
});

/* ------------------------------------------------------------------ */
/* S38: ls-files -z による未追跡ファイルの NUL 区切り取得              */
/* S39: numstat 共通パーサー（第1・第2 TAB 区切りと残余 path 保持）    */
/* S40: renameBranch() 新ブランチ名の isRefNameSafe ガード             */
/* @see docs/testing/perspectives/src/dataSource-test/04-spawn-refname-diff-01.md */
/* ------------------------------------------------------------------ */

describe("ls-files -z untracked file parsing (S38)", () => {
  const SPECIAL_UNTRACKED_NAMES = [
    'quote"name.txt',
    "tab\tname.txt",
    "new\nline.txt",
    "back\\slash.txt"
  ];
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupSpawnWithUntracked(untrackedOutput: string) {
    spawnMock.mockImplementation((_cmd: unknown, args: unknown) => {
      const argArray = args as string[];
      if (argArray.includes("ls-files")) {
        return createMockProcess(untrackedOutput);
      }
      return createMockProcess("");
    });
  }

  function getLsFilesArgs(): string[] {
    const lsFilesCall = spawnMock.mock.calls.find((call) =>
      (call[1] as string[]).includes("ls-files")
    );
    expect(lsFilesCall).toBeDefined();
    return lsFilesCall![1] as string[];
  }

  // Case: TC-221
  it("returns raw special-character untracked names via getUncommittedDetails (TC-221)", async () => {
    // Given: NUL-delimited ls-files output with quote/TAB/newline/backslash names
    const untrackedOutput = `${SPECIAL_UNTRACKED_NAMES.join("\0")}\0`;
    setupSpawnWithUntracked(untrackedOutput);

    // When: getUncommittedDetails is called
    const result = await ds.getUncommittedDetails(REPO);

    // Then: ls-files was spawned with -z and every name survives as a raw string
    expect(getLsFilesArgs()).toContain("-z");
    expect(result).not.toBeNull();
    expect(result!.fileChanges.map((change) => change.newFilePath)).toEqual(
      SPECIAL_UNTRACKED_NAMES
    );
  });

  // Case: TC-222
  it("returns raw special-character untracked names via getCommitComparison (TC-222)", async () => {
    // Given: a working-tree comparison (empty toHash) with the same special-character names
    const untrackedOutput = `${SPECIAL_UNTRACKED_NAMES.join("\0")}\0`;
    setupSpawnWithUntracked(untrackedOutput);

    // When: getCommitComparison is called with an empty toHash
    const result = await ds.getCommitComparison(REPO, "abc123def456", "");

    // Then: ls-files was spawned with -z and the untracked names are raw in the result
    expect(getLsFilesArgs()).toContain("-z");
    expect(result).not.toBeNull();
    expect(result!.map((change) => change.newFilePath)).toEqual(SPECIAL_UNTRACKED_NAMES);
  });
});

describe("numstat shared record parser (S39)", () => {
  const commitHash = "abc123def456";
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupSpawnForCommitDetails(
    nameStatusOutput: string | Buffer,
    numStatOutput: string | Buffer,
    parents = "parent111"
  ) {
    const detailsLine = [
      commitHash,
      parents,
      "Author Name",
      "author@example.com",
      "1700000000",
      "Committer Name",
      "committer@example.com"
    ].join(SEP);
    spawnMock.mockImplementation((_cmd: unknown, args: unknown) => {
      const argArray = args as string[];
      if (argArray[0] === "show") {
        return createMockProcess(`${detailsLine}\ncommit message\n`);
      }
      if (argArray.includes("--name-status")) {
        return createMockProcess(nameStatusOutput);
      }
      if (argArray.includes("--numstat")) {
        return createMockProcess(numStatOutput);
      }
      return createMockProcess("");
    });
  }

  function setupSpawnForDiff(nameStatusOutput: string, numStatOutput: string) {
    spawnMock.mockImplementation((_cmd: unknown, args: unknown) => {
      const argArray = args as string[];
      if (argArray.includes("--name-status")) {
        return createMockProcess(nameStatusOutput);
      }
      if (argArray.includes("--numstat")) {
        return createMockProcess(numStatOutput);
      }
      return createMockProcess("");
    });
  }

  // Case: TC-223
  it("applies a normal numstat record via commitDetails (TC-223)", async () => {
    // Given: a single modified file whose numstat record uses the first and second TAB
    setupSpawnForCommitDetails("M\0src/a.ts\0", "3\t1\tsrc/a.ts\0");

    // When: commitDetails is called for a commit with parents
    const result = await ds.commitDetails(REPO, "abc123def456", true, false);

    // Then: the additions/deletions from the record land on the matching path
    expect(result).not.toBeNull();
    expect(result!.fileChanges).toEqual([
      { oldFilePath: "src/a.ts", newFilePath: "src/a.ts", type: "M", additions: 3, deletions: 1 }
    ]);
  });

  // Case: TC-224
  it("keeps a TAB-containing path intact and continues to later records (TC-224)", async () => {
    // Given: a numstat record whose path contains a TAB, followed by a normal record
    const nameStatus = "M\0src/a\tb.ts\0M\0src/c.ts\0";
    const numStat = "2\t5\tsrc/a\tb.ts\0" + "1\t1\tsrc/c.ts\0";
    setupSpawnForDiff(nameStatus, numStat);

    // When: getUncommittedDetails is called
    const result = await ds.getUncommittedDetails(REPO);

    // Then: the full TAB-containing remainder matches the path and the later record is not cut off
    expect(result).not.toBeNull();
    expect(result!.fileChanges).toEqual([
      {
        oldFilePath: "src/a\tb.ts",
        newFilePath: "src/a\tb.ts",
        type: "M",
        additions: 2,
        deletions: 5
      },
      { oldFilePath: "src/c.ts", newFilePath: "src/c.ts", type: "M", additions: 1, deletions: 1 }
    ]);
  });

  // Case: TC-225
  it("keeps a TAB-containing path intact in the comparison path (TC-225)", async () => {
    // Given: the same TAB-containing numstat shape driven through getCommitComparison
    const nameStatus = "M\0src/a\tb.ts\0M\0src/c.ts\0";
    const numStat = "2\t5\tsrc/a\tb.ts\0" + "1\t1\tsrc/c.ts\0";
    setupSpawnForDiff(nameStatus, numStat);

    // When: getCommitComparison is called between two commits
    const result = await ds.getCommitComparison(REPO, "abc123def456", "def456abc123");

    // Then: the shared helper preserves the path remainder and later counts in this path too
    expect(result).toEqual([
      {
        oldFilePath: "src/a\tb.ts",
        newFilePath: "src/a\tb.ts",
        type: "M",
        additions: 2,
        deletions: 5
      },
      { oldFilePath: "src/c.ts", newFilePath: "src/c.ts", type: "M", additions: 1, deletions: 1 }
    ]);
  });

  // Case: TC-226
  it("keeps the rename empty-path plus two-token contract via commitDetails (TC-226)", async () => {
    // Given: a rename record with an empty path field followed by old/new NUL tokens
    setupSpawnForCommitDetails("R\0old.ts\0new.ts\0", "5\t0\t\0old.ts\0new.ts\0");

    // When: commitDetails is called for a commit with parents
    const result = await ds.commitDetails(REPO, "abc123def456", true, false);

    // Then: the empty path triggers the +3 cursor advance and the counts land on the rename
    expect(result).not.toBeNull();
    expect(result!.fileChanges).toEqual([
      { oldFilePath: "old.ts", newFilePath: "new.ts", type: "R", additions: 5, deletions: 0 }
    ]);
  });

  // Case: TC-227
  it("ignores a malformed record alone and keeps parsing later records (TC-227)", async () => {
    // Given: a TAB-less malformed record directly before a valid record
    const nameStatus = "M\0src/bad.ts\0M\0src/ok.ts\0";
    const numStat = "garbage\0" + "2\t2\tsrc/ok.ts\0";
    setupSpawnForDiff(nameStatus, numStat);

    // When: getUncommittedDetails is called
    const result = await ds.getUncommittedDetails(REPO);

    // Then: the unmatched file keeps null counts while the later record is applied (no loop break)
    expect(result).not.toBeNull();
    expect(result!.fileChanges).toEqual([
      {
        oldFilePath: "src/bad.ts",
        newFilePath: "src/bad.ts",
        type: "M",
        additions: null,
        deletions: null
      },
      { oldFilePath: "src/ok.ts", newFilePath: "src/ok.ts", type: "M", additions: 2, deletions: 2 }
    ]);
  });

  // @see docs/testing/perspectives/src/dataSource-test/04-spawn-refname-diff-01.md (S63)
  describe("historical image evidence", () => {
    const binaryCounts = { additions: null, deletions: null };

    function commitDetails() {
      return ds.commitDetails(REPO, commitHash, true, false);
    }

    // Case: TC-442
    it("marks exact binary modifications, additions and deletions in commit details", async () => {
      setupSpawnForCommitDetails(
        "M\0pics/with\ttab.png\0A\0added.png\0D\0deleted.png\0",
        "-\t-\tpics/with\ttab.png\0-\t-\tadded.png\0-\t-\tdeleted.png\0"
      );

      const result = await commitDetails();

      expect(result).not.toBeNull();
      expect(result!.fileChanges).toStrictEqual([
        {
          oldFilePath: "pics/with\ttab.png",
          newFilePath: "pics/with\ttab.png",
          type: "M",
          ...binaryCounts,
          binaryNumstat: true
        },
        {
          oldFilePath: "added.png",
          newFilePath: "added.png",
          type: "A",
          ...binaryCounts,
          binaryNumstat: true
        },
        {
          oldFilePath: "deleted.png",
          newFilePath: "deleted.png",
          type: "D",
          ...binaryCounts,
          binaryNumstat: true
        }
      ]);
    });

    // Case: TC-442
    it("marks a root addition after the diff-tree commit header", async () => {
      setupSpawnForCommitDetails(
        `${commitHash}\0A\0root.png\0`,
        `${commitHash}\0-\t-\troot.png\0`,
        ""
      );

      const result = await ds.commitDetails(REPO, commitHash, false, false);

      expect(result).not.toBeNull();
      expect(result!.parents).toStrictEqual([]);
      expect(result!.fileChanges).toStrictEqual([
        {
          oldFilePath: "root.png",
          newFilePath: "root.png",
          type: "A",
          ...binaryCounts,
          binaryNumstat: true
        }
      ]);
    });

    // Case: TC-443
    it("marks a binary rename only when both raw paths match", async () => {
      const oldFilePath = "pics/old #\t.JPG";
      const newFilePath = "pics/new%.jpeg";
      setupSpawnForCommitDetails(
        `R100\0${oldFilePath}\0${newFilePath}\0`,
        `-\t-\t\0${oldFilePath}\0${newFilePath}\0`
      );

      const result = await commitDetails();

      expect(result).not.toBeNull();
      expect(result!.fileChanges).toStrictEqual([
        { oldFilePath, newFilePath, type: "R", ...binaryCounts, binaryNumstat: true }
      ]);
    });

    const imagePath = "pics/image.png";
    const modifiedImage = { oldFilePath: imagePath, newFilePath: imagePath, type: "M" };
    const modifyImageRecord = `M\0${imagePath}\0`;
    const binaryImageRecord = `-\t-\t${imagePath}\0`;

    it.each([
      // Case: TC-444
      { label: "missing", numstat: "", ...binaryCounts },
      { label: "unmatched", numstat: "-\t-\tpics/other.png\0", ...binaryCounts },
      {
        label: "malformed deletion",
        numstat: `2\t--\t${imagePath}\0`,
        additions: 2,
        deletions: null
      },
      {
        label: "malformed addition",
        numstat: `junk\t4\t${imagePath}\0`,
        additions: null,
        deletions: 4
      },
      {
        label: "numeric addition only",
        numstat: `3\t-\t${imagePath}\0`,
        additions: 3,
        deletions: null
      },
      {
        label: "numeric deletion only",
        numstat: `-\t0\t${imagePath}\0`,
        additions: null,
        deletions: 0
      },
      // Case: TC-445
      { label: "zero counts", numstat: `0\t0\t${imagePath}\0`, additions: 0, deletions: 0 },
      {
        label: "pointer-shaped counts",
        numstat: `3\t0\t${imagePath}\0`,
        additions: 3,
        deletions: 0
      }
    ])(
      "preserves legacy counts without binary evidence for $label",
      async ({ numstat, additions, deletions }) => {
        setupSpawnForCommitDetails(modifyImageRecord, numstat);

        const result = await commitDetails();

        expect(result).not.toBeNull();
        expect(result!.fileChanges).toStrictEqual([{ ...modifiedImage, additions, deletions }]);
      }
    );

    // Case: TC-446
    it("omits binary evidence from stash, working-tree and comparison details", async () => {
      setupSpawnForCommitDetails(modifyImageRecord, binaryImageRecord, "abc123 def456");
      const expected = [{ ...modifiedImage, ...binaryCounts }];

      const stash = await ds.commitDetails(REPO, commitHash, true, true);
      expect(stash).not.toBeNull();
      expect(stash!.fileChanges).toStrictEqual(expected);

      setupSpawnForDiff(modifyImageRecord, binaryImageRecord);
      const working = await ds.getUncommittedDetails(REPO);
      expect(working).not.toBeNull();
      expect(working!.fileChanges).toStrictEqual(expected);
      expect(await ds.getCommitComparison(REPO, commitHash, "def456abc123")).toStrictEqual(
        expected
      );
    });

    const renameRecord = `R100\0pics/old.png\0${imagePath}\0`;
    const renamedImage = { ...modifiedImage, oldFilePath: "pics/old.png", type: "R" };
    // Case: TC-447
    it.each([
      {
        label: "wrong rename source",
        status: renameRecord,
        numstat: `-\t-\t\0pics/other.png\0${imagePath}\0`,
        expected: renamedImage
      },
      {
        label: "single path for a rename",
        status: renameRecord,
        numstat: binaryImageRecord,
        expected: renamedImage
      },
      {
        label: "rename record for a modification",
        status: modifyImageRecord,
        numstat: `-\t-\t\0${imagePath}\0${imagePath}\0`,
        expected: modifiedImage
      },
      {
        label: "missing rename source",
        status: renameRecord,
        numstat: `-\t-\t\0\0${imagePath}\0`,
        expected: renamedImage
      },
      {
        label: "missing rename destination",
        status: renameRecord,
        numstat: "-\t-\t\0pics/old.png\0",
        expected: renamedImage
      }
    ])("does not mark $label", async ({ status, numstat, expected }) => {
      setupSpawnForCommitDetails(status, numstat);

      const result = await commitDetails();

      expect(result).not.toBeNull();
      expect(result!.fileChanges).toStrictEqual([{ ...expected, ...binaryCounts }]);
    });

    // Case: TC-448
    it("keeps normalized paths without authorizing a lossy source or destination", async () => {
      setupSpawnForCommitDetails(
        "R100\0pics\\old.png\0pics/new.png\0R100\0pics/before.png\0pics\\after.png\0",
        "-\t-\t\0pics\\old.png\0pics/new.png\0-\t-\t\0pics/before.png\0pics\\after.png\0"
      );

      const result = await commitDetails();

      expect(result).not.toBeNull();
      expect(result!.fileChanges).toStrictEqual([
        { oldFilePath: "pics/old.png", newFilePath: "pics/new.png", type: "R", ...binaryCounts },
        {
          oldFilePath: "pics/before.png",
          newFilePath: "pics/after.png",
          type: "R",
          ...binaryCounts
        }
      ]);
    });

    const replacementPath = "photo-\uFFFD.png";
    const validUtf8Path = Buffer.from(replacementPath);
    const invalidUtf8Path = Buffer.from("photo-\xe9.png", "latin1");
    const neighborPath = "neighbor-\uFFFD.png";

    // Case: TC-448
    it.each([
      { label: "normal", isRoot: false },
      { label: "root", isRoot: true }
    ])("omits evidence for invalid UTF-8 in a $label commit", async ({ isRoot }) => {
      const header = isRoot ? `${commitHash}\0` : "";
      const statOnlyPath = "stat-\uFFFD.png";
      const invalidStatOnlyPath = Buffer.from("stat-\xe9.png", "latin1");
      const invalidCountPath = Buffer.from("count-\xe9.png", "latin1");
      setupSpawnForCommitDetails(
        Buffer.concat([
          Buffer.from(`${header}${isRoot ? "A" : "M"}\0`),
          invalidUtf8Path,
          Buffer.from(`\0M\0${neighborPath}\0M\0${statOnlyPath}\0M\0`),
          invalidCountPath,
          Buffer.from("\0")
        ]),
        Buffer.concat([
          Buffer.from(`${header}-\t-\t`),
          invalidUtf8Path,
          Buffer.from(`\0-\t-\t${neighborPath}\0-\t-\t`),
          invalidStatOnlyPath,
          Buffer.from("\u00003\t2\t"),
          invalidCountPath,
          Buffer.from("\0")
        ]),
        isRoot ? "" : "parent111"
      );

      const result = await ds.commitDetails(REPO, commitHash, !isRoot, false);

      expect(result).not.toBeNull();
      expect(result!.fileChanges).toStrictEqual([
        {
          oldFilePath: replacementPath,
          newFilePath: replacementPath,
          type: isRoot ? "A" : "M",
          ...binaryCounts
        },
        {
          oldFilePath: neighborPath,
          newFilePath: neighborPath,
          type: "M",
          ...binaryCounts,
          binaryNumstat: true
        },
        { oldFilePath: statOnlyPath, newFilePath: statOnlyPath, type: "M", ...binaryCounts },
        {
          oldFilePath: "count-\uFFFD.png",
          newFilePath: "count-\uFFFD.png",
          type: "M",
          additions: 3,
          deletions: 2
        }
      ]);
      expect(spawnMock).toHaveBeenCalledTimes(3);
    });

    // Case: TC-448
    it.each([
      { stream: "name-status", side: "source" },
      { stream: "name-status", side: "destination" },
      { stream: "numstat", side: "source" },
      { stream: "numstat", side: "destination" }
    ])("omits evidence for invalid UTF-8 in the $stream rename $side", async ({ stream, side }) => {
      const otherPath = "other.png";
      const rename = (header: string, pathBytes: Buffer) =>
        Buffer.concat(
          side === "source"
            ? [Buffer.from(header), pathBytes, Buffer.from(`\0${otherPath}\0`)]
            : [Buffer.from(`${header}${otherPath}\0`), pathBytes, Buffer.from("\0")]
        );
      setupSpawnForCommitDetails(
        rename("R100\0", stream === "name-status" ? invalidUtf8Path : validUtf8Path),
        rename("-\t-\t\0", stream === "numstat" ? invalidUtf8Path : validUtf8Path)
      );

      const result = await commitDetails();

      expect(result).not.toBeNull();
      expect(result!.fileChanges).toStrictEqual([
        {
          oldFilePath: side === "source" ? replacementPath : otherPath,
          newFilePath: side === "destination" ? replacementPath : otherPath,
          type: "R",
          ...binaryCounts
        }
      ]);
      expect(spawnMock).toHaveBeenCalledTimes(3);
    });

    // Case: TC-448
    it.each([
      { first: "pics\\a.png", second: "pics/a.png" },
      { first: "pics/a.png", second: "pics\\a.png" }
    ])("excludes both colliding destinations with $first first", async ({ first, second }) => {
      // Give the exact-spelling row a different status to retain its identity in the result.
      const firstType = first === "pics/a.png" ? "A" : "M";
      const secondType = firstType === "A" ? "M" : "A";
      setupSpawnForCommitDetails(
        `${firstType}\0${first}\0${secondType}\0${second}\0${modifyImageRecord}`,
        `-\t-\t${first}\0-\t-\t${second}\0${binaryImageRecord}`
      );

      const result = await commitDetails();

      expect(result).not.toBeNull();
      expect(result!.fileChanges).toStrictEqual([
        { oldFilePath: "pics/a.png", newFilePath: "pics/a.png", type: firstType, ...binaryCounts },
        { oldFilePath: "pics/a.png", newFilePath: "pics/a.png", type: secondType, ...binaryCounts },
        { ...modifiedImage, ...binaryCounts, binaryNumstat: true }
      ]);
    });
  });
});

describe("renameBranch ref name guard (S40)", () => {
  const INVALID_REF_NAME_MESSAGE = "Invalid ref name.";
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Case: TC-228
  it("rejects a hyphen-prefixed new branch name without spawning git (TC-228)", async () => {
    // Given: a new name that would be parsed as a git option
    // When: renameBranch is called with "-D"
    const result = await ds.renameBranch(REPO, "old", "-D", false);

    // Then: the ref-name error is returned and no git process is started
    expect(result).toBe(INVALID_REF_NAME_MESSAGE);
    expect(spawnMock).not.toHaveBeenCalled();
  });

  // Case: TC-229
  it("rejects a lone hyphen new branch name (TC-229)", async () => {
    // Given: the minimal invalid input "-"
    // When: renameBranch is called with "-"
    const result = await ds.renameBranch(REPO, "old", "-", false);

    // Then: the ref-name error is returned and no git process is started
    expect(result).toBe(INVALID_REF_NAME_MESSAGE);
    expect(spawnMock).not.toHaveBeenCalled();
  });

  // Case: TC-230
  it("runs the unchanged branch -m command for a valid new name (TC-230)", async () => {
    // Given: spawn succeeds for the rename command
    spawnMock.mockReturnValue(createCommandMockProcess({ exitCode: 0 }));

    // When: renameBranch is called with a valid new name
    const result = await ds.renameBranch(REPO, "old", "feature/renamed", false);

    // Then: git branch -m runs exactly once with the existing argument structure
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(spawnMock.mock.calls[0][1]).toEqual(["branch", "-m", "old", "feature/renamed"]);
  });
});

/* ------------------------------------------------------------------ */
/* S49: getFileHistory() Git args, call counts and failure isolation  */
/* ------------------------------------------------------------------ */

// @see docs/testing/perspectives/src/dataSource-test/07-file-history-01.md
describe("getFileHistory spawn orchestration (S49)", () => {
  const CUR = "src/current-name.txt";
  const LEG = "src/legacy-name.txt";
  const F = "src/f.txt";
  const FH = (n: number): string => n.toString(16).padStart(40, "0");
  const ANCHOR = FH(0xa1);
  const spawnMock = vi.mocked(cp.spawn);
  let ds: DataSource;

  interface SpawnStep {
    stdout: string;
    exitCode?: number;
  }

  /** Answer the n-th spawn with the n-th step; extra spawns fail with exit 1. */
  function installSpawnSequence(steps: SpawnStep[]): void {
    let index = 0;
    spawnMock.mockImplementation((() => {
      const step = steps[index] ?? { stdout: "", exitCode: 1 };
      index++;
      return createMockProcess(step.stdout, step.exitCode ?? 0);
    }) as typeof cp.spawn);
  }

  function spawnArgs(callIndex: number): string[] {
    return spawnMock.mock.calls[callIndex][1] as string[];
  }

  function fileHistoryRecord(hash: string, parents: string[], ...entries: string[][]): string {
    const body = entries.map((e) => `${e.join("\0")}\0`).join("");
    return `\x1e${hash}\0${parents.join(" ")}\0\0\n${body}`;
  }

  /** similar-shaped lineage: fix(anchor) M cur -> upd M cur -> rename R -> updLeg M leg -> base A leg */
  const similar = {
    upd: FH(0xb1),
    ren: FH(0xb2),
    updLeg: FH(0xb3),
    base: FH(0xb4),
    mergeHash: FH(0xb5),
    docs: FH(0xb6)
  };
  const similarLineage = [
    fileHistoryRecord(ANCHOR, [similar.mergeHash], ["M", CUR]),
    fileHistoryRecord(similar.upd, [similar.ren], ["M", CUR]),
    fileHistoryRecord(similar.ren, [similar.updLeg], ["R100", LEG, CUR]),
    fileHistoryRecord(similar.updLeg, [similar.base], ["M", LEG]),
    fileHistoryRecord(similar.base, [], ["A", LEG])
  ].join("");
  /** The continuation lineage query on the legacy path: the rename commit shows as D legacy. */
  const similarContinuation = [
    fileHistoryRecord(similar.ren, [similar.updLeg], ["D", LEG]),
    fileHistoryRecord(similar.updLeg, [similar.base], ["M", LEG]),
    fileHistoryRecord(similar.base, [], ["A", LEG])
  ].join("");
  const similarMerge = fileHistoryRecord(
    similar.mergeHash,
    [similar.docs, similar.upd],
    ["R077", LEG, CUR]
  );

  /** CE3-shaped stdout: anchor M f, old A f (boundary); recreate A* and delete D* merges. */
  const ce3 = {
    recreate: FH(0xc1),
    mainU2: FH(0xc2),
    q: FH(0xc3),
    deleteMerge: FH(0xc4),
    mainU1: FH(0xc5),
    p: FH(0xc6),
    oldAdd: FH(0xc7),
    init: FH(0xc8)
  };
  const ce3Lineage = [
    fileHistoryRecord(ANCHOR, [ce3.recreate], ["M", F]),
    fileHistoryRecord(ce3.oldAdd, [ce3.init], ["A", F])
  ].join("");
  const ce3Merge = [
    fileHistoryRecord(ce3.recreate, [ce3.mainU2, ce3.q], ["A", F]),
    fileHistoryRecord(ce3.recreate, [ce3.mainU2, ce3.q], ["A", F]),
    fileHistoryRecord(ce3.deleteMerge, [ce3.mainU1, ce3.p], ["D", F]),
    fileHistoryRecord(ce3.deleteMerge, [ce3.mainU1, ce3.p], ["D", F])
  ].join("");
  const ce3Ancestry = [
    `${ANCHOR} ${ce3.recreate}`,
    `${ce3.recreate} ${ce3.mainU2} ${ce3.q}`,
    `${ce3.mainU2} ${ce3.deleteMerge}`,
    `${ce3.q} ${ce3.deleteMerge}`,
    `${ce3.deleteMerge} ${ce3.mainU1} ${ce3.p}`,
    `${ce3.mainU1} ${ce3.oldAdd}`,
    `${ce3.p} ${ce3.oldAdd}`,
    `${ce3.oldAdd} ${ce3.init}`
  ].join("\n");

  beforeEach(() => {
    vi.clearAllMocks();
    ds = new DataSource();
  });

  it("returns null without spawning for an invalid anchor hash (TC-327)", async () => {
    // Case: TC-327
    // Given: an anchor that fails isValidCommitHash
    installSpawnSequence([]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, "zz", "src/a.txt");

    // Then: null and no Git process
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledTimes(0);
  });

  it("returns null without spawning for a path with a parent component (TC-328)", async () => {
    // Case: TC-328
    // Given: a path that normalizeFileHistoryPath rejects
    installSpawnSequence([]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, ANCHOR, "a/../b");

    // Then: null and no Git process
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledTimes(0);
  });

  it("runs the lineage query with the built args, cwd and LC_ALL=C (TC-329)", async () => {
    // Case: TC-329
    // Given: empty lineage and merge output
    installSpawnSequence([{ stdout: "" }, { stdout: "" }]);

    // When: the history is requested
    await ds.getFileHistory(REPO, ANCHOR, "src/a.txt");

    // Then: the first spawn uses the exact lineage args with repo cwd and the C locale
    expect(spawnArgs(0)).toEqual(buildLineageQueryArgs(ANCHOR, "src/a.txt"));
    const options = spawnMock.mock.calls[0][2] as { cwd: string; env: Record<string, string> };
    expect(options.cwd).toBe(REPO);
    expect(options.env.LC_ALL).toBe("C");
  });

  it("passes the normalized path to Git (TC-330)", async () => {
    // Case: TC-330
    // Given: a backslash path
    installSpawnSequence([{ stdout: "" }, { stdout: "" }]);

    // When: the history is requested
    await ds.getFileHistory(REPO, ANCHOR, "src\\a.txt");

    // Then: the last lineage arg is the normalized path
    const args = spawnArgs(0);
    expect(args[args.length - 1]).toBe("src/a.txt");
  });

  it("still runs the merge query and returns [] when both outputs are empty (TC-331)", async () => {
    // Case: TC-331
    // Given: no lineage records and no merge records
    installSpawnSequence([{ stdout: "" }, { stdout: "" }]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, ANCHOR, "src/a.txt");

    // Then: two spawns, boundary-less merge args, and an empty array (not null)
    expect(spawnMock).toHaveBeenCalledTimes(2);
    expect(spawnArgs(1)).toEqual(buildMergeQueryArgs(ANCHOR, null, ["src/a.txt"]));
    expect(result).toEqual([]);
  });

  it("adds ^boundary to the merge args when the lineage stops at a D (TC-332)", async () => {
    // Case: TC-332
    // Given: a lineage that stops at a non-anchor delete commit
    const del = FH(0xd1);
    const older = FH(0xd2);
    const lineage = [
      fileHistoryRecord(ANCHOR, [del], ["M", F]),
      fileHistoryRecord(del, [older], ["D", F]),
      fileHistoryRecord(older, [], ["A", F])
    ].join("");
    installSpawnSequence([{ stdout: lineage }, { stdout: "" }]);

    // When: the history is requested
    await ds.getFileHistory(REPO, ANCHOR, F);

    // Then: the merge args carry exactly one ^<boundary> element
    const mergeArgs = spawnArgs(1);
    expect(mergeArgs).toEqual(buildMergeQueryArgs(ANCHOR, del, [F]));
    expect(mergeArgs.filter((a) => a === `^${del}`)).toHaveLength(1);
  });

  it("passes the historical path set in insertion order (TC-333)", async () => {
    // Case: TC-333
    // Given: the similar lineage containing a rename
    installSpawnSequence([
      { stdout: similarLineage },
      { stdout: similarContinuation },
      { stdout: similarMerge }
    ]);

    // When: the history is requested
    await ds.getFileHistory(REPO, ANCHOR, CUR);

    // Then: everything after -- of the merge query (after the continuation) is [current, legacy]
    const mergeArgs = spawnArgs(2);
    expect(mergeArgs.slice(mergeArgs.indexOf("--") + 1)).toEqual([CUR, LEG]);
  });

  it("returns null after one spawn when the lineage query fails (TC-334)", async () => {
    // Case: TC-334
    // Given: exit 1 for the lineage query
    installSpawnSequence([{ stdout: "", exitCode: 1 }]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

    // Then: null and the merge query never runs
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledTimes(1);
  });

  it("returns null after one spawn when the lineage output is malformed (TC-335)", async () => {
    // Case: TC-335
    // Given: stdout starting with garbage
    installSpawnSequence([{ stdout: "x" }]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

    // Then: null after the lineage spawn only
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledTimes(1);
  });

  it("returns null after one spawn when the lineage rules fail (TC-336)", async () => {
    // Case: TC-336
    // Given: a lineage record that does not touch the tracked path
    installSpawnSequence([{ stdout: fileHistoryRecord(ANCHOR, [FH(1)], ["M", "other.txt"]) }]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

    // Then: null after the lineage spawn only
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledTimes(1);
  });

  it("returns null instead of the lineage partial result when the merge query fails (TC-337)", async () => {
    // Case: TC-337
    // Given: a valid lineage and exit 1 for the merge query
    installSpawnSequence([
      { stdout: fileHistoryRecord(ANCHOR, [FH(1)], ["M", CUR]) },
      { stdout: "", exitCode: 1 }
    ]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

    // Then: null after two spawns
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledTimes(2);
  });

  it("returns null when the merge output is malformed (TC-338)", async () => {
    // Case: TC-338
    // Given: a valid lineage and malformed merge stdout
    installSpawnSequence([
      { stdout: fileHistoryRecord(ANCHOR, [FH(1)], ["M", CUR]) },
      { stdout: "x" }
    ]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

    // Then: null after two spawns
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledTimes(2);
  });

  it("returns null when the merge output contains a single parent record (TC-339)", async () => {
    // Case: TC-339
    // Given: a merge record with one parent
    installSpawnSequence([
      { stdout: fileHistoryRecord(ANCHOR, [FH(1)], ["M", CUR]) },
      { stdout: fileHistoryRecord(FH(2), [FH(3)], ["M", CUR]) }
    ]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

    // Then: null after two spawns
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledTimes(2);
  });

  it("runs the ancestry query with one ^ per boundary parent (TC-340)", async () => {
    // Case: TC-340
    // Given: a birth candidate, two or more entries, and a boundary with one parent
    installSpawnSequence([{ stdout: ce3Lineage }, { stdout: ce3Merge }, { stdout: ce3Ancestry }]);

    // When: the history is requested
    await ds.getFileHistory(REPO, ANCHOR, F);

    // Then: the third spawn uses the built ancestry args with exactly one ^ element
    expect(spawnMock).toHaveBeenCalledTimes(3);
    expect(spawnArgs(2)).toEqual(buildAncestryQueryArgs(ANCHOR, [ce3.init]));
    expect(spawnArgs(2).filter((a) => a.startsWith("^"))).toHaveLength(1);
  });

  it("runs the ancestry query without ^ when there is no boundary (TC-341)", async () => {
    // Case: TC-341
    // Given: the CE6 shape: lineage reaches the end, birth merge on the legacy path
    const ren = FH(0xe1);
    const birth = FH(0xe2);
    const mainU = FH(0xe3);
    const x = FH(0xe4);
    const init = FH(0xe5);
    const lineage = [
      fileHistoryRecord(ANCHOR, [ren], ["M", CUR]),
      fileHistoryRecord(ren, [birth], ["R100", LEG, CUR])
    ].join("");
    const merge = [
      fileHistoryRecord(birth, [mainU, x], ["A", LEG]),
      fileHistoryRecord(birth, [mainU, x], ["A", LEG])
    ].join("");
    const ancestry = [
      `${ANCHOR} ${ren}`,
      `${ren} ${birth}`,
      `${birth} ${mainU} ${x}`,
      `${mainU} ${init}`,
      `${x} ${init}`,
      init
    ].join("\n");
    const continuation = fileHistoryRecord(ren, [birth], ["D", LEG]);
    installSpawnSequence([
      { stdout: lineage },
      { stdout: continuation },
      { stdout: merge },
      { stdout: ancestry }
    ]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

    // Then: the fourth spawn requests only the anchor, with no excluded revisions.
    expect(spawnMock).toHaveBeenCalledTimes(4);
    expect(spawnArgs(3)).toEqual(["rev-list", "--parents", ANCHOR, "--"]);
    expect(result).toHaveLength(3);
  });

  it("skips the ancestry query when the total is one entry (TC-342)", async () => {
    // Case: TC-342
    // Given: no lineage entries and a single birth merge (CE1 / CE2 shape)
    const mainU = FH(0xf1);
    const x = FH(0xf2);
    const merge = [
      fileHistoryRecord(ANCHOR, [mainU, x], ["A", F]),
      fileHistoryRecord(ANCHOR, [mainU, x], ["A", F])
    ].join("");
    installSpawnSequence([{ stdout: "" }, { stdout: merge }]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, ANCHOR, F);

    // Then: two spawns and one A merge entry
    expect(spawnMock).toHaveBeenCalledTimes(2);
    expect(result).toHaveLength(1);
    expect(result![0]).toMatchObject({ hash: ANCHOR, type: "A", isMerge: true, historicalPath: F });
  });

  it("skips the ancestry query when there is no birth candidate (TC-343)", async () => {
    // Case: TC-343
    // Given: the similar shape with six entries and no candidate
    installSpawnSequence([
      { stdout: similarLineage },
      { stdout: similarContinuation },
      { stdout: similarMerge }
    ]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

    // Then: three spawns (lineage, continuation, merge) and the plain lineage + merge concatenation
    expect(spawnMock).toHaveBeenCalledTimes(3);
    const lineage = applyLineageRules(parseFileHistoryRecords(similarLineage)!, ANCHOR, CUR)!;
    const merge = applyMergeRules(
      parseFileHistoryRecords(similarMerge)!,
      lineage.historicalPaths,
      new Set(lineage.entries.map((e) => e.hash))
    )!;
    expect(result).toEqual([...lineage.entries, ...merge.entries]);
    expect(result).toHaveLength(6);
  });

  it("returns null when the ancestry query fails (TC-344)", async () => {
    // Case: TC-344
    // Given: exit 1 for the ancestry query
    installSpawnSequence([
      { stdout: ce3Lineage },
      { stdout: ce3Merge },
      { stdout: "", exitCode: 1 }
    ]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, ANCHOR, F);

    // Then: null after three spawns
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledTimes(3);
  });

  it("returns null when the ancestry output has an invalid token (TC-345)", async () => {
    // Case: TC-345
    // Given: a `zz` token in the rev-list output
    installSpawnSequence([
      { stdout: ce3Lineage },
      { stdout: ce3Merge },
      { stdout: `${ANCHOR} zz` }
    ]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, ANCHOR, F);

    // Then: null after three spawns
    expect(result).toBeNull();
    expect(spawnMock).toHaveBeenCalledTimes(3);
  });

  it("returns the resolved CE3 entries end to end (TC-346)", async () => {
    // Case: TC-346
    // Given: the CE3 lineage, merge and ancestry stdout
    installSpawnSequence([{ stdout: ce3Lineage }, { stdout: ce3Merge }, { stdout: ce3Ancestry }]);

    // When: the history is requested
    const result = await ds.getFileHistory(REPO, ANCHOR, F);

    // Then: the result equals resolveFileHistoryEntries() (2 entries, old A and delete merge gone)
    const lineage = applyLineageRules(parseFileHistoryRecords(ce3Lineage)!, ANCHOR, F)!;
    const merge = applyMergeRules(
      parseFileHistoryRecords(ce3Merge)!,
      lineage.historicalPaths,
      new Set(lineage.entries.map((e) => e.hash))
    )!;
    const expected = resolveFileHistoryEntries({
      requestedPath: F,
      lineage,
      merge,
      ancestry: parseAncestryGraph(ce3Ancestry)
    });
    expect(result).toEqual(expected);
    expect(result!.map((e) => e.hash)).toEqual([ANCHOR, ce3.recreate]);
  });

  // @see docs/testing/perspectives/src/dataSource-test/07-file-history-01.md
  describe("lineage continuation after a rename (S52)", () => {
    /** The Git 2.56 lineage shape: --follow stops after the rename on a shared ancestor. */
    const truncatedLineage = [
      fileHistoryRecord(ANCHOR, [similar.mergeHash], ["M", CUR]),
      fileHistoryRecord(similar.upd, [similar.ren], ["M", CUR]),
      fileHistoryRecord(similar.ren, [similar.updLeg], ["R100", LEG, CUR])
    ].join("");

    it("runs the continuation lineage query on the old path of the rename (TC-371)", async () => {
      // Case: TC-371
      // Given: a lineage containing the rename legacy -> current
      installSpawnSequence([
        { stdout: similarLineage },
        { stdout: similarContinuation },
        { stdout: similarMerge }
      ]);

      // When: the history is requested
      await ds.getFileHistory(REPO, ANCHOR, CUR);

      // Then: the second spawn is the lineage query for the legacy path from the same anchor
      expect(spawnArgs(1)).toEqual(buildLineageQueryArgs(ANCHOR, LEG));
    });

    it("recovers the pre-rename entries that the lineage query dropped (TC-372)", async () => {
      // Case: TC-372
      // Given: a lineage truncated after the rename and a continuation holding the legacy entries
      installSpawnSequence([
        { stdout: truncatedLineage },
        { stdout: similarContinuation },
        { stdout: similarMerge }
      ]);

      // When: the history is requested
      const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

      // Then: the same six entries as the untruncated lineage (TC-343)
      expect(result).not.toBeNull();
      expect(result!.map((e) => [e.hash, e.type, e.historicalPath])).toEqual([
        [ANCHOR, "M", CUR],
        [similar.upd, "M", CUR],
        [similar.ren, "R", CUR],
        [similar.updLeg, "M", LEG],
        [similar.base, "A", LEG],
        [similar.mergeHash, "R", CUR]
      ]);
    });

    it("follows each rename of a chain with one continuation query (TC-373)", async () => {
      // Case: TC-373
      // Given: oldest -> legacy at ren2 and legacy -> current at ren1, each continuation truncated
      const OLDEST = "src/oldest-name.txt";
      const ren1 = FH(0x91);
      const ren2 = FH(0x92);
      const root = FH(0x93);
      installSpawnSequence([
        {
          stdout: [
            fileHistoryRecord(ANCHOR, [ren1], ["M", CUR]),
            fileHistoryRecord(ren1, [ren2], ["R100", LEG, CUR])
          ].join("")
        },
        {
          stdout: [
            fileHistoryRecord(ren1, [ren2], ["D", LEG]),
            fileHistoryRecord(ren2, [root], ["R100", OLDEST, LEG])
          ].join("")
        },
        {
          stdout: [
            fileHistoryRecord(ren2, [root], ["D", OLDEST]),
            fileHistoryRecord(root, [], ["A", OLDEST])
          ].join("")
        },
        { stdout: "" }
      ]);

      // When: the history is requested
      const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

      // Then: one continuation per old path, then the merge query over all three paths
      expect(spawnMock).toHaveBeenCalledTimes(4);
      expect(spawnArgs(1)).toEqual(buildLineageQueryArgs(ANCHOR, LEG));
      expect(spawnArgs(2)).toEqual(buildLineageQueryArgs(ANCHOR, OLDEST));
      expect(spawnArgs(3)).toEqual(buildMergeQueryArgs(ANCHOR, root, [CUR, LEG, OLDEST]));
      expect(result!.map((e) => [e.hash, e.type, e.historicalPath])).toEqual([
        [ANCHOR, "M", CUR],
        [ren1, "R", CUR],
        [ren2, "R", LEG],
        [root, "A", OLDEST]
      ]);
    });

    it("returns null after two spawns when the continuation query fails (TC-374)", async () => {
      // Case: TC-374
      // Given: a lineage with a rename and exit 1 for the continuation query
      installSpawnSequence([{ stdout: similarLineage }, { stdout: "", exitCode: 1 }]);

      // When: the history is requested
      const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

      // Then: null after the continuation, and the merge query never runs
      expect(result).toBeNull();
      expect(spawnMock).toHaveBeenCalledTimes(2);
      expect(spawnArgs(1)).toEqual(buildLineageQueryArgs(ANCHOR, LEG));
    });

    it("returns null after two spawns when the continuation output is malformed (TC-375)", async () => {
      // Case: TC-375
      // Given: a lineage with a rename and malformed continuation stdout
      installSpawnSequence([{ stdout: similarLineage }, { stdout: "x" }]);

      // When: the history is requested
      const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

      // Then: null after the continuation, and the merge query never runs
      expect(result).toBeNull();
      expect(spawnMock).toHaveBeenCalledTimes(2);
      expect(spawnArgs(1)).toEqual(buildLineageQueryArgs(ANCHOR, LEG));
    });

    it("returns null when neither continuation includes the rename commit (TC-376)", async () => {
      // Case: TC-376
      // Given: continuations from the anchor and from the rename commit without the rename commit
      const continuation = [
        fileHistoryRecord(similar.updLeg, [similar.base], ["M", LEG]),
        fileHistoryRecord(similar.base, [], ["A", LEG])
      ].join("");
      installSpawnSequence([
        { stdout: truncatedLineage },
        { stdout: continuation },
        { stdout: continuation }
      ]);

      // When: the history is requested
      const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

      // Then: null rather than a lineage spliced at an unknown position
      expect(result).toBeNull();
      expect(spawnMock).toHaveBeenCalledTimes(3);
      expect(spawnArgs(1)).toEqual(buildLineageQueryArgs(ANCHOR, LEG));
      expect(spawnArgs(2)).toEqual(buildLineageQueryArgs(similar.ren, LEG));
    });

    /** The anchor continuation follows another file renamed onto the legacy path later. */
    const reusedPathContinuation = [
      fileHistoryRecord(ANCHOR, [similar.mergeHash], ["R100", "src/other.txt", LEG]),
      fileHistoryRecord(similar.ren, [similar.updLeg], ["M", "src/other.txt"]),
      fileHistoryRecord(similar.updLeg, [similar.base], ["M", "src/other.txt"])
    ].join("");

    it("retries the continuation from the rename commit when the old path was reused (TC-378)", async () => {
      // Case: TC-378
      // Given: the anchor continuation reaches the rename commit on another file's path
      installSpawnSequence([
        { stdout: truncatedLineage },
        { stdout: reusedPathContinuation },
        { stdout: similarContinuation },
        { stdout: similarMerge }
      ]);

      // When: the history is requested
      const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

      // Then: the third spawn starts at the rename commit and the legacy entries are recovered
      expect(spawnMock).toHaveBeenCalledTimes(4);
      expect(spawnArgs(2)).toEqual(buildLineageQueryArgs(similar.ren, LEG));
      expect(result!.map((e) => [e.hash, e.type, e.historicalPath])).toEqual([
        [ANCHOR, "M", CUR],
        [similar.upd, "M", CUR],
        [similar.ren, "R", CUR],
        [similar.updLeg, "M", LEG],
        [similar.base, "A", LEG],
        [similar.mergeHash, "R", CUR]
      ]);
    });

    it("returns null when the continuation from the rename commit fails (TC-379)", async () => {
      // Case: TC-379
      // Given: a reused old path and exit 1 for the retry from the rename commit
      installSpawnSequence([
        { stdout: truncatedLineage },
        { stdout: reusedPathContinuation },
        { stdout: "", exitCode: 1 }
      ]);

      // When: the history is requested
      const result = await ds.getFileHistory(REPO, ANCHOR, CUR);

      // Then: null after the retry, and the merge query never runs
      expect(result).toBeNull();
      expect(spawnMock).toHaveBeenCalledTimes(3);
      expect(spawnArgs(2)).toEqual(buildLineageQueryArgs(similar.ren, LEG));
    });
  });
});

/* ------------------------------------------------------------------ */
/* S65: Push Tag strict remote list, exact tag object read and        */
/*      pinned-refspec dispatch                                       */
/* @see docs/testing/perspectives/src/dataSource-test/04-spawn-refname-diff-01.md */
/* ------------------------------------------------------------------ */

describe("tag push reads and dispatch (S65)", () => {
  let ds: DataSource;
  const spawnMock = vi.mocked(cp.spawn);
  const OID_40 = "e2cbbe918cd5f1c3b8582c712fdee3ad7ee29833";
  const OID_64 = `${OID_40}0149cce4b8f9302901b0a000`;
  const IDEOGRAPHIC_SPACE = "\u3000";
  const REPLACEMENT_CHAR = "\uFFFD";
  const INVALID_REF_NAME_MESSAGE = "Invalid ref name.";
  const INVALID_REMOTE_NAME_MESSAGE = "Invalid remote name.";
  const INVALID_COMMIT_HASH_MESSAGE = "Invalid commit hash.";

  type ProcessSpec = Parameters<typeof createChunkedMockProcess>[0];

  function gitResponds(spec: ProcessSpec) {
    spawnMock.mockImplementation(() => createChunkedMockProcess(spec));
  }

  function stdout(text: string | Buffer, exitCode = 0): ProcessSpec {
    return { stdoutChunks: [text], exitCode };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    translate.mockReset();
    ds = new DataSource();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Cases: TC-873, TC-877
  it("reports Git startup errors without exposing paths (TC-873, TC-877)", async () => {
    const warning = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
    gitResponds({ emitError: Object.assign(new Error("/private"), { code: "ENOENT" }) });

    expect(await ds.getTagPushRemotes(REPO)).toBeNull();
    expect(await ds.getTagPushObjectId(REPO, "v178")).toBeNull();
    expect(warning.mock.calls).toStrictEqual([
      ["Git Keizu Push Tag: failed to read remote list (ENOENT)"],
      ["Git Keizu Push Tag: failed to read tag object (ENOENT)"]
    ]);
  });

  // Cases: TC-873, TC-877
  it("logs failed Git exits without the diagnostic text (TC-873, TC-877)", async () => {
    const warning = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
    gitResponds({ exitCode: 128 });
    expect(await ds.getTagPushRemotes(REPO)).toBeNull();
    gitResponds({ ...stdout(`${OID_40}\n`), stderrChunks: ["fatal: /private\n"] });
    expect(await ds.getTagPushObjectId(REPO, "v178")).toBeNull();

    expect(warning.mock.calls).toStrictEqual([
      ["Git Keizu Push Tag: failed to read remote list (exit 128)"],
      ["Git Keizu Push Tag: failed to read tag object (exit 0)"]
    ]);
  });

  describe("getTagPushRemotes", () => {
    // Case: TC-871
    it.each([
      {
        label: "mixed case names",
        output: "zeta\norigin\nAlpha\n",
        names: ["Alpha", "origin", "zeta"]
      },
      { label: "two lowercase names", output: "zeta\nalpha\n", names: ["alpha", "zeta"] },
      {
        label: "a name that differs only by a leading U+3000",
        output: `github\n${IDEOGRAPHIC_SPACE}github\n`,
        names: ["github", `${IDEOGRAPHIC_SPACE}github`]
      }
    ])(
      "returns every registered name in default sort order for $label (TC-871)",
      async (variant) => {
        // Given: git remote succeeds with LF-terminated names
        gitResponds(stdout(variant.output));

        // When: the tag push destinations are read
        const result = await ds.getTagPushRemotes(REPO);

        // Then: the names are neither trimmed, case-folded nor merged
        expect(result).toEqual(variant.names);
        expect(spawnMock).toHaveBeenCalledTimes(1);
        expect(spawnMock).toHaveBeenCalledWith("git", ["remote"], SPAWN_OPTS);
      }
    );

    // Case: TC-872
    it("returns an empty list, not null, when git remote prints nothing (TC-872)", async () => {
      // Given: a successful read with zero stdout bytes
      gitResponds({ stdoutChunks: [], exitCode: 0 });

      // When: the tag push destinations are read
      const result = await ds.getTagPushRemotes(REPO);

      // Then: the empty list stays distinct from a failed read
      expect(result).toEqual([]);
      expect(result).not.toBeNull();
      expect(spawnMock).toHaveBeenCalledTimes(1);
    });

    // Case: TC-873
    it.each([
      { label: "a nonzero exit that still printed a name", spec: stdout("github\n", 128) },
      {
        label: "exit 0 with a name and an error",
        spec: { ...stdout("github\n"), stderrChunks: ["error: incomplete\n"] }
      },
      { label: "a spawn error event", spec: { emitError: true } }
    ])("returns null for $label (TC-873)", async ({ spec }) => {
      // Given: the read itself fails
      gitResponds(spec);

      // When: the tag push destinations are read
      const result = await ds.getTagPushRemotes(REPO);

      // Then: stdout of a failed read is never parsed into a list
      expect(result).toBeNull();
      expect(spawnMock).toHaveBeenCalledTimes(1);
    });

    // Case: TC-874
    it("returns null when the output is not valid UTF-8 (TC-874)", async () => {
      const warning = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
      // Given: a successful read whose bytes cannot be decoded
      gitResponds(stdout(Buffer.from([0x67, 0xff, 0x0a])));

      // When: the tag push destinations are read
      const result = await ds.getTagPushRemotes(REPO);

      // Then: no name built from a replacement character is offered
      expect(result).toBeNull();
      expect(JSON.stringify(result)).not.toContain(REPLACEMENT_CHAR);
      expect(warning.mock.calls).toStrictEqual([["Git Keizu Push Tag: invalid remote list"]]);
      expect(spawnMock).toHaveBeenCalledTimes(1);
    });

    // Case: TC-875
    it.each([
      { label: "a duplicated name", output: "github\ngithub\n" },
      { label: "a missing terminating LF", output: "github\norigin" },
      {
        label: "an empty line between names",
        output: "github\n\norigin\n"
      },
      { label: "a lone LF", output: "\n" },
      {
        label: "an option-like name after a valid one",
        output: "github\n-bad\n"
      },
      {
        label: "an invalid ref after a valid name",
        output: "github\nbad..name\n"
      }
    ])("rejects the whole list for $label (TC-875)", async ({ output }) => {
      const warning = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
      // Given: a successful read with one unusable line
      gitResponds(stdout(output));

      // When: the tag push destinations are read
      const result = await ds.getTagPushRemotes(REPO);

      // Then: no shorter list such as ["github"] is returned
      expect(result).toBeNull();
      expect(warning.mock.calls).toStrictEqual([["Git Keizu Push Tag: invalid remote list"]]);
      expect(spawnMock).toHaveBeenCalledTimes(1);
    });
  });

  describe("getTagPushObjectId", () => {
    // Case: TC-876
    it.each([
      { label: "a 40-character ID", oid: OID_40 },
      { label: "a 64-character ID", oid: OID_64 }
    ])("returns $label exactly as git printed it for the tag ref (TC-876)", async ({ oid }) => {
      // Given: show-ref prints one lowercase hex line ending in LF
      gitResponds(stdout(`${oid}\n`));

      // When: the tag object is read
      const result = await ds.getTagPushObjectId(REPO, "v/a");

      // Then: the ID is unchanged and the exact ref is read without a peeling suffix
      expect(result).toBe(oid);
      expect(spawnMock).toHaveBeenCalledTimes(1);
      expect(spawnMock).toHaveBeenCalledWith(
        "git",
        ["show-ref", "--verify", "--hash", "refs/tags/v/a"],
        SPAWN_OPTS
      );
      expect(spawnedArgs()[0].some((arg) => arg.includes("^{}"))).toBe(false);
    });

    // Case: TC-877
    it.each([
      {
        label: "a missing ref",
        spec: {
          stderrChunks: ["fatal: 'refs/tags/gone' - not a valid ref\n"],
          exitCode: 128
        } as ProcessSpec
      },
      { label: "a spawn error event", spec: { emitError: true } as ProcessSpec },
      {
        label: "exit 0 with an ID and a fatal error",
        spec: { ...stdout(`${OID_40}\n`), stderrChunks: ["fatal: incomplete\n"] }
      },
      { label: "nonhex text", spec: stdout(`${"g".repeat(40)}\n`) },
      { label: "a 39-character ID", spec: stdout(`${OID_40.slice(0, 39)}\n`) },
      { label: "two ID lines", spec: stdout(`${OID_40}\n${OID_40}\n`) },
      { label: "a valid ID without the terminating LF", spec: stdout(OID_40) }
    ])("returns null for $label (TC-877)", async ({ spec }) => {
      // Given: the exact tag read fails or prints something that is not one object ID line
      gitResponds(spec);

      // When: the tag object is read
      const result = await ds.getTagPushObjectId(REPO, "gone");

      // Then: nothing usable as a push source is returned
      expect(result).toBeNull();
      expect(spawnMock).toHaveBeenCalledTimes(1);
    });
  });

  describe("argument shape guards", () => {
    const notAString = 42 as unknown as string;

    beforeEach(() => {
      // Any spawn would succeed, so a guard that lets an argument through is visible.
      gitResponds(stdout(`${OID_40}\n`));
    });

    // Case: TC-878
    it.each([
      { label: "an empty repo", repo: "" },
      { label: "a non-string repo", repo: notAString }
    ])("does not read the remote list for $label (TC-878)", async ({ repo }) => {
      // When: the list read is called with a bad repository argument
      const result = await ds.getTagPushRemotes(repo);

      // Then: null without spawning git
      expect(result).toBeNull();
      expect(spawnMock).toHaveBeenCalledTimes(0);
    });

    // Case: TC-878
    it.each([
      { label: "an empty repo", repo: "", tagName: "v178" },
      { label: "a non-string repo", repo: notAString, tagName: "v178" },
      { label: "an empty tag name", repo: REPO, tagName: "" },
      { label: "a non-string tag name", repo: REPO, tagName: notAString },
      { label: "a tag name carrying a refspec", repo: REPO, tagName: "v:refs/heads/x" }
    ])("does not read the tag object for $label (TC-878)", async ({ repo, tagName }) => {
      // When: the tag read is called with a bad argument
      const result = await ds.getTagPushObjectId(repo, tagName);

      // Then: null without spawning git
      expect(result).toBeNull();
      expect(spawnMock).toHaveBeenCalledTimes(0);
    });

    // Case: TC-878
    it.each([
      {
        label: "an empty repo",
        args: ["", "v178", "github", OID_40],
        message: INVALID_REF_NAME_MESSAGE
      },
      {
        label: "a non-string repo",
        args: [notAString, "v178", "github", OID_40],
        message: INVALID_REF_NAME_MESSAGE
      },
      {
        label: "an empty tag name",
        args: [REPO, "", "github", OID_40],
        message: INVALID_REF_NAME_MESSAGE
      },
      {
        label: "a non-string tag name",
        args: [REPO, notAString, "github", OID_40],
        message: INVALID_REF_NAME_MESSAGE
      },
      {
        label: "a symbol as the tag name",
        args: [REPO, Symbol("tag") as unknown as string, "github", OID_40],
        message: INVALID_REF_NAME_MESSAGE
      },
      {
        label: "a tag name carrying a refspec",
        args: [REPO, "v:refs/heads/x", "github", OID_40],
        message: INVALID_REF_NAME_MESSAGE
      },
      {
        label: "an empty remote",
        args: [REPO, "v178", "", OID_40],
        message: INVALID_REMOTE_NAME_MESSAGE
      },
      {
        label: "a non-string remote",
        args: [REPO, "v178", notAString, OID_40],
        message: INVALID_REMOTE_NAME_MESSAGE
      },
      {
        label: "an option-like remote",
        args: [REPO, "v178", "-bad", OID_40],
        message: INVALID_REMOTE_NAME_MESSAGE
      },
      {
        label: "a URL as the remote",
        args: [REPO, "v178", "https://example.com/r.git", OID_40],
        message: INVALID_REMOTE_NAME_MESSAGE
      },
      {
        label: "a non-string object ID",
        args: [REPO, "v178", "github", notAString],
        message: INVALID_COMMIT_HASH_MESSAGE
      },
      {
        label: "a 39-character object ID",
        args: [REPO, "v178", "github", OID_40.slice(0, 39)],
        message: INVALID_COMMIT_HASH_MESSAGE
      },
      {
        label: "a nonhex object ID",
        args: [REPO, "v178", "github", "g".repeat(40)],
        message: INVALID_COMMIT_HASH_MESSAGE
      }
    ])("refuses to push for $label (TC-878)", async ({ args, message }) => {
      // When: the dispatch is called directly with a bad argument
      const [repo, tagName, selectedRemote, oid] = args;
      const result = await ds.pushTag(repo, tagName, selectedRemote, oid);

      // Then: the matching guard message is returned and git is not spawned
      expect(result).toBe(message);
      expect(spawnMock).toHaveBeenCalledTimes(0);
    });
  });

  // Case: TC-879
  it("passes the exact arguments and repository to git for both reads and the push (TC-879)", async () => {
    // Given: a repository with one remote and a resolvable tag
    const repo = "/repo";
    setupSpawnRoutes([
      { matches: isSubcommand("remote"), spec: { stdout: "github\n" } },
      { matches: isSubcommand("show-ref"), spec: { stdout: `${OID_40}\n` } },
      {
        matches: isSubcommand("push"),
        spec: { stdout: `*\t${OID_40}^{object}:refs/tags/v178\t[new tag]\nDone\n` }
      }
    ]);

    // When: the list, the tag object and the push run in turn
    const remotes = await ds.getTagPushRemotes(repo);
    const oid = await ds.getTagPushObjectId(repo, "v178");
    const status = await ds.pushTag(repo, "v178", "github", OID_40);

    // Then: each ran once in that repository with these arguments only
    expect(remotes).toEqual(["github"]);
    expect(oid).toBe(OID_40);
    expect(status).toBeNull();
    const options = { cwd: repo, env: { ...process.env, LC_ALL: "C" } };
    expect(spawnMock.mock.calls).toEqual([
      ["git", ["remote"], options],
      ["git", ["show-ref", "--verify", "--hash", "refs/tags/v178"], options],
      [
        "git",
        [
          "push",
          "--porcelain",
          "--no-follow-tags",
          "--",
          "github",
          `${OID_40}^{object}:refs/tags/v178`,
          "^*/refs/tags/v178",
          "^refs/remotes/refs/tags/v178/HEAD"
        ],
        options
      ]
    ]);
    for (const call of spawnMock.mock.calls) {
      expect(call[2]).not.toHaveProperty("shell");
    }
    const allArgs = spawnedArgs().flat();
    expect(allArgs).not.toContain("origin");
    expect(allArgs).not.toContain("--force");
    expect(allArgs).not.toContain("--set-upstream");
  });

  // Case: TC-880
  it("localizes an interrupted push and keeps completed updates (TC-880)", async () => {
    // Given: Git is terminated by a signal after sending the first copy
    const output = `To first\n*\t${OID_40}^{object}:refs/tags/v178\t[new tag]\nDone\n`;
    gitResponds({ stdoutChunks: [output], exitCode: null });
    const key = "Git did not confirm the requested tag destination.";
    translate.mockReturnValueOnce(japanese[key]);

    // When: the user pushes the verified tag
    const result = await ds.pushTag(REPO, "v178", "github", OID_40);

    // Then: success at the first destination cannot hide the interruption
    expect(translate).toHaveBeenCalledWith(key);
    expect(result).toBe(
      `Git は指定した送信先にタグがプッシュされたことを確認できませんでした。\nTo first\n*\t${OID_40}^{object}:refs/tags/v178\t[new tag]`
    );
    expect(spawnMock).toHaveBeenCalledTimes(1);
  });

  // Case: TC-880
  it.each([
    {
      label: "an unchanged tag",
      spec: stdout(`=\t${OID_40}^{object}:refs/tags/v178\t[up to date]\nDone\n`),
      status: null
    },
    {
      label: "two results for the same destination",
      spec: stdout(
        `*\t${OID_40}^{object}:refs/tags/v178\t[new tag]\n*\t${OID_40}^{object}:refs/tags/v178\t[new tag]\nDone\n`
      ),
      status: expect.stringContaining("Git did not confirm the requested tag destination.")
    },
    {
      label: "a missing update followed by two results for the second destination",
      spec: stdout(
        `Done\nTo second\n*\t${OID_40}^{object}:refs/tags/v178\t[new tag]\n*\t${OID_40}^{object}:refs/tags/v178\t[new tag]\nDone\n`
      ),
      status: `Git did not confirm the requested tag destination.\nTo second\n*\t${OID_40}^{object}:refs/tags/v178\t[new tag]\n*\t${OID_40}^{object}:refs/tags/v178\t[new tag]`
    },
    {
      label: "an incomplete final result",
      spec: stdout(
        `*\t${OID_40}^{object}:refs/tags/v178\t[new tag]\nDone\n*\t${OID_40}^{object}:refs/tags/v178\t[new tag]\n`
      ),
      status: `Git did not confirm the requested tag destination.\n*\t${OID_40}^{object}:refs/tags/v178\t[new tag]\n*\t${OID_40}^{object}:refs/tags/v178\t[new tag]`
    },
    {
      label: "a missing update followed by a confirmed one",
      spec: stdout(`Done\nTo github\n*\t${OID_40}^{object}:refs/tags/v178\t[new tag]\nDone\n`),
      status: `Git did not confirm the requested tag destination.\nTo github\n*\t${OID_40}^{object}:refs/tags/v178\t[new tag]`
    },
    {
      label: "a new tag and an unchanged tag across two destinations",
      spec: stdout(
        `*\t${OID_40}^{object}:refs/tags/v178\t[new tag]\nDone\n=\t${OID_40}^{object}:refs/tags/v178\t[up to date]\nDone\n`
      ),
      status: null
    },
    {
      label: "exit 0 without a tag result",
      spec: stdout("Done\n"),
      status: "Git did not confirm the requested tag destination."
    },
    {
      label: "exit 0 for a different tag",
      spec: stdout(`*\t${OID_40}^{object}:refs/tags/v1780\t[new tag]\nDone\n`),
      status: `Git did not confirm the requested tag destination.\n*\t${OID_40}^{object}:refs/tags/v1780\t[new tag]`
    },
    {
      label: "a fatal error after one successful update",
      spec: {
        stdoutChunks: ["To first\n*\t<oid>^{object}:refs/tags/v178\t[new tag]\nDone\n"],
        stderrChunks: ["fatal: second unavailable\n"],
        exitCode: 128
      },
      status:
        "fatal: second unavailable\nTo first\n*\t<oid>^{object}:refs/tags/v178\t[new tag]\nDone"
    },
    {
      label: "a rejection reported on stderr",
      spec: {
        stderrChunks: [
          " ! [rejected]        v178 -> v178 (already exists)\nerror: failed to push some refs to 'github'\n"
        ],
        exitCode: 1
      } as ProcessSpec,
      status:
        " ! [rejected]        v178 -> v178 (already exists)\nerror: failed to push some refs to 'github'"
    },
    { label: "a failure without any output", spec: { exitCode: 1 } as ProcessSpec, status: "" },
    {
      label: "a spawn error event",
      spec: { emitError: true } as ProcessSpec,
      status: "spawn error"
    }
  ])("reports $label as the push status (TC-880)", async ({ spec, status }) => {
    // Given: the push process ends as described
    gitResponds(spec);

    // When: the verified tag object is pushed
    const result = await ds.pushTag(REPO, "v178", "github", OID_40);

    // Then: success requires confirmation for this tag. A silent nonzero exit stays empty.
    expect(result).toEqual(status);
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(spawnMock).toHaveBeenCalledWith(
      "git",
      [
        "push",
        "--porcelain",
        "--no-follow-tags",
        "--",
        "github",
        `${OID_40}^{object}:refs/tags/v178`,
        "^*/refs/tags/v178",
        "^refs/remotes/refs/tags/v178/HEAD"
      ],
      SPAWN_OPTS
    );
  });
});
