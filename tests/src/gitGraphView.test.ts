import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  postMessage: vi.fn(),
  applyStash: vi.fn(),
  popStash: vi.fn(),
  dropStash: vi.fn(),
  branchFromStash: vi.fn(),
  pushStash: vi.fn(),
  resetUncommitted: vi.fn(),
  cleanUntrackedFiles: vi.fn(),
  getCommitComparison: vi.fn(),
  createBranch: vi.fn(),
  checkoutBranch: vi.fn(),
  deleteRemoteBranch: vi.fn(),
  rebaseBranch: vi.fn(),
  deleteBranch: vi.fn(),
  getBranchCleanup: vi.fn(),
  getFileHistory: vi.fn(),
  getCommits: vi.fn(),
  getNextHistoryPage: vi.fn(),
  executeCommand: vi.fn(),
  getExtension: vi.fn(),
  encodeDiffDocUri: vi.fn(),
  historicalImageUri: vi.fn(),
  captureSavedFile: vi.fn(),
  releaseSavedFile: vi.fn(),
  mute: vi.fn(),
  unmute: vi.fn(),
  getRepos: vi.fn(),
  mergeBranch: vi.fn(),
  mergeCommit: vi.fn(),
  cherrypickCommit: vi.fn(),
  addWorktree: vi.fn(),
  removeWorktree: vi.fn(),
  createTerminal: vi.fn(),
  terminalShow: vi.fn(),
  repoFileWatcherStart: vi.fn(),
  repoFileWatcherStop: vi.fn(),
  addTag: vi.fn(),
  resolveRefToHash: vi.fn(),
  reveal: vi.fn(),
  retainContextWhenHidden: vi.fn((): boolean => true),
  panelDisposeHandler: null as (() => void) | null,
  panelViewStateHandler: null as (() => void) | null,
  configChangeHandler: {
    current: null as
      | ((event: { affectsConfiguration: (section: string) => boolean }) => void)
      | null
  },
  messageHandler: { current: null as ((msg: unknown) => Promise<void>) | null },
  watcherCallback: { current: null as (() => void) | null }
}));

vi.mock("vscode", () => ({
  window: {
    createQuickPick: vi.fn(() => ({
      show: vi.fn(),
      dispose: vi.fn(),
      onDidHide: vi.fn(() => ({ dispose: vi.fn() }))
    })),
    createWebviewPanel: vi.fn(() => ({
      webview: {
        onDidReceiveMessage: vi.fn((handler: (msg: unknown) => Promise<void>) => {
          mocks.messageHandler.current = handler;
        }),
        postMessage: mocks.postMessage,
        asWebviewUri: vi.fn((uri: unknown) => uri),
        cspSource: "test-csp",
        html: ""
      },
      onDidDispose: vi.fn((handler: () => void) => {
        mocks.panelDisposeHandler = handler;
      }),
      onDidChangeViewState: vi.fn((handler: () => void) => {
        mocks.panelViewStateHandler = handler;
      }),
      reveal: mocks.reveal,
      visible: true,
      iconPath: null,
      dispose: vi.fn()
    })),
    activeTextEditor: undefined,
    state: { focused: true },
    showInformationMessage: vi.fn(),
    onDidChangeActiveTextEditor: vi.fn(() => ({ dispose: vi.fn() })),
    onDidChangeWindowState: vi.fn(() => ({ dispose: vi.fn() })),
    tabGroups: {
      activeTabGroup: { activeTab: null },
      onDidChangeTabs: vi.fn(() => ({ dispose: vi.fn() })),
      onDidChangeTabGroups: vi.fn(() => ({ dispose: vi.fn() }))
    },
    createTerminal: mocks.createTerminal
  },
  Uri: class MockUri {
    static file = vi.fn((fsPath: string) => new MockUri(fsPath));
    constructor(
      readonly fsPath: string,
      readonly scheme = "file",
      readonly authority = ""
    ) {}
    get path() {
      return this.fsPath;
    }
    with(change: { scheme?: string; authority?: string }) {
      return new MockUri(
        this.fsPath,
        change.scheme ?? this.scheme,
        change.authority ?? this.authority
      );
    }
    toString() {
      return this.fsPath;
    }
  },
  env: { remoteName: "ssh" },
  ExtensionKind: { Workspace: 2 },
  ViewColumn: { One: 1 },
  commands: { executeCommand: mocks.executeCommand },
  extensions: { getExtension: mocks.getExtension },
  workspace: {
    onDidChangeWorkspaceFolders: vi.fn(() => ({ dispose: vi.fn() })),
    onDidChangeConfiguration: vi.fn(
      (handler: (event: { affectsConfiguration: (section: string) => boolean }) => void) => {
        mocks.configChangeHandler.current = handler;
        return { dispose: vi.fn() };
      }
    )
  }
}));

vi.mock("node:crypto", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:crypto")>()),
  randomBytes: vi.fn(() => ({ toString: () => "test-nonce" }))
}));

vi.mock("../../src/config", () => ({
  getConfig: vi.fn(() => ({
    gitPath: () => "git",
    dateType: () => "Author Date",
    showUncommittedChanges: () => false,
    tabIconColourTheme: () => "colour",
    dateFormat: () => "Date & Time",
    fetchAvatars: () => false,
    graphColours: () => ["#0085d9"],
    graphStyle: () => "rounded",
    initialLoadCommits: () => 300,
    maxDepthOfRepoSearch: () => 1,
    keyboardShortcutFind: () => "f",
    keyboardShortcutRefresh: () => "r",
    keyboardShortcutScrollToHead: () => "h",
    keyboardShortcutScrollToStash: () => "s",
    loadMoreCommits: () => 100,
    loadMoreCommitsAutomatically: () => true,
    muteCommitsMergeCommits: () => true,
    muteCommitsNotAncestorsOfHead: () => false,
    commitOrdering: () => "date",
    retainContextWhenHidden: mocks.retainContextWhenHidden,
    showCurrentBranchByDefault: () => false,
    showRecentActions: () => true,
    dialogDefaults: () => ({
      merge: { noFastForward: true, squashCommits: false, noCommit: false },
      cherryPick: { recordOrigin: false, noCommit: false },
      stashUncommittedChanges: { includeUntracked: false },
      createWorktree: { openTerminal: true },
      removeWorktree: { deleteBranch: true }
    }),
    worktreePathTemplate: () => `${"$"}{repoPath}/../${"$"}{repoName}-${"$"}{branch}`
  }))
}));

vi.mock("../../src/i18n", () => ({
  getLocale: vi.fn(() => "en"),
  loadWebviewMessages: vi.fn(async () => ({ "toolbar.showAll": "Show All" })),
  t: vi.fn((message: string, ...args: unknown[]) =>
    args.length === 0
      ? message
      : message.replace(/\{(\d+)\}/g, (_match, index) => String(args[Number(index)] ?? ""))
  )
}));

vi.mock("../../src/repoFileWatcher", () => {
  function MockRepoFileWatcher(callback: () => void) {
    mocks.watcherCallback.current = callback;
    return {
      mute: mocks.mute,
      unmute: mocks.unmute,
      start: mocks.repoFileWatcherStart,
      stop: mocks.repoFileWatcherStop
    };
  }
  return { RepoFileWatcher: MockRepoFileWatcher };
});

vi.mock("../../src/diffDocProvider", () => ({
  encodeDiffDocUri: mocks.encodeDiffDocUri
}));

vi.mock("../../src/historicalImageFileSystem", () => ({
  historicalImageUri: mocks.historicalImageUri
}));

vi.mock("../../src/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/utils")>()),
  abbrevCommit: vi.fn((h: string) => h.substring(0, 8)),
  copyToClipboard: vi.fn(),
  getPathFromUri: vi.fn((uri: { fsPath: string }) => uri.fsPath)
}));

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve as resolvePath } from "node:path";

import { JSDOM } from "jsdom";
import * as vscode from "vscode";

import type { AvatarManager } from "../../src/avatarManager";
import type { DataSource } from "../../src/dataSource";
import type { ExtensionState } from "../../src/extensionState";
import { GitKeizuView } from "../../src/gitGraphView";
import { RepoManager } from "../../src/repoManager";
import type { SavedDiffFileSystem } from "../../src/savedDiffFileSystem";
import type { StatusBarItem } from "../../src/statusBarItem";
import { type RequestViewDiff, UNCOMMITTED_CHANGES_HASH } from "../../src/types";
import { windowsDriveDirectories } from "../../src/worktreePath";

const TEST_REPO = "/test/repo";
const savedDiffs = {
  capture: mocks.captureSavedFile,
  editorUri: (uri: vscode.Uri) => uri,
  release: mocks.releaseSavedFile
} as unknown as SavedDiffFileSystem;

/** Pick out the responses of a single command from every message posted to the webview. */
function sentMessages(command: string): { command: string }[] {
  return mocks.postMessage.mock.calls
    .map((call) => call[0] as { command: string })
    .filter((message) => message.command === command);
}

describe("GitKeizuView stash message routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.applyStash.mockResolvedValue(null);
    mocks.popStash.mockResolvedValue(null);
    mocks.dropStash.mockResolvedValue(null);
    mocks.branchFromStash.mockResolvedValue(null);
    mocks.pushStash.mockResolvedValue(null);
    mocks.resetUncommitted.mockResolvedValue(null);
    mocks.cleanUntrackedFiles.mockResolvedValue(null);
    mocks.getCommitComparison.mockResolvedValue(null);
    mocks.executeCommand.mockResolvedValue(undefined);
    mocks.encodeDiffDocUri.mockImplementation(
      (_repo: string, filePath: string, commit: string) => ({
        toString: () => `git-keizu:${filePath}?commit=${commit}`
      })
    );

    const mockDataSource = {
      applyStash: mocks.applyStash,
      popStash: mocks.popStash,
      dropStash: mocks.dropStash,
      branchFromStash: mocks.branchFromStash,
      pushStash: mocks.pushStash,
      resetUncommitted: mocks.resetUncommitted,
      cleanUntrackedFiles: mocks.cleanUntrackedFiles,
      getCommitComparison: mocks.getCommitComparison
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("routes applyStash message to DataSource.applyStash (TC-001)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    // When: RequestApplyStash message is received
    await mocks.messageHandler.current!({
      command: "applyStash",
      repo: TEST_REPO,
      selector: "stash@{0}",
      reinstateIndex: true
    });

    // Then: DataSource.applyStash is called with correct arguments
    expect(mocks.applyStash).toHaveBeenCalledTimes(1);
    expect(mocks.applyStash).toHaveBeenCalledWith(TEST_REPO, "stash@{0}", true);
    expect(mocks.mute).toHaveBeenCalled();
    expect(mocks.unmute).toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "applyStash",
      status: null
    });
  });

  it("routes popStash message to DataSource.popStash (TC-002)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    // When: RequestPopStash message is received
    await mocks.messageHandler.current!({
      command: "popStash",
      repo: TEST_REPO,
      selector: "stash@{1}",
      reinstateIndex: false
    });

    // Then: DataSource.popStash is called with correct arguments
    expect(mocks.popStash).toHaveBeenCalledTimes(1);
    expect(mocks.popStash).toHaveBeenCalledWith(TEST_REPO, "stash@{1}", false);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "popStash",
      status: null
    });
  });

  it("routes dropStash message to DataSource.dropStash (TC-003)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    // When: RequestDropStash message is received
    await mocks.messageHandler.current!({
      command: "dropStash",
      repo: TEST_REPO,
      selector: "stash@{2}"
    });

    // Then: DataSource.dropStash is called with correct arguments
    expect(mocks.dropStash).toHaveBeenCalledTimes(1);
    expect(mocks.dropStash).toHaveBeenCalledWith(TEST_REPO, "stash@{2}");
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "dropStash",
      status: null
    });
  });

  it("routes branchFromStash message to DataSource.branchFromStash (TC-004)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    // When: RequestBranchFromStash message is received
    await mocks.messageHandler.current!({
      command: "branchFromStash",
      repo: TEST_REPO,
      branchName: "my-feature",
      selector: "stash@{0}"
    });

    // Then: DataSource.branchFromStash is called with correct arguments
    expect(mocks.branchFromStash).toHaveBeenCalledTimes(1);
    expect(mocks.branchFromStash).toHaveBeenCalledWith(TEST_REPO, "my-feature", "stash@{0}");
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "branchFromStash",
      status: null
    });
  });

  it("routes pushStash message to DataSource.pushStash (TC-005)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    // When: RequestPushStash message is received
    await mocks.messageHandler.current!({
      command: "pushStash",
      repo: TEST_REPO,
      message: "WIP changes",
      includeUntracked: true
    });

    // Then: DataSource.pushStash is called with correct arguments
    expect(mocks.pushStash).toHaveBeenCalledTimes(1);
    expect(mocks.pushStash).toHaveBeenCalledWith(TEST_REPO, "WIP changes", true);
    expect(mocks.mute).toHaveBeenCalled();
    expect(mocks.unmute).toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "pushStash",
      status: null
    });
  });

  it("routes resetUncommitted message to DataSource.resetUncommitted (TC-006)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    // When: RequestResetUncommitted message is received
    await mocks.messageHandler.current!({
      command: "resetUncommitted",
      repo: TEST_REPO,
      mode: "mixed"
    });

    // Then: DataSource.resetUncommitted is called with correct arguments
    expect(mocks.resetUncommitted).toHaveBeenCalledTimes(1);
    expect(mocks.resetUncommitted).toHaveBeenCalledWith(TEST_REPO, "mixed");
    expect(mocks.mute).toHaveBeenCalled();
    expect(mocks.unmute).toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "resetUncommitted",
      status: null
    });
  });

  it("routes cleanUntrackedFiles message to DataSource.cleanUntrackedFiles (TC-007)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    // When: RequestCleanUntrackedFiles message is received
    await mocks.messageHandler.current!({
      command: "cleanUntrackedFiles",
      repo: TEST_REPO,
      directories: true
    });

    // Then: DataSource.cleanUntrackedFiles is called with correct arguments
    expect(mocks.cleanUntrackedFiles).toHaveBeenCalledTimes(1);
    expect(mocks.cleanUntrackedFiles).toHaveBeenCalledWith(TEST_REPO, true);
    expect(mocks.mute).toHaveBeenCalled();
    expect(mocks.unmute).toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "cleanUntrackedFiles",
      status: null
    });
  });
});

describe("GitKeizuView compareCommits message routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.getCommitComparison.mockResolvedValue(null);
    mocks.executeCommand.mockResolvedValue(undefined);
    mocks.encodeDiffDocUri.mockImplementation(
      (_repo: string, filePath: string, commit: string) => ({
        toString: () => `git-keizu:${filePath}?commit=${commit}`
      })
    );

    const mockDataSource = {
      applyStash: mocks.applyStash,
      popStash: mocks.popStash,
      dropStash: mocks.dropStash,
      branchFromStash: mocks.branchFromStash,
      pushStash: mocks.pushStash,
      resetUncommitted: mocks.resetUncommitted,
      cleanUntrackedFiles: mocks.cleanUntrackedFiles,
      getCommitComparison: mocks.getCommitComparison
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("routes compareCommits message to DataSource.getCommitComparison with correct args (TC-008)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    const fromHash = "abc1234567890abcdef1234567890abcdef123456";
    const toHash = "def4567890abcdef1234567890abcdef12345678";

    // When: RequestCompareCommits message is received
    await mocks.messageHandler.current!({
      command: "compareCommits",
      requestId: "compare-args",
      repo: TEST_REPO,
      fromHash,
      toHash
    });

    // Then: DataSource.getCommitComparison is called with repo, fromHash, toHash
    expect(mocks.getCommitComparison).toHaveBeenCalledTimes(1);
    expect(mocks.getCommitComparison).toHaveBeenCalledWith(TEST_REPO, fromHash, toHash);
  });

  it("returns ResponseCompareCommits with fileChanges when comparison succeeds (TC-009)", async () => {
    // Given: getCommitComparison returns a file change array
    const fromHash = "abc1234567890abcdef1234567890abcdef123456";
    const toHash = "def4567890abcdef1234567890abcdef12345678";
    const fileChanges = [
      {
        oldFilePath: "src/file.ts",
        newFilePath: "src/file.ts",
        type: "M" as const,
        additions: 10,
        deletions: 5
      }
    ];
    mocks.getCommitComparison.mockResolvedValue(fileChanges);

    // When: RequestCompareCommits message is received
    await mocks.messageHandler.current!({
      command: "compareCommits",
      requestId: "compare-success",
      repo: TEST_REPO,
      fromHash,
      toHash
    });

    // Then: ResponseCompareCommits is sent with correct fileChanges, fromHash, toHash
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "compareCommits",
      requestId: "compare-success",
      fileChanges,
      fromHash,
      toHash
    });
  });

  it("returns ResponseCompareCommits with null fileChanges when comparison fails (TC-010)", async () => {
    // Given: getCommitComparison returns null (error case)
    const fromHash = "abc1234567890abcdef1234567890abcdef123456";
    const toHash = "def4567890abcdef1234567890abcdef12345678";
    mocks.getCommitComparison.mockResolvedValue(null);

    // When: RequestCompareCommits message is received
    await mocks.messageHandler.current!({
      command: "compareCommits",
      requestId: "compare-error",
      repo: TEST_REPO,
      fromHash,
      toHash
    });

    // Then: ResponseCompareCommits is sent with null fileChanges
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "compareCommits",
      requestId: "compare-error",
      fileChanges: null,
      fromHash,
      toHash
    });
  });
});

describe("GitKeizuView viewDiff with compareWithHash", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.getCommitComparison.mockResolvedValue(null);
    mocks.executeCommand.mockResolvedValue(undefined);
    mocks.encodeDiffDocUri.mockImplementation(
      (_repo: string, filePath: string, commit: string) => ({
        toString: () => `git-keizu:${filePath}?commit=${commit}`
      })
    );

    const mockDataSource = {
      applyStash: mocks.applyStash,
      popStash: mocks.popStash,
      dropStash: mocks.dropStash,
      branchFromStash: mocks.branchFromStash,
      pushStash: mocks.pushStash,
      resetUncommitted: mocks.resetUncommitted,
      cleanUntrackedFiles: mocks.cleanUntrackedFiles,
      getCommitComparison: mocks.getCommitComparison
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("generates correct URIs for two-commit comparison when compareWithHash is specified (TC-011)", async () => {
    // Given: viewDiff message with compareWithHash
    const commitHash = "abc1234567890abcdef1234567890abcdef123456";
    const compareWithHash = "def4567890abcdef1234567890abcdef12345678";

    // When: RequestViewDiff message with compareWithHash is received
    await mocks.messageHandler.current!({
      command: "viewDiff",
      repo: TEST_REPO,
      commitHash,
      oldFilePath: "src/old.ts",
      newFilePath: "src/new.ts",
      type: "M",
      compareWithHash
    });

    // Then: encodeDiffDocUri is called for both left (fromHash) and right (compareWithHash) URIs
    expect(mocks.encodeDiffDocUri).toHaveBeenCalledTimes(2);
    expect(mocks.encodeDiffDocUri).toHaveBeenCalledWith(TEST_REPO, "src/old.ts", commitHash);
    expect(mocks.encodeDiffDocUri).toHaveBeenCalledWith(TEST_REPO, "src/new.ts", compareWithHash);

    // Then: vscode.diff command is executed with the generated URIs
    expect(mocks.executeCommand).toHaveBeenCalledTimes(1);
    expect(mocks.executeCommand).toHaveBeenCalledWith(
      "vscode.diff",
      expect.objectContaining({ toString: expect.any(Function) }),
      expect.objectContaining({ toString: expect.any(Function) }),
      expect.stringContaining("↔"),
      { preview: true }
    );

    // Then: Response indicates success
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "viewDiff",
      success: true
    });
  });

  it("maintains existing behavior when compareWithHash is not specified (TC-012)", async () => {
    // Given: viewDiff message without compareWithHash (standard parent comparison)
    const commitHash = "abc1234567890abcdef1234567890abcdef123456";

    // When: RequestViewDiff message without compareWithHash is received
    await mocks.messageHandler.current!({
      command: "viewDiff",
      repo: TEST_REPO,
      commitHash,
      oldFilePath: "src/file.ts",
      newFilePath: "src/file.ts",
      type: "M"
    });

    // Then: encodeDiffDocUri is called with commitHash^ and commitHash (parent comparison)
    expect(mocks.encodeDiffDocUri).toHaveBeenCalledTimes(2);
    expect(mocks.encodeDiffDocUri).toHaveBeenCalledWith(TEST_REPO, "src/file.ts", `${commitHash}^`);
    expect(mocks.encodeDiffDocUri).toHaveBeenCalledWith(TEST_REPO, "src/file.ts", commitHash);

    // Then: Response indicates success
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "viewDiff",
      success: true
    });
  });
});

// S30: pull メッセージルーティングの維持
// @see docs/testing/perspectives/src/gitGraphView-test/01-message-routing-03.md
describe("GitKeizuView pull message routing", () => {
  const pullMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    pullMock.mockResolvedValue(null);

    const mockDataSource = {
      applyStash: mocks.applyStash,
      popStash: mocks.popStash,
      dropStash: mocks.dropStash,
      branchFromStash: mocks.branchFromStash,
      pushStash: mocks.pushStash,
      resetUncommitted: mocks.resetUncommitted,
      cleanUntrackedFiles: mocks.cleanUntrackedFiles,
      getCommitComparison: mocks.getCommitComparison,
      pull: pullMock
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("routes pull message to DataSource.pull and returns ResponsePull (TC-132)", async () => {
    // Case: TC-132
    // Given: GitKeizuView instance with mocked DataSource
    // When: RequestPull message is received
    await mocks.messageHandler.current!({
      command: "pull",
      repo: TEST_REPO
    });

    // Then: DataSource.pull is called with correct repo and one ResponsePull is sent
    expect(pullMock).toHaveBeenCalledTimes(1);
    expect(pullMock).toHaveBeenCalledWith(TEST_REPO);
    expect(sentMessages("pull")).toEqual([{ command: "pull", status: null }]);
  });
});

// S31: 二段階 Push の phase orchestration（Response への repo 同梱）
// @see docs/testing/perspectives/src/gitGraphView-test/01-message-routing-03.md
describe("GitKeizuView two-phase push orchestration", () => {
  const OTHER_REPO = "/test/other-repo";
  const preparePushMock = vi.fn();
  const getRemotesMock = vi.fn();
  const pushToUpstreamMock = vi.fn();
  const pushWithUpstreamMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo", [OTHER_REPO]: "Other Repo" });
    pushToUpstreamMock.mockResolvedValue(null);
    pushWithUpstreamMock.mockResolvedValue(null);

    const mockDataSource = {
      preparePush: preparePushMock,
      getRemotes: getRemotesMock,
      pushToUpstream: pushToUpstreamMock,
      pushWithUpstream: pushWithUpstreamMock
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  function sendInitialPush(operationId = "op-1", repo = TEST_REPO) {
    return mocks.messageHandler.current!({
      command: "push",
      repo,
      operationId,
      selectedRemote: null
    });
  }

  function sendSelectedPush(selectedRemote: string, operationId = "op-1") {
    return mocks.messageHandler.current!({
      command: "push",
      repo: TEST_REPO,
      operationId,
      selectedRemote
    });
  }

  it("pushes to the configured upstream without asking for a remote (TC-133)", async () => {
    // Case: TC-133
    // Given: preparePush resolves an upstream target
    preparePushMock.mockResolvedValue({
      kind: "upstream",
      target: {
        remoteName: "upstream",
        localBranchName: "feature/local",
        upstreamBranchName: "main"
      }
    });

    // When: the initial push request is handled
    await sendInitialPush();

    // Then: the push runs immediately and only a completed response carrying the repo is sent
    expect(pushToUpstreamMock).toHaveBeenCalledTimes(1);
    expect(pushToUpstreamMock).toHaveBeenCalledWith(TEST_REPO, {
      remoteName: "upstream",
      localBranchName: "feature/local",
      upstreamBranchName: "main"
    });
    expect(sentMessages("push")).toEqual([
      {
        command: "push",
        repo: TEST_REPO,
        operationId: "op-1",
        phase: "completed",
        status: null
      }
    ]);
  });

  it("asks for a remote instead of pushing when no upstream is configured (TC-134)", async () => {
    // Case: TC-134
    // Given: preparePush returns the registered remotes
    preparePushMock.mockResolvedValue({ kind: "selectRemote", remotes: ["origin", "upstream"] });

    // When: the initial push request is handled
    await sendInitialPush();

    // Then: a selection response carrying the repo is sent and nothing is pushed
    expect(sentMessages("push")).toEqual([
      {
        command: "push",
        repo: TEST_REPO,
        operationId: "op-1",
        phase: "selectRemote",
        remotes: ["origin", "upstream"],
        defaultRemote: "origin"
      }
    ]);
    expect(pushToUpstreamMock).toHaveBeenCalledTimes(0);
    expect(pushWithUpstreamMock).toHaveBeenCalledTimes(0);
  });

  it("defaults to the first remote when origin is not registered (TC-135)", async () => {
    // Case: TC-135
    // Given: preparePush returns remotes that do not include origin
    preparePushMock.mockResolvedValue({ kind: "selectRemote", remotes: ["alpha", "zeta"] });

    // When: the initial push request is handled
    await sendInitialPush();

    // Then: the ascending first entry becomes the default
    expect(sentMessages("push")).toEqual([
      {
        command: "push",
        repo: TEST_REPO,
        operationId: "op-1",
        phase: "selectRemote",
        remotes: ["alpha", "zeta"],
        defaultRemote: "alpha"
      }
    ]);
  });

  it("sends the noRemotes phase for an empty remote list (TC-136)", async () => {
    // Case: TC-136
    // Given: preparePush returns no remotes
    preparePushMock.mockResolvedValue({ kind: "selectRemote", remotes: [] });

    // When: the initial push request is handled
    await sendInitialPush();

    // Then: the dedicated phase carrying the repo is sent and nothing is pushed
    expect(sentMessages("push")).toEqual([
      { command: "push", repo: TEST_REPO, operationId: "op-1", phase: "noRemotes" }
    ]);
    expect(pushToUpstreamMock).toHaveBeenCalledTimes(0);
    expect(pushWithUpstreamMock).toHaveBeenCalledTimes(0);
  });

  it("maps a preparation error onto the completed phase (TC-137)", async () => {
    // Case: TC-137
    // Given: preparePush fails to read the repository
    preparePushMock.mockResolvedValue({ kind: "error", status: "fatal: remote fail" });

    // When: the initial push request is handled
    await sendInitialPush();

    // Then: the error is reported as a completed status, not as a selection
    expect(sentMessages("push")).toEqual([
      {
        command: "push",
        repo: TEST_REPO,
        operationId: "op-1",
        phase: "completed",
        status: "fatal: remote fail"
      }
    ]);
  });

  it("pushes to the selected remote after re-checking the remote list (TC-138)", async () => {
    // Case: TC-138
    // Given: the selected remote is still registered
    getRemotesMock.mockResolvedValue(["origin", "upstream"]);

    // When: the follow-up push request is handled
    await sendSelectedPush("origin");

    // Then: the push runs once and the completed response carries the same repo and operation id
    expect(pushWithUpstreamMock).toHaveBeenCalledTimes(1);
    expect(pushWithUpstreamMock).toHaveBeenCalledWith(TEST_REPO, "origin");
    expect(sentMessages("push")).toEqual([
      {
        command: "push",
        repo: TEST_REPO,
        operationId: "op-1",
        phase: "completed",
        status: null
      }
    ]);
  });

  it("refuses a remote that is not in the current list (TC-139)", async () => {
    // Case: TC-139
    // Given: the selected remote is absent from the re-queried list
    getRemotesMock.mockResolvedValue(["origin"]);

    // When: the follow-up push request is handled
    await sendSelectedPush("evil");

    // Then: nothing is pushed and a non-null status is reported
    expect(pushWithUpstreamMock).toHaveBeenCalledTimes(0);
    const responses = sentMessages("push") as { phase: string; status: string | null }[];
    expect(responses).toHaveLength(1);
    expect(responses[0].phase).toBe("completed");
    expect(responses[0].status).toBe("The selected remote is not registered in this repository.");
  });

  it("refuses to push when the remote list cannot be read (TC-140)", async () => {
    // Case: TC-140
    // Given: the remote lookup fails
    getRemotesMock.mockResolvedValue(null);

    // When: the follow-up push request is handled
    await sendSelectedPush("origin");

    // Then: nothing is pushed and a non-null status is reported
    expect(pushWithUpstreamMock).toHaveBeenCalledTimes(0);
    const responses = sentMessages("push") as { phase: string; status: string | null }[];
    expect(responses).toHaveLength(1);
    expect(responses[0].phase).toBe("completed");
    expect(responses[0].status).toBe("Unable to read the remotes of this repository.");
  });

  it("refuses to push when the re-queried remote list is empty (TC-141)", async () => {
    // Case: TC-141
    // Given: the repository no longer has any remote
    getRemotesMock.mockResolvedValue([]);

    // When: the follow-up push request is handled
    await sendSelectedPush("origin");

    // Then: nothing is pushed and a non-null status is reported
    expect(pushWithUpstreamMock).toHaveBeenCalledTimes(0);
    const responses = sentMessages("push") as { phase: string; status: string | null }[];
    expect(responses).toHaveLength(1);
    expect(responses[0].phase).toBe("completed");
    expect(responses[0].status).toBe("The selected remote is not registered in this repository.");
  });

  it("refuses an unsafe remote name before re-querying (TC-142)", async () => {
    // Case: TC-142
    // Given: the selected remote name looks like a git option
    getRemotesMock.mockResolvedValue(["origin"]);

    // When: the follow-up push request is handled
    await sendSelectedPush("-evil");

    // Then: nothing is pushed and a non-null status is reported
    expect(pushWithUpstreamMock).toHaveBeenCalledTimes(0);
    const responses = sentMessages("push") as { phase: string; status: string | null }[];
    expect(responses).toHaveLength(1);
    expect(responses[0].phase).toBe("completed");
    expect(responses[0].status).toBe("Invalid remote name.");
  });

  it("keeps each response correlated with its own operation id (TC-143)", async () => {
    // Case: TC-143
    // Given: two consecutive operations on the same repository that take different branches
    preparePushMock
      .mockResolvedValueOnce({ kind: "selectRemote", remotes: ["origin"] })
      .mockResolvedValueOnce({
        kind: "upstream",
        target: {
          remoteName: "origin",
          localBranchName: "main",
          upstreamBranchName: "main"
        }
      });

    // When: both initial requests are handled in order
    await sendInitialPush("op-1");
    await sendInitialPush("op-2");

    // Then: no shared state overwrites the correlation ids
    const operationIds = (sentMessages("push") as { operationId: string }[]).map(
      (response) => response.operationId
    );
    expect(operationIds).toEqual(["op-1", "op-2"]);
  });

  it("passes a failing push status through to the webview (TC-144)", async () => {
    // Case: TC-144
    // Given: the push itself is rejected by git
    getRemotesMock.mockResolvedValue(["origin"]);
    pushWithUpstreamMock.mockResolvedValue("fatal: rejected");

    // When: the follow-up push request is handled
    await sendSelectedPush("origin");

    // Then: the git error is reported unchanged alongside the repo
    expect(sentMessages("push")).toEqual([
      {
        command: "push",
        repo: TEST_REPO,
        operationId: "op-1",
        phase: "completed",
        status: "fatal: rejected"
      }
    ]);
  });

  it("keeps each response correlated with its own repository (TC-145)", async () => {
    // Case: TC-145
    // Given: two consecutive operations on different repositories that take different branches
    preparePushMock
      .mockResolvedValueOnce({ kind: "selectRemote", remotes: ["origin"] })
      .mockResolvedValueOnce({
        kind: "upstream",
        target: {
          remoteName: "origin",
          localBranchName: "main",
          upstreamBranchName: "main"
        }
      });

    // When: the requests of both repositories are handled in order
    await sendInitialPush("op-1", TEST_REPO);
    await sendInitialPush("op-2", OTHER_REPO);

    // Then: no shared state overwrites the repository of either response
    const repos = (sentMessages("push") as { repo: string }[]).map((response) => response.repo);
    expect(repos).toEqual([TEST_REPO, OTHER_REPO]);
  });
});

// S32: checkout remote target の中継と 5 kind Response 写像
// @see docs/testing/perspectives/src/gitGraphView-test/01-message-routing-03.md
describe("GitKeizuView checkoutBranch response mapping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });

    const mockDataSource = {
      checkoutBranch: mocks.checkoutBranch
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  function sendCheckoutBranch() {
    return mocks.messageHandler.current!({
      command: "checkoutBranch",
      repo: TEST_REPO,
      branchName: "main",
      remoteBranch: { remoteName: "origin", branchName: "main" }
    });
  }

  it("forwards a structured target and completed response unchanged (TC-146)", async () => {
    // Case: TC-146
    // Given: DataSource succeeds for a structured origin/main target
    mocks.checkoutBranch.mockResolvedValue({ kind: "completed", status: null });

    // When: the checkoutBranch message is handled
    await sendCheckoutBranch();

    // Then: the request object and completed response are each forwarded once
    expect(mocks.checkoutBranch).toHaveBeenCalledTimes(1);
    expect(mocks.checkoutBranch).toHaveBeenCalledWith(TEST_REPO, "main", {
      remoteName: "origin",
      branchName: "main"
    });
    expect(sentMessages("checkoutBranch")).toEqual([
      { command: "checkoutBranch", kind: "completed", status: null }
    ]);
  });

  it("forwards the branchExists kind without a status field (TC-147)", async () => {
    // Case: TC-147
    // Given: DataSource refuses to move an existing branch
    mocks.checkoutBranch.mockResolvedValue({ kind: "branchExists" });

    // When: the checkoutBranch message is handled
    await sendCheckoutBranch();

    // Then: the response carries only the kind
    expect(sentMessages("checkoutBranch")).toEqual([
      { command: "checkoutBranch", kind: "branchExists" }
    ]);
  });

  it("forwards the invalidRef kind (TC-148)", async () => {
    // Case: TC-148
    // Given: DataSource rejects the ref name
    mocks.checkoutBranch.mockResolvedValue({ kind: "invalidRef" });

    // When: the checkoutBranch message is handled
    await sendCheckoutBranch();

    // Then: the response carries only the kind
    expect(sentMessages("checkoutBranch")).toEqual([
      { command: "checkoutBranch", kind: "invalidRef" }
    ]);
  });

  it("forwards the remoteNotFound kind without a status field (TC-149)", async () => {
    // Case: TC-149
    // Given: DataSource cannot find the selected remote
    mocks.checkoutBranch.mockResolvedValue({ kind: "remoteNotFound" });

    // When: the checkoutBranch message is handled
    await sendCheckoutBranch();

    // Then: the response carries no status field
    expect(sentMessages("checkoutBranch")).toEqual([
      { command: "checkoutBranch", kind: "remoteNotFound" }
    ]);
  });

  it("forwards pullFailed with its status (TC-150)", async () => {
    // Case: TC-150
    // Given: checkout succeeds but DataSource reports a pull conflict
    mocks.checkoutBranch.mockResolvedValue({ kind: "pullFailed", status: "CONFLICT" });

    // When: the checkoutBranch message is handled
    await sendCheckoutBranch();

    // Then: pullFailed remains distinct and preserves its status
    expect(sentMessages("checkoutBranch")).toEqual([
      { command: "checkoutBranch", kind: "pullFailed", status: "CONFLICT" }
    ]);
  });

  it("forwards a failing checkout with its git message (TC-151)", async () => {
    // Case: TC-151
    // Given: DataSource reports a git failure
    mocks.checkoutBranch.mockResolvedValue({ kind: "completed", status: "fatal: pathspec" });

    // When: the checkoutBranch message is handled
    await sendCheckoutBranch();

    // Then: the git message is preserved in the response
    expect(sentMessages("checkoutBranch")).toEqual([
      { command: "checkoutBranch", kind: "completed", status: "fatal: pathspec" }
    ]);
  });
});

describe("GitKeizuView createOrShow registration await (S36)", () => {
  const SCM_REPO = "/scm/repo/path";
  const SIBLING_REPO = "/scm/sibling";
  const REGISTER_FAILED_MESSAGE = "register failed";
  const REPO_STATE = { columnWidths: null };

  type Deferred = { promise: Promise<void>; resolve: () => void; reject: (reason: Error) => void };
  type ViewCallback = (repos: Record<string, unknown>, numRepos: number) => void;

  const createWebviewPanelMock = vi.mocked(vscode.window.createWebviewPanel);
  let mockRegisterRepoFromUri: ReturnType<typeof vi.fn>;
  let viewCallback: ViewCallback | null;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;
    mockRegisterRepoFromUri = vi.fn().mockResolvedValue(undefined);
    viewCallback = null;
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  function createDeferred(): Deferred {
    let resolve!: () => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  function readViewState(html: string): {
    repos: Record<string, unknown>;
    lastActiveRepo: string | null;
  } {
    const match = html.match(/var viewState = (.+?);/);
    expect(match).not.toBeNull();
    return JSON.parse(match![1]);
  }

  function createDeps(reposMap: Record<string, unknown> = {}) {
    mocks.getRepos.mockReturnValue(reposMap);
    let lastActiveRepo: string | null = null;
    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => lastActiveRepo),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn((repo: string) => {
        lastActiveRepo = repo;
      })
    } as unknown as ExtensionState;
    const mockDataSource = {} as unknown as DataSource;
    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;
    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn((callback: ViewCallback) => {
        viewCallback = callback;
      }),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn(),
      registerRepoFromUri: mockRegisterRepoFromUri
    } as unknown as RepoManager;

    return { mockDataSource, mockExtensionState, mockAvatarManager, mockRepoManager };
  }

  function show(deps: ReturnType<typeof createDeps>, rootUri?: import("vscode").Uri) {
    return GitKeizuView.createOrShow(
      "/test/extension",
      deps.mockDataSource,
      deps.mockExtensionState,
      deps.mockAvatarManager,
      deps.mockRepoManager,
      savedDiffs,
      rootUri
    );
  }

  // @see docs/testing/perspectives/src/gitGraphView-test/06-file-history-01.md
  describe("worktree history invocation ownership", () => {
    const file = { repo: SCM_REPO, originHash: "a".repeat(40), filePath: "x.ts", branchRef: null };
    const rows = [
      {
        hash: file.originHash,
        historicalPath: file.filePath,
        oldFilePath: file.filePath,
        newFilePath: file.filePath,
        isMerge: false,
        type: "A",
        parentHashes: []
      }
    ];
    const ctx = {
      extensionPath: "/extension",
      extension: { extensionKind: 2 },
      extensionUri: { scheme: "vscode-remote", authority: "ssh+mine" }
    } as vscode.ExtensionContext;
    let deps: ReturnType<typeof createDeps>;
    const data = {
      resolveWorktreeFile: vi.fn(),
      getCommits: vi.fn(),
      getFileHistory: vi.fn(),
      getBranches: vi.fn(),
      getRepositoryStateWatchPaths: vi.fn(),
      probeFileHistory: vi.fn(),
      materializeFileHistory: vi.fn()
    };
    const ok = { kind: "ok", file };
    const query = {
      repo: SCM_REPO,
      branches: [],
      authors: [],
      showRemoteBranches: true,
      extraStarts: [],
      commitOrdering: "date"
    };
    const probeInput = { query, depth: 300, appliedRows: null, prefix: null };
    const read = (resource: unknown = vscode.Uri.file(`${SCM_REPO}/x.ts`)) =>
      GitKeizuView.showFileHistory(
        () => resource,
        ctx,
        deps.mockDataSource,
        deps.mockExtensionState,
        deps.mockAvatarManager,
        deps.mockRepoManager,
        savedDiffs
      );
    function events(command: string): Record<string, unknown>[] {
      return mocks.postMessage.mock.calls.map(([m]) => m).filter((m) => m.command === command);
    }
    function last(command: string) {
      const value = events(command).at(-1);
      if (!value) throw new Error(`Missing ${command}`);
      return value;
    }
    function send(command: string, payload: Record<string, unknown> = {}) {
      return mocks.messageHandler.current!({ ...payload, command });
    }
    async function ready() {
      const panel = createWebviewPanelMock.mock.results.at(-1)!.value;
      await vi.waitFor(() => expect(panel.webview.html).toContain("var viewState"));
      const { viewId } = JSON.parse(panel.webview.html.match(/var viewState = (.+?);/)![1]);
      await send("fileHistoryViewReady", { viewId });
      return viewId as string;
    }
    async function bound() {
      await read();
      await ready();
      const { invocationId, viewId, repo, originHash } = last("beginWorktreeHistory");
      return { invocationId, viewId, repo, originHash };
    }
    beforeEach(() => {
      deps = createDeps({ [SCM_REPO]: REPO_STATE, [SIBLING_REPO]: REPO_STATE });
      Object.assign(deps.mockDataSource, data);
      data.resolveWorktreeFile.mockReset().mockResolvedValue(ok);
      data.getFileHistory.mockReset().mockResolvedValue(rows);
      data.getBranches
        .mockReset()
        .mockResolvedValue({ branches: ["main"], head: "main", error: false });
      data.getRepositoryStateWatchPaths
        .mockReset()
        .mockImplementation(async (repo: string) => [`${repo}/.git`]);
      data.probeFileHistory.mockReset().mockResolvedValue({
        kind: "found",
        query,
        proofId: "proof",
        hash: file.originHash,
        position: null
      });
      data.materializeFileHistory
        .mockReset()
        .mockResolvedValue({ kind: "ready", load: { commits: [] } });
    });
    // Case: TC-436
    it("supersedes the older invocation before it can open or notify", async () => {
      const wait = createDeferred();
      data.resolveWorktreeFile.mockImplementationOnce(async () => {
        await wait.promise;
        throw new Error("old read");
      });
      const older = read(vscode.Uri.file(`${SIBLING_REPO}/x.ts`));
      const signal = data.resolveWorktreeFile.mock.calls[0][1];
      const key = await bound();
      wait.resolve();
      await older;
      await send("worktreeHistoryApplied", key);
      expect(signal.aborted).toBe(true);
      expect(mockRegisterRepoFromUri).toHaveBeenCalledExactlyOnceWith(
        vscode.Uri.file(file.repo),
        data.resolveWorktreeFile.mock.calls[1][1]
      );
      expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();
      expect(data.getFileHistory).toHaveBeenCalledExactlyOnceWith(
        file.repo,
        file.originHash,
        file.filePath,
        expect.any(AbortSignal),
        "worktree"
      );
    });
    // Case: TC-437
    it("assigns a fresh owner even to duplicate and invalid launches", async () => {
      const waits = [createDeferred(), createDeferred()];
      for (const w of waits)
        data.resolveWorktreeFile.mockImplementationOnce(async () => {
          await w.promise;
          return ok;
        });
      const first = read(),
        second = read();
      await read(null);
      for (const w of waits) w.resolve();
      await Promise.all([first, second]);
      const signals = data.resolveWorktreeFile.mock.calls.map((call) => call[1]);
      expect(signals[0]).not.toBe(signals[1]);
      expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
      expect(mockRegisterRepoFromUri).not.toHaveBeenCalled();
      expect(createWebviewPanelMock).not.toHaveBeenCalled();
    });
    // Case: TC-438
    it("reports pre-panel outcomes without opening a graph", async () => {
      for (const [kind, expected] of [
        ["absent", "“x.ts” is absent from this worktree’s HEAD."],
        ["unborn", "This worktree has no HEAD commit yet."],
        ["unsupported", "File history requires a repository with 40-character commit IDs."],
        ["changed", "The worktree checkout changed. Run Show File History again."],
        ["error", "Unable to look up file history in this worktree."],
        ["ineligible", "Choose a file in a Git worktree to show its history."]
      ]) {
        data.resolveWorktreeFile.mockResolvedValueOnce({ kind, filePath: "x.ts" });
        await read();
        expect(vscode.window.showInformationMessage).toHaveBeenLastCalledWith(expected);
      }
      expect(mockRegisterRepoFromUri).not.toHaveBeenCalled();
      expect(createWebviewPanelMock).not.toHaveBeenCalled();
    });
    // Case: TC-438
    it("keeps a hidden graph in the background for an ineligible file", async () => {
      await show(deps);
      await ready();
      const panel = createWebviewPanelMock.mock.results.at(-1)!.value;
      panel.visible = false;
      mocks.panelViewStateHandler!();
      data.resolveWorktreeFile.mockResolvedValueOnce({ kind: "ineligible" });
      await read();
      expect(panel.reveal).not.toHaveBeenCalled();
      expect(createWebviewPanelMock).toHaveBeenCalledOnce();
    });
    // Case: TC-439
    it("checks the exact registered root after registration completes", async () => {
      const waiting = deferNextRegistration();
      const pending = read();
      await vi.waitFor(() => expect(mockRegisterRepoFromUri).toHaveBeenCalledOnce());
      await read(null);
      waiting.resolve();
      await pending;
      mocks.getRepos.mockReturnValue({ [SIBLING_REPO]: REPO_STATE });
      await read();
      expect(createWebviewPanelMock).not.toHaveBeenCalled();
      expect(vscode.window.showInformationMessage).toHaveBeenLastCalledWith(
        "Unable to look up file history in this worktree."
      );
    });
    // Case: TC-440
    it("boots with the ordinary saved repository when superseded before listener readiness", async () => {
      vi.mocked(deps.mockExtensionState.getLastActiveRepo).mockReturnValue(SIBLING_REPO);
      await read();
      const panel = createWebviewPanelMock.mock.results.at(-1)!.value;
      await vi.waitFor(() => expect(panel.webview.html).toContain("var viewState"));
      const state = JSON.parse(panel.webview.html.match(/var viewState = (.+?);/)![1]);
      expect(state).not.toHaveProperty("worktreeHistoryRepo");
      expect(state.lastActiveRepo).toBe(SIBLING_REPO);
      await select(state.viewId, state.lastActiveRepo, 1);
      await read(null);
      await send("fileHistoryViewReady", { viewId: state.viewId });
      expect(events("beginWorktreeHistory")).toHaveLength(0);
      expect(deps.mockExtensionState.setLastActiveRepo).toHaveBeenCalledExactlyOnceWith(
        SIBLING_REPO
      );
      expect(data.getRepositoryStateWatchPaths).toHaveBeenCalledExactlyOnceWith(SIBLING_REPO);
    });
    // Case: TC-440
    it("waits for the target applied graph before walking exactly once", async () => {
      await read();
      expect(events("beginWorktreeHistory")).toEqual([]);
      const viewId = await ready();
      await send("fileHistoryViewReady", { viewId });
      const key = last("beginWorktreeHistory");
      await send("worktreeHistoryApplied", { ...key, repo: SIBLING_REPO });
      expect(data.getFileHistory).not.toHaveBeenCalled();
      await send("worktreeHistoryApplied", key);
      await send("worktreeHistoryApplied", key);
      expect(events("beginWorktreeHistory")).toHaveLength(1);
      expect(events("worktreeHistoryEntries")).toHaveLength(1);
      expect(data.getFileHistory).toHaveBeenCalledOnce();
    });
    // Case: TC-441
    it("reuses ready retained panels without duplicate walks", async () => {
      await show(deps);
      await ready();
      const key = await bound();
      vi.mocked(vscode.window.onDidChangeWindowState).mock.lastCall![0]({
        focused: false,
        active: false
      });
      expect(events("worktreeHistoryFocusLost")).toEqual([
        { command: "worktreeHistoryFocusLost", ...key }
      ]);
      await send("worktreeHistoryApplied", key);
      const panel = createWebviewPanelMock.mock.results.at(-1)!.value;
      panel.visible = false;
      mocks.panelViewStateHandler!();
      panel.visible = true;
      mocks.panelViewStateHandler!();
      await send("worktreeHistoryApplied", key);
      expect(events("beginWorktreeHistory")).toHaveLength(1);
      expect(data.getFileHistory).toHaveBeenCalledOnce();
    });
    // Case: TC-449
    it("binds a hidden launch after a failed visible preflight", async () => {
      await show(deps);
      const viewId = await ready();
      data.resolveWorktreeFile.mockResolvedValueOnce({ kind: "absent", filePath: file.filePath });
      await read();
      const failed = last("armWorktreeHistory");
      const panel = createWebviewPanelMock.mock.results.at(-1)!.value;
      panel.visible = false;
      mocks.panelViewStateHandler!();
      await read();
      expect(events("beginWorktreeHistory")).toEqual([]);
      panel.visible = true;
      mocks.panelViewStateHandler!();
      const key = last("beginWorktreeHistory");
      expect(key).toMatchObject({ viewId, repo: file.repo, file, refresh: true });
      expect(key.invocationId).not.toBe(failed.invocationId);
      const binding = events("armWorktreeHistory").at(-1);
      expect(binding).toEqual({
        command: "armWorktreeHistory",
        viewId,
        invocationId: key.invocationId
      });
      expect(mocks.postMessage.mock.calls.map(([m]) => m).indexOf(binding)).toBeLessThan(
        mocks.postMessage.mock.calls.map(([m]) => m).indexOf(key)
      );
      await send("worktreeHistoryViewAction", { ...failed, action: "interrupt" });
      await send("worktreeHistoryApplied", key);
      expect(events("worktreeHistoryEntries")).toHaveLength(1);
      expect(last("worktreeHistoryEntries")).toMatchObject({
        invocationId: key.invocationId,
        entries: rows
      });
    });

    async function useRegistry() {
      const isGitRepository = vi.fn().mockResolvedValue(true),
        saveRepos = vi.fn(),
        setNumRepos = vi.fn(),
        notify = vi.fn();
      Object.assign(deps.mockDataSource, { isGitRepository });
      Object.assign(deps.mockExtensionState, { getRepos: () => ({}), saveRepos });
      const manager = new RepoManager(deps.mockDataSource, deps.mockExtensionState, {
        setNumRepos
      } as unknown as StatusBarItem);
      await vi.waitFor(() => expect(setNumRepos).toHaveBeenCalledWith(0));
      setNumRepos.mockClear();
      manager.registerViewCallback(notify);
      deps.mockRepoManager = manager;
      return { manager, isGitRepository, saveRepos, setNumRepos, notify };
    }
    // @see docs/testing/perspectives/src/repoManager-test.md
    // Case: TC-450, TC-114
    it.each(["supersede", "interrupt"])(
      "discards a superseded registration before publishing repository state",
      async (action) => {
        const registry = await useRegistry(),
          checking = createDeferred();
        registry.isGitRepository.mockImplementationOnce(async () => {
          await checking.promise;
          return true;
        });
        data.resolveWorktreeFile.mockResolvedValueOnce({
          kind: "ok",
          file: { ...file, repo: SIBLING_REPO }
        });
        const first = read(vscode.Uri.file(`${SIBLING_REPO}/x.ts`));
        await vi.waitFor(() =>
          expect(registry.isGitRepository).toHaveBeenCalledWith(
            SIBLING_REPO,
            expect.any(AbortSignal)
          )
        );
        const signal = registry.isGitRepository.mock.calls[0][1] as AbortSignal;
        if (action === "supersede") await read();
        else await read(null);
        expect(signal.aborted).toBe(true);
        checking.resolve();
        await first;
        if (action === "supersede") {
          const onlyCurrent = { [file.repo]: REPO_STATE };
          expect(registry.manager.getRepos()).toEqual(onlyCurrent);
          expect(registry.notify).toHaveBeenCalledExactlyOnceWith(onlyCurrent, 1);
          expect(registry.saveRepos).toHaveBeenCalledExactlyOnceWith(onlyCurrent);
          expect(registry.setNumRepos).toHaveBeenCalledExactlyOnceWith(1);
        } else {
          expect(registry.manager.getRepos()).toEqual({});
          expect(registry.notify).not.toHaveBeenCalled();
          expect(registry.saveRepos).not.toHaveBeenCalled();
          expect(registry.setNumRepos).not.toHaveBeenCalled();
        }
        registry.manager.dispose();
      }
    );
    // @see docs/testing/perspectives/src/repoManager-test.md
    // Case: TC-115
    it("preserves same-root registration state when an earlier check finishes last", async () => {
      const registry = await useRegistry(),
        checking = createDeferred(),
        root = vscode.Uri.file(file.repo);
      registry.isGitRepository.mockImplementationOnce(async () => {
        await checking.promise;
        return true;
      });
      const ordinary = registry.manager.registerRepoFromUri(root);
      await read();
      const updated = { columnWidths: [35, 75] };
      registry.manager.setRepoState(file.repo, updated);
      checking.resolve();
      await ordinary;
      expect(registry.manager.getRepos()).toEqual({ [file.repo]: updated });
      expect(registry.saveRepos).toHaveBeenCalledTimes(2);
      expect(registry.setNumRepos).toHaveBeenCalledExactlyOnceWith(1);
      expect(registry.notify).toHaveBeenCalledOnce();
      registry.manager.dispose();
    });
    // Case: TC-442
    it("cancels a delayed reveal after the launch context changes", async () => {
      await show(deps);
      const viewId = await ready();
      for (const action of ["editor", "tab", "window", "sidebar", "interrupt"]) {
        const gate = deferNextRegistration();
        const run = read();
        await vi.waitFor(() =>
          expect(mockRegisterRepoFromUri.mock.calls.length).toBeGreaterThan(0)
        );
        if (action === "editor")
          vi.mocked(vscode.window.onDidChangeActiveTextEditor).mock.lastCall![0](
            {} as vscode.TextEditor
          );
        else if (action === "window")
          vi.mocked(vscode.window.onDidChangeWindowState).mock.lastCall![0]({
            focused: false,
            active: false
          });
        else if (action === "sidebar") {
          const progress = vi.mocked(vscode.window.createQuickPick).mock.results.at(-1)!.value;
          vi.mocked(progress.onDidHide).mock.lastCall![0]();
        } else if (action === "tab") {
          Object.defineProperty(vscode.window.tabGroups.activeTabGroup, "activeTab", {
            configurable: true,
            value: {}
          });
          vi.mocked(vscode.window.tabGroups.onDidChangeTabs).mock.lastCall![0]({
            opened: [],
            closed: [],
            changed: []
          });
        } else
          await send("worktreeHistoryViewAction", {
            viewId,
            invocationId: last("armWorktreeHistory").invocationId,
            action: "interrupt"
          });
        gate.resolve();
        await run;
        mockRegisterRepoFromUri.mockClear();
      }
      expect(events("beginWorktreeHistory")).toEqual([]);
      expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();
    });
    // Case: TC-443
    it("invalidates pending and bound work on close or recreation", async () => {
      await show(deps);
      await ready();
      const gate = deferNextRegistration();
      const resolving = read();
      await vi.waitFor(() => expect(mockRegisterRepoFromUri).toHaveBeenCalledOnce());
      GitKeizuView.currentPanel!.dispose();
      gate.resolve();
      await resolving;
      const key = await bound(),
        walk = createDeferred();
      data.getFileHistory.mockImplementationOnce(async () => {
        await walk.promise;
        return rows;
      });
      const walking = send("worktreeHistoryApplied", key);
      const historicalReply = createDeferred();
      data.getFileHistory.mockImplementationOnce(async () => {
        await historicalReply.promise;
        return rows;
      });
      const anchored = send("fileHistory", {
        viewId: key.viewId,
        requestId: 1,
        repo: file.repo,
        anchorHash: file.originHash,
        filePath: file.filePath
      });
      expect(data.getFileHistory).toHaveBeenCalledTimes(2);
      GitKeizuView.currentPanel!.dispose();
      await show(deps);
      await ready();
      walk.resolve();
      historicalReply.resolve();
      await Promise.all([walking, anchored]);
      expect(events("worktreeHistoryEntries")).toEqual([]);
      expect(events("fileHistory")).toEqual([]);
      expect(data.getFileHistory.mock.calls[0][3].aborted).toBe(true);
    });
    async function select(viewId: string, repo: string, generation: number) {
      return send("loadBranches", {
        viewId,
        repo,
        selectionGeneration: generation,
        requestId: `r${generation}`,
        showRemoteBranches: true,
        hard: true
      });
    }
    // Case: TC-444
    it.each(["registration", "second registration"])(
      "keeps a newer file entry when an older SCM open completes its %s",
      async (phase) => {
        mocks.getRepos.mockReturnValue({ [SCM_REPO]: REPO_STATE });
        await show(deps);
        const viewId = await ready();
        await select(viewId, SCM_REPO, 1);
        const hold = createDeferred();
        if (phase === "second registration")
          mockRegisterRepoFromUri.mockResolvedValueOnce(undefined);
        mockRegisterRepoFromUri.mockImplementationOnce(() => hold.promise);
        const oldOpen = show(deps, vscode.Uri.file(SIBLING_REPO));
        await vi.waitFor(() =>
          expect(mockRegisterRepoFromUri).toHaveBeenCalledTimes(phase === "registration" ? 1 : 2)
        );
        await read();
        const key = last("beginWorktreeHistory");
        expect(key.repo).toBe(SCM_REPO);
        await send("worktreeHistoryApplied", key);
        await send("finishWorktreeHistory", { ...key, outcome: "selected" });
        const reveals = mocks.reveal.mock.calls.length;
        hold.resolve();
        await oldOpen;
        expect(events("beginWorktreeHistory")).toHaveLength(1);
        expect(data.getFileHistory).toHaveBeenCalledTimes(1);
        expect(mocks.reveal).toHaveBeenCalledTimes(reveals);
        expect(events("selectRepo")).toEqual([]);
        expect(deps.mockExtensionState.getLastActiveRepo()).toBe(SCM_REPO);
        expect(mocks.repoFileWatcherStart).toHaveBeenLastCalledWith([`${SCM_REPO}/.git`]);
        GitKeizuView.currentPanel!.dispose();
        await show(deps);
        await ready();
        const panel = createWebviewPanelMock.mock.results.at(-1)!.value;
        expect(readViewState(panel.webview.html).lastActiveRepo).toBe(SCM_REPO);
      }
    );
    // Case: TC-444
    it("rejects stale branch saves and watcher starts across A B A", async () => {
      await show(deps);
      const viewId = await ready(),
        oldA = createDeferred(),
        oldB = createDeferred();
      data.getBranches.mockImplementationOnce(async () => {
        await oldA.promise;
        return { branches: ["stale"], head: "stale" };
      });
      const first = select(viewId, SCM_REPO, 1);
      data.getRepositoryStateWatchPaths.mockImplementationOnce(async () => {
        await oldB.promise;
        return ["stale roots"];
      });
      const second = select(viewId, SIBLING_REPO, 2);
      await vi.waitFor(() => expect(data.getRepositoryStateWatchPaths).toHaveBeenCalledOnce());
      await select(viewId, SCM_REPO, 3);
      oldB.resolve();
      oldA.resolve();
      await Promise.all([first, second]);
      expect(events("loadBranches").map((m) => m.requestId)).toEqual(["r2", "r3"]);
      expect(deps.mockExtensionState.setLastActiveRepo).toHaveBeenLastCalledWith(SCM_REPO);
      expect(mocks.repoFileWatcherStart).toHaveBeenCalledExactlyOnceWith([`${SCM_REPO}/.git`]);
    });
    // Case: TC-445
    it.each([
      ["branches", false],
      ["watcher", false],
      ["branches", true],
      ["watcher", true]
    ] as const)(
      "keeps the displayed repository saved and watched after interruption during %s, switch back %s",
      async (phase, switchBack) => {
        await show(deps);
        const viewId = await ready();
        await select(viewId, SIBLING_REPO, 1);
        const key = await bound();
        const hold = createDeferred();
        if (phase === "branches")
          data.getBranches.mockImplementationOnce(async () => {
            await hold.promise;
            return { branches: ["main"], head: "main", error: false };
          });
        else
          data.getRepositoryStateWatchPaths.mockImplementationOnce(async () => {
            await hold.promise;
            return [`${SCM_REPO}/.git`];
          });
        const loading = select(viewId, SCM_REPO, 2);
        if (phase === "watcher")
          await vi.waitFor(() =>
            expect(data.getRepositoryStateWatchPaths).toHaveBeenCalledWith(SCM_REPO)
          );
        await send("worktreeHistoryViewAction", { ...key, action: "interrupt" });
        if (switchBack) await select(viewId, SIBLING_REPO, 3);
        hold.resolve();
        await loading;
        const displayed = switchBack ? SIBLING_REPO : SCM_REPO;
        expect(deps.mockExtensionState.getLastActiveRepo()).toBe(displayed);
        expect(mocks.repoFileWatcherStart).toHaveBeenLastCalledWith([`${displayed}/.git`]);
      }
    );
    // Case: TC-445
    it("gates restored manual and retained watcher writes by owner", async () => {
      await show(deps);
      const viewId = await ready(),
        late = createDeferred();
      data.getBranches.mockImplementationOnce(async () => {
        await late.promise;
        return { branches: ["wrong"], head: "wrong" };
      });
      const old = select(viewId, SIBLING_REPO, 1);
      const panel = createWebviewPanelMock.mock.results.at(-1)!.value;
      panel.visible = false;
      mocks.panelViewStateHandler!();
      panel.visible = true;
      mocks.panelViewStateHandler!();
      await select(viewId, SCM_REPO, 2);
      late.resolve();
      await old;
      expect(events("loadBranches").map((m) => m.requestId)).toEqual(["r2"]);
      expect(deps.mockExtensionState.setLastActiveRepo).toHaveBeenLastCalledWith(SCM_REPO);
      expect(mocks.repoFileWatcherStart).toHaveBeenCalledExactlyOnceWith([`${SCM_REPO}/.git`]);
    });
    // Case: TC-446
    it.each(["fractional probe", "foreign start", "fractional apply"])(
      "terminates an owned request with %s",
      async (fault) => {
        const key = await bound();
        await send("worktreeHistoryApplied", key);
        const input =
          fault === "fractional probe"
            ? { ...probeInput, depth: 300.5 }
            : fault === "foreign start"
              ? { ...probeInput, query: { ...query, extraStarts: ["foreign"] } }
              : probeInput;
        await send("probeWorktreeHistory", { ...key, serial: 1, input });
        if (fault === "fractional apply") {
          await send("applyWorktreeHistory", { ...key, serial: 2, proofId: "proof", depth: 300.5 });
          expect(last("worktreeHistoryGraph").result).toEqual({ kind: "error" });
          expect(data.materializeFileHistory).not.toHaveBeenCalled();
        } else {
          expect(last("worktreeHistoryProbe").result).toEqual({ kind: "error" });
          expect(data.probeFileHistory).not.toHaveBeenCalled();
        }
      }
    );
    // Case: TC-446
    it("drops anchored history sent by the document present during HTML rebuild", async () => {
      await show(deps);
      const oldId = await ready();
      const panel = createWebviewPanelMock.mock.results.at(-1)!.value;
      const oldHtml = panel.webview.html;
      const htmlReady = createDeferred(),
        historyReady = createDeferred();
      vi.mocked(deps.mockExtensionState.waitForAvatarStorage).mockImplementationOnce(async () => {
        await htmlReady.promise;
      });
      mocks.configChangeHandler.current!({
        affectsConfiguration: (s: string) => s === "git-keizu.dateType"
      });
      expect(panel.webview.html).toBe(oldHtml);
      data.getFileHistory.mockImplementationOnce(async () => {
        await historyReady.promise;
        return rows;
      });
      const oldWalk = send("fileHistory", {
        viewId: oldId,
        repo: SCM_REPO,
        requestId: 1,
        anchorHash: file.originHash,
        filePath: "old.ts"
      });
      htmlReady.resolve();
      await vi.waitFor(() => expect(panel.webview.html).not.toBe(oldHtml));
      expect(await ready()).not.toBe(oldId);
      historyReady.resolve();
      await oldWalk;
      expect(events("fileHistory")).toHaveLength(0);
    });
    // Case: TC-446
    it("cancels the branch listing during an accepted reveal", async () => {
      const key = await bound();
      await send("worktreeHistoryApplied", key);
      await send("probeWorktreeHistory", { ...key, serial: 1, input: probeInput });
      const started = createDeferred();
      data.getBranches.mockImplementationOnce(
        (_repo, _remote, signal: AbortSignal) =>
          new Promise((resolve) => {
            signal.addEventListener(
              "abort",
              () => resolve({ branches: [], head: null, error: true }),
              { once: true }
            );
            started.resolve();
          })
      );
      const stage = send("applyWorktreeHistory", {
        ...key,
        serial: 2,
        proofId: "proof",
        depth: 300
      });
      await started.promise;
      await send("worktreeHistoryViewAction", { ...key, action: "interrupt" });
      await stage;
      expect(data.materializeFileHistory).not.toHaveBeenCalled();
      expect(events("worktreeHistoryGraph")).toHaveLength(0);
    });
    // Case: TC-446
    it("stages at the depth of an ordinary page loaded during the probe", async () => {
      const key = await bound();
      await send("worktreeHistoryApplied", key);
      await send("probeWorktreeHistory", { ...key, serial: 1, input: probeInput });
      const page = { commits: [], head: null, authors: [], moreCommitsAvailable: false };
      data.getCommits.mockResolvedValueOnce(page);
      await send("loadCommits", { ...query, maxCommits: 500, hard: false });
      expect(data.getCommits).toHaveBeenCalledWith(file.repo, [], 500, true, [], "date");
      expect(last("loadCommits")).toMatchObject(page);
      await send("applyWorktreeHistory", { ...key, serial: 2, proofId: "proof", depth: 500 });
      expect(data.materializeFileHistory).toHaveBeenCalledExactlyOnceWith(
        "proof",
        500,
        expect.any(AbortSignal)
      );
    });
    // Case: TC-446
    it("binds probes and graph proofs to the captured entry", async () => {
      const key = await bound();
      await send("worktreeHistoryApplied", key);
      const probe = { ...key, serial: 1, input: probeInput };
      for (const field of ["viewId", "invocationId", "repo", "originHash", "serial"])
        await send("probeWorktreeHistory", { ...probe, [field]: "wrong" });
      expect(data.probeFileHistory).not.toHaveBeenCalled();
      await send("probeWorktreeHistory", probe);
      const apply = { ...key, serial: 2, depth: 300, proofId: "proof" };
      for (const field of ["proofId", "serial", "viewId"])
        await send("applyWorktreeHistory", { ...apply, [field]: "wrong" });
      expect(data.materializeFileHistory).not.toHaveBeenCalled();
      await send("applyWorktreeHistory", apply);
      expect(data.materializeFileHistory).toHaveBeenCalledExactlyOnceWith(
        "proof",
        300,
        expect.any(AbortSignal)
      );
      expect(events("worktreeHistoryGraph")).toHaveLength(1);
    });
    // Case: TC-447
    it("releases only the matching pending proof or active starts", async () => {
      const a = await bound();
      await send("worktreeHistoryApplied", a);
      const extended = { ...query, extraStarts: [file.originHash] };
      data.probeFileHistory.mockResolvedValueOnce({
        kind: "found",
        query: extended,
        proofId: "proof",
        hash: file.originHash,
        position: null
      });
      await send("probeWorktreeHistory", {
        ...a,
        serial: 1,
        input: { ...probeInput, query: extended }
      });
      await send("applyWorktreeHistory", { ...a, serial: 2, depth: 300, proofId: "proof" });
      await send("finishWorktreeHistory", { ...a, outcome: "selected" });
      const b = await bound();
      await send("worktreeHistoryApplied", b);
      const wait = createDeferred();
      data.probeFileHistory.mockImplementationOnce(async () => {
        await wait.promise;
        return { kind: "error" };
      });
      const pending = send("probeWorktreeHistory", {
        ...b,
        serial: 1,
        input: { ...probeInput, query: extended }
      });
      await send("worktreeHistoryViewAction", { ...b, action: "interrupt" });
      wait.resolve();
      await pending;
      expect(data.probeFileHistory.mock.lastCall![2].aborted).toBe(true);
      expect(events("worktreeHistoryProbe").map((m) => m.invocationId)).toEqual([a.invocationId]);
      expect(events("revokeWorktreeHistory").at(-1)?.invocationId).toBe(b.invocationId);
      data.getCommits.mockResolvedValue({ commits: [], moreCommitsAvailable: false, head: null });
      const readActive = () =>
        send("loadCommits", {
          ...extended,
          worktreeOwner: a,
          requestId: "page",
          hard: false,
          maxCommits: 400
        });
      await readActive();
      expect(data.getCommits).toHaveBeenCalledExactlyOnceWith(
        file.repo,
        [],
        400,
        true,
        [],
        "date",
        [file.originHash]
      );
      await send("worktreeHistoryViewAction", { ...b, action: "leave" });
      await readActive();
      expect(data.getCommits).toHaveBeenCalledTimes(2);
      await send("worktreeHistoryViewAction", { ...a, action: "leave" });
      await readActive();
      expect(data.getCommits).toHaveBeenCalledTimes(2);
    });
    // Case: TC-448
    it("closes outstanding work and ignores duplicate completion", async () => {
      const key = await bound();
      await send("worktreeHistoryApplied", key);
      const signal = data.getFileHistory.mock.lastCall![3];
      await send("finishWorktreeHistory", { ...key, outcome: "selected" });
      await send("finishWorktreeHistory", { ...key, outcome: "selected" });
      expect(signal.aborted).toBe(true);
      GitKeizuView.currentPanel!.dispose();
      await send("worktreeHistoryApplied", key);
      expect(data.getFileHistory).toHaveBeenCalledOnce();
      expect(events("worktreeHistoryEntries")).toHaveLength(1);
    });
  });

  function createRootUri(): import("vscode").Uri {
    return { fsPath: SCM_REPO } as unknown as import("vscode").Uri;
  }

  function createSiblingUri(): import("vscode").Uri {
    return { fsPath: SIBLING_REPO } as unknown as import("vscode").Uri;
  }

  /** Make registerRepoFromUri return a manually resolved promise for its next call. */
  function deferNextRegistration(): Deferred {
    const deferred = createDeferred();
    mockRegisterRepoFromUri.mockImplementationOnce(() => deferred.promise);
    return deferred;
  }

  /** Simulate the registration completing: the repo set now contains the repos, then resolve. */
  function completeRegistration(deferred: Deferred, reposMap: Record<string, unknown>): void {
    mocks.getRepos.mockReturnValue(reposMap);
    deferred.resolve();
  }

  function firstPanelHtml(): string {
    return createWebviewPanelMock.mock.results[0].value.webview.html;
  }

  function capturedViewCallback(): ViewCallback {
    expect(viewCallback).not.toBeNull();
    return viewCallback!;
  }

  it("creates the panel only after registration completes and renders the registered repo (TC-376)", async () => {
    // Case: TC-376
    // Given: no panel, an empty repo set, and a registration that resolves manually
    const deps = createDeps();
    const registration = deferNextRegistration();
    const rootUri = createRootUri();

    // When: createOrShow is called with the rootUri
    const pending = show(deps, rootUri);

    // Then: no panel exists before the registration resolves
    expect(createWebviewPanelMock).toHaveBeenCalledTimes(0);

    // When: the registration completes with the SCM repo registered
    completeRegistration(registration, { [SCM_REPO]: REPO_STATE });
    await pending;

    // Then: exactly one panel is created and its HTML renders the registered repo
    expect(createWebviewPanelMock).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(firstPanelHtml()).not.toBe(""));
    const html = firstPanelHtml();
    expect(html).not.toContain("unableToLoad");
    expect(html).toContain('id="repoSelect"');
    const viewState = readViewState(html);
    expect(Object.keys(viewState.repos)).toContain(SCM_REPO);
    expect(viewState.lastActiveRepo).toBe(SCM_REPO);
  });

  it("registers the rootUri exactly once with the same Uri instance (TC-377)", async () => {
    // Case: TC-377
    // Given: no panel, an empty repo set, and a registration that resolves manually
    const deps = createDeps();
    const registration = deferNextRegistration();
    const rootUri = createRootUri();

    // When: createOrShow is called with the rootUri and the registration completes
    const pending = show(deps, rootUri);
    completeRegistration(registration, { [SCM_REPO]: REPO_STATE });
    await pending;

    // Then: registerRepoFromUri receives the same Uri instance exactly once
    expect(mockRegisterRepoFromUri).toHaveBeenCalledTimes(1);
    expect(mockRegisterRepoFromUri.mock.calls[0][0]).toBe(rootUri);
  });

  it("records lastActiveRepo after registration and before the first render (TC-378)", async () => {
    // Case: TC-378
    // Given: no panel, an empty repo set, and a registration that resolves manually
    const deps = createDeps();
    const registration = deferNextRegistration();
    const rootUri = createRootUri();
    const setLastActiveRepo = vi.mocked(deps.mockExtensionState.setLastActiveRepo);

    // When: createOrShow is called with the rootUri and the registration completes
    const pending = show(deps, rootUri);
    expect(setLastActiveRepo).not.toHaveBeenCalled();
    completeRegistration(registration, { [SCM_REPO]: REPO_STATE });
    await pending;

    // Then: setLastActiveRepo is called once with the repo path, before creating the panel
    expect(setLastActiveRepo).toHaveBeenCalledTimes(1);
    expect(setLastActiveRepo).toHaveBeenCalledWith(SCM_REPO);
    expect(mockRegisterRepoFromUri).toHaveBeenCalledTimes(1);
    expect(setLastActiveRepo.mock.invocationCallOrder[0]).toBeLessThan(
      createWebviewPanelMock.mock.invocationCallOrder[0]
    );
  });

  it("creates the panel without registering or recording when rootUri is absent (TC-379)", async () => {
    // Case: TC-379
    // Given: no panel and no rootUri (command palette)
    const deps = createDeps({ [TEST_REPO]: REPO_STATE });

    // When: createOrShow is called without a rootUri
    await show(deps);

    // Then: nothing is registered or recorded, and one panel is created
    expect(mockRegisterRepoFromUri).toHaveBeenCalledTimes(0);
    expect(deps.mockExtensionState.setLastActiveRepo).toHaveBeenCalledTimes(0);
    expect(createWebviewPanelMock).toHaveBeenCalledTimes(1);
  });

  it("only reveals the existing panel when rootUri is absent (TC-380)", async () => {
    // Case: TC-380
    // Given: an existing panel created without a rootUri
    const deps = createDeps({ [TEST_REPO]: REPO_STATE });
    await show(deps);
    vi.clearAllMocks();

    // When: createOrShow is called again without a rootUri
    await show(deps);

    // Then: the panel is revealed once and nothing else happens
    expect(mockRegisterRepoFromUri).toHaveBeenCalledTimes(0);
    expect(deps.mockExtensionState.setLastActiveRepo).toHaveBeenCalledTimes(0);
    expect(mocks.reveal).toHaveBeenCalledTimes(1);
    expect(sentMessages("selectRepo")).toHaveLength(0);
    expect(createWebviewPanelMock).toHaveBeenCalledTimes(0);
  });

  it("waits for registration before revealing an existing panel and selecting the repo (TC-381)", async () => {
    // Case: TC-381
    // Given: an existing panel and a repo set that already contains the SCM repo
    const deps = createDeps({ [TEST_REPO]: REPO_STATE, [SCM_REPO]: REPO_STATE });
    await show(deps);
    vi.clearAllMocks();
    const registration = deferNextRegistration();
    const rootUri = createRootUri();
    const setLastActiveRepo = vi.mocked(deps.mockExtensionState.setLastActiveRepo);

    // When: createOrShow is called with the rootUri while the registration is pending
    const pending = show(deps, rootUri);

    // Then: registration starts without claiming the next panel’s repository
    expect(setLastActiveRepo).not.toHaveBeenCalled();
    expect(mockRegisterRepoFromUri).toHaveBeenCalledTimes(1);
    // And: neither reveal nor selectRepo happens before the registration resolves
    expect(mocks.reveal).toHaveBeenCalledTimes(0);
    expect(sentMessages("selectRepo")).toHaveLength(0);

    // When: the registration completes
    completeRegistration(registration, { [TEST_REPO]: REPO_STATE, [SCM_REPO]: REPO_STATE });
    await pending;

    // Then: the panel is revealed once, the repo is selected once, and the record precedes reveal
    expect(setLastActiveRepo).toHaveBeenCalledExactlyOnceWith(SCM_REPO);
    expect(mocks.reveal).toHaveBeenCalledTimes(1);
    expect(sentMessages("selectRepo")).toEqual([{ command: "selectRepo", repo: SCM_REPO }]);
    expect(setLastActiveRepo.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.reveal.mock.invocationCallOrder[0]
    );
  });

  it("registers an unknown repo once and selects it on the existing panel (TC-382)", async () => {
    // Case: TC-382
    // Given: an existing panel whose repo set does not contain the SCM repo
    const deps = createDeps({ [TEST_REPO]: REPO_STATE });
    await show(deps);
    vi.clearAllMocks();
    const registration = deferNextRegistration();
    const rootUri = createRootUri();

    // When: createOrShow is called with the rootUri and the registration adds the SCM repo
    const pending = show(deps, rootUri);
    completeRegistration(registration, { [TEST_REPO]: REPO_STATE, [SCM_REPO]: REPO_STATE });
    await pending;

    // Then: the repo is registered exactly once before selection
    expect(mockRegisterRepoFromUri).toHaveBeenCalledTimes(1);
    expect(sentMessages("selectRepo")).toEqual([{ command: "selectRepo", repo: SCM_REPO }]);
  });

  it("renders the unable-to-load page when the rootUri registers nothing (TC-383)", async () => {
    // Case: TC-383
    // Given: no panel, an empty repo set, and a registration that leaves it empty
    const deps = createDeps();
    const rootUri = createRootUri();

    // When: createOrShow is called with the rootUri
    await show(deps, rootUri);

    // Then: one panel is created and its HTML is the unable-to-load page
    expect(createWebviewPanelMock).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(firstPanelHtml()).not.toBe(""));
    expect(firstPanelHtml()).toContain("unableToLoad");
  });

  it("creates one panel and reveals once when two calls complete in call order (TC-384)", async () => {
    // Case: TC-384
    // Given: no panel and two calls with the same rootUri, each waiting on its own registration
    const deps = createDeps();
    const first = deferNextRegistration();
    const second = deferNextRegistration();
    const rootUri = createRootUri();

    // When: both calls are started and the registrations complete in call order
    const firstPending = show(deps, rootUri);
    const secondPending = show(deps, rootUri);
    completeRegistration(first, { [SCM_REPO]: REPO_STATE });
    completeRegistration(second, { [SCM_REPO]: REPO_STATE });
    await Promise.all([firstPending, secondPending]);

    // Then: both calls registered, but only one panel exists and it was revealed once
    expect(mockRegisterRepoFromUri).toHaveBeenCalledTimes(2);
    expect(createWebviewPanelMock).toHaveBeenCalledTimes(1);
    expect(mocks.reveal).toHaveBeenCalledTimes(1);
  });

  it("creates one panel and reveals once when two calls complete in reverse order (TC-385)", async () => {
    // Case: TC-385
    // Given: no panel and two calls with the same rootUri, each waiting on its own registration
    const deps = createDeps();
    const first = deferNextRegistration();
    const second = deferNextRegistration();
    const rootUri = createRootUri();

    // When: both calls are started and the registrations complete in reverse order
    const firstPending = show(deps, rootUri);
    const secondPending = show(deps, rootUri);
    completeRegistration(second, { [SCM_REPO]: REPO_STATE });
    completeRegistration(first, { [SCM_REPO]: REPO_STATE });
    await Promise.all([firstPending, secondPending]);

    // Then: both calls registered, but only one panel exists and it was revealed once
    expect(mockRegisterRepoFromUri).toHaveBeenCalledTimes(2);
    expect(createWebviewPanelMock).toHaveBeenCalledTimes(1);
    expect(mocks.reveal).toHaveBeenCalledTimes(1);
  });

  it("rejects without creating a panel when registration fails (TC-386)", async () => {
    // Case: TC-386
    // Given: no panel and a registration that rejects
    const deps = createDeps();
    mockRegisterRepoFromUri.mockRejectedValue(new Error(REGISTER_FAILED_MESSAGE));
    const rootUri = createRootUri();

    // When / Then: createOrShow rejects with the registration error and no panel is created
    await expect(show(deps, rootUri)).rejects.toThrow(REGISTER_FAILED_MESSAGE);
    expect(createWebviewPanelMock).toHaveBeenCalledTimes(0);
  });

  it("rejects without revealing or selecting when registration fails on an existing panel (TC-387)", async () => {
    // Case: TC-387
    // Given: an existing panel and a registration that rejects
    const deps = createDeps({ [TEST_REPO]: REPO_STATE, [SCM_REPO]: REPO_STATE });
    await show(deps);
    vi.clearAllMocks();
    mockRegisterRepoFromUri.mockRejectedValue(new Error(REGISTER_FAILED_MESSAGE));
    const rootUri = createRootUri();

    // When / Then: createOrShow rejects with the registration error, without reveal or selectRepo
    await expect(show(deps, rootUri)).rejects.toThrow(REGISTER_FAILED_MESSAGE);
    expect(mocks.reveal).toHaveBeenCalledTimes(0);
    expect(sentMessages("selectRepo")).toHaveLength(0);
  });

  it("keeps the existing repo set and records a non-repo rootUri as lastActiveRepo (TC-388)", async () => {
    // Case: TC-388
    // Given: no panel, one registered repo, and a rootUri whose registration adds nothing
    const deps = createDeps({ [TEST_REPO]: REPO_STATE });
    const rootUri = createRootUri();

    // When: createOrShow is called with the non-repo rootUri
    await show(deps, rootUri);

    // Then: the graph page renders only the existing repo while lastActiveRepo keeps the rootUri path
    await vi.waitFor(() => expect(firstPanelHtml()).not.toBe(""));
    const html = firstPanelHtml();
    expect(html).toContain('id="repoSelect"');
    const viewState = readViewState(html);
    expect(Object.keys(viewState.repos)).toEqual([TEST_REPO]);
    expect(viewState.lastActiveRepo).toBe(SCM_REPO);
  });

  it("re-renders with the sibling repo when it registers during the first render (TC-389)", async () => {
    // Case: TC-389
    // Given: TC-376 conditions with the webview messages load held open
    const loadWebviewMessagesMock = vi.mocked((await import("../../src/i18n")).loadWebviewMessages);
    const messagesLoad = createDeferred();
    loadWebviewMessagesMock.mockImplementationOnce(() => messagesLoad.promise.then(() => ({})));
    const deps = createDeps();
    const registration = deferNextRegistration();
    const rootUri = createRootUri();
    const pending = show(deps, rootUri);
    completeRegistration(registration, { [SCM_REPO]: REPO_STATE });
    await pending;
    const twoRepos = { [SCM_REPO]: REPO_STATE, [SIBLING_REPO]: REPO_STATE };

    // When: the sibling repo is reported while the first HTML is still being generated
    mocks.getRepos.mockReturnValue(twoRepos);
    capturedViewCallback()(twoRepos, Object.keys(twoRepos).length);
    messagesLoad.resolve();

    // Then: the HTML is generated twice, the final HTML lists both repos, and no loadRepos is sent
    await vi.waitFor(() => expect(firstPanelHtml()).not.toBe(""));
    expect(loadWebviewMessagesMock).toHaveBeenCalledTimes(2);
    const viewState = readViewState(firstPanelHtml());
    expect(Object.keys(viewState.repos).sort()).toEqual([SCM_REPO, SIBLING_REPO].sort());
    expect(sentMessages("loadRepos")).toHaveLength(0);
  });

  it("sends loadRepos without re-rendering when the sibling registers after the render (TC-390)", async () => {
    // Case: TC-390
    // Given: TC-376 conditions with the first HTML already complete
    const loadWebviewMessagesMock = vi.mocked((await import("../../src/i18n")).loadWebviewMessages);
    const deps = createDeps();
    const registration = deferNextRegistration();
    const rootUri = createRootUri();
    const pending = show(deps, rootUri);
    completeRegistration(registration, { [SCM_REPO]: REPO_STATE });
    await pending;
    await vi.waitFor(() => expect(firstPanelHtml()).not.toBe(""));
    const twoRepos = { [SCM_REPO]: REPO_STATE, [SIBLING_REPO]: REPO_STATE };

    // When: the sibling repo is reported after the render
    mocks.getRepos.mockReturnValue(twoRepos);
    capturedViewCallback()(twoRepos, Object.keys(twoRepos).length);

    // Then: one loadRepos message carries both repos and the HTML is not regenerated
    expect(sentMessages("loadRepos")).toEqual([
      { command: "loadRepos", repos: twoRepos, lastActiveRepo: SCM_REPO }
    ]);
    expect(loadWebviewMessagesMock).toHaveBeenCalledTimes(1);
  });

  describe("GitKeizuView createOrShow invocation order (S37)", () => {
    it("selects the later repo when its registration completes first (TC-391)", async () => {
      // Case: TC-391
      // Given: no panel and two calls for different repos, each waiting on its own registration
      const deps = createDeps();
      const first = deferNextRegistration();
      const second = deferNextRegistration();
      const firstPending = show(deps, createRootUri());
      const secondPending = show(deps, createSiblingUri());

      // When: the second registration completes before the first
      completeRegistration(second, { [SIBLING_REPO]: REPO_STATE });
      completeRegistration(first, { [SCM_REPO]: REPO_STATE, [SIBLING_REPO]: REPO_STATE });
      await Promise.all([firstPending, secondPending]);

      // Then: one panel, one reveal, and the later repo is the one selected and recorded
      expect(mockRegisterRepoFromUri).toHaveBeenCalledTimes(2);
      expect(createWebviewPanelMock).toHaveBeenCalledTimes(1);
      expect(mocks.reveal).toHaveBeenCalledTimes(1);
      expect(sentMessages("selectRepo")).toEqual([{ command: "selectRepo", repo: SIBLING_REPO }]);
      expect(deps.mockExtensionState.getLastActiveRepo()).toBe(SIBLING_REPO);
    });

    it("selects the later repo when registrations complete in call order (TC-392)", async () => {
      // Case: TC-392
      // Given: no panel and two calls for different repos, each waiting on its own registration
      const deps = createDeps();
      const first = deferNextRegistration();
      const second = deferNextRegistration();
      const firstPending = show(deps, createRootUri());
      const secondPending = show(deps, createSiblingUri());

      // When: the registrations complete in call order
      completeRegistration(first, { [SCM_REPO]: REPO_STATE });
      completeRegistration(second, { [SCM_REPO]: REPO_STATE, [SIBLING_REPO]: REPO_STATE });
      await Promise.all([firstPending, secondPending]);

      // Then: the outcome matches the reverse-order case
      expect(mockRegisterRepoFromUri).toHaveBeenCalledTimes(2);
      expect(createWebviewPanelMock).toHaveBeenCalledTimes(1);
      expect(mocks.reveal).toHaveBeenCalledTimes(1);
      expect(sentMessages("selectRepo")).toEqual([{ command: "selectRepo", repo: SIBLING_REPO }]);
      expect(deps.mockExtensionState.getLastActiveRepo()).toBe(SIBLING_REPO);
    });

    it("lets the later call open the panel when the earlier registration fails (TC-393)", async () => {
      // Case: TC-393
      // Given: no panel, an earlier call whose registration rejects, and a later call that succeeds
      const deps = createDeps();
      const first = deferNextRegistration();
      const second = deferNextRegistration();
      const firstPending = show(deps, createRootUri());
      const secondPending = show(deps, createSiblingUri());

      // When: the earlier registration rejects and the later one completes
      first.reject(new Error(REGISTER_FAILED_MESSAGE));
      completeRegistration(second, { [SIBLING_REPO]: REPO_STATE });

      // Then: the earlier call rejects, the later call still creates the panel without a reveal
      await expect(firstPending).rejects.toThrow(REGISTER_FAILED_MESSAGE);
      await secondPending;
      expect(createWebviewPanelMock).toHaveBeenCalledTimes(1);
      expect(mocks.reveal).toHaveBeenCalledTimes(0);
      expect(deps.mockExtensionState.getLastActiveRepo()).toBe(SIBLING_REPO);
    });
  });

  describe("GitKeizuView createOrShow panel closed during registration (S38)", () => {
    it("does not reopen a panel closed while its registration was pending (TC-394)", async () => {
      // Case: TC-394
      // Given: an existing panel and a call whose registration is pending
      const deps = createDeps({ [TEST_REPO]: REPO_STATE });
      await show(deps);
      vi.clearAllMocks();
      const registration = deferNextRegistration();
      const pending = show(deps, createRootUri());

      // When: the user closes the panel before the registration completes
      GitKeizuView.currentPanel!.dispose();
      completeRegistration(registration, { [TEST_REPO]: REPO_STATE, [SCM_REPO]: REPO_STATE });
      await pending;

      // Then: the open is dropped: no new panel, no reveal, no selectRepo
      expect(GitKeizuView.currentPanel).toBeUndefined();
      expect(createWebviewPanelMock).toHaveBeenCalledTimes(0);
      expect(mocks.reveal).toHaveBeenCalledTimes(0);
      expect(sentMessages("selectRepo")).toHaveLength(0);
    });

    it("lets a call made after the close create a fresh panel while the stale call is dropped (TC-395)", async () => {
      // Case: TC-395
      // Given: an existing panel, a pending call targeting it, and the panel then being closed
      const deps = createDeps({ [TEST_REPO]: REPO_STATE });
      await show(deps);
      vi.clearAllMocks();
      const stale = deferNextRegistration();
      const fresh = deferNextRegistration();
      const stalePending = show(deps, createRootUri());
      GitKeizuView.currentPanel!.dispose();

      // When: a new call starts after the close and both registrations complete in call order
      const freshPending = show(deps, createSiblingUri());
      completeRegistration(stale, { [TEST_REPO]: REPO_STATE, [SCM_REPO]: REPO_STATE });
      completeRegistration(fresh, {
        [TEST_REPO]: REPO_STATE,
        [SCM_REPO]: REPO_STATE,
        [SIBLING_REPO]: REPO_STATE
      });
      await Promise.all([stalePending, freshPending]);

      // Then: only the fresh call creates a panel, nothing is revealed, and the fresh repo is recorded
      expect(createWebviewPanelMock).toHaveBeenCalledTimes(1);
      expect(mocks.reveal).toHaveBeenCalledTimes(0);
      expect(deps.mockExtensionState.getLastActiveRepo()).toBe(SIBLING_REPO);
    });
  });

  describe("GitKeizuView createOrShow queue survives a failed registration (S39)", () => {
    it("keeps invocation order when a middle open fails registration (TC-396)", async () => {
      // Case: TC-396
      // Given: no panel; open A is pending, open B fails registration, open C is pending
      const deps = createDeps();
      const first = deferNextRegistration();
      const second = deferNextRegistration();
      const third = deferNextRegistration();
      const firstPending = show(deps, createRootUri());
      const secondPending = show(deps, createRootUri());
      const thirdPending = show(deps, createSiblingUri());

      // When: B rejects, C completes, and only then A completes
      second.reject(new Error(REGISTER_FAILED_MESSAGE));
      await expect(secondPending).rejects.toThrow(REGISTER_FAILED_MESSAGE);
      completeRegistration(third, { [SIBLING_REPO]: REPO_STATE });
      completeRegistration(first, { [SCM_REPO]: REPO_STATE, [SIBLING_REPO]: REPO_STATE });
      await Promise.all([firstPending, thirdPending]);

      // Then: A applied before C, so C (the latest open) is the one selected and recorded
      expect(createWebviewPanelMock).toHaveBeenCalledTimes(1);
      expect(mocks.reveal).toHaveBeenCalledTimes(1);
      expect(sentMessages("selectRepo")).toEqual([{ command: "selectRepo", repo: SIBLING_REPO }]);
      expect(deps.mockExtensionState.getLastActiveRepo()).toBe(SIBLING_REPO);
    });
  });

  describe("GitKeizuView createOrShow queued open after a panel close (S40)", () => {
    it("does not recreate a panel that a predecessor created and the user then closed (TC-397)", async () => {
      // Case: TC-397
      // Given: no panel and two pending opens started before any panel existed
      const deps = createDeps();
      const first = deferNextRegistration();
      const second = deferNextRegistration();
      const firstPending = show(deps, createRootUri());
      const secondPending = show(deps, createSiblingUri());

      // When: the first open creates the panel, the user closes it, then the second completes
      completeRegistration(first, { [SCM_REPO]: REPO_STATE });
      await firstPending;
      expect(createWebviewPanelMock).toHaveBeenCalledTimes(1);
      GitKeizuView.currentPanel!.dispose();
      completeRegistration(second, { [SCM_REPO]: REPO_STATE, [SIBLING_REPO]: REPO_STATE });
      await secondPending;

      // Then: the second open is dropped: no second panel, no reveal, no selectRepo
      expect(GitKeizuView.currentPanel).toBeUndefined();
      expect(createWebviewPanelMock).toHaveBeenCalledTimes(1);
      expect(mocks.reveal).toHaveBeenCalledTimes(0);
      expect(sentMessages("selectRepo")).toHaveLength(0);
    });
  });
});

describe("GitKeizuView viewState keybindings and loadMoreCommitsAutomatically (S7)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;
    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  function createPanel(): void {
    const mockDataSource = {
      applyStash: mocks.applyStash,
      popStash: mocks.popStash,
      dropStash: mocks.dropStash,
      branchFromStash: mocks.branchFromStash,
      pushStash: mocks.pushStash,
      resetUncommitted: mocks.resetUncommitted,
      cleanUntrackedFiles: mocks.cleanUntrackedFiles,
      getCommitComparison: mocks.getCommitComparison
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  }

  function getPanelHtml(): string {
    const panelMock = vi.mocked(vscode.window.createWebviewPanel).mock.results[0].value as {
      webview: { html: string };
    };
    return panelMock.webview.html;
  }

  function parseViewState(html: string): Record<string, unknown> {
    const match = html.match(/var viewState = (.+?);/);
    expect(match).not.toBeNull();
    return JSON.parse(match![1]);
  }

  it("includes keybindings object in viewState (TC-019)", async () => {
    // Given: config returns keybinding values (f, r, h, s)
    // When: panel is created
    createPanel();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Then: viewState in HTML contains keybindings from config
    const viewState = parseViewState(getPanelHtml());
    expect(viewState.keybindings).toEqual({
      find: "f",
      refresh: "r",
      scrollToHead: "h",
      scrollToStash: "s"
    });
  });

  it("includes loadMoreCommitsAutomatically in viewState (TC-020)", async () => {
    // Given: config returns loadMoreCommitsAutomatically = true
    // When: panel is created
    createPanel();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Then: viewState in HTML contains loadMoreCommitsAutomatically
    const viewState = parseViewState(getPanelHtml());
    expect(viewState.loadMoreCommitsAutomatically).toBe(true);
  });
});

describe("GitKeizuView getHtmlForWebview avatar storage init await (S25)", () => {
  let getConfigMock: ReturnType<typeof vi.mocked<typeof import("../../src/config").getConfig>>;
  let baseConfig: ReturnType<typeof import("../../src/config").getConfig>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;
    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });

    const configModule = await import("../../src/config");
    getConfigMock = vi.mocked(configModule.getConfig);
    baseConfig = getConfigMock.getMockImplementation()!();
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
    getConfigMock.mockImplementation(
      () => baseConfig as unknown as ReturnType<typeof getConfigMock>
    );
  });

  function setFetchAvatars(enabled: boolean): void {
    getConfigMock.mockImplementation(
      () =>
        ({
          ...baseConfig,
          fetchAvatars: () => enabled
        }) as unknown as ReturnType<typeof getConfigMock>
    );
  }

  function createPanel(storageAvailable: boolean): {
    isAvatarStorageAvailable: ReturnType<typeof vi.fn>;
    waitForAvatarStorage: ReturnType<typeof vi.fn>;
  } {
    const mockDataSource = {} as unknown as DataSource;
    const isAvatarStorageAvailable = vi.fn(() => storageAvailable);
    const waitForAvatarStorage = vi.fn().mockResolvedValue(undefined);
    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable,
      waitForAvatarStorage,
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;
    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;
    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
    return { isAvatarStorageAvailable, waitForAvatarStorage };
  }

  function parseViewState(): Record<string, unknown> {
    const panelMock = vi.mocked(vscode.window.createWebviewPanel).mock.results[0].value as {
      webview: { html: string };
    };
    const match = panelMock.webview.html.match(/var viewState = (.+?);/);
    expect(match).not.toBeNull();
    return JSON.parse(match![1]);
  }

  it("awaits waitForAvatarStorage before evaluating isAvatarStorageAvailable (TC-096)", async () => {
    // Case: TC-096
    // Given: fetchAvatars enabled and storage available so isAvatarStorageAvailable is evaluated
    setFetchAvatars(true);
    const spies = createPanel(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    // When/Then: waitForAvatarStorage was awaited before isAvatarStorageAvailable was read
    expect(spies.waitForAvatarStorage).toHaveBeenCalledTimes(1);
    expect(spies.isAvatarStorageAvailable).toHaveBeenCalledTimes(1);
    expect(spies.waitForAvatarStorage.mock.invocationCallOrder[0]).toBeLessThan(
      spies.isAvatarStorageAvailable.mock.invocationCallOrder[0]
    );
  });

  it("sets viewState.fetchAvatars true when enabled and storage available (TC-097)", async () => {
    // Case: TC-097
    // Given: fetchAvatars enabled and storage available after init completes
    setFetchAvatars(true);
    createPanel(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Then: viewState.fetchAvatars is true
    expect(parseViewState().fetchAvatars).toBe(true);
  });

  it("sets viewState.fetchAvatars false when storage is unavailable (TC-098)", async () => {
    // Case: TC-098
    // Given: fetchAvatars enabled but storage unavailable after init completes
    setFetchAvatars(true);
    createPanel(false);
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Then: viewState.fetchAvatars is false
    expect(parseViewState().fetchAvatars).toBe(false);
  });

  it("sets viewState.fetchAvatars false when config disables it (TC-099)", async () => {
    // Case: TC-099
    // Given: fetchAvatars disabled by config even though storage is available
    setFetchAvatars(false);
    createPanel(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Then: viewState.fetchAvatars is false (config side wins in the AND condition)
    expect(parseViewState().fetchAvatars).toBe(false);
  });
});

describe("GitKeizuView deleteRemoteBranch/rebaseBranch message routing (S8)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.deleteRemoteBranch.mockResolvedValue(null);
    mocks.rebaseBranch.mockResolvedValue(null);

    const mockDataSource = {
      applyStash: mocks.applyStash,
      popStash: mocks.popStash,
      dropStash: mocks.dropStash,
      branchFromStash: mocks.branchFromStash,
      pushStash: mocks.pushStash,
      resetUncommitted: mocks.resetUncommitted,
      cleanUntrackedFiles: mocks.cleanUntrackedFiles,
      getCommitComparison: mocks.getCommitComparison,
      deleteRemoteBranch: mocks.deleteRemoteBranch,
      rebaseBranch: mocks.rebaseBranch
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("routes deleteRemoteBranch message to DataSource.deleteRemoteBranch (TC-021)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    // When: RequestDeleteRemoteBranch message is received
    await mocks.messageHandler.current!({
      command: "deleteRemoteBranch",
      repo: TEST_REPO,
      remoteName: "origin",
      branchName: "feature/x"
    });

    // Then: DataSource.deleteRemoteBranch is called with correct arguments
    expect(mocks.deleteRemoteBranch).toHaveBeenCalledTimes(1);
    expect(mocks.deleteRemoteBranch).toHaveBeenCalledWith(TEST_REPO, "origin", "feature/x");
    expect(mocks.mute).toHaveBeenCalled();
    expect(mocks.unmute).toHaveBeenCalled();
  });

  it("routes rebaseBranch message to DataSource.rebaseBranch (TC-022)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    // When: RequestRebaseBranch message is received
    await mocks.messageHandler.current!({
      command: "rebaseBranch",
      repo: TEST_REPO,
      branchName: "main"
    });

    // Then: DataSource.rebaseBranch is called with correct arguments
    expect(mocks.rebaseBranch).toHaveBeenCalledTimes(1);
    expect(mocks.rebaseBranch).toHaveBeenCalledWith(TEST_REPO, "main");
    expect(mocks.mute).toHaveBeenCalled();
    expect(mocks.unmute).toHaveBeenCalled();
  });

  it("sends ResponseDeleteRemoteBranch with status null on success (TC-023)", async () => {
    // Given: deleteRemoteBranch returns null (success)
    mocks.deleteRemoteBranch.mockResolvedValue(null);

    // When: RequestDeleteRemoteBranch message is received
    await mocks.messageHandler.current!({
      command: "deleteRemoteBranch",
      repo: TEST_REPO,
      remoteName: "origin",
      branchName: "feature/y"
    });

    // Then: ResponseDeleteRemoteBranch is sent with status null
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "deleteRemoteBranch",
      status: null
    });
  });

  it("sends ResponseRebaseBranch with error status on failure (TC-024)", async () => {
    // Given: rebaseBranch returns an error message
    const errorMsg = "CONFLICT (content): Merge conflict in src/file.ts";
    mocks.rebaseBranch.mockResolvedValue(errorMsg);

    // When: RequestRebaseBranch message is received
    await mocks.messageHandler.current!({
      command: "rebaseBranch",
      repo: TEST_REPO,
      branchName: "develop"
    });

    // Then: ResponseRebaseBranch is sent with the error status
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "rebaseBranch",
      status: errorMsg
    });
  });
});

describe("GitKeizuView deleteBranch extension (S9)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.deleteBranch.mockResolvedValue(null);
    mocks.deleteRemoteBranch.mockResolvedValue(null);

    const mockDataSource = {
      applyStash: mocks.applyStash,
      popStash: mocks.popStash,
      dropStash: mocks.dropStash,
      branchFromStash: mocks.branchFromStash,
      pushStash: mocks.pushStash,
      resetUncommitted: mocks.resetUncommitted,
      cleanUntrackedFiles: mocks.cleanUntrackedFiles,
      getCommitComparison: mocks.getCommitComparison,
      deleteBranch: mocks.deleteBranch,
      deleteRemoteBranch: mocks.deleteRemoteBranch,
      rebaseBranch: mocks.rebaseBranch
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("calls deleteRemoteBranch for each remote after successful local delete (TC-025)", async () => {
    // Given: local delete succeeds, deleteOnRemotes has one remote
    mocks.deleteBranch.mockResolvedValue(null);
    mocks.deleteRemoteBranch.mockResolvedValue(null);

    // When: deleteBranch message with deleteOnRemotes is received
    await mocks.messageHandler.current!({
      command: "deleteBranch",
      repo: TEST_REPO,
      branchName: "feature/done",
      forceDelete: false,
      deleteOnRemotes: ["origin"]
    });

    // Then: local delete is called
    expect(mocks.deleteBranch).toHaveBeenCalledTimes(1);
    expect(mocks.deleteBranch).toHaveBeenCalledWith(TEST_REPO, "feature/done", false);

    // Then: refresh is sent after local success
    expect(mocks.postMessage).toHaveBeenCalledWith({ command: "refresh" });

    // Then: deleteRemoteBranch is called for origin
    expect(mocks.deleteRemoteBranch).toHaveBeenCalledTimes(1);
    expect(mocks.deleteRemoteBranch).toHaveBeenCalledWith(TEST_REPO, "origin", "feature/done");
  });

  it("does not call deleteRemoteBranch when deleteOnRemotes is empty (TC-026)", async () => {
    // Given: local delete succeeds, deleteOnRemotes is empty
    mocks.deleteBranch.mockResolvedValue(null);

    // When: deleteBranch message with empty deleteOnRemotes is received
    await mocks.messageHandler.current!({
      command: "deleteBranch",
      repo: TEST_REPO,
      branchName: "feature/local-only",
      forceDelete: false,
      deleteOnRemotes: []
    });

    // Then: local delete is called and response is sent
    expect(mocks.deleteBranch).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "deleteBranch",
      status: null
    });

    // Then: deleteRemoteBranch is NOT called
    expect(mocks.deleteRemoteBranch).not.toHaveBeenCalled();

    // Then: no refresh message is sent (handled by frontend refreshOrError)
    const refreshCalls = mocks.postMessage.mock.calls.filter(
      (call: unknown[]) => (call[0] as Record<string, unknown>).command === "refresh"
    );
    expect(refreshCalls).toHaveLength(0);
  });

  it("sends refresh and error dialog when local succeeds but remote fails (TC-027)", async () => {
    // Given: local delete succeeds, remote delete fails
    mocks.deleteBranch.mockResolvedValue(null);
    const remoteError = "error: unable to delete 'feature/done': remote ref does not exist";
    mocks.deleteRemoteBranch.mockResolvedValue(remoteError);

    // When: deleteBranch message with deleteOnRemotes is received
    await mocks.messageHandler.current!({
      command: "deleteBranch",
      repo: TEST_REPO,
      branchName: "feature/done",
      forceDelete: false,
      deleteOnRemotes: ["origin"]
    });

    // Then: ResponseDeleteBranch with local success status
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "deleteBranch",
      status: null
    });

    // Then: refresh is sent
    expect(mocks.postMessage).toHaveBeenCalledWith({ command: "refresh" });

    // Then: error is reported via ResponseDeleteRemoteBranch
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "deleteRemoteBranch",
      status: `origin: ${remoteError}`
    });
  });

  it("does not attempt remote delete when local delete fails (TC-028)", async () => {
    // Given: local delete fails
    const localError = "error: The branch 'feature/done' is not fully merged.";
    mocks.deleteBranch.mockResolvedValue(localError);

    // When: deleteBranch message with deleteOnRemotes is received
    await mocks.messageHandler.current!({
      command: "deleteBranch",
      repo: TEST_REPO,
      branchName: "feature/done",
      forceDelete: false,
      deleteOnRemotes: ["origin"]
    });

    // Then: ResponseDeleteBranch with error status
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "deleteBranch",
      status: localError
    });

    // Then: deleteRemoteBranch is NOT called
    expect(mocks.deleteRemoteBranch).not.toHaveBeenCalled();

    // Then: no refresh is sent
    const refreshCalls = mocks.postMessage.mock.calls.filter(
      (call: unknown[]) => (call[0] as Record<string, unknown>).command === "refresh"
    );
    expect(refreshCalls).toHaveLength(0);
  });
});

describe("GitKeizuView loadCommits authorFilter (S10)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.getCommits.mockResolvedValue({
      commits: [],
      head: null,
      moreCommitsAvailable: false
    });

    const mockDataSource = {
      getNextHistoryPage: mocks.getNextHistoryPage,
      applyStash: mocks.applyStash,
      popStash: mocks.popStash,
      dropStash: mocks.dropStash,
      branchFromStash: mocks.branchFromStash,
      pushStash: mocks.pushStash,
      resetUncommitted: mocks.resetUncommitted,
      cleanUntrackedFiles: mocks.cleanUntrackedFiles,
      getCommitComparison: mocks.getCommitComparison,
      deleteBranch: mocks.deleteBranch,
      deleteRemoteBranch: mocks.deleteRemoteBranch,
      rebaseBranch: mocks.rebaseBranch,
      getCommits: mocks.getCommits
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  // @see docs/testing/perspectives/src/gitGraphView-test/01-message-routing-03.md (S45)
  describe("history continuations", () => {
    const request = {
      command: "loadCommits",
      repo: TEST_REPO,
      requestId: "history-request",
      branches: ["main"],
      authors: [],
      maxCommits: 400,
      showRemoteBranches: false,
      commitOrdering: "date",
      hard: true
    };
    const row = {
      hash: "head",
      author: "A",
      email: "a@example.com",
      date: 0,
      message: "top",
      parentHashes: [],
      refs: [],
      stash: null
    };
    // Case: TC-421
    it.each([{}, { pageToken: 12 }])(
      "relays the complete replacement for initial and incompatible requests (TC-421)",
      async (fields) => {
        const history = {
          commits: [row],
          head: row.hash,
          moreCommitsAvailable: true,
          pageToken: 13,
          authors: ["A"],
          worktrees: { branches: {}, detached: [] }
        };
        mocks.getCommits.mockResolvedValue(history);
        mocks.getNextHistoryPage.mockResolvedValue(undefined);
        await mocks.messageHandler.current!({ ...request, ...fields });
        expect(mocks.getCommits).toHaveBeenCalledTimes(1);
        expect(mocks.postMessage).toHaveBeenCalledWith({
          command: "loadCommits",
          requestId: request.requestId,
          hard: true,
          ...history
        });
      }
    );
    // Case: TC-422
    it("relays one 100-commit page without reading or transferring the prefix (TC-422)", async () => {
      const message = { ...request, pageToken: 12 };
      const page = {
        command: "appendCommits",
        repo: TEST_REPO,
        from: 12,
        baseCount: 300,
        commits: Array.from({ length: 100 }, (_, i) => ({ ...row, hash: String(300 + i) })),
        moreCommitsAvailable: true,
        pageToken: 13
      };
      mocks.getNextHistoryPage.mockResolvedValue(page);
      await mocks.messageHandler.current!(message);
      expect(mocks.getNextHistoryPage).toHaveBeenCalledWith(message);
      expect(mocks.getCommits).not.toHaveBeenCalled();
      expect(mocks.postMessage.mock.calls.map(([response]) => response)).toEqual([page]);
    });

    // @see docs/testing/perspectives/src/gitGraphView-test/01-message-routing-03.md (TC-426)
    // Case: TC-426
    it.each([
      { kind: "verified", hashes: [row.hash], requestedCount: 400, snapshot: "snapshot" },
      { kind: "historyChanged" },
      { kind: "unavailable" }
    ])("relays the $kind ordinary history to the issuing request (TC-426)", async (history) => {
      const result = { commits: [row], head: row.hash, moreCommitsAvailable: false, history };
      mocks.getCommits.mockResolvedValue(result);
      await mocks.messageHandler.current!(request);
      expect(mocks.postMessage).toHaveBeenCalledWith({
        command: "loadCommits",
        requestId: request.requestId,
        hard: true,
        ...result
      });
    });
  });

  it("passes authors array to dataSource.getCommits when specified (TC-029)", async () => {
    // Given: loadCommits message with authors array
    // When: RequestLoadCommits message with authors is received
    await mocks.messageHandler.current!({
      command: "loadCommits",
      repo: TEST_REPO,
      branches: ["main"],
      maxCommits: 300,
      showRemoteBranches: true,
      hard: false,
      authors: ["Alice"],
      commitOrdering: "date"
    });

    // Then: getCommits is called with branches and authors arrays
    expect(mocks.getCommits).toHaveBeenCalledTimes(1);
    expect(mocks.getCommits).toHaveBeenCalledWith(
      TEST_REPO,
      ["main"],
      300,
      true,
      ["Alice"],
      "date"
    );
  });

  it("passes empty arrays to dataSource.getCommits when no filter (TC-030)", async () => {
    // Given: loadCommits message with empty arrays
    // When: RequestLoadCommits message with empty branches/authors is received
    await mocks.messageHandler.current!({
      command: "loadCommits",
      repo: TEST_REPO,
      branches: [],
      maxCommits: 300,
      showRemoteBranches: true,
      hard: false,
      authors: [],
      commitOrdering: "date"
    });

    // Then: getCommits is called with empty arrays
    expect(mocks.getCommits).toHaveBeenCalledTimes(1);
    expect(mocks.getCommits).toHaveBeenCalledWith(TEST_REPO, [], 300, true, [], "date");
  });
});

// S32: createBranch オーケストレーション
// @see docs/testing/perspectives/src/gitGraphView-test/01-message-routing-03.md
describe("GitKeizuView createBranch + checkout orchestration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.createBranch.mockResolvedValue(null);
    mocks.checkoutBranch.mockResolvedValue({ kind: "completed", status: null });

    const mockDataSource = {
      applyStash: mocks.applyStash,
      popStash: mocks.popStash,
      dropStash: mocks.dropStash,
      branchFromStash: mocks.branchFromStash,
      pushStash: mocks.pushStash,
      resetUncommitted: mocks.resetUncommitted,
      cleanUntrackedFiles: mocks.cleanUntrackedFiles,
      getCommitComparison: mocks.getCommitComparison,
      createBranch: mocks.createBranch,
      checkoutBranch: mocks.checkoutBranch,
      deleteRemoteBranch: mocks.deleteRemoteBranch,
      rebaseBranch: mocks.rebaseBranch,
      deleteBranch: mocks.deleteBranch,
      getCommits: mocks.getCommits
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("returns partial success when the created branch fails to check out (TC-152)", async () => {
    // Case: TC-152
    // Given: createBranch succeeds and the local checkout reports a git failure
    mocks.createBranch.mockResolvedValue(null);
    mocks.checkoutBranch.mockResolvedValue({ kind: "completed", status: "fatal: pathspec" });

    // When: createBranch message with checkout=true is received
    await mocks.messageHandler.current!({
      command: "createBranch",
      repo: TEST_REPO,
      branchName: "feature/x",
      commitHash: "abc123",
      checkout: true
    });

    // Then: the existing partial success message is preserved
    expect(sentMessages("createBranch")).toEqual([
      {
        command: "createBranch",
        status: "Branch 'feature/x' was created, but checkout failed: fatal: pathspec"
      }
    ]);
  });

  it("checks out the created branch and reports full success (TC-153)", async () => {
    // Case: TC-153
    // Given: both createBranch and the local checkout succeed
    mocks.createBranch.mockResolvedValue(null);
    mocks.checkoutBranch.mockResolvedValue({ kind: "completed", status: null });

    // When: createBranch message with checkout=true is received
    await mocks.messageHandler.current!({
      command: "createBranch",
      repo: TEST_REPO,
      branchName: "feature/x",
      commitHash: "abc123",
      checkout: true
    });

    // Then: the local checkout is requested once and the response reports success
    expect(mocks.checkoutBranch).toHaveBeenCalledTimes(1);
    expect(mocks.checkoutBranch).toHaveBeenCalledWith(TEST_REPO, "feature/x", null);
    expect(sentMessages("createBranch")).toEqual([{ command: "createBranch", status: null }]);
  });

  it("describes a non-completed checkout kind in the partial success message (TC-154)", async () => {
    // Case: TC-154
    // Given: createBranch succeeds but the checkout is refused before running git
    mocks.createBranch.mockResolvedValue(null);
    mocks.checkoutBranch.mockResolvedValue({ kind: "invalidRef" });

    // When: createBranch message with checkout=true is received
    await mocks.messageHandler.current!({
      command: "createBranch",
      repo: TEST_REPO,
      branchName: "feature/x",
      commitHash: "abc123",
      checkout: true
    });

    // Then: the message describes the refusal instead of undefined or a raw kind value
    const responses = sentMessages("createBranch") as { status: string | null }[];
    expect(responses).toHaveLength(1);
    expect(responses[0].status).toBe(
      "Branch 'feature/x' was created, but checkout failed: Invalid ref name."
    );
  });

  it("does not call checkoutBranch when checkout=false (TC-155)", async () => {
    // Case: TC-155
    // Given: createBranch succeeds
    mocks.createBranch.mockResolvedValue(null);

    // When: createBranch message with checkout=false is received
    await mocks.messageHandler.current!({
      command: "createBranch",
      repo: TEST_REPO,
      branchName: "feature/x",
      commitHash: "abc123",
      checkout: false
    });

    // Then: checkoutBranch is NOT called, status is null
    expect(mocks.checkoutBranch).not.toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "createBranch",
      status: null
    });
  });

  it("returns error and skips checkout when createBranch fails (TC-156)", async () => {
    // Case: TC-156
    // Given: createBranch fails
    const errorMsg = "fatal: branch exists";
    mocks.createBranch.mockResolvedValue(errorMsg);

    // When: createBranch message with checkout=true is received
    await mocks.messageHandler.current!({
      command: "createBranch",
      repo: TEST_REPO,
      branchName: "feature/x",
      commitHash: "abc123",
      checkout: true
    });

    // Then: checkoutBranch is NOT called, error status is returned
    expect(mocks.checkoutBranch).not.toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "createBranch",
      status: errorMsg
    });
  });

  it("does not call checkoutBranch when checkout is undefined - legacy compat (TC-157)", async () => {
    // Case: TC-157
    // Given: createBranch succeeds
    mocks.createBranch.mockResolvedValue(null);

    // When: createBranch message without checkout field (legacy message)
    await mocks.messageHandler.current!({
      command: "createBranch",
      repo: TEST_REPO,
      branchName: "feature/x",
      commitHash: "abc123"
    });

    // Then: checkoutBranch is NOT called (undefined is falsy), status is null
    expect(mocks.checkoutBranch).not.toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "createBranch",
      status: null
    });
  });
});

/* ------------------------------------------------------------------ */
/* S12: loadCommits branches/authors array passthrough                  */
/* ------------------------------------------------------------------ */

describe("GitKeizuView loadCommits branches/authors array passthrough (S12)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.getCommits.mockResolvedValue({
      commits: [],
      head: null,
      moreCommitsAvailable: false,
      authors: []
    });

    const ds = {
      getCommits: mocks.getCommits
    } as unknown as DataSource;

    const es = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const am = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const rm = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow("/test/extension", ds, es, am, rm, savedDiffs);
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("passes branches and authors arrays to getCommits (TC-037)", async () => {
    // Given: loadCommits message with branches=["main","dev"] and authors=["Alice"]
    // When: message is received
    await mocks.messageHandler.current!({
      command: "loadCommits",
      repo: TEST_REPO,
      branches: ["main", "dev"],
      maxCommits: 300,
      showRemoteBranches: true,
      hard: false,
      authors: ["Alice"],
      commitOrdering: "date"
    });

    // Then: getCommits is called with the exact arrays
    expect(mocks.getCommits).toHaveBeenCalledTimes(1);
    expect(mocks.getCommits).toHaveBeenCalledWith(
      TEST_REPO,
      ["main", "dev"],
      300,
      true,
      ["Alice"],
      "date"
    );
  });

  it("passes empty arrays to getCommits for show-all mode (TC-038)", async () => {
    // Given: loadCommits message with empty branches and authors
    // When: message is received
    await mocks.messageHandler.current!({
      command: "loadCommits",
      repo: TEST_REPO,
      branches: [],
      maxCommits: 300,
      showRemoteBranches: true,
      hard: false,
      authors: [],
      commitOrdering: "date"
    });

    // Then: getCommits is called with empty arrays
    expect(mocks.getCommits).toHaveBeenCalledTimes(1);
    expect(mocks.getCommits).toHaveBeenCalledWith(TEST_REPO, [], 300, true, [], "date");
  });
});

describe("GitKeizuView merge/cherry-pick handler and viewState dialogDefaults (S13)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;
    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.mergeBranch.mockResolvedValue(null);
    mocks.mergeCommit.mockResolvedValue(null);
    mocks.cherrypickCommit.mockResolvedValue(null);
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  function createPanel(): void {
    const ds = {
      applyStash: mocks.applyStash,
      popStash: mocks.popStash,
      dropStash: mocks.dropStash,
      branchFromStash: mocks.branchFromStash,
      pushStash: mocks.pushStash,
      resetUncommitted: mocks.resetUncommitted,
      cleanUntrackedFiles: mocks.cleanUntrackedFiles,
      getCommitComparison: mocks.getCommitComparison,
      mergeBranch: mocks.mergeBranch,
      mergeCommit: mocks.mergeCommit,
      cherrypickCommit: mocks.cherrypickCommit
    } as unknown as DataSource;

    const es = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const am = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const rm = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow("/test/extension", ds, es, am, rm, savedDiffs);
  }

  function getPanelHtml(): string {
    const panelMock = vi.mocked(vscode.window.createWebviewPanel).mock.results[0].value as {
      webview: { html: string };
    };
    return panelMock.webview.html;
  }

  function parseViewState(html: string): Record<string, unknown> {
    const match = html.match(/var viewState = (.+?);/);
    expect(match).not.toBeNull();
    return JSON.parse(match![1]);
  }

  it("includes dialogDefaults in viewState from Config (TC-039)", async () => {
    // Given: config.dialogDefaults() returns default values
    // When: panel is created
    createPanel();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Then: viewState in HTML contains dialogDefaults matching Config.dialogDefaults()
    const viewState = parseViewState(getPanelHtml());
    expect(viewState.dialogDefaults).toEqual({
      merge: { noFastForward: true, squashCommits: false, noCommit: false },
      cherryPick: { recordOrigin: false, noCommit: false },
      stashUncommittedChanges: { includeUntracked: false },
      createWorktree: { openTerminal: true },
      removeWorktree: { deleteBranch: true }
    });
  });

  // S44: Worktree path settings sent to the webview
  // @see docs/testing/perspectives/src/gitGraphView-test/03-worktree-actions-01.md
  it("includes the worktree path template in viewState (TC-419)", async () => {
    // Case: TC-419
    createPanel();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const viewState = parseViewState(getPanelHtml());
    expect(viewState.worktreePath).toEqual({
      template: `${"$"}{repoPath}/../${"$"}{repoName}-${"$"}{branch}`,
      homeDir: homedir(),
      platform: process.platform === "win32" ? "win32" : "posix",
      cwd: process.cwd(),
      driveCwd: windowsDriveDirectories(process.env)
    });
  });

  it("includes showRecentActions in viewState from Config (TC-065)", async () => {
    // Case: TC-065
    // Given: config.showRecentActions() returns true in the default mock

    // When: panel is created
    createPanel();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Then: viewState in HTML contains showRecentActions=true
    const viewState = parseViewState(getPanelHtml());
    expect(viewState.showRecentActions).toBe(true);
  });

  it("passes squash=true noCommit=false to DataSource.mergeBranch (TC-040)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    createPanel();

    // When: RequestMergeBranch message is received with squash=true, noCommit=false
    await mocks.messageHandler.current!({
      command: "mergeBranch",
      repo: TEST_REPO,
      branchName: "feature-branch",
      createNewCommit: true,
      squash: true,
      noCommit: false
    });

    // Then: DataSource.mergeBranch is called with squash=true, noCommit=false
    expect(mocks.mergeBranch).toHaveBeenCalledTimes(1);
    expect(mocks.mergeBranch).toHaveBeenCalledWith(TEST_REPO, "feature-branch", true, true, false);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "mergeBranch",
      status: null
    });
  });

  it("passes squash=false noCommit=true to DataSource.mergeCommit (TC-041)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    createPanel();
    const commitHash = "abc1234567890abcdef1234567890abcdef123456";

    // When: RequestMergeCommit message is received with squash=false, noCommit=true
    await mocks.messageHandler.current!({
      command: "mergeCommit",
      repo: TEST_REPO,
      commitHash,
      createNewCommit: false,
      squash: false,
      noCommit: true
    });

    // Then: DataSource.mergeCommit is called with squash=false, noCommit=true
    expect(mocks.mergeCommit).toHaveBeenCalledTimes(1);
    expect(mocks.mergeCommit).toHaveBeenCalledWith(TEST_REPO, commitHash, false, false, true);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "mergeCommit",
      status: null
    });
  });

  it("passes recordOrigin=true noCommit=true to DataSource.cherrypickCommit (TC-042)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    createPanel();
    const commitHash = "def4567890abcdef1234567890abcdef12345678";

    // When: RequestCherrypickCommit message is received with recordOrigin=true, noCommit=true
    await mocks.messageHandler.current!({
      command: "cherrypickCommit",
      repo: TEST_REPO,
      commitHash,
      parentIndex: 1,
      recordOrigin: true,
      noCommit: true
    });

    // Then: DataSource.cherrypickCommit is called with recordOrigin=true, noCommit=true
    expect(mocks.cherrypickCommit).toHaveBeenCalledTimes(1);
    expect(mocks.cherrypickCommit).toHaveBeenCalledWith(TEST_REPO, commitHash, 1, true, true);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "cherrypickCommit",
      status: null
    });
  });

  it("passes recordOrigin=false noCommit=false for legacy compat (TC-043)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    createPanel();
    const commitHash = "1234567890abcdef1234567890abcdef12345678";

    // When: RequestCherrypickCommit message is received with recordOrigin=false, noCommit=false
    await mocks.messageHandler.current!({
      command: "cherrypickCommit",
      repo: TEST_REPO,
      commitHash,
      parentIndex: 0,
      recordOrigin: false,
      noCommit: false
    });

    // Then: DataSource.cherrypickCommit is called with recordOrigin=false, noCommit=false
    expect(mocks.cherrypickCommit).toHaveBeenCalledTimes(1);
    expect(mocks.cherrypickCommit).toHaveBeenCalledWith(TEST_REPO, commitHash, 0, false, false);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "cherrypickCommit",
      status: null
    });
  });
});

describe("GitKeizuView viewState commitOrdering / loadCommits handler (S14)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;
    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.getCommits.mockResolvedValue({
      commits: [],
      head: null,
      moreCommitsAvailable: false,
      authors: []
    });
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  function createPanel(): void {
    const ds = {
      getCommits: mocks.getCommits
    } as unknown as DataSource;

    const es = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const am = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const rm = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow("/test/extension", ds, es, am, rm, savedDiffs);
  }

  function getPanelHtml(): string {
    const panelMock = vi.mocked(vscode.window.createWebviewPanel).mock.results[0].value as {
      webview: { html: string };
    };
    return panelMock.webview.html;
  }

  function parseViewState(html: string): Record<string, unknown> {
    const match = html.match(/var viewState = (.+?);/);
    expect(match).not.toBeNull();
    return JSON.parse(match![1]);
  }

  it("includes commitOrdering in viewState from Config (TC-044)", async () => {
    // Given: config.commitOrdering() returns "date" (default mock)
    // When: panel is created
    createPanel();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Then: viewState in HTML contains commitOrdering matching Config.commitOrdering()
    const viewState = parseViewState(getPanelHtml());
    expect(viewState.commitOrdering).toBe("date");
  });

  it("passes commitOrdering='topo' to dataSource.getCommits (TC-045)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    createPanel();

    // When: loadCommits message with commitOrdering="topo" is received
    await mocks.messageHandler.current!({
      command: "loadCommits",
      repo: TEST_REPO,
      branches: ["main"],
      maxCommits: 300,
      showRemoteBranches: true,
      hard: false,
      authors: [],
      commitOrdering: "topo"
    });

    // Then: dataSource.getCommits() is called with commitOrdering="topo"
    expect(mocks.getCommits).toHaveBeenCalledTimes(1);
    expect(mocks.getCommits).toHaveBeenCalledWith(TEST_REPO, ["main"], 300, true, [], "topo");
  });

  it("passes commitOrdering='author-date' to dataSource.getCommits (TC-046)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    createPanel();

    // When: loadCommits message with commitOrdering="author-date" is received
    await mocks.messageHandler.current!({
      command: "loadCommits",
      repo: TEST_REPO,
      branches: ["main"],
      maxCommits: 300,
      showRemoteBranches: true,
      hard: false,
      authors: [],
      commitOrdering: "author-date"
    });

    // Then: dataSource.getCommits() is called with commitOrdering="author-date"
    expect(mocks.getCommits).toHaveBeenCalledTimes(1);
    expect(mocks.getCommits).toHaveBeenCalledWith(
      TEST_REPO,
      ["main"],
      300,
      true,
      [],
      "author-date"
    );
  });

  it("passes commitOrdering='date' to dataSource.getCommits for default behavior (TC-047)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    createPanel();

    // When: loadCommits message with commitOrdering="date" is received
    await mocks.messageHandler.current!({
      command: "loadCommits",
      repo: TEST_REPO,
      branches: ["main"],
      maxCommits: 300,
      showRemoteBranches: true,
      hard: false,
      authors: [],
      commitOrdering: "date"
    });

    // Then: dataSource.getCommits() is called with commitOrdering="date"
    expect(mocks.getCommits).toHaveBeenCalledTimes(1);
    expect(mocks.getCommits).toHaveBeenCalledWith(TEST_REPO, ["main"], 300, true, [], "date");
  });

  it("normalizes maxCommits=0 to 1 before calling dataSource.getCommits (TC-068)", async () => {
    // Case: TC-068
    // Given: GitKeizuView instance with mocked DataSource
    createPanel();

    // When: loadCommits message arrives with maxCommits=0
    await mocks.messageHandler.current!({
      command: "loadCommits",
      repo: TEST_REPO,
      branches: ["main"],
      maxCommits: 0,
      showRemoteBranches: true,
      hard: false,
      authors: [],
      commitOrdering: "date"
    });

    // Then: dataSource.getCommits is called with maxCommits=1 (normalized)
    expect(mocks.getCommits).toHaveBeenCalledTimes(1);
    expect(mocks.getCommits).toHaveBeenCalledWith(TEST_REPO, ["main"], 1, true, [], "date");
  });

  it("normalizes negative maxCommits to 1 before calling dataSource.getCommits (TC-069)", async () => {
    // Case: TC-069
    // Given: GitKeizuView instance with mocked DataSource
    createPanel();

    // When: loadCommits message arrives with maxCommits=-10
    await mocks.messageHandler.current!({
      command: "loadCommits",
      repo: TEST_REPO,
      branches: ["main"],
      maxCommits: -10,
      showRemoteBranches: true,
      hard: false,
      authors: [],
      commitOrdering: "date"
    });

    // Then: dataSource.getCommits is called with maxCommits=1 (normalized)
    expect(mocks.getCommits).toHaveBeenCalledTimes(1);
    expect(mocks.getCommits).toHaveBeenCalledWith(TEST_REPO, ["main"], 1, true, [], "date");
  });
});

// @see docs/testing/perspectives/src/gitGraphView-test/01-message-routing-02.md
describe("GitKeizuView opens commit and working-tree diffs (S47)", () => {
  const selectedHash = "def4567890abcdef1234567890abcdef12345678";
  const getBranches = vi.fn();
  const setLastActiveRepo = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.executeCommand.mockResolvedValue(undefined);
    mocks.encodeDiffDocUri.mockImplementation(
      (_repo: string, filePath: string, commit: string) => ({
        toString: () => `git-keizu:${filePath}?commit=${commit}`
      })
    );

    const mockDataSource = {
      resolveRefToHash: mocks.resolveRefToHash,
      getBranches,
      getRepositoryStateWatchPaths: vi.fn().mockResolvedValue([])
    } as unknown as DataSource;
    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo
    } as unknown as ExtensionState;
    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;
    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it.each([
    // Case: TC-431
    { id: "TC-431", commitHash: UNCOMMITTED_CHANGES_HASH, compareWithHash: selectedHash },
    // Case: TC-432
    { id: "TC-432", commitHash: selectedHash, compareWithHash: UNCOMMITTED_CHANGES_HASH }
  ])(
    "opens the selected commit against the saved file ($id)",
    async ({ commitHash, compareWithHash }) => {
      const left = { scheme: "git-keizu" };
      const right = { scheme: "git-keizu-saved" };
      mocks.encodeDiffDocUri.mockReturnValueOnce(left);
      mocks.captureSavedFile.mockResolvedValueOnce(right);

      await mocks.messageHandler.current!({
        command: "viewDiff",
        repo: TEST_REPO,
        commitHash,
        oldFilePath: "src/old.ts",
        newFilePath: "src/new.ts",
        type: "R",
        compareWithHash
      });

      expect(mocks.resolveRefToHash).not.toHaveBeenCalled();
      expect(mocks.encodeDiffDocUri).toHaveBeenCalledWith(TEST_REPO, "src/old.ts", selectedHash);
      expect(mocks.captureSavedFile).toHaveBeenCalledWith(TEST_REPO, "src/new.ts", "R");
      expect(mocks.executeCommand).toHaveBeenCalledWith(
        "vscode.diff",
        left,
        right,
        "new.ts (def45678 ↔ Uncommitted)",
        { preview: true }
      );
      expect(mocks.postMessage).toHaveBeenCalledWith({ command: "viewDiff", success: true });
    }
  );

  it("uses the commit hash directly for a normal commit in compare mode (TC-090)", async () => {
    // Case: TC-090
    // Given: compare mode where the fromHash is a normal commit
    const commitHash = "abc1234567890abcdef1234567890abcdef123456";

    // When: viewDiff compares a normal commit against another commit
    await mocks.messageHandler.current!({
      command: "viewDiff",
      repo: TEST_REPO,
      commitHash,
      oldFilePath: "src/old.ts",
      newFilePath: "src/new.ts",
      type: "M",
      compareWithHash: "def4567890abcdef1234567890abcdef12345678"
    });

    // Then: resolveRefToHash is not consulted and the commit hash is used directly
    expect(mocks.resolveRefToHash).not.toHaveBeenCalled();
    expect(mocks.encodeDiffDocUri).toHaveBeenCalledWith(TEST_REPO, "src/old.ts", commitHash);
  });

  // Case: TC-434
  it("skips the editor on read failure and releases only the URI of a rejected open", async () => {
    const request = {
      command: "viewDiff",
      repo: TEST_REPO,
      commitHash: UNCOMMITTED_CHANGES_HASH,
      compareWithHash: selectedHash,
      type: "M",
      oldFilePath: "story.txt",
      newFilePath: "story.txt"
    };
    mocks.captureSavedFile.mockRejectedValueOnce(new Error("Cannot read file"));
    await mocks.messageHandler.current!(request);
    expect(mocks.postMessage).toHaveBeenLastCalledWith({ command: "viewDiff", success: false });
    expect(mocks.executeCommand).not.toHaveBeenCalled();
    expect(mocks.releaseSavedFile).not.toHaveBeenCalled();

    const kept = { scheme: "git-keizu-saved", path: "/kept/story.txt" };
    const rejected = { scheme: "git-keizu-saved", path: "/rejected/story.txt" };
    mocks.captureSavedFile.mockResolvedValueOnce(kept).mockResolvedValueOnce(rejected);
    await mocks.messageHandler.current!(request);
    expect(mocks.postMessage).toHaveBeenLastCalledWith({ command: "viewDiff", success: true });
    mocks.executeCommand.mockRejectedValueOnce(new Error("Cannot open diff"));
    await mocks.messageHandler.current!(request);
    expect(mocks.postMessage).toHaveBeenLastCalledWith({ command: "viewDiff", success: false });
    expect(mocks.releaseSavedFile).toHaveBeenCalledExactlyOnceWith(rejected);
  });

  it("resolves HEAD and appends a version query in uncommitted delete mode (TC-092)", async () => {
    // Case: TC-092
    // Given: non-compare uncommitted mode, type "D"; resolveRefToHash returns a fixed hash
    mocks.resolveRefToHash.mockResolvedValue("cafe01");

    // When: viewDiff renders a deleted uncommitted file
    await mocks.messageHandler.current!({
      command: "viewDiff",
      repo: TEST_REPO,
      commitHash: UNCOMMITTED_CHANGES_HASH,
      oldFilePath: "src/file.ts",
      newFilePath: "src/file.ts",
      type: "D"
    });

    // Then: the left URI uses the resolved hash and the right URI carries a version query
    expect(mocks.encodeDiffDocUri).toHaveBeenCalledWith(TEST_REPO, "src/file.ts", "cafe01");
    expect(mocks.encodeDiffDocUri).toHaveBeenCalledWith(
      TEST_REPO,
      "src/file.ts",
      UNCOMMITTED_CHANGES_HASH,
      expect.any(String)
    );
  });

  it("returns success=false when vscode.diff rejects in compare mode (TC-093)", async () => {
    // Case: TC-093
    // Given: compare mode and executeCommand rejects
    mocks.resolveRefToHash.mockResolvedValue("deadbeef");
    mocks.executeCommand.mockRejectedValueOnce(new Error("diff editor unavailable"));

    // When: viewDiff message with compareWithHash is dispatched
    await mocks.messageHandler.current!({
      command: "viewDiff",
      repo: TEST_REPO,
      commitHash: "abc1234567890abcdef1234567890abcdef123456",
      oldFilePath: "src/old.ts",
      newFilePath: "src/new.ts",
      type: "M",
      compareWithHash: "def4567890abcdef1234567890abcdef12345678"
    });

    // Then: success=false is posted; the rejection is swallowed by the try/catch
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "viewDiff",
      success: false
    });
  });

  it("returns success=false when vscode.diff rejects in uncommitted mode (TC-094)", async () => {
    // Case: TC-094
    // Given: uncommitted mode and executeCommand rejects
    mocks.resolveRefToHash.mockResolvedValue("cafe01");
    mocks.executeCommand.mockRejectedValueOnce(new Error("diff editor unavailable"));

    // When: viewDiff message for uncommitted changes is dispatched
    await mocks.messageHandler.current!({
      command: "viewDiff",
      repo: TEST_REPO,
      commitHash: UNCOMMITTED_CHANGES_HASH,
      oldFilePath: "src/file.ts",
      newFilePath: "src/file.ts",
      type: "M"
    });

    // Then: success=false is posted; the rejection is swallowed by the try/catch
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "viewDiff",
      success: false
    });
  });

  it("returns success=false when vscode.diff rejects in normal commit mode (TC-095)", async () => {
    // Case: TC-095
    // Given: a normal commit (no compareWithHash) and executeCommand rejects
    mocks.executeCommand.mockRejectedValueOnce(new Error("diff editor unavailable"));

    // When: viewDiff message for a normal commit is dispatched
    await mocks.messageHandler.current!({
      command: "viewDiff",
      repo: TEST_REPO,
      commitHash: "abc1234567890abcdef1234567890abcdef123456",
      oldFilePath: "src/file.ts",
      newFilePath: "src/file.ts",
      type: "M"
    });

    // Then: success=false is posted; the rejection is swallowed by the try/catch
    expect(mocks.resolveRefToHash).not.toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "viewDiff",
      success: false
    });
  });

  // @see docs/testing/perspectives/src/gitGraphView-test/01-message-routing-02.md (S50)
  describe("historical image requests", () => {
    const otherRepo = "/test/other-repo";
    const request = {
      command: "viewDiff",
      image: true,
      repo: TEST_REPO,
      commitHash: selectedHash,
      oldFilePath: "pics/old #.JPG",
      newFilePath: "pics/new%.jpeg",
      type: "R"
    } satisfies RequestViewDiff;
    const left = { scheme: "git", path: "/parent-image" };
    const right = { scheme: "git", path: "/selected-image" };
    const preview = { preview: true };
    const renameCommand = ["vscode.diff", left, right, "new%.jpeg (def45678^ ↔ def45678)", preview];
    const ok = { command: "viewDiff", success: true };
    const failure = { command: "viewDiff", success: false };
    const getRepository = vi.fn();
    const getAPI = vi.fn(() => ({ getRepository }));
    const git = { enabled: true, getAPI };
    const activate = vi.fn<() => Promise<typeof git>>();

    function route(overrides: Partial<RequestViewDiff> = {}) {
      return mocks.messageHandler.current!({ ...request, ...overrides });
    }

    function deferActivation() {
      let resolve!: (gitExtension: typeof git) => void;
      const pending = new Promise<typeof git>((done) => {
        resolve = done;
      });
      activate.mockReturnValueOnce(pending);
      return () => resolve(git);
    }

    function expectNoTextFallback() {
      expect(mocks.encodeDiffDocUri).not.toHaveBeenCalled();
      expect(mocks.captureSavedFile).not.toHaveBeenCalled();
      expect(mocks.resolveRefToHash).not.toHaveBeenCalled();
    }

    beforeEach(() => {
      getRepository.mockReset().mockReturnValue({ rootUri: { fsPath: TEST_REPO } });
      mocks.historicalImageUri.mockReset();
      getAPI.mockClear();
      activate.mockReset().mockResolvedValue(git);
      mocks.getExtension.mockReset().mockReturnValue({ activate });
    });

    afterEach(() => {
      mocks.getExtension.mockReset();
    });

    // Case: TC-451
    it("keeps both rename operands in the requested repo when selection changes during activation", async () => {
      const resumeActivation = deferActivation();
      mocks.historicalImageUri.mockReturnValueOnce(left).mockReturnValueOnce(right);
      mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo", [otherRepo]: "Other Repo" });
      getBranches.mockResolvedValue({ branches: [], head: null, error: false });
      const panel = vi.mocked(vscode.window.createWebviewPanel).mock.results.at(-1)!.value;
      await vi.waitFor(() => expect(panel.webview.html).toContain("var viewState"));
      const { viewId } = JSON.parse(panel.webview.html.match(/var viewState = (.+?);/)![1]);

      const pending = route();
      expect(mocks.getExtension).toHaveBeenCalledExactlyOnceWith("vscode.git");
      expect(activate).toHaveBeenCalledTimes(1);
      expect(mocks.executeCommand).not.toHaveBeenCalled();
      expect(sentMessages("viewDiff")).toStrictEqual([]);

      await mocks.messageHandler.current!({
        command: "loadBranches",
        repo: otherRepo,
        viewId,
        selectionGeneration: 1,
        requestId: 1,
        showRemoteBranches: true,
        hard: true
      });
      expect(setLastActiveRepo).toHaveBeenCalledExactlyOnceWith(otherRepo);
      resumeActivation();
      await pending;

      const oldUri = expect.objectContaining({ fsPath: `${TEST_REPO}/pics/old #.JPG` });
      const newUri = expect.objectContaining({ fsPath: `${TEST_REPO}/pics/new%.jpeg` });
      expect(getAPI).toHaveBeenCalledExactlyOnceWith(1);
      expect(getRepository.mock.calls).toStrictEqual([[oldUri], [newUri]]);
      expect(mocks.historicalImageUri.mock.calls).toStrictEqual([
        [TEST_REPO, `${selectedHash}^`, "pics/old #.JPG"],
        [TEST_REPO, selectedHash, "pics/new%.jpeg"]
      ]);
      expect(mocks.executeCommand.mock.calls).toStrictEqual([renameCommand]);
      expect(mocks.executeCommand.mock.calls[0][1]).toBe(left);
      expect(mocks.executeCommand.mock.calls[0][2]).toBe(right);
      expect(sentMessages("viewDiff")).toStrictEqual([ok]);
      expectNoTextFallback();
    });

    // Case: TC-451
    it("uses the first parent of a merge for the left operand of an image modification", async () => {
      const mergeHash = "6446aa29853e8715b43fddb95b8f69c648cc719b";
      const filePath = "pics/merge.png";
      mocks.historicalImageUri.mockReturnValueOnce(left).mockReturnValueOnce(right);

      await route({
        commitHash: mergeHash,
        type: "M",
        oldFilePath: filePath,
        newFilePath: filePath
      });

      expect(mocks.historicalImageUri.mock.calls).toStrictEqual([
        [TEST_REPO, `${mergeHash}^`, filePath],
        [TEST_REPO, mergeHash, filePath]
      ]);
      expect(mocks.executeCommand).toHaveBeenCalledExactlyOnceWith(
        "vscode.diff",
        left,
        right,
        "merge.png (6446aa29^ ↔ 6446aa29)",
        preview
      );
      expect(sentMessages("viewDiff")).toStrictEqual([ok]);
      expectNoTextFallback();
    });

    it.each([
      // Case: TC-452. A parent lookup at the same path would address a directory.
      {
        label: "addition replacing a parent directory",
        type: "A",
        commitHash: selectedHash,
        oldFilePath: "pics/replaced.png",
        newFilePath: "pics/replaced.png",
        filePath: "pics/replaced.png",
        ref: selectedHash
      },
      // Case: TC-452
      {
        label: "root addition",
        type: "A",
        commitHash: "abc123",
        oldFilePath: "pics/absent.png",
        newFilePath: "pics/root.png",
        filePath: "pics/root.png",
        ref: "abc123"
      },
      // Case: TC-453
      {
        label: "deletion",
        type: "D",
        commitHash: selectedHash,
        oldFilePath: "pics/deleted.png",
        newFilePath: "pics/absent.png",
        filePath: "pics/deleted.png",
        ref: `${selectedHash}^`
      }
    ] as const)(
      "opens only the existing side for a $label",
      async ({ label, filePath, ref, ...change }) => {
        const onlyUri = { scheme: "git-keizu-image", path: label };
        mocks.historicalImageUri.mockImplementation((_repo, candidateRef) => {
          if (candidateRef !== ref) throw new Error("The other side is not an image blob");
          return onlyUri;
        });

        await route(change);

        const fileUri = expect.objectContaining({ fsPath: `${TEST_REPO}/${filePath}` });
        expect(getRepository).toHaveBeenCalledExactlyOnceWith(fileUri);
        expect(mocks.historicalImageUri).toHaveBeenCalledExactlyOnceWith(TEST_REPO, ref, filePath);
        expect(mocks.executeCommand).toHaveBeenCalledExactlyOnceWith(
          "vscode.open",
          onlyUri,
          preview
        );
        expect(sentMessages("viewDiff")).toStrictEqual([ok]);
        expectNoTextFallback();
      }
    );

    // Case: TC-454
    it.each([
      {
        label: "missing built-in Git",
        arrange: () => mocks.getExtension.mockReturnValueOnce(undefined)
      },
      {
        label: "disabled built-in Git",
        arrange: () => activate.mockResolvedValueOnce({ ...git, enabled: false })
      },
      {
        label: "rejected activation",
        arrange: () => activate.mockRejectedValueOnce(new Error("Activation failed"))
      },
      {
        label: "API exception",
        arrange: () =>
          getAPI.mockImplementationOnce(() => {
            throw new Error("Git API unavailable");
          })
      },
      {
        label: "URI factory failure on the second side",
        arrange: () =>
          mocks.historicalImageUri.mockReturnValueOnce(left).mockImplementationOnce(() => {
            throw new Error("Cannot build selected URI");
          })
      },
      { label: "no repository", arrange: () => getRepository.mockReturnValueOnce(null) },
      {
        label: "different repository root",
        arrange: () => getRepository.mockReturnValueOnce({ rootUri: { fsPath: otherRepo } })
      }
    ])("returns one failure before editor dispatch for $label", async ({ arrange }) => {
      arrange();

      await route();

      expect(mocks.executeCommand).not.toHaveBeenCalled();
      expect(sentMessages("viewDiff")).toStrictEqual([failure]);
      expectNoTextFallback();
    });

    // Case: TC-454
    it.each(["/absolute.png", "../outside.png"])(
      "rejects the historical path %s",
      async (oldFilePath) => {
        await route({ oldFilePath });

        expect(getRepository).not.toHaveBeenCalled();
        expect(mocks.historicalImageUri).not.toHaveBeenCalled();
        expect(mocks.executeCommand).not.toHaveBeenCalled();
        expect(sentMessages("viewDiff")).toStrictEqual([failure]);
      }
    );

    // Case: TC-454
    it("rejects an image request for a repo removed before dispatch", async () => {
      mocks.getRepos.mockReturnValue({ [otherRepo]: "Other Repo" });

      await route();

      expect(mocks.getExtension).not.toHaveBeenCalled();
      expect(mocks.executeCommand).not.toHaveBeenCalled();
      expect(sentMessages("viewDiff")).toStrictEqual([failure]);
    });

    // Case: TC-454
    it("rechecks repo registration after asynchronous activation", async () => {
      const resumeActivation = deferActivation();
      const pending = route();
      expect(activate).toHaveBeenCalledTimes(1);
      expect(sentMessages("viewDiff")).toStrictEqual([]);
      mocks.getRepos.mockReturnValue({ [otherRepo]: "Other Repo" });

      resumeActivation();
      await pending;

      expect(getAPI).not.toHaveBeenCalled();
      expect(mocks.executeCommand).not.toHaveBeenCalled();
      expect(sentMessages("viewDiff")).toStrictEqual([failure]);
    });

    // Case: TC-455
    it("replies once to an editor rejection and only opens again on fresh activation", async () => {
      mocks.historicalImageUri.mockReturnValueOnce(left).mockReturnValueOnce(right);
      mocks.executeCommand.mockRejectedValueOnce(new Error("Image diff unavailable"));

      await route();

      expect(mocks.executeCommand.mock.calls).toStrictEqual([renameCommand]);
      expect(sentMessages("viewDiff")).toStrictEqual([failure]);
      expectNoTextFallback();

      mocks.historicalImageUri.mockReturnValueOnce(left).mockReturnValueOnce(right);
      await route();

      expect(mocks.executeCommand.mock.calls).toStrictEqual([renameCommand, renameCommand]);
      expect(sentMessages("viewDiff")).toStrictEqual([failure, ok]);
      expectNoTextFallback();
    });

    // Case: TC-456. Native decoding is observed separately in Plan §8.
    it("replies on two-sided command completion without waiting for image decoding", async () => {
      mocks.historicalImageUri.mockReturnValueOnce(left).mockReturnValueOnce(right);
      let resolveCommand!: () => void;
      mocks.executeCommand.mockReturnValueOnce(
        new Promise<void>((resolve) => {
          resolveCommand = resolve;
        })
      );

      const pending = route();
      await vi.waitFor(() =>
        expect(mocks.executeCommand.mock.calls).toStrictEqual([renameCommand])
      );
      expect(sentMessages("viewDiff")).toStrictEqual([]);
      resolveCommand();
      await pending;

      expect(mocks.executeCommand.mock.calls).toStrictEqual([renameCommand]);
      expect(sentMessages("viewDiff")).toStrictEqual([ok]);
      expectNoTextFallback();
    });

    // Case: TC-457
    it.each([
      { label: "a comparison target", overrides: { compareWithHash: "aabbcc" } },
      { label: "the uncommitted sentinel", overrides: { commitHash: UNCOMMITTED_CHANGES_HASH } },
      { label: "an invalid hash", overrides: { commitHash: "invalid-hash" } }
    ])("rejects explicit image opt-in with $label", async ({ overrides }) => {
      await route(overrides);

      expect(mocks.getExtension).not.toHaveBeenCalled();
      expect(mocks.executeCommand).not.toHaveBeenCalled();
      expect(sentMessages("viewDiff")).toStrictEqual([failure]);
      expectNoTextFallback();
    });

    // Case: TC-457
    it.each([
      {
        label: "parent comparison",
        commitHash: selectedHash,
        leftRef: `${selectedHash}^`,
        rightRef: selectedHash,
        title: "file.txt (def45678^ ↔ def45678)"
      },
      {
        label: "two-commit comparison",
        commitHash: selectedHash,
        comparison: "abcdef123456",
        leftRef: selectedHash,
        rightRef: "abcdef123456",
        title: "file.txt (def45678 ↔ abcdef12)"
      },
      {
        label: "uncommitted diff",
        commitHash: UNCOMMITTED_CHANGES_HASH,
        leftRef: "abc012",
        rightRef: null,
        title: "file.txt (Uncommitted - Modified)"
      }
    ])(
      "keeps the ordinary route for $label when the image flag is absent",
      async ({ commitHash, comparison, leftRef, rightRef, title }) => {
        const filePath = "pics/file.txt";
        const leftTextUri = { scheme: "git-keizu", path: "/left-text" };
        const rightTextUri = { scheme: "git-keizu", path: "/right-text" };
        mocks.encodeDiffDocUri.mockReturnValueOnce(leftTextUri).mockReturnValue(rightTextUri);
        if (rightRef === null) mocks.resolveRefToHash.mockResolvedValueOnce("abc012");

        await mocks.messageHandler.current!({
          command: "viewDiff",
          repo: TEST_REPO,
          commitHash,
          oldFilePath: filePath,
          newFilePath: filePath,
          type: "M",
          ...(comparison === undefined ? {} : { compareWithHash: comparison })
        });

        expect(mocks.getExtension).not.toHaveBeenCalled();
        expect(mocks.encodeDiffDocUri.mock.calls).toStrictEqual(
          rightRef === null
            ? [[TEST_REPO, filePath, leftRef]]
            : [
                [TEST_REPO, filePath, leftRef],
                [TEST_REPO, filePath, rightRef]
              ]
        );
        expect(mocks.executeCommand).toHaveBeenCalledExactlyOnceWith(
          "vscode.diff",
          leftTextUri,
          rightRef === null
            ? expect.objectContaining({ fsPath: `${TEST_REPO}/${filePath}` })
            : rightTextUri,
          title,
          preview
        );
        expect(sentMessages("viewDiff")).toStrictEqual([ok]);
      }
    );
  });
});

/* ------------------------------------------------------------------ */
/* S17: 未登録リポジトリのメッセージガード                              */
/* ------------------------------------------------------------------ */

describe("GitKeizuView unregistered repo guard (S17)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    // Only TEST_REPO is registered; unrecognized paths must be rejected
    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.getCommits.mockResolvedValue({
      commits: [],
      head: null,
      moreCommitsAvailable: false,
      authors: []
    });

    const mockDataSource = {
      getCommits: mocks.getCommits
    } as unknown as DataSource;
    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;
    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;
    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn(() => false)
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("drops loadCommits messages for an unregistered repo (TC-073)", async () => {
    // Case: TC-073
    // Given: a loadCommits message targeting a repo path that is NOT in RepoManager.getRepos()
    mocks.postMessage.mockClear();

    // When: the message is dispatched
    await mocks.messageHandler.current!({
      command: "loadCommits",
      repo: "/unknown/repo/path",
      branches: ["main"],
      maxCommits: 100,
      showRemoteBranches: true,
      hard: false,
      authors: [],
      commitOrdering: "date"
    });

    // Then: DataSource.getCommits is not called and no response is posted for the dropped message
    expect(mocks.getCommits).not.toHaveBeenCalled();
    const viewDiffResponses = mocks.postMessage.mock.calls.filter(
      (call) => (call[0] as Record<string, unknown>).command === "loadCommits"
    );
    expect(viewDiffResponses).toHaveLength(0);
  });

  it("bypasses the guard for copyToClipboard even when repo is unregistered (TC-074)", async () => {
    // Case: TC-074
    // Given: a copyToClipboard message that does not include a `repo` property
    mocks.postMessage.mockClear();

    // When: the message is dispatched
    await mocks.messageHandler.current!({
      command: "copyToClipboard",
      type: "Commit Hash",
      data: "abc1234"
    });

    // Then: the handler still posts a copyToClipboard response (guard bypassed)
    expect(mocks.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        command: "copyToClipboard",
        type: "Commit Hash"
      })
    );
  });

  it("bypasses the guard for loadRepos messages without a repo key (TC-075)", async () => {
    // Case: TC-075
    // Given: a loadRepos message without `repo` property (the guard requires `"repo" in msg`)
    mocks.postMessage.mockClear();

    // When: the loadRepos message is dispatched with check=false
    await mocks.messageHandler.current!({
      command: "loadRepos",
      check: false
    });

    // Then: respondLoadRepos posts a loadRepos response back to the webview
    expect(mocks.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        command: "loadRepos"
      })
    );
  });
});

describe("GitKeizuView worktree message handlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.addWorktree.mockResolvedValue(null);
    mocks.removeWorktree.mockResolvedValue(null);
    mocks.createTerminal.mockReturnValue({ show: mocks.terminalShow });

    const mockDataSource = {
      addWorktree: mocks.addWorktree,
      removeWorktree: mocks.removeWorktree
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("createWorktree without commitHash and openTerminal=false calls addWorktree, no terminal (TC-048)", async () => {
    // Given: GitKeizuView instance with mocked DataSource
    // When: RequestCreateWorktree without commitHash and openTerminal=false
    await mocks.messageHandler.current!({
      command: "createWorktree",
      repo: TEST_REPO,
      path: "/tmp/wt",
      branchName: "feature/x",
      openTerminal: false
    });

    // Then: addWorktree is called with correct args, no terminal created
    expect(mocks.addWorktree).toHaveBeenCalledTimes(1);
    expect(mocks.addWorktree).toHaveBeenCalledWith(TEST_REPO, "/tmp/wt", "feature/x", undefined);
    expect(mocks.createTerminal).not.toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "createWorktree",
      status: null
    });
  });

  it("createWorktree with commitHash and openTerminal=true creates terminal on success (TC-049)", async () => {
    // Given: addWorktree succeeds (returns null)
    mocks.addWorktree.mockResolvedValue(null);

    // When: RequestCreateWorktree with commitHash and openTerminal=true
    await mocks.messageHandler.current!({
      command: "createWorktree",
      repo: TEST_REPO,
      path: "/tmp/wt",
      branchName: "new-branch",
      commitHash: "abc1234",
      openTerminal: true
    });

    // Then: addWorktree called, terminal created with name and cwd, show() called
    expect(mocks.addWorktree).toHaveBeenCalledWith(TEST_REPO, "/tmp/wt", "new-branch", "abc1234");
    expect(mocks.createTerminal).toHaveBeenCalledWith({
      name: "Worktree: new-branch",
      cwd: "/tmp/wt"
    });
    expect(mocks.terminalShow).toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "createWorktree",
      status: null
    });
  });

  it("createWorktree failure sends error status and does not create terminal (TC-050)", async () => {
    // Given: addWorktree fails with error message
    mocks.addWorktree.mockResolvedValue("fatal: branch already exists");

    // When: RequestCreateWorktree with openTerminal=true
    await mocks.messageHandler.current!({
      command: "createWorktree",
      repo: TEST_REPO,
      path: "/tmp/wt",
      branchName: "existing",
      commitHash: "abc1234",
      openTerminal: true
    });

    // Then: error status sent, no terminal created
    expect(mocks.createTerminal).not.toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "createWorktree",
      status: "fatal: branch already exists"
    });
  });

  it("removeWorktree calls DataSource.removeWorktree and sends response (TC-051)", async () => {
    // Given: removeWorktree succeeds
    mocks.removeWorktree.mockResolvedValue(null);

    // When: RequestRemoveWorktree message is received with deleteBranch=false
    await mocks.messageHandler.current!({
      command: "removeWorktree",
      repo: TEST_REPO,
      worktreePath: "/tmp/wt",
      branchName: "feature/x",
      deleteBranch: false
    });

    // Then: removeWorktree is called and response is sent without branchStatus
    expect(mocks.removeWorktree).toHaveBeenCalledTimes(1);
    expect(mocks.removeWorktree).toHaveBeenCalledWith(TEST_REPO, "/tmp/wt");
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "removeWorktree",
      status: null
    });
  });

  it("openTerminal creates terminal with name and cwd, sends response (TC-052)", async () => {
    // Given: GitKeizuView instance
    // When: RequestOpenTerminal message is received
    await mocks.messageHandler.current!({
      command: "openTerminal",
      repo: TEST_REPO,
      path: "/home/user/worktree",
      name: "Worktree: feature/x"
    });

    // Then: createTerminal called with name and cwd, show() called, response sent
    expect(mocks.createTerminal).toHaveBeenCalledWith({
      name: "Worktree: feature/x",
      cwd: "/home/user/worktree"
    });
    expect(mocks.terminalShow).toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "openTerminal"
    });
  });
});

// --- S16: removeWorktree ハンドラ ブランチ同時削除 ---

describe("GitKeizuView removeWorktree branch deletion (S16)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.removeWorktree.mockResolvedValue(null);
    mocks.deleteBranch.mockResolvedValue(null);

    const mockDataSource = {
      removeWorktree: mocks.removeWorktree,
      deleteBranch: mocks.deleteBranch
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("deleteBranch=true, worktree success, branch success → status:null, branchStatus:null (TC-053)", async () => {
    // Given: removeWorktree and deleteBranch both succeed
    mocks.removeWorktree.mockResolvedValue(null);
    mocks.deleteBranch.mockResolvedValue(null);

    // When: RequestRemoveWorktree with deleteBranch=true
    await mocks.messageHandler.current!({
      command: "removeWorktree",
      repo: TEST_REPO,
      worktreePath: "/tmp/wt",
      branchName: "feature/x",
      deleteBranch: true
    });

    // Then: Both operations called, response has status:null, branchStatus:null
    expect(mocks.removeWorktree).toHaveBeenCalledWith(TEST_REPO, "/tmp/wt");
    expect(mocks.deleteBranch).toHaveBeenCalledWith(TEST_REPO, "feature/x", false);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "removeWorktree",
      status: null,
      branchStatus: null
    });
  });

  it("deleteBranch=true, worktree success, branch failure → status:null, branchStatus:error (TC-054)", async () => {
    // Given: removeWorktree succeeds, deleteBranch fails
    mocks.removeWorktree.mockResolvedValue(null);
    mocks.deleteBranch.mockResolvedValue("error: branch not fully merged");

    // When: RequestRemoveWorktree with deleteBranch=true
    await mocks.messageHandler.current!({
      command: "removeWorktree",
      repo: TEST_REPO,
      worktreePath: "/tmp/wt",
      branchName: "feature/x",
      deleteBranch: true
    });

    // Then: Response has status:null, branchStatus with error message
    expect(mocks.deleteBranch).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "removeWorktree",
      status: null,
      branchStatus: "error: branch not fully merged"
    });
  });

  it("deleteBranch=true, worktree failure → status:error, deleteBranch not called (TC-055)", async () => {
    // Given: removeWorktree fails
    mocks.removeWorktree.mockResolvedValue("fatal: modified files present");

    // When: RequestRemoveWorktree with deleteBranch=true
    await mocks.messageHandler.current!({
      command: "removeWorktree",
      repo: TEST_REPO,
      worktreePath: "/tmp/wt",
      branchName: "feature/x",
      deleteBranch: true
    });

    // Then: deleteBranch is NOT called, response has error status
    expect(mocks.deleteBranch).not.toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "removeWorktree",
      status: "fatal: modified files present"
    });
  });

  it("deleteBranch=false, worktree success → status:null, deleteBranch not called (TC-056)", async () => {
    // Given: removeWorktree succeeds
    mocks.removeWorktree.mockResolvedValue(null);

    // When: RequestRemoveWorktree with deleteBranch=false
    await mocks.messageHandler.current!({
      command: "removeWorktree",
      repo: TEST_REPO,
      worktreePath: "/tmp/wt",
      branchName: "feature/x",
      deleteBranch: false
    });

    // Then: deleteBranch is NOT called, response has status:null only
    expect(mocks.deleteBranch).not.toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "removeWorktree",
      status: null
    });
  });

  it("deleteBranch=undefined (legacy) → deleteBranch not called (TC-057)", async () => {
    // Given: removeWorktree succeeds, message from old webview without deleteBranch field
    mocks.removeWorktree.mockResolvedValue(null);

    // When: RequestRemoveWorktree without deleteBranch field
    await mocks.messageHandler.current!({
      command: "removeWorktree",
      repo: TEST_REPO,
      worktreePath: "/tmp/wt",
      branchName: "feature/x"
    });

    // Then: deleteBranch is NOT called (backward compatibility)
    expect(mocks.deleteBranch).not.toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "removeWorktree",
      status: null
    });
  });

  it("forceDelete parameter is always false when deleteBranch=true (TC-058)", async () => {
    // Given: removeWorktree and deleteBranch both succeed
    mocks.removeWorktree.mockResolvedValue(null);
    mocks.deleteBranch.mockResolvedValue(null);

    // When: RequestRemoveWorktree with deleteBranch=true
    await mocks.messageHandler.current!({
      command: "removeWorktree",
      repo: TEST_REPO,
      worktreePath: "/tmp/wt",
      branchName: "feature/x",
      deleteBranch: true
    });

    // Then: deleteBranch is called with forceDelete=false (safe delete only)
    expect(mocks.deleteBranch).toHaveBeenCalledWith(TEST_REPO, "feature/x", false);
  });
});

describe("GitKeizuView CSS_COLOR_VAR_PREFIX constant verification (S17)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;
    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  function createPanel(): void {
    const mockDataSource = {} as unknown as DataSource;
    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;
    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;
    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  }

  function getPanelHtml(): string {
    const panelMock = vi.mocked(vscode.window.createWebviewPanel).mock.results[0].value as {
      webview: { html: string };
    };
    return panelMock.webview.html;
  }

  it("generates CSS variable definitions with --git-keizu-color prefix (TC-059)", async () => {
    // Given: config returns graphColours with at least one color
    // When: panel is created and HTML is generated
    createPanel();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Then: generated HTML contains --git-keizu-color variable definitions in style attribute
    const html = getPanelHtml();
    expect(html).toContain("--git-keizu-color0:");
  });

  it("generates CSS variable references with var(--git-keizu-color) (TC-060)", async () => {
    // Given: config returns graphColours with at least one color
    // When: panel is created and HTML is generated
    createPanel();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Then: generated HTML contains data-color selectors referencing var(--git-keizu-color)
    const html = getPanelHtml();
    expect(html).toContain("var(--git-keizu-color");
  });
});

describe("GitKeizuView loadBranches watcher orchestration", () => {
  const repoA = "/test/repo-a";
  const repoB = "/test/repo-b";

  async function branchContext() {
    const panel = vi.mocked(vscode.window.createWebviewPanel).mock.results.at(-1)!.value;
    await vi.waitFor(() => expect(panel.webview.html).toContain("var viewState = "));
    const state = JSON.parse(panel.webview.html.match(/var viewState = (.+?);/)![1]);
    return { viewId: state.viewId, selectionGeneration: 1 };
  }

  function createViewDeps() {
    const getBranches = vi.fn().mockResolvedValue({
      branches: ["main"],
      head: "main",
      error: false
    });
    const getRepositoryStateWatchPaths = vi
      .fn()
      .mockResolvedValue([`${repoA}/.git`, "/shared/.git"]);
    const isGitRepository = vi.fn().mockResolvedValue(true);
    const setLastActiveRepo = vi.fn();

    const dataSource = {
      getBranches,
      getRepositoryStateWatchPaths,
      isGitRepository
    } as unknown as DataSource;

    const extensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo
    } as unknown as ExtensionState;

    const avatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const repoManager = {
      getRepos: vi.fn(() => ({ [repoA]: "Repo A", [repoB]: "Repo B" })),
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    return {
      avatarManager,
      dataSource,
      extensionState,
      getBranches,
      getRepositoryStateWatchPaths,
      isGitRepository,
      repoManager,
      setLastActiveRepo
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    mocks.panelDisposeHandler = null;
    mocks.panelViewStateHandler = null;
    GitKeizuView.currentPanel = undefined;
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("resolves watch roots on repo change and starts RepoFileWatcher with them (TC-061)", async () => {
    // Case: TC-061
    // Given: A fresh GitKeizuView and a loadBranches request for repoA
    const deps = createViewDeps();
    GitKeizuView.createOrShow(
      "/test/extension",
      deps.dataSource,
      deps.extensionState,
      deps.avatarManager,
      deps.repoManager,
      savedDiffs
    );

    // When: loadBranches is received for a new repo
    await mocks.messageHandler.current!({
      ...(await branchContext()),
      command: "loadBranches",
      repo: repoA,
      requestId: "open-a",
      showRemoteBranches: true,
      hard: false
    });

    // Then: The watch roots are resolved once and RepoFileWatcher.start receives the returned array
    expect(deps.getBranches).toHaveBeenCalledTimes(1);
    expect(deps.getBranches).toHaveBeenCalledWith(repoA, true);
    expect(deps.getRepositoryStateWatchPaths).toHaveBeenCalledTimes(1);
    expect(deps.getRepositoryStateWatchPaths).toHaveBeenCalledWith(repoA);
    expect(deps.setLastActiveRepo).toHaveBeenCalledTimes(1);
    expect(deps.setLastActiveRepo).toHaveBeenCalledWith(repoA);
    expect(mocks.repoFileWatcherStart).toHaveBeenCalledTimes(1);
    expect(mocks.repoFileWatcherStart).toHaveBeenCalledWith([`${repoA}/.git`, "/shared/.git"]);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "loadBranches",
      branches: ["main"],
      head: "main",
      requestId: "open-a",
      hard: false,
      isRepo: true
    });
  });

  it("does not restart RepoFileWatcher when loadBranches repeats for the same repo (TC-062)", async () => {
    // Case: TC-062
    // Given: GitKeizuView already loaded repoA once
    const deps = createViewDeps();
    GitKeizuView.createOrShow(
      "/test/extension",
      deps.dataSource,
      deps.extensionState,
      deps.avatarManager,
      deps.repoManager,
      savedDiffs
    );
    const owner = await branchContext();
    await mocks.messageHandler.current!({
      ...owner,
      command: "loadBranches",
      repo: repoA,
      requestId: "open-a",
      showRemoteBranches: false,
      hard: false
    });
    vi.clearAllMocks();

    // When: loadBranches is received again for the same repo
    await mocks.messageHandler.current!({
      ...owner,
      command: "loadBranches",
      repo: repoA,
      requestId: "refresh-a",
      showRemoteBranches: false,
      hard: true
    });

    // Then: Branches are reloaded but the watcher is not restarted and watch roots are not resolved again
    expect(deps.getBranches).toHaveBeenCalledTimes(1);
    expect(deps.getRepositoryStateWatchPaths).not.toHaveBeenCalled();
    expect(deps.setLastActiveRepo).not.toHaveBeenCalled();
    expect(mocks.repoFileWatcherStart).not.toHaveBeenCalled();
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "loadBranches",
      branches: ["main"],
      head: "main",
      requestId: "refresh-a",
      hard: true,
      isRepo: true
    });
  });

  it("checks git repository state on branch-load failure and still starts watching after repo change (TC-063)", async () => {
    // Case: TC-063
    // Given: getBranches reports an error and watch roots resolve for repoB
    const deps = createViewDeps();
    deps.getBranches.mockResolvedValueOnce({
      branches: [],
      head: null,
      error: true
    });
    deps.getRepositoryStateWatchPaths.mockResolvedValueOnce([`${repoB}/.git`]);
    deps.isGitRepository.mockResolvedValueOnce(false);
    GitKeizuView.createOrShow(
      "/test/extension",
      deps.dataSource,
      deps.extensionState,
      deps.avatarManager,
      deps.repoManager,
      savedDiffs
    );

    // When: loadBranches is received for repoB
    await mocks.messageHandler.current!({
      ...(await branchContext()),
      command: "loadBranches",
      repo: repoB,
      requestId: "open-b",
      showRemoteBranches: false,
      hard: false
    });

    // Then: isGitRepository is queried for the error case and RepoFileWatcher starts with repoB roots
    expect(deps.isGitRepository).toHaveBeenCalledTimes(1);
    expect(deps.isGitRepository).toHaveBeenCalledWith(repoB);
    expect(deps.getRepositoryStateWatchPaths).toHaveBeenCalledTimes(1);
    expect(deps.getRepositoryStateWatchPaths).toHaveBeenCalledWith(repoB);
    expect(mocks.repoFileWatcherStart).toHaveBeenCalledWith([`${repoB}/.git`]);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "loadBranches",
      branches: [],
      head: null,
      requestId: "open-b",
      hard: false,
      error: true,
      isRepo: false
    });
  });

  it("stops RepoFileWatcher when the panel becomes hidden (TC-064)", () => {
    // Case: TC-064
    // Given: GitKeizuView is created and the panel view state handler is registered
    const deps = createViewDeps();
    GitKeizuView.createOrShow(
      "/test/extension",
      deps.dataSource,
      deps.extensionState,
      deps.avatarManager,
      deps.repoManager,
      savedDiffs
    );
    const panelMock = vi.mocked(vscode.window.createWebviewPanel).mock.results[0].value as {
      visible: boolean;
    };
    expect(mocks.panelViewStateHandler).not.toBeNull();

    // When: The panel transitions from visible to hidden
    panelMock.visible = false;
    mocks.panelViewStateHandler?.();

    // Then: RepoFileWatcher.stop is called once
    expect(mocks.repoFileWatcherStop).toHaveBeenCalledTimes(1);
  });
});

describe("GitKeizuView notifyShowRecentActionsChanged runtime sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;
    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  function createPanel(): void {
    const mockDataSource = {} as unknown as DataSource;
    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;
    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;
    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  }

  it("posts setShowRecentActions message with current config value (TC-066)", async () => {
    // Case: TC-066
    // Given: panel is open and config.showRecentActions() returns true (default mock)
    createPanel();
    await new Promise((resolve) => setTimeout(resolve, 0));
    mocks.postMessage.mockClear();
    const panelMock = vi.mocked(vscode.window.createWebviewPanel).mock.results[0].value as {
      webview: { html: string };
    };
    const htmlBefore = panelMock.webview.html;

    // When: notifyShowRecentActionsChanged is called on the open panel
    GitKeizuView.currentPanel!.notifyShowRecentActionsChanged();

    // Then: setShowRecentActions message is posted with showRecentActions: true and HTML is not regenerated
    expect(mocks.postMessage).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "setShowRecentActions",
      showRecentActions: true
    });
    expect(panelMock.webview.html).toBe(htmlBefore);
  });

  it("posts setShowRecentActions message when config returns false (TC-067)", async () => {
    // Case: TC-067
    // Given: panel is open and config.showRecentActions() returns false
    const configModule = await import("../../src/config");
    const getConfigMock = vi.mocked(configModule.getConfig);
    const baseConfig = getConfigMock.getMockImplementation()!();
    getConfigMock.mockImplementation(
      () =>
        ({
          ...baseConfig,
          showRecentActions: () => false
        }) as unknown as ReturnType<typeof configModule.getConfig>
    );

    createPanel();
    await new Promise((resolve) => setTimeout(resolve, 0));
    mocks.postMessage.mockClear();

    // When: notifyShowRecentActionsChanged is called
    GitKeizuView.currentPanel!.notifyShowRecentActionsChanged();

    // Then: setShowRecentActions message is posted with showRecentActions: false
    expect(mocks.postMessage).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "setShowRecentActions",
      showRecentActions: false
    });

    getConfigMock.mockImplementation(
      () => baseConfig as unknown as ReturnType<typeof configModule.getConfig>
    );
  });

  // S44: Worktree path settings sent to the webview
  // @see docs/testing/perspectives/src/gitGraphView-test/03-worktree-actions-01.md
  it("posts setWorktreePath with the current template without regenerating HTML (TC-420)", async () => {
    // Case: TC-420
    createPanel();
    await new Promise((resolve) => setTimeout(resolve, 0));
    mocks.postMessage.mockClear();
    const panelMock = vi.mocked(vscode.window.createWebviewPanel).mock.results[0].value as {
      webview: { html: string };
    };
    const htmlBefore = panelMock.webview.html;

    GitKeizuView.currentPanel!.notifyWorktreePathChanged();

    expect(mocks.postMessage).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "setWorktreePath",
      worktreePath: {
        template: `${"$"}{repoPath}/../${"$"}{repoName}-${"$"}{branch}`,
        homeDir: homedir(),
        platform: process.platform === "win32" ? "win32" : "posix",
        cwd: process.cwd(),
        driveCwd: windowsDriveDirectories(process.env)
      }
    });
    expect(panelMock.webview.html).toBe(htmlBefore);
  });
});

/* ------------------------------------------------------------------ */
/* S21: メッセージハンドラ try/finally による unmute 保証              */
/* ------------------------------------------------------------------ */

describe("GitKeizuView message handler try/finally unmute (S21)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.addTag.mockResolvedValue(null);

    const mockDataSource = {
      addTag: mocks.addTag
    } as unknown as DataSource;
    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;
    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;
    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  function addTagMessage() {
    return {
      command: "addTag",
      repo: TEST_REPO,
      tagName: "v1",
      commitHash: "abc123",
      lightweight: true,
      message: ""
    };
  }

  it("unmutes once after a handler completes normally (TC-076)", async () => {
    // Case: TC-076
    // Given: a registered repo and addTag resolving successfully
    mocks.addTag.mockResolvedValue(null);

    // When: the addTag handler runs to completion
    await mocks.messageHandler.current!(addTagMessage());

    // Then: mute and unmute are each called exactly once
    expect(mocks.mute).toHaveBeenCalledTimes(1);
    expect(mocks.unmute).toHaveBeenCalledTimes(1);
  });

  it("unmutes once even when a DataSource method throws (TC-077)", async () => {
    // Case: TC-077
    // Given: addTag rejects with an error
    mocks.addTag.mockRejectedValueOnce(new Error("boom"));

    // When: the handler runs and the error propagates
    await expect(mocks.messageHandler.current!(addTagMessage())).rejects.toThrow("boom");

    // Then: the finally block still unmutes exactly once
    expect(mocks.unmute).toHaveBeenCalledTimes(1);
  });

  it("unmutes once even when sendMessage throws (TC-078)", async () => {
    // Case: TC-078
    // Given: posting the addTag response throws
    mocks.addTag.mockResolvedValue(null);
    mocks.postMessage.mockImplementation((message: { command: string }) => {
      if (message.command === "addTag") {
        throw new Error("send failed");
      }
    });

    // When: the handler runs and the send error propagates
    await expect(mocks.messageHandler.current!(addTagMessage())).rejects.toThrow("send failed");

    // Then: the finally block still unmutes exactly once
    expect(mocks.unmute).toHaveBeenCalledTimes(1);
  });

  it("does not mute or unmute when the early-return guard trips (TC-079)", async () => {
    // Case: TC-079
    // Given: a message for an unregistered repo (guard before mute)
    await mocks.messageHandler.current!({ ...addTagMessage(), repo: "/unregistered" });

    // Then: neither mute nor unmute is called (return is outside the try)
    expect(mocks.mute).not.toHaveBeenCalled();
    expect(mocks.unmute).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ */
/* S22: worktree コマンドの個別 try/catch と status 応答               */
/* ------------------------------------------------------------------ */

// S26: openWorktreeInNewWindow / revealWorktreeInOS の status 必須送出（成功時 null）
// @see docs/testing/perspectives/src/gitGraphView-test/03-worktree-actions-01.md
describe("GitKeizuView worktree command status responses (S26)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.executeCommand.mockResolvedValue(undefined);

    const mockDataSource = {} as unknown as DataSource;
    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;
    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;
    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("posts openWorktreeInNewWindow with status null on success (TC-100)", async () => {
    // Case: TC-100
    // Given: executeCommand succeeds
    mocks.executeCommand.mockResolvedValue(undefined);

    // When: openWorktreeInNewWindow is handled
    await mocks.messageHandler.current!({
      command: "openWorktreeInNewWindow",
      repo: TEST_REPO,
      path: "wt"
    });

    // Then: the response carries an explicit status: null (not an omitted field)
    expect(mocks.postMessage).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "openWorktreeInNewWindow",
      status: null
    });
  });

  it("posts the Error message as status when openFolder rejects with Error (TC-101)", async () => {
    // Case: TC-101
    // Given: executeCommand rejects with an Error
    mocks.executeCommand.mockRejectedValueOnce(new Error("boom"));

    // When: openWorktreeInNewWindow is handled
    await mocks.messageHandler.current!({
      command: "openWorktreeInNewWindow",
      repo: TEST_REPO,
      path: "wt"
    });

    // Then: status carries the Error message
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "openWorktreeInNewWindow",
      status: "boom"
    });
  });

  it("posts String(error) as status when openFolder rejects with a non-Error (TC-102)", async () => {
    // Case: TC-102
    // Given: executeCommand rejects with a plain string
    mocks.executeCommand.mockRejectedValueOnce("x");

    // When: openWorktreeInNewWindow is handled
    await mocks.messageHandler.current!({
      command: "openWorktreeInNewWindow",
      repo: TEST_REPO,
      path: "wt"
    });

    // Then: status is the String(error) coercion
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "openWorktreeInNewWindow",
      status: "x"
    });
  });

  it("posts revealWorktreeInOS with status null on success (TC-103)", async () => {
    // Case: TC-103
    // Given: executeCommand succeeds
    mocks.executeCommand.mockResolvedValue(undefined);

    // When: revealWorktreeInOS is handled
    await mocks.messageHandler.current!({
      command: "revealWorktreeInOS",
      repo: TEST_REPO,
      path: "wt"
    });

    // Then: the response carries an explicit status: null (not an omitted field)
    expect(mocks.postMessage).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "revealWorktreeInOS",
      status: null
    });
  });

  it("posts the Error message as status when revealFileInOS rejects with Error (TC-104)", async () => {
    // Case: TC-104
    // Given: executeCommand rejects with an Error
    mocks.executeCommand.mockRejectedValueOnce(new Error("no"));

    // When: revealWorktreeInOS is handled
    await mocks.messageHandler.current!({
      command: "revealWorktreeInOS",
      repo: TEST_REPO,
      path: "wt"
    });

    // Then: status carries the Error message
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "revealWorktreeInOS",
      status: "no"
    });
  });

  it("posts String(error) as status when revealFileInOS rejects with a non-Error (TC-105)", async () => {
    // Case: TC-105
    // Given: executeCommand rejects with a plain string
    mocks.executeCommand.mockRejectedValueOnce("y");

    // When: revealWorktreeInOS is handled
    await mocks.messageHandler.current!({
      command: "revealWorktreeInOS",
      repo: TEST_REPO,
      path: "wt"
    });

    // Then: status is the String(error) coercion
    expect(mocks.postMessage).toHaveBeenCalledWith({
      command: "revealWorktreeInOS",
      status: "y"
    });
  });
});

// S27: script 埋め込み JSON の `<` エスケープ serializer
// @see docs/testing/perspectives/src/gitGraphView-test/02-state-lifecycle-01.md
describe("GitKeizuView script-embedded JSON serializer (S27)", () => {
  const SCRIPT_BREAKOUT_PAYLOAD = "</script><script>alert(1)</script>";
  const NONCE_SCRIPT_OPENING = '<script nonce="test-nonce">';
  const SCRIPT_CLOSING = "</script>";

  let getLocaleMock: ReturnType<typeof vi.mocked<typeof import("../../src/i18n").getLocale>>;
  let loadWebviewMessagesMock: ReturnType<
    typeof vi.mocked<typeof import("../../src/i18n").loadWebviewMessages>
  >;

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;
    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });

    const i18nModule = await import("../../src/i18n");
    getLocaleMock = vi.mocked(i18nModule.getLocale);
    loadWebviewMessagesMock = vi.mocked(i18nModule.loadWebviewMessages);
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  function createPanel(lastActiveRepo: string | null = null): void {
    const mockDataSource = {} as unknown as DataSource;
    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => lastActiveRepo),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;
    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;
    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  }

  function getPanelHtml(panelIndex: number): string {
    const panelMock = vi.mocked(vscode.window.createWebviewPanel).mock.results[panelIndex]
      .value as { webview: { html: string } };
    return panelMock.webview.html;
  }

  function extractViewStateJson(html: string): string {
    const match = html.match(/var viewState = (.+?);/);
    expect(match).not.toBeNull();
    return match![1];
  }

  function countOccurrences(text: string, search: string): number {
    return text.split(search).length - 1;
  }

  function waitForRender(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  it("embeds normal values as JSON that parses back to the original data (TC-106)", async () => {
    // Case: TC-106
    // Given: locale, webviewMessages, and viewState contain no "<" characters
    createPanel();
    await waitForRender();

    // When: the embedded viewState JSON is extracted and parsed
    const viewStateJson = extractViewStateJson(getPanelHtml(0));
    const parsedViewState = JSON.parse(viewStateJson) as Record<string, unknown>;

    // Then: no escape was applied and the parsed values deep-equal the source data
    expect(viewStateJson).not.toContain("\\u003c");
    expect(parsedViewState.repos).toEqual({ [TEST_REPO]: "Test Repo" });
    expect(parsedViewState.lastActiveRepo).toBeNull();
    expect(parsedViewState.keybindings).toEqual({
      find: "f",
      refresh: "r",
      scrollToHead: "h",
      scrollToStash: "s"
    });
  });

  it("keeps the script element count stable when repo paths contain </script> (TC-107)", async () => {
    // Case: TC-107
    // Given: viewState repos key and lastActiveRepo contain a script breakout payload
    const maliciousRepo = `/repo/${SCRIPT_BREAKOUT_PAYLOAD}`;
    mocks.getRepos.mockReturnValue({ [maliciousRepo]: "Repo" });
    createPanel(maliciousRepo);
    await waitForRender();
    const injectedHtml = getPanelHtml(0);

    // When: a normal render is produced for comparison
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    createPanel();
    await waitForRender();
    const normalHtml = getPanelHtml(1);

    // Then: the nonce script element count matches the normal render and the embedded JSON
    // contains no literal </script> (the "<" is escaped to < instead)
    expect(countOccurrences(injectedHtml, NONCE_SCRIPT_OPENING)).toBe(
      countOccurrences(normalHtml, NONCE_SCRIPT_OPENING)
    );
    expect(countOccurrences(injectedHtml, SCRIPT_CLOSING)).toBe(
      countOccurrences(normalHtml, SCRIPT_CLOSING)
    );
    const viewStateJson = extractViewStateJson(injectedHtml);
    expect(viewStateJson).not.toContain(SCRIPT_CLOSING);
    expect(viewStateJson).toContain("\\u003c");
  });

  it("serializes reversibly without mutating the input value (TC-108)", async () => {
    // Case: TC-108
    // Given: a value whose string content contains </script>
    createPanel();
    await waitForRender();
    const panel = GitKeizuView.currentPanel as unknown as {
      serializeJsonForScript(value: unknown): string;
    };
    const input = { path: `/repo/${SCRIPT_BREAKOUT_PAYLOAD}` };
    const pristineCopy = { path: `/repo/${SCRIPT_BREAKOUT_PAYLOAD}` };

    // When: the value is serialized and the output is parsed back
    const serialized = panel.serializeJsonForScript(input);
    const restored = JSON.parse(serialized) as { path: string };

    // Then: the output holds no literal </script>, parses back to the exact input string,
    // and the input object itself was not modified by the replacement
    expect(serialized).not.toContain(SCRIPT_CLOSING);
    expect(restored.path).toBe(pristineCopy.path);
    expect(input).toEqual(pristineCopy);
  });

  it("escapes all three embeddings: locale, webviewMessages, and viewState (TC-109)", async () => {
    // Case: TC-109
    // Given: locale, a webview message value, and a repo path all contain the payload
    const maliciousLocale = `en${SCRIPT_BREAKOUT_PAYLOAD}`;
    const maliciousMessages = { "toolbar.showAll": `Show All ${SCRIPT_BREAKOUT_PAYLOAD}` };
    const maliciousRepo = `/repo/${SCRIPT_BREAKOUT_PAYLOAD}`;
    getLocaleMock.mockReturnValueOnce(maliciousLocale);
    loadWebviewMessagesMock.mockResolvedValueOnce(maliciousMessages);
    mocks.getRepos.mockReturnValue({ [maliciousRepo]: "Repo" });

    // When: the webview HTML is rendered
    createPanel();
    await waitForRender();
    const html = getPanelHtml(0);

    // Then: each of the three embedded JSON strings is free of literal </script> and
    // parses back to the injected values
    const localeAndMessagesMatch = html.match(
      /var webviewLocale = (.+); var webviewMessages = (.+);<\/script>/
    );
    expect(localeAndMessagesMatch).not.toBeNull();
    const [, localeJson, messagesJson] = localeAndMessagesMatch!;
    expect(localeJson).not.toContain(SCRIPT_CLOSING);
    expect(messagesJson).not.toContain(SCRIPT_CLOSING);
    expect(JSON.parse(localeJson)).toBe(maliciousLocale);
    expect(JSON.parse(messagesJson)).toEqual(maliciousMessages);
    const viewStateJson = extractViewStateJson(html);
    expect(viewStateJson).not.toContain(SCRIPT_CLOSING);
    expect(JSON.parse(viewStateJson).repos).toEqual({ [maliciousRepo]: "Repo" });
  });
});

// S33: loadBranchCleanup routing・requestId validation・panel mount
// @see docs/testing/perspectives/src/gitGraphView-test/05-branch-cleanup-01.md
describe("GitKeizuView branch cleanup routing and mount (S33)", () => {
  const OK_RESULT = { kind: "ok", compareBranch: "main", rows: [] };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    mocks.watcherCallback.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.getBranchCleanup.mockResolvedValue(OK_RESULT);

    const mockDataSource = {
      getBranchCleanup: mocks.getBranchCleanup
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  function getWebviewHtml(): string {
    const panelMock = vi.mocked(vscode.window.createWebviewPanel).mock.results[0].value as {
      webview: { html: string };
    };
    return panelMock.webview.html;
  }

  it("delegates a valid request to DataSource exactly once with one response (TC-158)", async () => {
    // Case: TC-158
    // Given: a whitelisted repo and a valid positive safe integer requestId
    // When: the loadBranchCleanup request is received
    await mocks.messageHandler.current!({
      command: "loadBranchCleanup",
      repo: TEST_REPO,
      requestId: 5,
      compareBranch: null
    });

    // Then: DataSource runs once and exactly one response is posted
    expect(mocks.getBranchCleanup).toHaveBeenCalledTimes(1);
    expect(mocks.getBranchCleanup).toHaveBeenCalledWith(TEST_REPO, null);
    expect(sentMessages("loadBranchCleanup")).toHaveLength(1);
  });

  it("echoes repo and requestId and passes the result through unchanged (TC-159)", async () => {
    // Case: TC-159
    // Given: a valid request whose response content is inspected
    // When: the loadBranchCleanup request is received
    await mocks.messageHandler.current!({
      command: "loadBranchCleanup",
      repo: TEST_REPO,
      requestId: 5,
      compareBranch: null
    });

    // Then: repo / requestId are echoed and the result union is forwarded unmodified
    const responses = sentMessages("loadBranchCleanup") as {
      command: string;
      repo: string;
      requestId: number;
      result: unknown;
    }[];
    expect(responses).toHaveLength(1);
    expect(responses[0].repo).toBe(TEST_REPO);
    expect(responses[0].requestId).toBe(5);
    expect(responses[0].result).toEqual(OK_RESULT);
  });

  it("passes compareBranch through without interpreting it (TC-160)", async () => {
    // Case: TC-160
    // Given: a valid request naming a comparison branch
    // When: the loadBranchCleanup request is received
    await mocks.messageHandler.current!({
      command: "loadBranchCleanup",
      repo: TEST_REPO,
      requestId: 5,
      compareBranch: "develop"
    });

    // Then: the value reaches DataSource unmodified
    expect(mocks.getBranchCleanup).toHaveBeenCalledTimes(1);
    expect(mocks.getBranchCleanup).toHaveBeenCalledWith(TEST_REPO, "develop");
  });

  it("ignores requestId 0 without calling DataSource or responding (TC-161)", async () => {
    // Case: TC-161
    // Given: a request with requestId 0
    // When: the request is received
    await mocks.messageHandler.current!({
      command: "loadBranchCleanup",
      repo: TEST_REPO,
      requestId: 0,
      compareBranch: null
    });

    // Then: no DataSource call and no response
    expect(mocks.getBranchCleanup).not.toHaveBeenCalled();
    expect(sentMessages("loadBranchCleanup")).toHaveLength(0);
  });

  it("ignores a negative requestId (TC-162)", async () => {
    // Case: TC-162
    // Given: a request with requestId -1
    // When: the request is received
    await mocks.messageHandler.current!({
      command: "loadBranchCleanup",
      repo: TEST_REPO,
      requestId: -1,
      compareBranch: null
    });

    // Then: no DataSource call and no response
    expect(mocks.getBranchCleanup).not.toHaveBeenCalled();
    expect(sentMessages("loadBranchCleanup")).toHaveLength(0);
  });

  it("ignores a fractional requestId (TC-163)", async () => {
    // Case: TC-163
    // Given: a request with requestId 1.5
    // When: the request is received
    await mocks.messageHandler.current!({
      command: "loadBranchCleanup",
      repo: TEST_REPO,
      requestId: 1.5,
      compareBranch: null
    });

    // Then: no DataSource call and no response
    expect(mocks.getBranchCleanup).not.toHaveBeenCalled();
    expect(sentMessages("loadBranchCleanup")).toHaveLength(0);
  });

  it("ignores a string requestId (TC-164)", async () => {
    // Case: TC-164
    // Given: a request whose requestId is the string "1"
    // When: the request is received
    await mocks.messageHandler.current!({
      command: "loadBranchCleanup",
      repo: TEST_REPO,
      requestId: "1",
      compareBranch: null
    });

    // Then: no DataSource call and no response
    expect(mocks.getBranchCleanup).not.toHaveBeenCalled();
    expect(sentMessages("loadBranchCleanup")).toHaveLength(0);
  });

  it("ignores an unsafe integer requestId (TC-165)", async () => {
    // Case: TC-165
    // Given: a request with requestId Number.MAX_SAFE_INTEGER + 1
    // When: the request is received
    await mocks.messageHandler.current!({
      command: "loadBranchCleanup",
      repo: TEST_REPO,
      requestId: Number.MAX_SAFE_INTEGER + 1,
      compareBranch: null
    });

    // Then: no DataSource call and no response
    expect(mocks.getBranchCleanup).not.toHaveBeenCalled();
    expect(sentMessages("loadBranchCleanup")).toHaveLength(0);
  });

  it("accepts the minimum valid requestId 1 (TC-166)", async () => {
    // Case: TC-166
    // Given: a request with the smallest valid requestId
    // When: the request is received
    await mocks.messageHandler.current!({
      command: "loadBranchCleanup",
      repo: TEST_REPO,
      requestId: 1,
      compareBranch: null
    });

    // Then: DataSource runs once and the response echoes requestId 1
    expect(mocks.getBranchCleanup).toHaveBeenCalledTimes(1);
    const responses = sentMessages("loadBranchCleanup") as { requestId: number }[];
    expect(responses).toHaveLength(1);
    expect(responses[0].requestId).toBe(1);
  });

  it("accepts the maximum safe integer requestId (TC-167)", async () => {
    // Case: TC-167
    // Given: a request with requestId Number.MAX_SAFE_INTEGER
    // When: the request is received
    await mocks.messageHandler.current!({
      command: "loadBranchCleanup",
      repo: TEST_REPO,
      requestId: Number.MAX_SAFE_INTEGER,
      compareBranch: null
    });

    // Then: DataSource runs once and the response echoes the boundary value
    expect(mocks.getBranchCleanup).toHaveBeenCalledTimes(1);
    const responses = sentMessages("loadBranchCleanup") as { requestId: number }[];
    expect(responses).toHaveLength(1);
    expect(responses[0].requestId).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("runs the watcher unmute after the response like every other case (TC-168)", async () => {
    // Case: TC-168
    // Given: a valid request processed by the shared message handler
    // When: the request is received
    await mocks.messageHandler.current!({
      command: "loadBranchCleanup",
      repo: TEST_REPO,
      requestId: 5,
      compareBranch: null
    });

    // Then: mute ran once before and unmute ran once after the response was posted
    expect(mocks.mute).toHaveBeenCalledTimes(1);
    expect(mocks.unmute).toHaveBeenCalledTimes(1);
    expect(mocks.unmute.mock.invocationCallOrder[0]).toBeGreaterThan(
      mocks.postMessage.mock.invocationCallOrder[0]
    );
  });

  it("mounts the panel between the controls and the scroll container (TC-169)", async () => {
    // Case: TC-169
    // Given: the generated webview HTML
    await new Promise((resolve) => setTimeout(resolve, 0));
    const html = getWebviewHtml();

    // When: the mount positions are compared
    const controlsIndex = html.indexOf('<div id="controls">');
    const buttonIndex = html.indexOf('id="branchCleanupBtn"');
    const panelIndex = html.indexOf('id="branchCleanupPanel"');
    const scrollIndex = html.indexOf('id="scrollContainer"');

    // Then: the order is controls -> button -> panel -> scrollContainer and the panel is hidden
    expect(controlsIndex).toBeGreaterThan(-1);
    expect(buttonIndex).toBeGreaterThan(controlsIndex);
    expect(panelIndex).toBeGreaterThan(buttonIndex);
    expect(scrollIndex).toBeGreaterThan(panelIndex);
    expect(html).toContain('<div id="branchCleanupPanel" hidden></div>');
  });

  it("places the toolbar button inside controls with the l10n title (TC-170)", async () => {
    // Case: TC-170
    // Given: the generated webview HTML
    await new Promise((resolve) => setTimeout(resolve, 0));
    const html = getWebviewHtml();

    // When: the button markup is located
    const button =
      '<button type="button" id="branchCleanupBtn" title="Branch Cleanup" aria-label="Branch Cleanup"></button>';
    const buttonIndex = html.indexOf(button);
    const controlsIndex = html.indexOf('<div id="controls">');
    const controlsEndIndex = html.indexOf("</div>", buttonIndex);

    // Then: the button exists inside the controls block with the host l10n title
    expect(buttonIndex).toBeGreaterThan(controlsIndex);
    expect(controlsEndIndex).toBeGreaterThan(buttonIndex);
  });

  it("keeps the existing graph and dialog DOM without embedding branch names (TC-171)", async () => {
    // Case: TC-171
    // Given: the generated webview HTML
    await new Promise((resolve) => setTimeout(resolve, 0));
    const html = getWebviewHtml();

    // When/Then: every existing subtree id survives and the panel mount stays empty
    for (const id of [
      "scrollContainer",
      "commitGraph",
      "commitTable",
      "contextMenu",
      "dialogBacking",
      "dialog"
    ]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain('<div id="branchCleanupPanel" hidden></div>');
  });

  it("never generates a diagnostic request from the host's own refresh path (TC-172)", async () => {
    // Case: TC-172
    // Given: no webview request has been received
    // When: the repository watcher refresh path fires
    mocks.watcherCallback.current!();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Then: a refresh notification is sent but no loadBranchCleanup message or Git run
    expect(sentMessages("refresh")).toHaveLength(1);
    expect(sentMessages("loadBranchCleanup")).toHaveLength(0);
    expect(mocks.getBranchCleanup).not.toHaveBeenCalled();
  });
});

// @see docs/testing/perspectives/src/gitGraphView-test/06-file-history-01.md
describe("GitKeizuView fileHistory routing (S34)", () => {
  const FILE_HISTORY_ENTRIES = [
    {
      hash: "a".repeat(40),
      parentHashes: [],
      type: "A",
      oldFilePath: "src/a.txt",
      newFilePath: "src/a.txt",
      historicalPath: "src/a.txt",
      isMerge: false
    }
  ];

  let viewId: string;

  function fileHistoryRequest(overrides: Record<string, unknown>): Record<string, unknown> {
    return {
      command: "fileHistory",
      viewId,
      repo: TEST_REPO,
      requestId: 5,
      anchorHash: "abc",
      filePath: "src/a.txt",
      ...overrides
    };
  }

  function fileHistoryResponses(): Record<string, unknown>[] {
    return sentMessages("fileHistory") as unknown as Record<string, unknown>[];
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;
    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.getFileHistory.mockResolvedValue(FILE_HISTORY_ENTRIES);

    const mockDataSource = { getFileHistory: mocks.getFileHistory } as unknown as DataSource;
    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;
    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;
    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    await GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
    const panel = vi.mocked(vscode.window.createWebviewPanel).mock.results.at(-1)!.value;
    await vi.waitFor(() => expect(panel.webview.html).toContain("var viewState"));
    viewId = JSON.parse(panel.webview.html.match(/var viewState = (.+?);/)![1]).viewId;
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("ignores a request for an unregistered repository (TC-173)", async () => {
    // Case: TC-173
    // Given: a request whose repo is not registered
    // When: the message is received
    await mocks.messageHandler.current!(
      fileHistoryRequest({ repo: "/not/registered", requestId: 1 })
    );

    // Then: neither the DataSource nor postMessage is called
    expect(mocks.getFileHistory).toHaveBeenCalledTimes(0);
    expect(mocks.postMessage).toHaveBeenCalledTimes(0);
  });

  it("ignores requestId 0 (TC-174)", async () => {
    // Case: TC-174
    // Given: requestId 0
    // When: the message is received
    await mocks.messageHandler.current!(fileHistoryRequest({ requestId: 0 }));

    // Then: no call and no response
    expect(mocks.getFileHistory).toHaveBeenCalledTimes(0);
    expect(mocks.postMessage).toHaveBeenCalledTimes(0);
  });

  it("ignores a negative requestId (TC-175)", async () => {
    // Case: TC-175
    // Given: requestId -1
    // When: the message is received
    await mocks.messageHandler.current!(fileHistoryRequest({ requestId: -1 }));

    // Then: no call and no response
    expect(mocks.getFileHistory).toHaveBeenCalledTimes(0);
    expect(mocks.postMessage).toHaveBeenCalledTimes(0);
  });

  it("ignores a non-integer requestId (TC-176)", async () => {
    // Case: TC-176
    // Given: requestId 1.5
    // When: the message is received
    await mocks.messageHandler.current!(fileHistoryRequest({ requestId: 1.5 }));

    // Then: no call and no response
    expect(mocks.getFileHistory).toHaveBeenCalledTimes(0);
    expect(mocks.postMessage).toHaveBeenCalledTimes(0);
  });

  it("ignores a requestId above the safe integer range (TC-177)", async () => {
    // Case: TC-177
    // Given: requestId MAX_SAFE_INTEGER + 1
    // When: the message is received
    await mocks.messageHandler.current!(
      fileHistoryRequest({ requestId: Number.MAX_SAFE_INTEGER + 1 })
    );

    // Then: no call and no response
    expect(mocks.getFileHistory).toHaveBeenCalledTimes(0);
    expect(mocks.postMessage).toHaveBeenCalledTimes(0);
  });

  it("serves the minimum valid requestId 1 (TC-178)", async () => {
    // Case: TC-178
    // Given: requestId 1
    // When: the message is received
    await mocks.messageHandler.current!(fileHistoryRequest({ requestId: 1 }));

    // Then: the DataSource runs once and one fileHistory response is posted
    expect(mocks.getFileHistory).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage).toHaveBeenCalledTimes(1);
    expect(fileHistoryResponses()).toHaveLength(1);
    expect(fileHistoryResponses()[0].requestId).toBe(1);
  });

  it("serves requestId MAX_SAFE_INTEGER and echoes it (TC-179)", async () => {
    // Case: TC-179
    // Given: requestId Number.MAX_SAFE_INTEGER
    // When: the message is received
    await mocks.messageHandler.current!(fileHistoryRequest({ requestId: Number.MAX_SAFE_INTEGER }));

    // Then: the DataSource runs once and the response carries the same value
    expect(mocks.getFileHistory).toHaveBeenCalledTimes(1);
    expect(fileHistoryResponses()).toHaveLength(1);
    expect(fileHistoryResponses()[0].requestId).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("delegates repo, anchorHash and filePath unchanged to the DataSource (TC-180)", async () => {
    // Case: TC-180
    // Given: a registered repo request with requestId 5
    // When: the message is received
    await mocks.messageHandler.current!(fileHistoryRequest({}));

    // Then: getFileHistory is called once with the raw arguments
    expect(mocks.getFileHistory).toHaveBeenCalledTimes(1);
    expect(mocks.getFileHistory).toHaveBeenCalledWith(TEST_REPO, "abc", "src/a.txt");
  });

  it("echoes the document and request fields on the response (TC-181)", async () => {
    // Case: TC-181
    // Given: the same request
    // When: the message is received
    await mocks.messageHandler.current!(fileHistoryRequest({}));

    // Then: the document, repo, request, anchor and path identify the pending lookup
    const response = fileHistoryResponses()[0];
    expect(response.viewId).toBe(viewId);
    expect(response.repo).toBe(TEST_REPO);
    expect(response.requestId).toBe(5);
    expect(response.anchorHash).toBe("abc");
    expect(response.filePath).toBe("src/a.txt");
  });

  it("forwards the entries array by reference (TC-182)", async () => {
    // Case: TC-182
    // Given: the DataSource resolves an entries array
    // When: the message is received
    await mocks.messageHandler.current!(fileHistoryRequest({}));

    // Then: the response entries are the very same array
    expect(fileHistoryResponses()[0].entries).toBe(FILE_HISTORY_ENTRIES);
  });

  it("passes null entries through without collapsing them (TC-183)", async () => {
    // Case: TC-183
    // Given: the DataSource resolves null
    mocks.getFileHistory.mockResolvedValue(null);

    // When: the message is received
    await mocks.messageHandler.current!(fileHistoryRequest({}));

    // Then: exactly one response with entries === null
    expect(mocks.postMessage).toHaveBeenCalledTimes(1);
    expect(fileHistoryResponses()[0].entries).toBeNull();
  });

  it("leaves hash validation to the DataSource (TC-184)", async () => {
    // Case: TC-184
    // Given: an invalid anchor hash and a DataSource that returns null for it
    mocks.getFileHistory.mockResolvedValue(null);

    // When: the message is received
    await mocks.messageHandler.current!(fileHistoryRequest({ anchorHash: "zz" }));

    // Then: the hash is passed through unchanged and the null result is echoed
    expect(mocks.getFileHistory).toHaveBeenCalledTimes(1);
    expect(mocks.getFileHistory).toHaveBeenCalledWith(TEST_REPO, "zz", "src/a.txt");
    expect(fileHistoryResponses()[0].entries).toBeNull();
  });
});

describe("GitKeizuView retainContextWhenHidden (S35)", () => {
  let loadWebviewMessagesMock: ReturnType<
    typeof vi.mocked<typeof import("../../src/i18n").loadWebviewMessages>
  >;

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    mocks.panelViewStateHandler = null;
    GitKeizuView.currentPanel = undefined;
    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    const i18nModule = await import("../../src/i18n");
    loadWebviewMessagesMock = vi.mocked(i18nModule.loadWebviewMessages);
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
    mocks.retainContextWhenHidden.mockReturnValue(true);
  });

  type PanelMock = { visible: boolean; webview: { html: string } };
  type ViewCallback = (repos: Record<string, unknown>, numRepos: number) => void;
  let capturedViewCallback: ViewCallback | null = null;

  async function createPanel(mockDataSource = {} as DataSource): Promise<PanelMock> {
    capturedViewCallback = null;
    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;
    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;
    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn((callback: ViewCallback) => {
        capturedViewCallback = callback;
      }),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
    const panelMock = vi.mocked(vscode.window.createWebviewPanel).mock.results[0]
      .value as PanelMock;
    // The initial HTML is produced asynchronously; wait for it so later counts are stable.
    await vi.waitFor(() => expect(panelMock.webview.html).not.toBe(""));
    return panelMock;
  }

  function changeConfiguration(section: string): void {
    expect(mocks.configChangeHandler.current).not.toBeNull();
    mocks.configChangeHandler.current?.({
      affectsConfiguration: (candidate: string) => candidate === section
    });
  }

  function hideThenShow(panelMock: PanelMock): void {
    panelMock.visible = false;
    mocks.panelViewStateHandler?.();
    panelMock.visible = true;
    mocks.panelViewStateHandler?.();
  }

  // @see docs/testing/perspectives/src/gitGraphView-test/01-message-routing-03.md (S46)
  describe("owned history searches", () => {
    const query = {
      branches: ["main"],
      authors: ["Build[bot]"],
      commitOrdering: "topo",
      skip: 300,
      snapshot: "snapshot",
      showRemoteBranches: false
    };
    const batch = { kind: "ok", commits: [], firstPosition: 301, hasMore: true };
    const docId = (panel: PanelMock): string =>
      JSON.parse(panel.webview.html.match(/var viewState = (.+?);/)![1]).viewId;
    function deferredBatch() {
      let finish!: (result: typeof batch) => void;
      const promise = new Promise<typeof batch>((resolve) => {
        finish = resolve;
      });
      return { finish, promise };
    }

    // Case: TC-819 (docs/testing/perspectives/web/main-test/14-history-search-01.md)
    it.each(["dateType", "dateFormat"])(
      "rebuilds the visible graph when %s changes (TC-819)",
      async (setting) => {
        const panel = await createPanel();
        const previous = docId(panel);
        changeConfiguration(`git-keizu.${setting}`);
        await vi.waitFor(() => expect(docId(panel)).not.toBe(previous));
      }
    );

    // Case: TC-430
    it("echoes the search key for both detail outcomes and preserves ordinary responses (TC-430)", async () => {
      const details = { hash: "target", fileChanges: [] };
      const source = {
        commitDetails: vi.fn().mockResolvedValueOnce(details).mockResolvedValue(null)
      };
      const panel = await createPanel(source as unknown as DataSource);
      const searchKey = { viewId: docId(panel), repo: TEST_REPO, generation: 2, requestId: 8 };
      const request = {
        command: "commitDetails",
        commitHash: "target",
        repo: TEST_REPO,
        hasParents: true,
        isStash: false
      };
      const send = mocks.messageHandler.current!;
      await send({ ...request, searchKey });
      await send({ ...request, searchKey });
      await send(request);
      expect(sentMessages("commitDetails")).toEqual([
        { command: "commitDetails", searchKey, commitDetails: details },
        { command: "commitDetails", searchKey, commitDetails: null },
        { command: "commitDetails", commitDetails: null }
      ]);
    });

    // Case: TC-423, TC-427, TC-428, TC-429
    it("keeps retained identity and rejects old reads, starts and cancels after HTML replacement and disposal", async () => {
      const oldRead = deferredBatch();
      const newRead = deferredBatch();
      const old = { next: vi.fn(() => oldRead.promise), close: vi.fn() };
      const current = { next: vi.fn(() => newRead.promise), close: vi.fn() };
      const source = {
        createHistorySearch: vi.fn().mockReturnValueOnce(old).mockReturnValueOnce(current)
      };
      const panel = await createPanel(source as unknown as DataSource);
      const owner = { viewId: docId(panel), repo: TEST_REPO, generation: 1 };
      const start = { command: "startHistorySearch", ...query, ...owner, requestId: 1 };
      expect(owner.viewId).toMatch(/^[0-9a-f-]{36}$/);
      const send = mocks.messageHandler.current!;
      const pending = send(start);
      hideThenShow(panel);
      expect(docId(panel)).toBe(owner.viewId);
      expect(old.close).not.toHaveBeenCalled();
      changeConfiguration("git-keizu");
      hideThenShow(panel);
      expect(old.close).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => expect(docId(panel)).not.toBe(owner.viewId));
      const newStart = { ...start, viewId: docId(panel) };
      const newPending = send(newStart);
      await send(start);
      await send({ command: "cancelHistorySearch", ...owner });
      await send({ ...newStart, command: "nextHistorySearch", requestId: 2 });
      expect(source.createHistorySearch.mock.calls).toEqual([[start], [newStart]]);
      expect(current.close).not.toHaveBeenCalled();
      expect(current.next).toHaveBeenCalledTimes(1);
      oldRead.finish(batch);
      await pending;
      expect(sentMessages("historySearchBatch")).toEqual([]);
      GitKeizuView.currentPanel!.dispose();
      expect(current.close).toHaveBeenCalledTimes(1);
      newRead.finish(batch);
      await newPending;
      expect(sentMessages("historySearchBatch")).toEqual([]);
    });

    // Case: TC-427, TC-429
    it("ignores an old generation's cancel and completed batch after an immediate restart", async () => {
      const oldRead = deferredBatch();
      const newRead = deferredBatch();
      const old = { next: vi.fn(() => oldRead.promise), close: vi.fn() };
      const current = { next: vi.fn(() => newRead.promise), close: vi.fn() };
      const source = {
        createHistorySearch: vi.fn().mockReturnValueOnce(old).mockReturnValueOnce(current)
      };
      const panel = await createPanel(source as unknown as DataSource);
      const owner = { viewId: docId(panel), repo: TEST_REPO, generation: 1 };
      const send = mocks.messageHandler.current!;
      const start = { command: "startHistorySearch", ...query, ...owner, requestId: 1 };
      const pending = send(start);
      await send({ command: "cancelHistorySearch", ...owner });
      const newPending = send({ ...start, generation: 2 });
      await send({ command: "cancelHistorySearch", ...owner });
      await send(start);
      expect(source.createHistorySearch).toHaveBeenCalledTimes(2);
      expect(old.close).toHaveBeenCalledTimes(1);
      expect(current.close).not.toHaveBeenCalled();
      oldRead.finish(batch);
      newRead.finish(batch);
      await Promise.all([pending, newPending]);
      expect(sentMessages("historySearchBatch")).toEqual([
        { command: "historySearchBatch", ...owner, generation: 2, requestId: 1, ...batch }
      ]);
      GitKeizuView.currentPanel!.dispose();
      expect(current.close).toHaveBeenCalledTimes(1);
    });

    // Case: TC-424, TC-425
    it.each([
      ["negative skip", { skip: -1 }],
      ["fractional skip", { skip: 0.5 }],
      ["skip without a safe next position", { skip: Number.MAX_SAFE_INTEGER }],
      ["empty snapshot", { snapshot: "" }],
      ["non-string snapshot", { snapshot: null }],
      ["non-boolean remote setting", { showRemoteBranches: "false" }],
      ["unknown ordering", { commitOrdering: "unknown" }],
      ["inherited ordering name", { commitOrdering: "toString" }],
      ["non-array branches", { branches: "main" }],
      ["non-string branch", { branches: ["main", null] }],
      ["empty branch", { branches: [""] }],
      ["option-like branch", { branches: ["-main"] }],
      ["NUL in a branch", { branches: ["ma\0in"] }],
      ["non-array authors", { authors: "Ada" }],
      ["non-string author", { authors: ["Ada", null] }],
      ["NUL in an author", { authors: ["A\0da"] }]
    ])("returns a keyed error without starting a search for %s", async (_reason, invalid) => {
      const source = { createHistorySearch: vi.fn() };
      const panel = await createPanel(source as unknown as DataSource);
      const key = { viewId: docId(panel), repo: TEST_REPO, generation: 3, requestId: 7 };

      await mocks.messageHandler.current!({
        command: "startHistorySearch",
        ...key,
        ...query,
        ...invalid
      });

      expect(source.createHistorySearch).not.toHaveBeenCalled();
      expect(sentMessages("historySearchBatch")).toEqual([
        {
          command: "historySearchBatch",
          ...key,
          kind: "error",
          message: "Invalid history search parameters."
        }
      ]);
    });

    // Case: TC-424
    it.each([
      { generation: 0, requestId: 1 },
      { generation: 1.5, requestId: 1 },
      { generation: Number.MAX_SAFE_INTEGER + 1, requestId: 1 },
      { generation: 1, requestId: 0 },
      { generation: 1, requestId: 1.5 },
      { generation: 1, requestId: Number.MAX_SAFE_INTEGER + 1 }
    ])("ignores a start with generation $generation and request ID $requestId", async (ids) => {
      const scan = { next: vi.fn().mockResolvedValue(batch), close: vi.fn() };
      const source = { createHistorySearch: vi.fn().mockReturnValue(scan) };
      const panel = await createPanel(source as unknown as DataSource);
      const key = { viewId: docId(panel), repo: TEST_REPO, generation: 1, requestId: 1 };
      const start = { command: "startHistorySearch", ...query, ...key };
      const send = mocks.messageHandler.current!;

      await send({ ...start, ...ids });
      expect(source.createHistorySearch).not.toHaveBeenCalled();
      expect(sentMessages("historySearchBatch")).toEqual([]);
      await send(start);
      expect(sentMessages("historySearchBatch")).toEqual([
        { command: "historySearchBatch", ...key, ...batch }
      ]);
    });

    // Case: TC-424, TC-425
    it.each([
      ["snapshot", { snapshot: "another snapshot" }],
      ["remote visibility", { showRemoteBranches: true }]
    ])("rejects verification when the %s differs from the start", async (_field, changed) => {
      const scan = { next: vi.fn().mockResolvedValue(batch), close: vi.fn() };
      const source = {
        createHistorySearch: vi.fn().mockReturnValue(scan),
        verifyHistorySearch: vi.fn()
      };
      const panel = await createPanel(source as unknown as DataSource);
      const owner = { viewId: docId(panel), repo: TEST_REPO, generation: 1 };
      const send = mocks.messageHandler.current!;
      await send({ command: "startHistorySearch", ...query, ...owner, requestId: 1 });
      const key = { ...owner, requestId: 2 };
      await send({
        command: "verifyHistorySearch",
        ...key,
        snapshot: query.snapshot,
        showRemoteBranches: query.showRemoteBranches,
        ...changed
      });

      expect(source.verifyHistorySearch).not.toHaveBeenCalled();
      expect(sentMessages("historySearchValidation")).toEqual([
        {
          command: "historySearchValidation",
          ...key,
          kind: "error",
          message: "Invalid history verification parameters."
        }
      ]);
      expect(scan.close).toHaveBeenCalledTimes(1);
    });

    // Case: TC-424, TC-425, TC-427, TC-429
    it.each([
      { kind: "ok" },
      { kind: "historyChanged" },
      { kind: "error", message: "verification failed" }
    ])(
      "checks the active repo, generation and outstanding request for read and verify ($kind)",
      async (validation) => {
        const failed =
          validation.kind === "historyChanged"
            ? validation
            : { kind: "error", message: "log failed" };
        const scan = {
          next: vi
            .fn()
            .mockResolvedValueOnce(batch)
            .mockResolvedValueOnce({ ...batch, hasMore: false }),
          close: vi.fn()
        };
        const newer = { next: vi.fn().mockResolvedValue(failed), close: vi.fn() };
        const source = {
          createHistorySearch: vi.fn().mockReturnValueOnce(scan).mockReturnValueOnce(newer),
          verifyHistorySearch: vi.fn().mockResolvedValue(validation)
        };
        const panel = await createPanel(source as unknown as DataSource);
        const owner = { viewId: docId(panel), repo: TEST_REPO, generation: 1 };
        const send = mocks.messageHandler.current!;
        const start = { command: "startHistorySearch", ...query, ...owner, requestId: 1 };
        await send(start);
        const next = { command: "nextHistorySearch", ...owner, requestId: 2 };
        await send({ ...next, repo: "elsewhere" });
        await send({ ...next, generation: 2 });
        await send(next);
        await send(next);
        expect(source.createHistorySearch).toHaveBeenCalledWith(start);
        expect(scan.next).toHaveBeenCalledTimes(2);
        expect(sentMessages("historySearchBatch")).toEqual([
          { command: "historySearchBatch", ...owner, requestId: 1, ...batch },
          { command: "historySearchBatch", ...owner, requestId: 2, ...batch, hasMore: false }
        ]);
        await send({
          ...owner,
          command: "verifyHistorySearch",
          requestId: 3,
          snapshot: query.snapshot,
          showRemoteBranches: false
        });
        expect(source.verifyHistorySearch).toHaveBeenCalledWith(TEST_REPO, false, query.snapshot);
        expect(sentMessages("historySearchValidation")).toEqual([
          { command: "historySearchValidation", ...owner, requestId: 3, ...validation }
        ]);
        await send({ command: "cancelHistorySearch", ...owner });
        expect(scan.close).toHaveBeenCalledTimes(1);
        await send({ ...start, generation: 2 });
        await send({ command: "cancelHistorySearch", ...owner });
        expect(sentMessages("historySearchBatch").at(-1)).toEqual({
          command: "historySearchBatch",
          ...owner,
          generation: 2,
          requestId: 1,
          ...failed
        });
        expect(newer.close).toHaveBeenCalledTimes(1);
      }
    );
  });

  it("creates the panel with retainContextWhenHidden enabled by the setting (TC-364)", async () => {
    // Given: the setting is enabled
    mocks.retainContextWhenHidden.mockReturnValue(true);

    // When: the panel is created
    await createPanel();

    // Then: the option is passed to createWebviewPanel
    expect(vscode.window.createWebviewPanel).toHaveBeenCalledWith(
      "git-keizu",
      "Git Keizu",
      1,
      expect.objectContaining({ retainContextWhenHidden: true })
    );
  });

  it("creates the panel without retaining context when the setting is disabled (TC-365)", async () => {
    // Given: the setting is disabled
    mocks.retainContextWhenHidden.mockReturnValue(false);

    // When: the panel is created
    await createPanel();

    // Then: the option is passed as false
    expect(vscode.window.createWebviewPanel).toHaveBeenCalledWith(
      "git-keizu",
      "Git Keizu",
      1,
      expect.objectContaining({ retainContextWhenHidden: false })
    );
  });

  it("sends a refresh instead of rebuilding the HTML when shown again with context retained (TC-366)", async () => {
    // Given: a retained panel whose initial HTML has been generated once
    mocks.retainContextWhenHidden.mockReturnValue(true);
    const panelMock = await createPanel();
    expect(loadWebviewMessagesMock).toHaveBeenCalledTimes(1);

    // When: the panel is hidden and then shown again
    hideThenShow(panelMock);

    // Then: only a refresh message is posted and the HTML is not regenerated
    expect(mocks.postMessage).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage).toHaveBeenCalledWith({ command: "refresh" });
    expect(loadWebviewMessagesMock).toHaveBeenCalledTimes(1);
  });

  it("rebuilds the HTML when shown again without retained context (TC-367)", async () => {
    // Given: a non-retained panel whose initial HTML has been generated once
    mocks.retainContextWhenHidden.mockReturnValue(false);
    const panelMock = await createPanel();
    expect(loadWebviewMessagesMock).toHaveBeenCalledTimes(1);

    // When: the panel is hidden and then shown again
    hideThenShow(panelMock);

    // Then: the HTML is generated a second time and no refresh message is posted
    await vi.waitFor(() => expect(loadWebviewMessagesMock).toHaveBeenCalledTimes(2));
    expect(mocks.postMessage).not.toHaveBeenCalled();
  });

  it("rebuilds the retained webview when a git-keizu setting changed since it was rendered (TC-372)", async () => {
    // Given: a retained panel and a git-keizu setting change while it is hidden
    mocks.retainContextWhenHidden.mockReturnValue(true);
    const panelMock = await createPanel();
    panelMock.visible = false;
    mocks.panelViewStateHandler?.();
    changeConfiguration("git-keizu");

    // When: the panel is shown again
    panelMock.visible = true;
    mocks.panelViewStateHandler?.();

    // Then: the HTML is regenerated so the new setting values reach the webview, and no refresh is sent
    await vi.waitFor(() => expect(loadWebviewMessagesMock).toHaveBeenCalledTimes(2));
    expect(mocks.postMessage).not.toHaveBeenCalled();
  });

  it("keeps the soft refresh when only an unrelated setting changed (TC-373)", async () => {
    // Given: a retained panel and a change outside the git-keizu section while it is hidden
    mocks.retainContextWhenHidden.mockReturnValue(true);
    const panelMock = await createPanel();
    panelMock.visible = false;
    mocks.panelViewStateHandler?.();
    changeConfiguration("editor");

    // When: the panel is shown again
    panelMock.visible = true;
    mocks.panelViewStateHandler?.();

    // Then: only the refresh is sent and the HTML is not regenerated
    expect(mocks.postMessage).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage).toHaveBeenCalledWith({ command: "refresh" });
    expect(loadWebviewMessagesMock).toHaveBeenCalledTimes(1);
  });

  it("sends the repo set discovered while hidden before refreshing the retained webview (TC-374)", async () => {
    // Given: a retained, hidden panel and a repository discovered in the meantime
    mocks.retainContextWhenHidden.mockReturnValue(true);
    const panelMock = await createPanel();
    panelMock.visible = false;
    mocks.panelViewStateHandler?.();
    const reposWithNew = { [TEST_REPO]: "Test Repo", "/test/other": "Other Repo" };
    mocks.getRepos.mockReturnValue(reposWithNew);
    expect(capturedViewCallback).not.toBeNull();
    capturedViewCallback?.(reposWithNew, 2);
    expect(mocks.postMessage).not.toHaveBeenCalled();

    // When: the panel is shown again
    panelMock.visible = true;
    mocks.panelViewStateHandler?.();

    // Then: loadRepos with the current set is posted first, then the refresh, without an HTML rebuild
    expect(mocks.postMessage).toHaveBeenCalledTimes(2);
    expect(mocks.postMessage).toHaveBeenNthCalledWith(1, {
      command: "loadRepos",
      repos: reposWithNew,
      lastActiveRepo: null
    });
    expect(mocks.postMessage).toHaveBeenNthCalledWith(2, { command: "refresh" });
    expect(loadWebviewMessagesMock).toHaveBeenCalledTimes(1);
  });

  it("rebuilds the retained webview when the last repository disappeared while hidden (TC-375)", async () => {
    // Given: a retained, hidden panel whose only repository is removed in the meantime
    mocks.retainContextWhenHidden.mockReturnValue(true);
    const panelMock = await createPanel();
    panelMock.visible = false;
    mocks.panelViewStateHandler?.();
    mocks.getRepos.mockReturnValue({});
    capturedViewCallback?.({}, 0);

    // When: the panel is shown again
    panelMock.visible = true;
    mocks.panelViewStateHandler?.();

    // Then: the page is rebuilt (the graph page cannot show the zero-repo state) and no refresh is sent
    await vi.waitFor(() => expect(loadWebviewMessagesMock).toHaveBeenCalledTimes(2));
    expect(mocks.postMessage).not.toHaveBeenCalled();
  });
});

// S41: removeWorktree ハンドラの detached 削除と削除前入力検証
// @see docs/testing/perspectives/src/gitGraphView-test/03-worktree-actions-01.md
describe("GitKeizuView removeWorktree detached removal and input validation (S41)", () => {
  const DETACHED_WORKTREE_PATH = "/tmp/wt8";
  const MISSING_BRANCH_NAME_MESSAGE = "Branch name is required to delete the branch.";
  const LOCKED_WORKTREE_MESSAGE = "fatal: '/tmp/wt8' is locked";
  const DETACHED_REMOVE_REQUEST = {
    command: "removeWorktree",
    repo: TEST_REPO,
    worktreePath: DETACHED_WORKTREE_PATH,
    deleteBranch: false
  };

  let mockDataSource: DataSource;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.messageHandler.current = null;
    GitKeizuView.currentPanel = undefined;

    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    mocks.removeWorktree.mockResolvedValue(null);
    mocks.deleteBranch.mockResolvedValue(null);

    mockDataSource = {
      removeWorktree: mocks.removeWorktree,
      deleteBranch: mocks.deleteBranch
    } as unknown as DataSource;

    const mockExtensionState = {
      getLastActiveRepo: vi.fn(() => null),
      isAvatarStorageAvailable: vi.fn(() => false),
      waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
      setLastActiveRepo: vi.fn()
    } as unknown as ExtensionState;

    const mockAvatarManager = {
      registerView: vi.fn(),
      deregisterView: vi.fn()
    } as unknown as AvatarManager;

    const mockRepoManager = {
      getRepos: mocks.getRepos,
      registerViewCallback: vi.fn(),
      deregisterViewCallback: vi.fn(),
      setRepoState: vi.fn(),
      checkReposExist: vi.fn()
    } as unknown as RepoManager;

    GitKeizuView.createOrShow(
      "/test/extension",
      mockDataSource,
      mockExtensionState,
      mockAvatarManager,
      mockRepoManager,
      savedDiffs
    );
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("removes a detached worktree from a request without a branch name (TC-398)", async () => {
    // Case: TC-398
    // Given: removeWorktree succeeds
    mocks.removeWorktree.mockResolvedValue(null);

    // When: the detached removal request (no branchName key) is received
    await mocks.messageHandler.current!(DETACHED_REMOVE_REQUEST);

    // Then: only the worktree is removed and the success response has no branchStatus
    expect(mocks.removeWorktree).toHaveBeenCalledTimes(1);
    expect(mocks.removeWorktree).toHaveBeenCalledWith(TEST_REPO, DETACHED_WORKTREE_PATH);
    expect(mocks.deleteBranch).toHaveBeenCalledTimes(0);
    expect(mocks.postMessage).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage.mock.calls[0][0]).toStrictEqual({
      command: "removeWorktree",
      status: null
    });
  });

  it.each([
    { caseId: "TC-399", label: "a missing branchName key", branchNameFields: {} },
    {
      caseId: "TC-400",
      label: "an undefined branchName",
      branchNameFields: { branchName: undefined }
    },
    { caseId: "TC-401", label: "a null branchName", branchNameFields: { branchName: null } },
    { caseId: "TC-402", label: "an empty branchName", branchNameFields: { branchName: "" } },
    { caseId: "TC-403", label: "a numeric branchName", branchNameFields: { branchName: 42 } },
    { caseId: "TC-404", label: "an array branchName", branchNameFields: { branchName: [] } },
    { caseId: "TC-405", label: "an object branchName", branchNameFields: { branchName: {} } }
  ])(
    "rejects deleteBranch: true with $label before removing anything ($caseId)",
    async ({ branchNameFields }) => {
      // Case: TC-399, TC-400, TC-401, TC-402, TC-403, TC-404, TC-405
      // When: a branch deletion is requested without a usable branch name
      await mocks.messageHandler.current!({
        command: "removeWorktree",
        repo: TEST_REPO,
        worktreePath: DETACHED_WORKTREE_PATH,
        deleteBranch: true,
        ...branchNameFields
      });

      // Then: nothing is removed and the fixed rejection message is returned without branchStatus
      expect(mocks.removeWorktree).toHaveBeenCalledTimes(0);
      expect(mocks.deleteBranch).toHaveBeenCalledTimes(0);
      expect(mocks.postMessage).toHaveBeenCalledTimes(1);
      expect(mocks.postMessage.mock.calls[0][0]).toStrictEqual({
        command: "removeWorktree",
        status: MISSING_BRANCH_NAME_MESSAGE
      });
    }
  );

  it.each([
    { caseId: "TC-406", label: 'the string "true"', deleteBranch: "true" },
    { caseId: "TC-407", label: "the number 1", deleteBranch: 1 }
  ])("does not treat $label as a branch deletion request ($caseId)", async ({ deleteBranch }) => {
    // Case: TC-406, TC-407
    // Given: removeWorktree succeeds
    mocks.removeWorktree.mockResolvedValue(null);

    // When: deleteBranch arrives as a truthy value other than true
    await mocks.messageHandler.current!({
      command: "removeWorktree",
      repo: TEST_REPO,
      worktreePath: DETACHED_WORKTREE_PATH,
      branchName: "feature/x",
      deleteBranch
    });

    // Then: only the worktree is removed
    expect(mocks.removeWorktree).toHaveBeenCalledTimes(1);
    expect(mocks.deleteBranch).toHaveBeenCalledTimes(0);
    expect(mocks.postMessage).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage.mock.calls[0][0]).toStrictEqual({
      command: "removeWorktree",
      status: null
    });
  });

  it("passes a Git success through without any pre-check call (TC-408)", async () => {
    // Case: TC-408
    // Given: Git removes the worktree successfully (ignored-only, hidden untracked or missing path)
    mocks.removeWorktree.mockResolvedValue(null);

    // When: the detached removal request is received
    await mocks.messageHandler.current!(DETACHED_REMOVE_REQUEST);

    // Then: one removal call produces the success response, and no other adapter method exists
    expect(mocks.removeWorktree).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage.mock.calls[0][0]).toStrictEqual({
      command: "removeWorktree",
      status: null
    });
    expect(Object.keys(mockDataSource).sort()).toEqual(["deleteBranch", "removeWorktree"]);
  });

  it("passes a Git refusal through without retrying or deleting a branch (TC-409)", async () => {
    // Case: TC-409
    // Given: Git refuses to remove the locked worktree
    mocks.removeWorktree.mockResolvedValue(LOCKED_WORKTREE_MESSAGE);

    // When: the detached removal request is received
    await mocks.messageHandler.current!(DETACHED_REMOVE_REQUEST);

    // Then: the refusal is returned as-is after a single attempt
    expect(mocks.removeWorktree).toHaveBeenCalledTimes(1);
    expect(mocks.deleteBranch).toHaveBeenCalledTimes(0);
    expect(mocks.postMessage).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage.mock.calls[0][0]).toStrictEqual({
      command: "removeWorktree",
      status: LOCKED_WORKTREE_MESSAGE
    });
  });
});

// @see docs/testing/perspectives/src/gitGraphView-test/08-keyboard-accessibility-01.md
describe("GitKeizuView host HTML toolbar buttons, list name and status notice (S42)", () => {
  const TOOLBAR_BUTTONS: readonly (readonly [string, string])[] = [
    ["branchCleanupBtn", "Branch Cleanup"],
    ["searchBtn", "Search"],
    ["fetchBtn", "Fetch --prune"],
    ["currentBtn", "Current"],
    ["refreshBtn", "Refresh"]
  ];
  const EXISTING_IDS = [
    "repoSelect",
    "branchSelect",
    "authorSelect",
    "showRemoteBranchesCheckbox",
    "branchCleanupBtn",
    "searchBtn",
    "fetchBtn",
    "currentBtn",
    "refreshBtn",
    "branchCleanupPanel",
    "scrollContainer",
    "scrollShadow",
    "content",
    "commitGraph",
    "commitTable",
    "footer",
    "dialogBacking",
    "dialog"
  ];
  // git-keizu.* configuration entries, including worktreePathTemplate.
  const CONFIGURATION_ENTRY_COUNT = 34;
  const VIEW_STATE_KEYS = [
    "commitOrdering",
    "dateFormat",
    "dialogDefaults",
    "fetchAvatars",
    "graphColours",
    "graphStyle",
    "initialLoadCommits",
    "keybindings",
    "lastActiveRepo",
    "loadMoreCommits",
    "loadMoreCommitsAutomatically",
    "mute",
    "repos",
    "showCurrentBranchByDefault",
    "showRecentActions",
    "viewId",
    "worktreePath"
  ];
  let body: HTMLElement;

  beforeEach(async () => {
    vi.clearAllMocks();
    GitKeizuView.currentPanel = undefined;
    mocks.getRepos.mockReturnValue({ [TEST_REPO]: "Test Repo" });
    GitKeizuView.createOrShow(
      "/test/extension",
      {} as unknown as DataSource,
      {
        getLastActiveRepo: vi.fn(() => null),
        isAvatarStorageAvailable: vi.fn(() => false),
        waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
        setLastActiveRepo: vi.fn()
      } as unknown as ExtensionState,
      { registerView: vi.fn(), deregisterView: vi.fn() } as unknown as AvatarManager,
      {
        getRepos: mocks.getRepos,
        registerViewCallback: vi.fn(),
        deregisterViewCallback: vi.fn(),
        setRepoState: vi.fn(),
        checkReposExist: vi.fn()
      } as unknown as RepoManager,
      savedDiffs
    );
    // The HTML is assigned after the avatar storage await settles.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const panelMock = vi.mocked(vscode.window.createWebviewPanel).mock.results[0].value as {
      webview: { html: string };
    };
    body = new JSDOM(panelMock.webview.html).window.document.body;
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  it("renders the five toolbar actions as named standard buttons (TC-410)", () => {
    // Case: TC-410 (K44 / A8.1-6)
    for (const [id, name] of TOOLBAR_BUTTONS) {
      const button = body.querySelector(`#${id}`)!;
      expect(button, id).not.toBeNull();
      expect(button.tagName).toBe("BUTTON");
      expect(button.getAttribute("type")).toBe("button");
      expect(button.getAttribute("aria-label")).toBe(name);
      expect(button.getAttribute("title")).toBe(name);
    }
  });

  it("keeps the dropdown labels next to their mounts (TC-411)", () => {
    // Case: TC-411 (K44) as S43 TC-418: the trigger name itself comes from the webview dictionary
    // (toolbar.*), so the host only keeps the label text next to the mount
    for (const [control, label] of [
      ["repoControl", "Repo:"],
      ["branchControl", "Branches:"],
      ["authorControl", "Authors:"]
    ]) {
      const wrapper = body.querySelector(`#${control}`)!;
      expect(wrapper.querySelector("span.unselectable")!.textContent!.trim()).toBe(label);
      expect(wrapper.querySelector("div.dropdown")).not.toBeNull();
    }
  });

  it("keeps the remote checkbox label structure and order (TC-412)", () => {
    // Case: TC-412 (K44)
    const label = body.querySelector("label#showRemoteBranchesControl")!;
    expect(label).not.toBeNull();
    const [input, mark] = Array.from(label.children);
    expect(input.tagName).toBe("INPUT");
    expect(input.id).toBe("showRemoteBranchesCheckbox");
    expect(input.getAttribute("type")).toBe("checkbox");
    expect(input.getAttribute("value")).toBe("1");
    expect(input.hasAttribute("checked")).toBe(true);
    expect(mark.className).toBe("customCheckbox");
    expect(label.lastChild!.textContent!.trim()).toBe("Show Remote Branches");
  });

  it("orders the toolbar children per R4.3 without any tabindex (TC-413)", () => {
    // Case: TC-413 (K44 / R4.3)
    const controls = body.querySelector("#controls")!;
    expect(Array.from(controls.children).map((child) => child.id)).toEqual([
      "repoControl",
      "branchControl",
      "authorControl",
      "showRemoteBranchesControl",
      "branchCleanupBtn",
      "searchBtn",
      "fetchBtn",
      "currentBtn",
      "refreshBtn"
    ]);
    expect(controls.querySelectorAll("[tabindex]")).toHaveLength(0);
  });

  it("names the commit list (TC-414)", () => {
    // Case: TC-414 (K44 / K45)
    expect(body.querySelector("#commitTable")!.getAttribute("aria-label")).toBe("Commit history");
  });

  it("places one polite status element outside the graph and the list (TC-415)", () => {
    // Case: TC-415 (K44 / R4.8)
    const notices = body.querySelectorAll('[role="status"]');
    expect(notices).toHaveLength(1);
    const notice = notices[0];
    expect(notice.getAttribute("aria-live")).toBe("polite");
    expect(notice.getAttribute("aria-label")).toBe("Git Keizu status");
    expect(notice.id).toBe("statusNotice");
    expect(notice.closest("#commitGraph, #commitTable")).toBeNull();
    expect(body.querySelector("#commitGraph")!.hasAttribute("aria-live")).toBe(false);
    expect(body.querySelector("#commitTable")!.hasAttribute("aria-live")).toBe(false);
  });

  it("keeps every existing id and never duplicates one (TC-416)", () => {
    // Case: TC-416
    const ids = Array.from(body.querySelectorAll("[id]")).map((element) => element.id);
    for (const id of EXISTING_IDS) expect(ids, id).toContain(id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("includes worktreePath in viewState and worktreePathTemplate in configuration (TC-417)", () => {
    // Case: TC-417 (R6)
    const script = Array.from(body.querySelectorAll("script")).find((element) =>
      element.textContent!.includes("var viewState = ")
    )!;
    const json = script.textContent!.replace(/^\s*var viewState = /, "").replace(/;\s*$/, "");
    expect(Object.keys(JSON.parse(json)).sort()).toEqual(VIEW_STATE_KEYS);
    const manifest = JSON.parse(readFileSync(resolvePath(process.cwd(), "package.json"), "utf-8"));
    const settings = Object.keys(manifest.contributes.configuration.properties);
    expect(settings.every((key) => key.startsWith("git-keizu."))).toBe(true);
    expect(settings).toHaveLength(CONFIGURATION_ENTRY_COUNT);
  });
});

// S51: Push Tag remote lookup and confirmed push routing
// @see docs/testing/perspectives/src/gitGraphView-test/01-message-routing-02.md
describe("GitKeizuView Push Tag remote lookup and confirmed push routing (S51)", () => {
  const OID = "e2cbbe918cd5f1c3b8582c712fdee3ad7ee29833";
  const REQUEST_ID = "0c4f3f52-7a51-4f0e-9a43-2f1d6c0b8e11";
  const getTagPushRemotesMock = vi.fn();
  const getTagPushObjectIdMock = vi.fn();
  const pushTagMock = vi.fn();
  const preparePushMock = vi.fn();
  const getRemotesMock = vi.fn();
  const pushToUpstreamMock = vi.fn();
  const pushWithUpstreamMock = vi.fn();
  const mockDataSource = {
    getTagPushRemotes: getTagPushRemotesMock,
    getTagPushObjectId: getTagPushObjectIdMock,
    pushTag: pushTagMock,
    preparePush: preparePushMock,
    getRemotes: getRemotesMock,
    pushToUpstream: pushToUpstreamMock,
    pushWithUpstream: pushWithUpstreamMock
  } as unknown as DataSource;
  /** What `repoManager.getRepos()` returns; a test removes a key to unregister the repository. */
  let repos: Record<string, string>;

  interface Deferred<T> {
    promise: Promise<T>;
    resolve: (value: T) => void;
  }

  function createDeferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((resolvePromise) => {
      resolve = resolvePromise;
    });
    return { promise, resolve };
  }

  /** Let the handler run up to its next unresolved read. */
  function settle(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
  }

  async function openView(dataSource: DataSource | null): Promise<void> {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
    mocks.messageHandler.current = null;
    await GitKeizuView.createOrShow(
      "/test/extension",
      dataSource as DataSource,
      {
        getLastActiveRepo: vi.fn(() => null),
        isAvatarStorageAvailable: vi.fn(() => false),
        waitForAvatarStorage: vi.fn().mockResolvedValue(undefined),
        setLastActiveRepo: vi.fn()
      } as unknown as ExtensionState,
      { registerView: vi.fn(), deregisterView: vi.fn() } as unknown as AvatarManager,
      {
        getRepos: mocks.getRepos,
        registerViewCallback: vi.fn(),
        deregisterViewCallback: vi.fn(),
        setRepoState: vi.fn(),
        checkReposExist: vi.fn()
      } as unknown as RepoManager,
      savedDiffs
    );
    // Only what the tag commands do is counted.
    mocks.postMessage.mockClear();
    mocks.mute.mockClear();
    mocks.unmute.mockClear();
  }

  beforeEach(async () => {
    vi.resetAllMocks();
    mocks.retainContextWhenHidden.mockReturnValue(true);
    repos = { [TEST_REPO]: "Test Repo" };
    mocks.getRepos.mockImplementation(() => repos);
    getTagPushRemotesMock.mockResolvedValue(["github", "origin"]);
    getTagPushObjectIdMock.mockResolvedValue(OID);
    pushTagMock.mockResolvedValue(null);
    await openView(mockDataSource);
  });

  afterEach(() => {
    GitKeizuView.currentPanel?.dispose();
    GitKeizuView.currentPanel = undefined;
  });

  function send(message: Record<string, unknown>): Promise<void> {
    return mocks.messageHandler.current!(message);
  }

  function lookupRequest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      command: "getPushTagRemotes",
      repo: TEST_REPO,
      tagName: "v177",
      requestId: REQUEST_ID,
      ...overrides
    };
  }

  function pushRequest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      command: "pushTag",
      repo: TEST_REPO,
      tagName: "v177",
      selectedRemote: "github",
      ...overrides
    };
  }

  /**
   * The watcher is muted only around command work and released as often as it was muted,
   * and a tag command never goes through the branch push helpers.
   */
  function expectWatcherReleased(commandRuns: number): void {
    expect(mocks.mute).toHaveBeenCalledTimes(commandRuns);
    expect(mocks.unmute).toHaveBeenCalledTimes(commandRuns);
    expect(preparePushMock).toHaveBeenCalledTimes(0);
    expect(getRemotesMock).toHaveBeenCalledTimes(0);
    expect(pushToUpstreamMock).toHaveBeenCalledTimes(0);
    expect(pushWithUpstreamMock).toHaveBeenCalledTimes(0);
  }

  function expectNoGitWork(): void {
    expect(getTagPushRemotesMock).toHaveBeenCalledTimes(0);
    expect(getTagPushObjectIdMock).toHaveBeenCalledTimes(0);
    expect(pushTagMock).toHaveBeenCalledTimes(0);
  }

  const stringOrEmpty = (value: unknown) => (typeof value === "string" ? value : "");

  const unavailableRepos = [
    { label: "a missing repo", repo: undefined },
    { label: "a numeric repo", repo: 42 },
    { label: "a null repo", repo: null },
    { label: "an array holding the registered repo", repo: [TEST_REPO] },
    { label: "an empty repo", repo: "" },
    { label: "an unregistered repo", repo: "/unknown/repo" },
    { label: "the inherited key toString", repo: "toString" },
    { label: "the inherited key __proto__", repo: "__proto__" }
  ];

  describe("getPushTagRemotes", () => {
    // Case: TC-458
    it.each([
      { label: "two remotes", remotes: ["github", "origin"] },
      { label: "no remote", remotes: [] }
    ])("replies with the list read for $label and nothing else (TC-458)", async ({ remotes }) => {
      // Given: a registered repository whose list read resolves
      getTagPushRemotesMock.mockResolvedValue(remotes);

      // When: the lookup arrives with a property the contract does not know
      await send(lookupRequest({ selectedRemote: "origin", extra: "ignored" }));

      // Then: one reply built from the named fields only
      expect(sentMessages("getPushTagRemotes")).toStrictEqual([
        {
          command: "getPushTagRemotes",
          repo: TEST_REPO,
          tagName: "v177",
          requestId: REQUEST_ID,
          remotes
        }
      ]);
      expect(getTagPushRemotesMock).toHaveBeenCalledTimes(1);
      expect(getTagPushRemotesMock).toHaveBeenCalledWith(TEST_REPO);
      expect(getTagPushObjectIdMock).toHaveBeenCalledTimes(0);
      expect(pushTagMock).toHaveBeenCalledTimes(0);
      expectWatcherReleased(1);
    });

    // Case: TC-459
    it.each(unavailableRepos)("answers remotes: null for $label (TC-459)", async ({ repo }) => {
      // When: the lookup names a repository the host cannot accept
      await send(lookupRequest({ repo }));

      // Then: the request is answered, not dropped, and nothing is read
      expect(sentMessages("getPushTagRemotes")).toStrictEqual([
        {
          command: "getPushTagRemotes",
          repo: stringOrEmpty(repo),
          tagName: "v177",
          requestId: REQUEST_ID,
          remotes: null
        }
      ]);
      expectNoGitWork();
      expectWatcherReleased(0);
    });

    // Case: TC-459
    it("answers remotes: null while the data source is unavailable (TC-459)", async () => {
      // Given: a view without a data source
      await openView(null);

      // When: the lookup arrives for a registered repository
      await send(lookupRequest());

      // Then: the request is answered, not dropped
      expect(sentMessages("getPushTagRemotes")).toStrictEqual([
        {
          command: "getPushTagRemotes",
          repo: TEST_REPO,
          tagName: "v177",
          requestId: REQUEST_ID,
          remotes: null
        }
      ]);
      expectNoGitWork();
      expectWatcherReleased(0);
    });

    // Case: TC-460
    it.each([
      { label: "resolves null", arrange: () => getTagPushRemotesMock.mockResolvedValue(null) },
      {
        label: "rejects",
        arrange: () => getTagPushRemotesMock.mockRejectedValue(new Error("read failed"))
      }
    ])("answers remotes: null when the list read $label (TC-460)", async ({ arrange }) => {
      // Given: the list cannot be read
      arrange();

      // When: the lookup is handled; a rejection here would fail the test
      await send(lookupRequest());

      // Then: the failure is reported as null, which is not an empty list
      expect(sentMessages("getPushTagRemotes")).toStrictEqual([
        {
          command: "getPushTagRemotes",
          repo: TEST_REPO,
          tagName: "v177",
          requestId: REQUEST_ID,
          remotes: null
        }
      ]);
      expect(getTagPushRemotesMock).toHaveBeenCalledTimes(1);
      expect(pushTagMock).toHaveBeenCalledTimes(0);
      expectWatcherReleased(1);
    });
  });

  // Cases: TC-460, TC-465, TC-466
  it("distinguishes thrown reads in host warnings without logging the raw exception", async () => {
    const warning = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
    try {
      getTagPushRemotesMock.mockRejectedValueOnce(
        Object.assign(new Error("/private"), { code: "ENOENT" })
      );
      await send(lookupRequest());
      getTagPushObjectIdMock.mockRejectedValueOnce(
        Object.assign(new Error("/private"), { code: "untrusted" })
      );
      await send(pushRequest());
      getTagPushRemotesMock.mockRejectedValueOnce("private");
      await send(pushRequest());

      expect(warning.mock.calls).toStrictEqual([
        ["Git Keizu Push Tag: failed to read initial remote list (ENOENT)"],
        ["Git Keizu Push Tag: failed to read tag object (Error)"],
        ["Git Keizu Push Tag: failed to read final remote list (string)"]
      ]);
      expect(pushTagMock).not.toHaveBeenCalled();
    } finally {
      warning.mockRestore();
    }
  });

  describe("pushTag", () => {
    function stoppedReply(reason: "invalidTarget" | "lookupFailed", overrides = {}) {
      return { command: "pushTag", repo: TEST_REPO, tagName: "v177", reason, ...overrides };
    }

    // Case: TC-461
    it("reads the list, the tag and the list again before the single dispatch (TC-461)", async () => {
      // Given: every data source call is recorded, and the reads of the push request are held
      const order: string[] = [];
      const tagRead = createDeferred<string | null>();
      const finalList = createDeferred<string[] | null>();
      getTagPushRemotesMock
        .mockImplementationOnce(async (repo: string) => {
          order.push(`list ${repo}`);
          return ["github", "origin"];
        })
        .mockImplementationOnce((repo: string) => {
          order.push(`list ${repo}`);
          return finalList.promise;
        });
      getTagPushObjectIdMock.mockImplementation((repo: string, tagName: string) => {
        order.push(`tag ${repo} ${tagName}`);
        return tagRead.promise;
      });
      pushTagMock.mockImplementation(async (...args: string[]) => {
        order.push(`push ${args.join(" ")}`);
        return null;
      });

      // When: the lookup completes and the confirmed push starts
      await send(lookupRequest({ tagName: "v/a" }));
      expect(order).toEqual([`list ${TEST_REPO}`]);
      const handled = send(pushRequest({ tagName: "v/a" }));
      await settle();

      // Then: only the tag read has started, and the watcher is held for the command
      expect(order).toEqual([`list ${TEST_REPO}`, `tag ${TEST_REPO} v/a`]);
      expect(mocks.mute).toHaveBeenCalledTimes(2);
      expect(mocks.unmute).toHaveBeenCalledTimes(1);

      // When: the tag read resolves
      tagRead.resolve(OID);
      await settle();

      // Then: the list is read again and nothing is dispatched yet
      expect(order).toEqual([`list ${TEST_REPO}`, `tag ${TEST_REPO} v/a`, `list ${TEST_REPO}`]);
      expect(pushTagMock).toHaveBeenCalledTimes(0);
      expect(sentMessages("pushTag")).toEqual([]);

      // When: the final list resolves
      finalList.resolve(["github", "origin"]);
      await handled;

      // Then: the object that was read is pushed once and the status is returned alone
      expect(order).toEqual([
        `list ${TEST_REPO}`,
        `tag ${TEST_REPO} v/a`,
        `list ${TEST_REPO}`,
        `push ${TEST_REPO} v/a github ${OID}`
      ]);
      expect(sentMessages("pushTag")).toStrictEqual([
        { command: "pushTag", repo: TEST_REPO, tagName: "v/a", status: null }
      ]);
      expect(sentMessages("pushTag")[0]).not.toHaveProperty("reason");
      expectWatcherReleased(2);
    });

    // Case: TC-462
    it.each(unavailableRepos)("answers invalidTarget for $label (TC-462)", async ({ repo }) => {
      // When: the confirmed push names a repository the host cannot accept
      await send(pushRequest({ repo }));

      // Then: the request is answered without a status and without touching Git
      expect(sentMessages("pushTag")).toStrictEqual([
        stoppedReply("invalidTarget", { repo: stringOrEmpty(repo) })
      ]);
      expect(sentMessages("pushTag")[0]).not.toHaveProperty("status");
      expectNoGitWork();
      expectWatcherReleased(0);
    });

    // Case: TC-462
    it("answers invalidTarget while the data source is unavailable (TC-462)", async () => {
      // Given: a view without a data source
      await openView(null);

      // When: the confirmed push arrives for a registered repository
      await send(pushRequest());

      // Then: the request is answered, not dropped
      expect(sentMessages("pushTag")).toStrictEqual([stoppedReply("invalidTarget")]);
      expectNoGitWork();
      expectWatcherReleased(0);
    });

    // Case: TC-463
    it.each([
      { label: "a missing tag name", tagName: undefined },
      { label: "a numeric tag name", tagName: 177 },
      { label: "an empty tag name", tagName: "" },
      { label: "a tag name carrying a refspec", tagName: "v:refs/heads/x" },
      { label: "a tag name with a revision range", tagName: "a..b" }
    ])("rejects $label before any Git read (TC-463)", async ({ tagName }) => {
      // When: the confirmed push carries a malformed tag name
      await send(pushRequest({ tagName }));

      // Then: invalidTarget, with no read and no dispatch
      expect(sentMessages("pushTag")).toStrictEqual([
        stoppedReply("invalidTarget", { tagName: stringOrEmpty(tagName) })
      ]);
      expectNoGitWork();
      expectWatcherReleased(0);
    });

    // Case: TC-464
    it.each([
      { label: "a missing remote", selectedRemote: undefined },
      { label: "a null remote", selectedRemote: null },
      { label: "a numeric remote", selectedRemote: 1 },
      { label: "an empty remote", selectedRemote: "" },
      { label: "an option-like remote", selectedRemote: "-bad" },
      { label: "a URL", selectedRemote: "https://example.com/r.git" }
    ])("rejects $label before any Git read (TC-464)", async ({ selectedRemote }) => {
      // When: the confirmed push carries a malformed destination
      await send(pushRequest({ selectedRemote }));

      // Then: invalidTarget, with no read and no dispatch
      expect(sentMessages("pushTag")).toStrictEqual([stoppedReply("invalidTarget")]);
      expectNoGitWork();
      expectWatcherReleased(0);
    });

    // Case: TC-465
    it.each([
      { label: "resolves null", arrange: () => getTagPushObjectIdMock.mockResolvedValue(null) },
      {
        label: "rejects",
        arrange: () => getTagPushObjectIdMock.mockRejectedValue(new Error("read failed"))
      }
    ])("answers invalidTarget when the tag read $label (TC-465)", async ({ arrange }) => {
      // Given: the exact tag cannot be resolved
      arrange();

      // When: the confirmed push is handled
      await send(pushRequest());

      // Then: the list is not read again and nothing is dispatched
      expect(sentMessages("pushTag")).toStrictEqual([stoppedReply("invalidTarget")]);
      expect(getTagPushObjectIdMock).toHaveBeenCalledTimes(1);
      expect(getTagPushObjectIdMock).toHaveBeenCalledWith(TEST_REPO, "v177");
      expect(getTagPushRemotesMock).toHaveBeenCalledTimes(0);
      expect(pushTagMock).toHaveBeenCalledTimes(0);
      expectWatcherReleased(1);
    });

    // Case: TC-466
    it.each([
      { label: "resolves null", arrange: () => getTagPushRemotesMock.mockResolvedValue(null) },
      {
        label: "rejects",
        arrange: () => getTagPushRemotesMock.mockRejectedValue(new Error("read failed"))
      }
    ])("answers lookupFailed when the final list read $label (TC-466)", async ({ arrange }) => {
      // Given: the tag resolves but the destination cannot be rechecked
      arrange();

      // When: the confirmed push is handled
      await send(pushRequest());

      // Then: the failed recheck is reported without a status and nothing is dispatched
      expect(sentMessages("pushTag")).toStrictEqual([stoppedReply("lookupFailed")]);
      expect(sentMessages("pushTag")[0]).not.toHaveProperty("status");
      expect(getTagPushObjectIdMock).toHaveBeenCalledTimes(1);
      expect(getTagPushRemotesMock).toHaveBeenCalledTimes(1);
      expect(pushTagMock).toHaveBeenCalledTimes(0);
      expectWatcherReleased(1);
    });

    // Case: TC-467
    it.each([
      { label: "is empty", remotes: [] },
      { label: "holds only another remote", remotes: ["origin"] },
      { label: "holds the name in another case", remotes: ["GitHub"] }
    ])("answers invalidTarget when the final list $label (TC-467)", async ({ remotes }) => {
      // Given: github is no longer registered under that exact name
      getTagPushRemotesMock.mockResolvedValue(remotes);

      // When: the confirmed push for github is handled
      await send(pushRequest());

      // Then: nothing is dispatched and no remaining name is used instead
      expect(sentMessages("pushTag")).toStrictEqual([stoppedReply("invalidTarget")]);
      expect(pushTagMock).toHaveBeenCalledTimes(0);
      expectWatcherReleased(1);
    });

    // Case: TC-468
    it.each([
      {
        label: "a remote sorting before the selection was added",
        remotes: ["alpha", "github", "origin"]
      },
      { label: "the other remote was removed", remotes: ["github"] }
    ])("still pushes to the selected remote after $label (TC-468)", async ({ remotes }) => {
      // Given: the lookup offered github and origin, and the list changed afterwards
      await send(lookupRequest());
      getTagPushRemotesMock.mockResolvedValue(remotes);

      // When: the confirmed push for github is handled
      await send(pushRequest());

      // Then: one dispatch to github with the object that was read
      expect(pushTagMock).toHaveBeenCalledTimes(1);
      expect(pushTagMock).toHaveBeenCalledWith(TEST_REPO, "v177", "github", OID);
      expect(sentMessages("pushTag")).toStrictEqual([
        { command: "pushTag", repo: TEST_REPO, tagName: "v177", status: null }
      ]);
      expectWatcherReleased(2);
    });

    // Case: TC-468
    it("preserves a leading ideographic space in the selected remote (TC-468)", async () => {
      const selectedRemote = "\u3000github";
      getTagPushRemotesMock.mockResolvedValue(["github", selectedRemote]);

      await send(lookupRequest());
      await send(pushRequest({ selectedRemote }));

      expect(pushTagMock).toHaveBeenCalledTimes(1);
      expect(pushTagMock).toHaveBeenCalledWith(TEST_REPO, "v177", selectedRemote, OID);
    });

    // Case: TC-469
    it("answers invalidTarget when the repository disappears during the reads (TC-469)", async () => {
      // Given: the repository is unregistered while the final list is being read
      getTagPushRemotesMock.mockImplementation(async () => {
        delete repos[TEST_REPO];
        return ["github", "origin"];
      });

      // When: the confirmed push is handled
      await send(pushRequest());

      // Then: both reads ran, but the recheck right before dispatch stops the push
      expect(getTagPushObjectIdMock).toHaveBeenCalledTimes(1);
      expect(getTagPushRemotesMock).toHaveBeenCalledTimes(1);
      expect(sentMessages("pushTag")).toStrictEqual([stoppedReply("invalidTarget")]);
      expect(pushTagMock).toHaveBeenCalledTimes(0);
      expectWatcherReleased(1);
    });

    // Case: TC-470
    it.each([
      { label: "success", status: null },
      { label: "a rejection text", status: " ! [rejected]        v177 -> v177 (already exists)" },
      { label: "an empty failure output", status: "" }
    ])("passes the Git status through for $label (TC-470)", async ({ status }) => {
      // Given: the dispatch resolves with that status
      pushTagMock.mockResolvedValue(status);

      // When: the confirmed push is handled
      await send(pushRequest());

      // Then: the status is returned unchanged, without a reason, after one dispatch
      expect(sentMessages("pushTag")).toStrictEqual([
        { command: "pushTag", repo: TEST_REPO, tagName: "v177", status }
      ]);
      expect(sentMessages("pushTag")[0]).not.toHaveProperty("reason");
      expect(pushTagMock).toHaveBeenCalledTimes(1);
      expect(pushTagMock).toHaveBeenCalledWith(TEST_REPO, "v177", "github", OID);
      expectWatcherReleased(1);
    });

    // Case: TC-471
    it.each([
      { label: "an Error", thrown: new Error("boom"), status: "boom" },
      { label: "a non-Error value", thrown: "x", status: "x" }
    ])("reports a dispatch that throws $label as a failure status (TC-471)", async (variant) => {
      // Given: the dispatch rejects
      pushTagMock.mockRejectedValue(variant.thrown);

      // When: the confirmed push is handled; a rejection here would fail the test
      await send(pushRequest());

      // Then: the thrown value becomes the status text
      expect(sentMessages("pushTag")).toStrictEqual([
        { command: "pushTag", repo: TEST_REPO, tagName: "v177", status: variant.status }
      ]);
      expect(pushTagMock).toHaveBeenCalledTimes(1);
      expectWatcherReleased(1);
    });

    // Case: TC-472
    it("handles two identical requests independently (TC-472)", async () => {
      // When: the same valid request is sent twice
      await send(pushRequest());
      await send(pushRequest());

      // Then: each request did its own reads and its own dispatch
      expect(getTagPushObjectIdMock).toHaveBeenCalledTimes(2);
      expect(getTagPushRemotesMock).toHaveBeenCalledTimes(2);
      expect(pushTagMock).toHaveBeenCalledTimes(2);
      expect(sentMessages("pushTag")).toStrictEqual([
        { command: "pushTag", repo: TEST_REPO, tagName: "v177", status: null },
        { command: "pushTag", repo: TEST_REPO, tagName: "v177", status: null }
      ]);
      expectWatcherReleased(2);
    });
  });
});
