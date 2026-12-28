// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../web/dialogs", () => ({
  // The handler no longer imports hideDialog; the spy makes a reintroduced call observable.
  hideDialog: vi.fn(),
  showErrorDialog: vi.fn()
}));

vi.mock("../../web/fileTree", () => ({
  generateGitFileTree: vi.fn()
}));

vi.mock("../../web/refMenu", () => ({
  receivePushTagRemotes: vi.fn(),
  showPushRemoteDialog: vi.fn()
}));

import type { GitCommitDetails, ResponseLoadCommits, ResponseMessage } from "../../src/types";
import { hideDialog, showErrorDialog } from "../../web/dialogs";
import { generateGitFileTree } from "../../web/fileTree";
import { type GitKeizuViewAPI, handleMessage } from "../../web/messageHandler";
import { receivePushTagRemotes, showPushRemoteDialog } from "../../web/refMenu";

function createMockGitKeizuView(): GitKeizuViewAPI {
  return {
    receiveWorktreeHistory: vi.fn(),
    setCommitOrdering: vi.fn(),
    acceptCommitDetails: vi.fn(() => true),
    hideCommitDetails: vi.fn(),
    showCommitDetails: vi.fn(),
    showCompareResult: vi.fn(),
    loadAvatar: vi.fn(),
    loadBranchCleanup: vi.fn(),
    receiveBranches: vi.fn(),
    receiveCommits: vi.fn(),
    receiveHistorySearchBatch: vi.fn(),
    receiveHistorySearchValidation: vi.fn(),
    appendCommits: vi.fn(),
    loadFileHistory: vi.fn(),
    loadRepos: vi.fn(),
    receivePushTagResult: vi.fn(),
    refresh: vi.fn(),
    selectRepo: vi.fn(),
    setShowRecentActions: vi.fn(),
    setWorktreePath: vi.fn()
  };
}

// @see docs/testing/perspectives/web/messageHandler-test/01-basic-responses-01.md (S24)
describe("dispatching full history search responses", () => {
  const key = { repo: "/repo", viewId: "graph", generation: 2, requestId: 7 };
  const row = {
    hash: "hash",
    parentHashes: [],
    refs: [],
    stash: null,
    author: "A",
    email: "a",
    message: "subject",
    date: 0
  };
  // Case: TC-097
  it.each([true, false])(
    "checks keyed detail success and failure before touching the graph (TC-097, accepted %s)",
    (accepted) => {
      const view = createMockGitKeizuView();
      vi.mocked(view.acceptCommitDetails).mockReturnValue(accepted);
      const details = makeCommitDetails();
      for (const commitDetails of [details, null])
        handleMessage({ command: "commitDetails", searchKey: key, commitDetails }, view);
      expect(view.acceptCommitDetails).toHaveBeenNthCalledWith(1, key, details.hash);
      expect(view.acceptCommitDetails).toHaveBeenNthCalledWith(2, key, undefined);
      expect(view.showCommitDetails).toHaveBeenCalledTimes(Number(accepted));
      expect(view.hideCommitDetails).toHaveBeenCalledTimes(Number(accepted));
    }
  );
  // Case: TC-094, TC-095
  it.each([
    { kind: "ok", commits: [row], hasMore: true, firstPosition: 301 },
    { kind: "ok", commits: [], hasMore: false, firstPosition: 302 },
    { kind: "historyChanged" },
    { kind: "error", message: "read failed" }
  ] as const)("delivers the $kind batch to its original request", (result) => {
    const view = createMockGitKeizuView();
    const response = {
      command: "historySearchBatch" as const,
      ...key,
      ...result
    } as ResponseMessage;
    handleMessage(response, view);
    expect(view.receiveHistorySearchBatch).toHaveBeenCalledExactlyOnceWith(response);
    expect(view.receiveCommits).not.toHaveBeenCalled();
  });
  // Case: TC-096
  it.each([
    { kind: "ok" },
    { kind: "historyChanged" },
    { kind: "error", message: "read failed" }
  ] as const)("delivers $kind verification without a batch", (result) => {
    const view = createMockGitKeizuView();
    const response = { command: "historySearchValidation" as const, ...key, ...result };
    handleMessage(response, view);
    expect(view.receiveHistorySearchValidation).toHaveBeenCalledExactlyOnceWith(response);
    expect(view.receiveHistorySearchBatch).not.toHaveBeenCalled();
  });
});

// @see docs/testing/perspectives/web/messageHandler-test/01-basic-responses-01.md (S23)
describe("dispatching history pages", () => {
  // Case: TC-091
  it.each([{}, { pageToken: 15 }])(
    "forwards the full history and optional continuation (TC-091)",
    (fields) => {
      const view = createMockGitKeizuView();
      const response = {
        command: "loadCommits" as const,
        commits: [],
        head: null,
        hard: true,
        authors: [],
        moreCommitsAvailable: "pageToken" in fields,
        ...fields
      };
      handleMessage(response, view);
      expect(vi.mocked(view.receiveCommits).mock.calls).toEqual([[response]]);
      expect(view.appendCommits).not.toHaveBeenCalled();
    }
  );
  // Case: TC-092
  it("routes the terminal page to the incremental handler only (TC-092)", () => {
    const view = createMockGitKeizuView();
    const response = {
      command: "appendCommits" as const,
      repo: "/project",
      from: 15,
      baseCount: 3,
      commits: [],
      moreCommitsAvailable: false
    };
    handleMessage(response, view);
    expect(vi.mocked(view.appendCommits).mock.calls).toEqual([[response]]);
    expect(view.receiveCommits).not.toHaveBeenCalled();
  });

  // @see docs/testing/perspectives/web/messageHandler-test/01-basic-responses-01.md (TC-093)
  // Case: TC-093
  it.each([
    {},
    { history: { kind: "verified", hashes: ["a"], requestedCount: 300, snapshot: "snapshot" } },
    { history: { kind: "unavailable" } },
    { history: { kind: "historyChanged" } }
  ] satisfies Pick<ResponseLoadCommits, "history">[])(
    "delivers the full history verification metadata (TC-093)",
    (fields) => {
      const view = createMockGitKeizuView();
      const response = {
        command: "loadCommits" as const,
        requestId: "normal",
        head: null,
        commits: [],
        moreCommitsAvailable: false,
        hard: false,
        ...fields
      };
      handleMessage(response, view);
      expect(view.receiveCommits).toHaveBeenCalledWith(response);
    }
  );
});

// S13: pull レスポンス処理の維持
// @see docs/testing/perspectives/web/messageHandler-test/03-git-operation-responses-01.md
describe("handleMessage pull response", () => {
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  it("calls refresh on pull success (TC-044)", () => {
    // Case: TC-044
    // Given: A pull success response (status = null)
    const msg: ResponseMessage = { command: "pull", status: null };

    // When: handleMessage is called with the success response
    handleMessage(msg, gitKeizu);

    // Then: gitKeizu.refresh("soft") is called
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(1);
    expect(gitKeizu.refresh).toHaveBeenCalledWith("soft");
    expect(showErrorDialog).not.toHaveBeenCalled();
  });

  it("shows error dialog on pull failure (TC-045)", () => {
    // Case: TC-045
    // Given: A pull error response (status = error message string)
    const msg: ResponseMessage = { command: "pull", status: "CONFLICT" };

    // When: handleMessage is called with the error response
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog is called with "Unable to Pull" and the git error message
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith("Unable to Pull", "CONFLICT", null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });
});

// S16: deleteBranch の not fully merged 分類と説明表示
// @see docs/testing/perspectives/web/messageHandler-test/01-basic-responses-01.md
describe("handleMessage deleteBranch not fully merged explanation", () => {
  const DELETE_BRANCH_ERROR = "Unable to Delete Branch";
  const EXPLANATION_MESSAGES = {
    "error.deleteBranchNotFullyMerged.summary":
      "Git could not confirm that this branch is fully merged into its upstream branch, or into the current branch when no upstream is configured.",
    "error.deleteBranchNotFullyMerged.reason":
      "Squash merges and rebases can incorporate the changes without connecting the original commits. The same error also appears when unmerged commits remain. When deletion is opened from Branch Cleanup, the panel's comparison target can differ from the upstream branch Git checks, or from the current branch when no upstream is configured. This error also appears when the branch is merged into the panel's target but not into that Git reference.",
    "error.deleteBranchNotFullyMerged.guidance":
      "Before using Force Delete, confirm that the branch has no commits or changes you still need. If it is safe to remove, enable Force Delete in the delete dialog and try again.",
    "dialog.originalGitOutput": "Original Git output"
  };
  const EXPECTED_EXPLANATION = {
    summary: EXPLANATION_MESSAGES["error.deleteBranchNotFullyMerged.summary"],
    reason: EXPLANATION_MESSAGES["error.deleteBranchNotFullyMerged.reason"],
    guidance: EXPLANATION_MESSAGES["error.deleteBranchNotFullyMerged.guidance"],
    rawOutputLabel: EXPLANATION_MESSAGES["dialog.originalGitOutput"]
  };
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
    globalThis.webviewMessages = { ...globalThis.webviewMessages, ...EXPLANATION_MESSAGES };
  });

  it("shows the explanation dialog for the canonical not-fully-merged failure (TC-064)", () => {
    // Case: TC-064
    // Given: a deleteBranch failure whose status is the canonical two-line not-fully-merged output
    const status =
      "error: the branch 'feature' is not fully merged.\nIf you are sure you want to delete it, run 'git branch -D feature'";
    const msg: ResponseMessage = { command: "deleteBranch", status };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog runs once with the full status and the four explanation values,
    // and the graph is not refreshed
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(
      DELETE_BRANCH_ERROR,
      status,
      null,
      EXPECTED_EXPLANATION
    );
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("classifies a single-character branch name as known (TC-065)", () => {
    // Case: TC-065
    // Given: a status whose branch name is the minimum single character (+1 length boundary)
    const status = "error: the branch 'x' is not fully merged.";
    const msg: ResponseMessage = { command: "deleteBranch", status };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the explanation dialog is shown once and the graph is not refreshed
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(
      DELETE_BRANCH_ERROR,
      status,
      null,
      EXPECTED_EXPLANATION
    );
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("classifies a branch name containing a single quote as known (TC-066)", () => {
    // Case: TC-066
    // Given: a status whose branch name contains a ' character
    const status = "error: the branch 'feature/it's' is not fully merged.";
    const msg: ResponseMessage = { command: "deleteBranch", status };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the line-start/line-end contract still matches and the explanation dialog is shown once
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(
      DELETE_BRANCH_ERROR,
      status,
      null,
      EXPECTED_EXPLANATION
    );
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("classifies a multi-line status with surrounding lines as known (TC-067)", () => {
    // Case: TC-067
    // Given: a status whose matching line sits between other lines
    const status =
      "warning: before\nerror: the branch 'feature' is not fully merged.\nIf you are sure...";
    const msg: ResponseMessage = { command: "deleteBranch", status };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the dialog receives the full three-line status unchanged with the explanation
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(
      DELETE_BRANCH_ERROR,
      status,
      null,
      EXPECTED_EXPLANATION
    );
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("falls back to the plain dialog for an empty branch name (TC-068)", () => {
    // Case: TC-068
    // Given: a status whose branch name part is empty (-1 length boundary)
    const status = "error: the branch '' is not fully merged.";
    const msg: ResponseMessage = { command: "deleteBranch", status };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog runs once with exactly three arguments (no explanation)
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(DELETE_BRANCH_ERROR, status, null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("falls back to the plain dialog when the suffix says fully merged (TC-069)", () => {
    // Case: TC-069
    // Given: a status whose line ends with "' is fully merged." instead of the known suffix
    const status = "error: the branch 'feature' is fully merged.";
    const msg: ResponseMessage = { command: "deleteBranch", status };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog runs once with exactly three arguments (no explanation)
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(DELETE_BRANCH_ERROR, status, null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("falls back to the plain dialog for an uppercase status (TC-070)", () => {
    // Case: TC-070
    // Given: an uppercase variant of the known status (classification is case-sensitive)
    const status = "ERROR: THE BRANCH 'feature' IS NOT FULLY MERGED.";
    const msg: ResponseMessage = { command: "deleteBranch", status };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog runs once with exactly three arguments (no explanation)
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(DELETE_BRANCH_ERROR, status, null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("falls back to the plain dialog for a localized status (TC-071)", () => {
    // Case: TC-071
    // Given: a localized Git output that does not contain the fixed fragments
    const status = "エラー: ブランチは完全にマージされていません";
    const msg: ResponseMessage = { command: "deleteBranch", status };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog runs once with exactly three arguments (no explanation)
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(DELETE_BRANCH_ERROR, status, null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("falls back to the plain dialog for a status with leading whitespace (TC-072)", () => {
    // Case: TC-072
    // Given: the known line preceded by a space (no trimming is applied)
    const status = " error: the branch 'feature' is not fully merged.";
    const msg: ResponseMessage = { command: "deleteBranch", status };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog runs once with exactly three arguments (no explanation)
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(DELETE_BRANCH_ERROR, status, null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("falls back to the plain dialog for an ANSI-wrapped status (TC-073)", () => {
    // Case: TC-073
    // Given: the known line wrapped in ANSI escape sequences (no ANSI stripping is applied)
    const status = "\u001b[31merror: the branch 'feature' is not fully merged.\u001b[0m";
    const msg: ResponseMessage = { command: "deleteBranch", status };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog runs once with exactly three arguments (no explanation)
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(DELETE_BRANCH_ERROR, status, null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("keeps the plain dialog for an unrelated fatal error (TC-074)", () => {
    // Case: TC-074
    // Given: an unknown deleteBranch failure
    const status = "fatal: branch not found";
    const msg: ResponseMessage = { command: "deleteBranch", status };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the existing three-argument dialog is kept and the graph is not refreshed
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(DELETE_BRANCH_ERROR, status, null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it('calls refresh("soft") once on deleteBranch success (TC-075)', () => {
    // Case: TC-075
    // Given: a deleteBranch success response (status = null)
    const msg: ResponseMessage = { command: "deleteBranch", status: null };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the soft refresh runs once and no dialog is shown
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(1);
    expect(gitKeizu.refresh).toHaveBeenCalledWith("soft");
    expect(showErrorDialog).not.toHaveBeenCalled();
  });

  it("does not explain the same status for the pull operation (TC-076)", () => {
    // Case: TC-076
    // Given: a pull failure carrying the same not-fully-merged string
    const status = "error: the branch 'feature' is not fully merged.";
    const msg: ResponseMessage = { command: "pull", status };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the pull dialog runs once with exactly three arguments (no explanation)
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith("Unable to Pull", status, null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("does not explain the removeWorktree branchStatus with the same string (TC-077)", () => {
    // Case: TC-077
    // Given: a removeWorktree success whose branchStatus carries the same not-fully-merged string
    const branchStatus = "error: the branch 'feature' is not fully merged.";
    const msg: ResponseMessage = { command: "removeWorktree", status: null, branchStatus };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the graph refreshes once and the branch dialog keeps exactly three arguments
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(1);
    expect(gitKeizu.refresh).toHaveBeenCalledWith("soft");
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(DELETE_BRANCH_ERROR, branchStatus, null);
  });

  it("falls back to the plain dialog for an empty status string (TC-078)", () => {
    // Case: TC-078
    // Given: a deleteBranch failure with an empty status string (empty boundary)
    const msg: ResponseMessage = { command: "deleteBranch", status: "" };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog runs once with exactly three arguments (no explanation)
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(DELETE_BRANCH_ERROR, "", null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });
});

// S15: checkout の 5 kind 表示と Push phase の維持
// @see docs/testing/perspectives/web/messageHandler-test/03-git-operation-responses-01.md
describe("handleMessage checkoutBranch response", () => {
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  it("shows the dedicated reason for an existing branch (TC-054)", () => {
    // Case: TC-054
    // Given: the host refused the checkout because the branch already exists
    const msg: ResponseMessage = { command: "checkoutBranch", kind: "branchExists" };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the localized reason is shown and the graph is not refreshed
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(
      "Unable to Checkout Branch",
      "A branch with this name already exists.",
      null
    );
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("shows the dedicated reason for an invalid ref (TC-055)", () => {
    // Case: TC-055
    // Given: the host refused the checkout because the ref name is invalid
    const msg: ResponseMessage = { command: "checkoutBranch", kind: "invalidRef" };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the localized reason is shown and the graph is not refreshed
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(
      "Unable to Checkout Branch",
      "The branch name is not a valid Git reference name.",
      null
    );
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("shows the dedicated reason for a missing remote (TC-056)", () => {
    // Case: TC-056
    // Given: the host reports that the selected remote no longer exists
    globalThis.webviewMessages = {
      ...globalThis.webviewMessages,
      "error.checkoutRemoteNotFound": "The selected remote is not registered in this repository."
    };
    const msg: ResponseMessage = { command: "checkoutBranch", kind: "remoteNotFound" };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the localized checkout reason is shown without refreshing the graph
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(
      "Unable to Checkout Branch",
      "The selected remote is not registered in this repository.",
      null
    );
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(0);
  });

  it("refreshes the graph on a successful checkout (TC-057)", () => {
    // Case: TC-057
    // Given: the checkout completed without a git error
    const msg: ResponseMessage = { command: "checkoutBranch", kind: "completed", status: null };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: forceRender redraws the active marker without hard-refresh UI side effects
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(1);
    expect(gitKeizu.refresh).toHaveBeenCalledWith("forceRender");
    expect(showErrorDialog).not.toHaveBeenCalled();
  });

  it("shows the git message when the checkout failed (TC-058)", () => {
    // Case: TC-058
    // Given: the checkout completed with a git error
    const msg: ResponseMessage = {
      command: "checkoutBranch",
      kind: "completed",
      status: "fatal: pathspec"
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the git message is shown and the graph is not refreshed
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(
      "Unable to Checkout Branch",
      "fatal: pathspec",
      null
    );
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("refreshes before showing a pull error after checkout succeeds (TC-059)", () => {
    // Case: TC-059
    // Given: checkout succeeded but pulling the selected remote branch failed
    const msg: ResponseMessage = {
      command: "checkoutBranch",
      kind: "pullFailed",
      status: "CONFLICT"
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: force rendering and the pull error dialog each run once in that order
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(1);
    expect(gitKeizu.refresh).toHaveBeenCalledWith("forceRender");
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith("Unable to Pull", "CONFLICT", null);
    const refreshOrder = (gitKeizu.refresh as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0];
    const dialogOrder = (showErrorDialog as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0];
    expect(refreshOrder).toBeLessThan(dialogOrder);
    expect(showErrorDialog).not.toHaveBeenCalledWith("Unable to Checkout Branch", "CONFLICT", null);
  });
});

describe("handleMessage push response", () => {
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  it("delegates the selectRemote phase with the repository of the response (TC-060)", () => {
    // Case: TC-060
    // Given: the host asks the user to choose a remote for a named repository
    const msg: ResponseMessage = {
      command: "push",
      repo: "/response/repo",
      operationId: "op-1",
      phase: "selectRemote",
      remotes: ["origin", "upstream"],
      defaultRemote: "origin"
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the response values including its repo are forwarded unmodified
    expect(showPushRemoteDialog).toHaveBeenCalledTimes(1);
    expect(showPushRemoteDialog).toHaveBeenCalledWith(
      "/response/repo",
      "op-1",
      ["origin", "upstream"],
      "origin"
    );
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
    expect(showErrorDialog).not.toHaveBeenCalled();
  });

  it("shows the dedicated reason when no remote is registered (TC-061)", () => {
    // Case: TC-061
    // Given: the host reports that the repository has no remotes
    const msg: ResponseMessage = {
      command: "push",
      repo: "/r",
      operationId: "op-1",
      phase: "noRemotes"
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the localized reason is shown and no dialog is opened
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(
      "Unable to Push",
      "This repository has no remotes configured.",
      null
    );
    expect(showPushRemoteDialog).not.toHaveBeenCalled();
  });

  it("refreshes the graph on a successful push (TC-062)", () => {
    // Case: TC-062
    // Given: the push completed without a git error
    const msg: ResponseMessage = {
      command: "push",
      repo: "/r",
      operationId: "op-1",
      phase: "completed",
      status: null
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: a soft refresh happens and no dialog is shown
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(1);
    expect(gitKeizu.refresh).toHaveBeenCalledWith("soft");
    expect(showErrorDialog).not.toHaveBeenCalled();
  });

  it("shows the git message when the push failed (TC-063)", () => {
    // Case: TC-063
    // Given: the push completed with a git error
    const msg: ResponseMessage = {
      command: "push",
      repo: "/r",
      operationId: "op-1",
      phase: "completed",
      status: "fatal: rejected"
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the existing Push error title is kept and the graph is not refreshed
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith("Unable to Push", "fatal: rejected", null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });
});

describe("handleMessage selectRepo response (S3)", () => {
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  it("routes selectRepo message to gitKeizu.selectRepo with repo path (TC-007)", () => {
    // Given: A selectRepo response with a repo path
    const msg: ResponseMessage = { command: "selectRepo", repo: "/path/to/repo" };

    // When: handleMessage is called with the selectRepo response
    handleMessage(msg, gitKeizu);

    // Then: gitKeizu.selectRepo is called with the repo path
    expect(gitKeizu.selectRepo).toHaveBeenCalledTimes(1);
    expect(gitKeizu.selectRepo).toHaveBeenCalledWith("/path/to/repo");
  });

  it("completes without error on selectRepo message (TC-008)", () => {
    // Given: A selectRepo response message
    const msg: ResponseMessage = { command: "selectRepo", repo: "/some/other/repo" };

    // When/Then: handleMessage processes without throwing
    expect(() => handleMessage(msg, gitKeizu)).not.toThrow();
    expect(gitKeizu.selectRepo).toHaveBeenCalledTimes(1);
  });
});

describe("handleMessage deleteRemoteBranch/rebaseBranch response (S4)", () => {
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  it("calls refresh on deleteRemoteBranch success (TC-009)", () => {
    // Given: A deleteRemoteBranch success response (status = null)
    const msg: ResponseMessage = { command: "deleteRemoteBranch", status: null };

    // When: handleMessage is called with the success response
    handleMessage(msg, gitKeizu);

    // Then: the soft refresh mode is requested
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(1);
    expect(gitKeizu.refresh).toHaveBeenCalledWith("soft");
    expect(showErrorDialog).not.toHaveBeenCalled();
  });

  it("shows error dialog on deleteRemoteBranch failure (TC-010)", () => {
    // Given: A deleteRemoteBranch error response (status = error message string)
    const errorMsg = "error: unable to delete 'feature/x': remote ref does not exist";
    const msg: ResponseMessage = { command: "deleteRemoteBranch", status: errorMsg };

    // When: handleMessage is called with the error response
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog is called with "Unable to Delete Remote Branch" and the git error message
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith("Unable to Delete Remote Branch", errorMsg, null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("calls refresh on rebaseBranch success (TC-011)", () => {
    // Given: A rebaseBranch success response (status = null)
    const msg: ResponseMessage = { command: "rebaseBranch", status: null };

    // When: handleMessage is called with the success response
    handleMessage(msg, gitKeizu);

    // Then: the soft refresh mode is requested
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(1);
    expect(gitKeizu.refresh).toHaveBeenCalledWith("soft");
    expect(showErrorDialog).not.toHaveBeenCalled();
  });

  it("shows error dialog on rebaseBranch failure (TC-012)", () => {
    // Given: A rebaseBranch error response (status = error message string)
    const errorMsg = "error: could not apply abc1234... Fix typo";
    const msg: ResponseMessage = { command: "rebaseBranch", status: errorMsg };

    // When: handleMessage is called with the error response
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog is called with "Unable to Rebase Branch" and the git error message
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith("Unable to Rebase Branch", errorMsg, null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });
});

describe("handleMessage loadCommits authors pass-through (S5)", () => {
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  it("passes authors array to loadCommits (TC-013)", () => {
    // Given: A loadCommits response with authors field
    const msg: ResponseMessage = {
      command: "loadCommits",
      commits: [],
      head: null,
      moreCommitsAvailable: false,
      hard: false,
      authors: ["Alice", "Bob"]
    };

    // When: handleMessage is called with the loadCommits response
    handleMessage(msg, gitKeizu);

    // Then: gitKeizu.loadCommits is called with authors forwarded
    expect(gitKeizu.receiveCommits).toHaveBeenCalledTimes(1);
    expect(gitKeizu.receiveCommits).toHaveBeenCalledWith(msg);
  });

  it("passes undefined when authors field is absent (TC-014)", () => {
    // Given: A loadCommits response without authors field
    const msg: ResponseMessage = {
      command: "loadCommits",
      commits: [],
      head: null,
      moreCommitsAvailable: false,
      hard: false
    };

    // When: handleMessage is called with the loadCommits response
    handleMessage(msg, gitKeizu);

    // Then: gitKeizu.loadCommits is called with authors as undefined
    expect(gitKeizu.receiveCommits).toHaveBeenCalledTimes(1);
    expect(gitKeizu.receiveCommits).toHaveBeenCalledWith(msg);
  });
});

describe("handleMessage createWorktree/removeWorktree/openTerminal response (S6)", () => {
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  it("calls refresh on createWorktree success (TC-015)", () => {
    // Given: A createWorktree success response (status = null)
    const msg: ResponseMessage = { command: "createWorktree", status: null };

    // When: handleMessage is called with the success response
    handleMessage(msg, gitKeizu);

    // Then: the soft refresh mode is requested
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(1);
    expect(gitKeizu.refresh).toHaveBeenCalledWith("soft");
    expect(showErrorDialog).not.toHaveBeenCalled();
  });

  it("shows error dialog on createWorktree failure (TC-016)", () => {
    // Given: A createWorktree error response (status = error message string)
    const errorMsg = "fatal: 'feature/x' is already checked out at '/path/to/worktree'";
    const msg: ResponseMessage = { command: "createWorktree", status: errorMsg };

    // When: handleMessage is called with the error response
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog is called with "Unable to Create Worktree" and the git error message
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith("Unable to Create Worktree", errorMsg, null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("calls refresh on removeWorktree success (TC-017)", () => {
    // Given: A removeWorktree success response (status = null)
    const msg: ResponseMessage = { command: "removeWorktree", status: null };

    // When: handleMessage is called with the success response
    handleMessage(msg, gitKeizu);

    // Then: the soft refresh mode is requested
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(1);
    expect(gitKeizu.refresh).toHaveBeenCalledWith("soft");
    expect(showErrorDialog).not.toHaveBeenCalled();
  });

  it("shows error dialog on removeWorktree failure (TC-018)", () => {
    // Given: A removeWorktree error response (status = error message string)
    const errorMsg = "fatal: 'feature/y' contains modified or untracked files";
    const msg: ResponseMessage = { command: "removeWorktree", status: errorMsg };

    // When: handleMessage is called with the error response
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog is called with "Unable to Remove Worktree" and the git error message
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith("Unable to Remove Worktree", errorMsg, null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("completes as no-op on openTerminal response (TC-019)", () => {
    // Given: An openTerminal response (no status field)
    const msg: ResponseMessage = { command: "openTerminal" };

    // When: handleMessage is called with the openTerminal response
    handleMessage(msg, gitKeizu);

    // Then: No refresh or error dialog — terminal launch is handled by extension host
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
    expect(showErrorDialog).not.toHaveBeenCalled();
  });
});

// --- S7: removeWorktree ブランチ削除結果の表示 ---

describe("handleMessage removeWorktree branch deletion result (S7)", () => {
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  it("refreshes graph when status=null and branchStatus=undefined (TC-020)", () => {
    // Given: removeWorktree success, branch deletion not requested
    const msg: ResponseMessage = { command: "removeWorktree", status: null };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: Graph refreshes, no error dialog
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(1);
    expect(gitKeizu.refresh).toHaveBeenCalledWith("soft");
    expect(showErrorDialog).not.toHaveBeenCalled();
  });

  it("refreshes graph when status=null and branchStatus=null (TC-021)", () => {
    // Given: Both worktree and branch deletion succeeded
    const msg: ResponseMessage = {
      command: "removeWorktree",
      status: null,
      branchStatus: null
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: Graph refreshes, no error dialog
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(1);
    expect(gitKeizu.refresh).toHaveBeenCalledWith("soft");
    expect(showErrorDialog).not.toHaveBeenCalled();
  });

  it("refreshes graph and shows branch error when status=null and branchStatus=string (TC-022)", () => {
    // Given: Worktree deleted but branch deletion failed
    const branchError = "error: The branch 'feature/x' is not fully merged.";
    const msg: ResponseMessage = {
      command: "removeWorktree",
      status: null,
      branchStatus: branchError
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: Graph refreshes AND branch deletion error dialog is shown
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(1);
    expect(gitKeizu.refresh).toHaveBeenCalledWith("soft");
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith("Unable to Delete Branch", branchError, null);
  });

  it("shows worktree error dialog when status=string (TC-023)", () => {
    // Given: Worktree deletion failed
    const wtError = "fatal: 'feature/y' contains modified or untracked files";
    const msg: ResponseMessage = { command: "removeWorktree", status: wtError };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: Error dialog shown, no refresh
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith("Unable to Remove Worktree", wtError, null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });
});

// S8: openFile レスポンスハンドラ
describe("handleMessage openFile response (S8)", () => {
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  // TC-024: 成��レスポンス（status null）で何もしない
  it("does nothing on success response with status null (TC-024)", () => {
    // Given: ResponseOpenFile with status=null (success)
    const msg: ResponseMessage = { command: "openFile", status: null };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog is not called, no gitKeizu methods called
    expect(showErrorDialog).not.toHaveBeenCalled();
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
    expect(gitKeizu.hideCommitDetails).not.toHaveBeenCalled();
  });

  // TC-025: エラーレスポンスでエラーダイアログが表示される
  it("shows error dialog on error response (TC-025)", () => {
    // Given: ResponseOpenFile with status="error message"
    const errorMessage = "The file src/file.ts doesn't currently exist in this repository.";
    const msg: ResponseMessage = { command: "openFile", status: errorMessage };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog is called with the error details
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith("Unable to open file", errorMessage, null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });
});

// S9: setShowRecentActions レスポンスハンドラ
describe("handleMessage setShowRecentActions response (S9)", () => {
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  it("routes showRecentActions=true to gitKeizu.setShowRecentActions (TC-026)", () => {
    // Given: ResponseSetShowRecentActions with true
    const msg: ResponseMessage = {
      command: "setShowRecentActions",
      showRecentActions: true
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: setShowRecentActions(true) is called once and no other API runs
    expect(gitKeizu.setShowRecentActions).toHaveBeenCalledTimes(1);
    expect(gitKeizu.setShowRecentActions).toHaveBeenCalledWith(true);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
    expect(showErrorDialog).not.toHaveBeenCalled();
  });

  it("routes showRecentActions=false to gitKeizu.setShowRecentActions (TC-027)", () => {
    // Given: ResponseSetShowRecentActions with false
    const msg: ResponseMessage = {
      command: "setShowRecentActions",
      showRecentActions: false
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: setShowRecentActions(false) is called once and no other API runs
    expect(gitKeizu.setShowRecentActions).toHaveBeenCalledTimes(1);
    expect(gitKeizu.setShowRecentActions).toHaveBeenCalledWith(false);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
    expect(showErrorDialog).not.toHaveBeenCalled();
  });

  // S22: handleMessage() setWorktreePath routing
  // @see docs/testing/perspectives/web/messageHandler-test/02-worktree-and-details-01.md
  it("routes a worktree path template update to gitKeizu.setWorktreePath (TC-090)", () => {
    // Case: TC-090
    const worktreePath = {
      template: `~/.worktrees/${"$"}{repoName}/${"$"}{branch}`,
      homeDir: "/home/dev",
      platform: "posix" as const
    };
    handleMessage(
      {
        command: "setWorktreePath",
        worktreePath
      },
      gitKeizu
    );

    expect(gitKeizu.setWorktreePath).toHaveBeenCalledTimes(1);
    expect(gitKeizu.setWorktreePath).toHaveBeenCalledWith(worktreePath);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ */
/* S10: commitDetails fileTree generation try/catch (messageHandler)   */
/* ------------------------------------------------------------------ */

function makeCommitDetails(): GitCommitDetails {
  return {
    hash: "abc123",
    parents: [],
    author: "Alice",
    email: "alice@test.com",
    date: 1700000000,
    committer: "Alice",
    committerEmail: "alice@test.com",
    body: "commit body",
    fileChanges: []
  };
}

describe("handleMessage commitDetails try/catch (S10)", () => {
  let gitKeizu: GitKeizuViewAPI;
  const COMMIT_DETAILS_ERROR = "Unable to load commit details";

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  it("shows commit details when the file tree builds successfully (TC-028)", () => {
    // Case: TC-028
    // Given: a valid commitDetails and generateGitFileTree returning a tree
    const commitDetails = makeCommitDetails();
    const fileTree = { type: "folder", name: "", folderPath: "", contents: {}, open: true };
    vi.mocked(generateGitFileTree).mockReturnValue(
      fileTree as ReturnType<typeof generateGitFileTree>
    );
    const msg: ResponseMessage = { command: "commitDetails", commitDetails };

    // When: handleMessage processes the response
    handleMessage(msg, gitKeizu);

    // Then: showCommitDetails is called once with the details and tree; no error path runs
    expect(gitKeizu.showCommitDetails).toHaveBeenCalledTimes(1);
    expect(gitKeizu.showCommitDetails).toHaveBeenCalledWith(commitDetails, fileTree);
    expect(gitKeizu.hideCommitDetails).not.toHaveBeenCalled();
    expect(showErrorDialog).not.toHaveBeenCalled();
  });

  it("hides details and surfaces the Error message when the tree build throws (TC-029)", () => {
    // Case: TC-029
    // Given: generateGitFileTree throws an Error
    vi.mocked(generateGitFileTree).mockImplementation(() => {
      throw new Error("dup");
    });
    const msg: ResponseMessage = { command: "commitDetails", commitDetails: makeCommitDetails() };

    // When: handleMessage processes the response
    handleMessage(msg, gitKeizu);

    // Then: loading is cleared and the Error message is shown; showCommitDetails is not called
    expect(gitKeizu.hideCommitDetails).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(COMMIT_DETAILS_ERROR, "dup", null);
    expect(gitKeizu.showCommitDetails).not.toHaveBeenCalled();
  });

  it("passes a null message when the tree build throws a non-Error (TC-030)", () => {
    // Case: TC-030
    // Given: generateGitFileTree throws a non-Error value
    vi.mocked(generateGitFileTree).mockImplementation(() => {
      // eslint-disable-next-line no-throw-literal -- intentionally testing the non-Error branch
      throw "x";
    });
    const msg: ResponseMessage = { command: "commitDetails", commitDetails: makeCommitDetails() };

    // When: handleMessage processes the response
    handleMessage(msg, gitKeizu);

    // Then: the error dialog message is null (error is not an Error instance)
    expect(showErrorDialog).toHaveBeenCalledWith(COMMIT_DETAILS_ERROR, null, null);
  });

  it("hides details and shows an error without building a tree when details are null (TC-031)", () => {
    // Case: TC-031
    // Given: commitDetails is null
    const msg: ResponseMessage = { command: "commitDetails", commitDetails: null };

    // When: handleMessage processes the response
    handleMessage(msg, gitKeizu);

    // Then: loading is cleared and an error is shown; the tree builder is never called
    expect(gitKeizu.hideCommitDetails).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(COMMIT_DETAILS_ERROR, null, null);
    expect(generateGitFileTree).not.toHaveBeenCalled();
  });
});

// S11: openWorktreeInNewWindow / revealWorktreeInOS レスポンスのエラー表示
// @see docs/testing/perspectives/web/messageHandler-test.md
describe("worktree open/reveal response error display (S11)", () => {
  const OPEN_WORKTREE_ERROR = "Unable to Open Worktree in New Window";
  const REVEAL_WORKTREE_ERROR = "Unable to Reveal Worktree in File Manager";
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  it("does nothing for an openWorktreeInNewWindow success response (TC-032)", () => {
    // Case: TC-032
    // Given: An openWorktreeInNewWindow success response (status = null)
    const msg: ResponseMessage = { command: "openWorktreeInNewWindow", status: null };

    // When: handleMessage processes the response
    handleMessage(msg, gitKeizu);

    // Then: no error dialog is shown and no gitKeizu API is invoked
    expect(showErrorDialog).not.toHaveBeenCalled();
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
    expect(gitKeizu.hideCommitDetails).not.toHaveBeenCalled();
    expect(gitKeizu.selectRepo).not.toHaveBeenCalled();
  });

  it("shows the dedicated open-worktree error dialog once on failure (TC-033)", () => {
    // Case: TC-033
    // Given: An openWorktreeInNewWindow failure response (status = "boom")
    const msg: ResponseMessage = { command: "openWorktreeInNewWindow", status: "boom" };

    // When: handleMessage processes the response
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog runs once with the operation-specific translation key
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(OPEN_WORKTREE_ERROR, "boom", null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("does nothing for a revealWorktreeInOS success response (TC-034)", () => {
    // Case: TC-034
    // Given: A revealWorktreeInOS success response (status = null)
    const msg: ResponseMessage = { command: "revealWorktreeInOS", status: null };

    // When: handleMessage processes the response
    handleMessage(msg, gitKeizu);

    // Then: no error dialog is shown and no gitKeizu API is invoked
    expect(showErrorDialog).not.toHaveBeenCalled();
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
    expect(gitKeizu.hideCommitDetails).not.toHaveBeenCalled();
    expect(gitKeizu.selectRepo).not.toHaveBeenCalled();
  });

  it("shows the dedicated reveal-worktree error dialog once on failure (TC-035)", () => {
    // Case: TC-035
    // Given: A revealWorktreeInOS failure response (status = "no")
    const msg: ResponseMessage = { command: "revealWorktreeInOS", status: "no" };

    // When: handleMessage processes the response
    handleMessage(msg, gitKeizu);

    // Then: showErrorDialog runs once with the operation-specific translation key
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith(REVEAL_WORKTREE_ERROR, "no", null);
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });
});

// S17: loadBranchCleanup 応答の API 委譲
// @see docs/testing/perspectives/web/messageHandler-test/04-branch-cleanup-01.md
describe("handleMessage loadBranchCleanup delegation", () => {
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  it("delegates the ok response object untouched exactly once (TC-079)", () => {
    // Case: TC-079
    // Given: an ok loadBranchCleanup response
    const msg: ResponseMessage = {
      command: "loadBranchCleanup",
      repo: "/repo",
      requestId: 3,
      result: { kind: "ok", compareBranch: "main", rows: [] }
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the API receives the identical message object exactly once
    expect(gitKeizu.loadBranchCleanup).toHaveBeenCalledTimes(1);
    expect(vi.mocked(gitKeizu.loadBranchCleanup).mock.calls[0][0]).toBe(msg);
  });

  it("delegates an error response without interpreting it (TC-080)", () => {
    // Case: TC-080
    // Given: a loadBranchCleanup response carrying the error union
    const msg: ResponseMessage = {
      command: "loadBranchCleanup",
      repo: "/repo",
      requestId: 4,
      result: { kind: "error", status: "fatal" }
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the handler neither shows a dialog nor refreshes; the panel decides
    expect(gitKeizu.loadBranchCleanup).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).not.toHaveBeenCalled();
    expect(gitKeizu.refresh).not.toHaveBeenCalled();
  });

  it("passes a malformed response through without throwing (TC-081)", () => {
    // Case: TC-081
    // Given: a response whose rows contain an out-of-union value
    const msg = {
      command: "loadBranchCleanup",
      repo: "/repo",
      requestId: 5,
      result: { kind: "ok", compareBranch: null, rows: [{ ancestry: "safe" }] }
    } as unknown as ResponseMessage;

    // When: handleMessage is called
    // Then: no exception escapes and the response is still delegated once
    expect(() => handleMessage(msg, gitKeizu)).not.toThrow();
    expect(gitKeizu.loadBranchCleanup).toHaveBeenCalledTimes(1);
    expect(vi.mocked(gitKeizu.loadBranchCleanup).mock.calls[0][0]).toBe(msg);
  });
});

// S18: fileHistory 応答の API 委譲
// @see docs/testing/perspectives/web/messageHandler-test/05-file-history-01.md
describe("handleMessage fileHistory delegation (S18)", () => {
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  it("delegates the exact response object once (TC-082)", () => {
    // Case: TC-082
    // Given: a fileHistory response with entries
    const msg: ResponseMessage = {
      command: "fileHistory",
      viewId: "file-history-test",
      repo: "/repo",
      requestId: 1,
      anchorHash: "abc",
      filePath: "src/a.txt",
      entries: [
        {
          hash: "abc",
          parentHashes: [],
          type: "M",
          oldFilePath: "src/a.txt",
          newFilePath: "src/a.txt",
          historicalPath: "src/a.txt",
          isMerge: false
        }
      ]
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: loadFileHistory receives the identical object exactly once
    expect(gitKeizu.loadFileHistory).toHaveBeenCalledTimes(1);
    expect(vi.mocked(gitKeizu.loadFileHistory).mock.calls[0][0]).toBe(msg);
  });

  it("delegates a null entries response without interpreting it (TC-083)", () => {
    // Case: TC-083
    // Given: a failure response (entries: null)
    const msg: ResponseMessage = {
      command: "fileHistory",
      viewId: "file-history-test",
      repo: "/repo",
      requestId: 2,
      anchorHash: "abc",
      filePath: "src/a.txt",
      entries: null
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: delegated once; no dialog and no refresh from the handler
    expect(gitKeizu.loadFileHistory).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledTimes(0);
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(0);
  });

  it("passes a malformed response through without throwing (TC-084)", () => {
    // Case: TC-084
    // Given: an entry whose type is outside the union
    const msg = {
      command: "fileHistory",
      viewId: "file-history-test",
      repo: "/repo",
      requestId: 3,
      anchorHash: "abc",
      filePath: "src/a.txt",
      entries: [{ hash: "abc", type: "T" }]
    } as unknown as ResponseMessage;

    // When: handleMessage is called
    // Then: no exception escapes and the response is still delegated once
    expect(() => handleMessage(msg, gitKeizu)).not.toThrow();
    expect(gitKeizu.loadFileHistory).toHaveBeenCalledTimes(1);
    expect(vi.mocked(gitKeizu.loadFileHistory).mock.calls[0][0]).toBe(msg);
  });
});

// S19: removeWorktree 応答の成功／失敗の呼び出し回数
// @see docs/testing/perspectives/web/messageHandler-test/02-worktree-and-details-01.md
describe("handleMessage removeWorktree call counts (S19)", () => {
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  it("soft-refreshes once without a dialog on removal success (TC-085)", () => {
    // Case: TC-085
    // Given: a removeWorktree success response without branchStatus (detached removal)
    const msg: ResponseMessage = { command: "removeWorktree", status: null };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: one soft refresh runs and no error dialog is shown
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(1);
    expect(gitKeizu.refresh).toHaveBeenCalledWith("soft");
    expect(showErrorDialog).toHaveBeenCalledTimes(0);
  });

  it("shows the Git reason once without refreshing on removal failure (TC-086)", () => {
    // Case: TC-086
    // Given: a removeWorktree response carrying Git's refusal
    const status = "fatal: '/tmp/wt8' contains modified or untracked files";
    const msg: ResponseMessage = { command: "removeWorktree", status };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the reason is shown once and the graph is not refreshed
    expect(showErrorDialog).toHaveBeenCalledTimes(1);
    expect(showErrorDialog).toHaveBeenCalledWith("Unable to Remove Worktree", status, null);
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(0);
  });
});

// @see docs/testing/perspectives/web/messageHandler-test/05-file-history-01.md
describe("worktree history event routing", () => {
  const key = { viewId: "view", invocationId: "attempt", originHash: "origin", repo: "/repo" };
  const file = {
    repo: key.repo,
    originHash: key.originHash,
    filePath: "src/x.ts",
    branchRef: null
  };
  function delivered(message: import("../../src/types").WorktreeHistoryEvent) {
    const view = createMockGitKeizuView();
    handleMessage(message, view);
    expect(view.receiveWorktreeHistory).toHaveBeenCalledExactlyOnceWith(message);
    for (const [method, callback] of Object.entries(view))
      if (method !== "receiveWorktreeHistory") expect(callback, method).not.toHaveBeenCalled();
  }
  // Case: TC-098
  it("dispatches armWorktreeHistory", () =>
    delivered({
      command: "armWorktreeHistory",
      viewId: key.viewId,
      invocationId: key.invocationId
    }));
  // Case: TC-099
  it("dispatches beginWorktreeHistory", () =>
    delivered({ command: "beginWorktreeHistory", ...key, file }));
  // Case: TC-100
  it("dispatches worktreeHistoryEntries without folding results", () => {
    const row = {
      hash: "h",
      parentHashes: [],
      type: "M" as const,
      newFilePath: "x",
      oldFilePath: "x",
      historicalPath: "x",
      isMerge: false
    };
    for (const entries of [null, [], [row]])
      delivered({ command: "worktreeHistoryEntries", ...key, entries });
  });
  // Case: TC-101
  it("dispatches worktreeHistoryProbe", () =>
    delivered({ command: "worktreeHistoryProbe", ...key, serial: 7, result: { kind: "changed" } }));
  // Case: TC-102
  it("dispatches worktreeHistoryGraph", () =>
    delivered({
      command: "worktreeHistoryGraph",
      ...key,
      serial: 8,
      proofId: "proof",
      result: { kind: "error" }
    }));
  // Case: TC-104
  it("dispatches worktreeHistoryFocusLost", () =>
    delivered({ command: "worktreeHistoryFocusLost", ...key }));
  // Case: TC-103
  it("dispatches revokeWorktreeHistory", () =>
    delivered({ command: "revokeWorktreeHistory", ...key }));
});

// S26: Push Tag lookup and result replies are delegated without a global hide
// @see docs/testing/perspectives/web/messageHandler-test/03-git-operation-responses-01.md
describe("handleMessage Push Tag lookup and result delegation (S26)", () => {
  const REPO = "/test/repo";
  let gitKeizu: GitKeizuViewAPI;

  beforeEach(() => {
    vi.clearAllMocks();
    gitKeizu = createMockGitKeizuView();
  });

  /** Calls made to any method of the view, so an unexpected one is counted as well. */
  function viewCalls(): number {
    return Object.values(gitKeizu).reduce(
      (total, method) => total + vi.mocked(method).mock.calls.length,
      0
    );
  }

  it.each([
    { label: "a list", remotes: ["github", "origin"] },
    { label: "an empty list", remotes: [] },
    { label: "a failed lookup", remotes: null }
  ])("hands a lookup reply with $label to the ref menu (TC-105)", ({ remotes }) => {
    // Case: TC-105
    // Given: a remote lookup reply
    const msg: ResponseMessage = {
      command: "getPushTagRemotes",
      repo: REPO,
      tagName: "v177",
      requestId: "0c4f3f52-7a51-4f0e-9a43-2f1d6c0b8e11",
      remotes
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: the menu module receives the same message; the view and the dialogs are untouched
    expect(receivePushTagRemotes).toHaveBeenCalledTimes(1);
    expect(vi.mocked(receivePushTagRemotes).mock.calls[0][0]).toBe(msg);
    expect(viewCalls()).toBe(0);
    expect(hideDialog).toHaveBeenCalledTimes(0);
    expect(showErrorDialog).toHaveBeenCalledTimes(0);
  });

  it.each<{ label: string; outcome: { status: string | null } | { reason: "invalidTarget" } }>([
    { label: "success", outcome: { status: null } },
    { label: "a rejection", outcome: { status: "rejected" } },
    { label: "an empty failure output", outcome: { status: "" } },
    { label: "a request stopped before dispatch", outcome: { reason: "invalidTarget" } }
  ])("hands a result reply for $label to the view without closing a dialog (TC-106)", (variant) => {
    // Case: TC-106
    // Given: a push result reply
    const msg: ResponseMessage = {
      command: "pushTag",
      repo: REPO,
      tagName: "v177",
      ...variant.outcome
    };

    // When: handleMessage is called
    handleMessage(msg, gitKeizu);

    // Then: only the view's result method receives the same message
    expect(gitKeizu.receivePushTagResult).toHaveBeenCalledTimes(1);
    expect(vi.mocked(gitKeizu.receivePushTagResult).mock.calls[0][0]).toBe(msg);
    expect(viewCalls()).toBe(1);

    // And: the handler itself hides nothing, refreshes nothing and shows no error
    expect(gitKeizu.refresh).toHaveBeenCalledTimes(0);
    expect(hideDialog).toHaveBeenCalledTimes(0);
    expect(showErrorDialog).toHaveBeenCalledTimes(0);
    expect(receivePushTagRemotes).toHaveBeenCalledTimes(0);
  });
});
