import type {
  CommitOrdering,
  GitCommitDetails,
  GitRepoSet,
  ResponseAppendCommits,
  ResponseCompareCommits,
  ResponseFileHistory,
  ResponseHistorySearchBatch,
  ResponseHistorySearchValidation,
  ResponseLoadBranchCleanup,
  ResponseLoadBranches,
  ResponseLoadCommits,
  ResponseMessage,
  ResponsePushTag,
  SearchRequestKey,
  WorktreeHistoryEvent,
  WorktreePathViewState
} from "../src/types";
import { showErrorDialog } from "./dialogs";
import { generateGitFileTree } from "./fileTree";
import { t } from "./i18n";
import { receivePushTagRemotes, showPushRemoteDialog } from "./refMenu";
import { refreshGraphOrDisplayError } from "./utils";

export type RefreshMode = "soft" | "forceRender" | "hard" | "resume";

export interface GitKeizuViewAPI {
  receiveWorktreeHistory(response: WorktreeHistoryEvent): void;
  setCommitOrdering(ordering: CommitOrdering): void;
  acceptCommitDetails(key: SearchRequestKey | undefined, hash?: string): boolean;
  receiveHistorySearchBatch(response: ResponseHistorySearchBatch): void;
  receiveHistorySearchValidation(response: ResponseHistorySearchValidation): void;
  hideCommitDetails(): void;
  showCommitDetails(commitDetails: GitCommitDetails, fileTree: GitFolder): void;
  showCompareResult(response: ResponseCompareCommits): void;
  loadAvatar(email: string, image: string): void;
  loadBranchCleanup(response: ResponseLoadBranchCleanup): void;
  receiveBranches(response: ResponseLoadBranches): void;
  receiveCommits(response: ResponseLoadCommits): void;
  appendCommits(response: ResponseAppendCommits): void;
  loadFileHistory(response: ResponseFileHistory): void;
  loadRepos(repos: GitRepoSet, lastActiveRepo: string | null): void;
  receivePushTagResult(msg: ResponsePushTag): void;
  refresh(mode: RefreshMode): void;
  selectRepo(repo: string): void;
  setShowRecentActions(showRecentActions: boolean): void;
  setWorktreePath(worktreePath: WorktreePathViewState): void;
}

export function handleMessage(msg: ResponseMessage, gitKeizu: GitKeizuViewAPI): void {
  switch (msg.command) {
    case "armWorktreeHistory":
    case "beginWorktreeHistory":
    case "worktreeHistoryEntries":
    case "worktreeHistoryFocusLost":
    case "worktreeHistoryProbe":
    case "worktreeHistoryGraph":
    case "revokeWorktreeHistory":
      gitKeizu.receiveWorktreeHistory(msg);
      break;
    case "setCommitOrdering":
      gitKeizu.setCommitOrdering(msg.ordering);
      break;
    case "historySearchBatch":
      gitKeizu.receiveHistorySearchBatch(msg);
      break;
    case "historySearchValidation":
      gitKeizu.receiveHistorySearchValidation(msg);
      break;
    case "addTag":
      refreshOrError(gitKeizu, msg.status, t("error.addTag"));
      break;
    case "applyStash":
      refreshOrError(gitKeizu, msg.status, t("error.applyStash"));
      break;
    case "branchFromStash":
      refreshOrError(gitKeizu, msg.status, t("error.branchFromStash"));
      break;
    case "checkoutBranch":
      switch (msg.kind) {
        case "branchExists":
          showErrorDialog(t("error.checkoutBranch"), t("error.checkoutBranchExists"), null);
          break;
        case "invalidRef":
          showErrorDialog(t("error.checkoutBranch"), t("error.checkoutInvalidRef"), null);
          break;
        case "remoteNotFound":
          showErrorDialog(t("error.checkoutBranch"), t("error.checkoutRemoteNotFound"), null);
          break;
        case "pullFailed":
          gitKeizu.refresh("forceRender");
          showErrorDialog(t("error.pull"), msg.status, null);
          break;
        case "completed":
          refreshGraphOrDisplayError(
            msg.status,
            t("error.checkoutBranch"),
            () => gitKeizu.refresh("forceRender"),
            showErrorDialog
          );
          break;
      }
      break;
    case "checkoutCommit":
      refreshOrError(gitKeizu, msg.status, t("error.checkoutCommit"));
      break;
    case "cherrypickCommit":
      refreshOrError(gitKeizu, msg.status, t("error.cherrypickCommit"));
      break;
    case "cleanUntrackedFiles":
      refreshOrError(gitKeizu, msg.status, t("error.cleanUntrackedFiles"));
      break;
    case "commitDetails":
      if (!gitKeizu.acceptCommitDetails(msg.searchKey, msg.commitDetails?.hash)) break;
      if (msg.commitDetails === null) {
        gitKeizu.hideCommitDetails();
        showErrorDialog(t("error.commitDetails"), null, null);
      } else {
        try {
          const fileTree = generateGitFileTree(msg.commitDetails.fileChanges);
          gitKeizu.showCommitDetails(msg.commitDetails, fileTree);
        } catch (error: unknown) {
          gitKeizu.hideCommitDetails();
          showErrorDialog(
            t("error.commitDetails"),
            error instanceof Error ? error.message : null,
            null
          );
        }
      }
      break;
    case "compareCommits":
      gitKeizu.showCompareResult(msg);
      break;
    case "copyToClipboard":
      if (msg.success === false) showErrorDialog(t("error.copyToClipboard", msg.type), null, null);
      break;
    case "createBranch":
      refreshOrError(gitKeizu, msg.status, t("error.createBranch"));
      break;
    case "createWorktree":
      refreshOrError(gitKeizu, msg.status, t("error.createWorktree"));
      break;
    case "deleteBranch":
      if (msg.status === null) {
        gitKeizu.refresh("soft");
      } else if (isDeleteBranchNotFullyMergedStatus(msg.status)) {
        showErrorDialog(t("error.deleteBranch"), msg.status, null, {
          summary: t("error.deleteBranchNotFullyMerged.summary"),
          reason: t("error.deleteBranchNotFullyMerged.reason"),
          guidance: t("error.deleteBranchNotFullyMerged.guidance"),
          rawOutputLabel: t("dialog.originalGitOutput")
        });
      } else {
        showErrorDialog(t("error.deleteBranch"), msg.status, null);
      }
      break;
    case "deleteRemoteBranch":
      refreshOrError(gitKeizu, msg.status, t("error.deleteRemoteBranch"));
      break;
    case "deleteTag":
      refreshOrError(gitKeizu, msg.status, t("error.deleteTag"));
      break;
    case "dropStash":
      refreshOrError(gitKeizu, msg.status, t("error.dropStash"));
      break;
    case "fetch":
      refreshOrError(gitKeizu, msg.status, t("error.fetch"));
      break;
    case "fetchAvatar":
      gitKeizu.loadAvatar(msg.email, msg.image);
      break;
    case "fileHistory":
      gitKeizu.loadFileHistory(msg);
      break;
    case "loadBranchCleanup":
      gitKeizu.loadBranchCleanup(msg);
      break;
    case "loadBranches":
      gitKeizu.receiveBranches(msg);
      break;
    case "loadCommits":
      gitKeizu.receiveCommits(msg);
      break;
    case "appendCommits":
      gitKeizu.appendCommits(msg);
      break;
    case "loadRepos":
      gitKeizu.loadRepos(msg.repos, msg.lastActiveRepo);
      break;
    case "mergeBranch":
      refreshOrError(gitKeizu, msg.status, t("error.mergeBranch"));
      break;
    case "openFile":
      if (msg.status !== null) {
        showErrorDialog(t("error.openFile"), msg.status, null);
      }
      break;
    case "openTerminal":
      break;
    case "openWorktreeInNewWindow":
      if (msg.status !== null) {
        showErrorDialog(t("error.openWorktreeInNewWindow"), msg.status, null);
      }
      break;
    case "mergeCommit":
      refreshOrError(gitKeizu, msg.status, t("error.mergeCommit"));
      break;
    case "rebaseBranch":
      refreshOrError(gitKeizu, msg.status, t("error.rebaseBranch"));
      break;
    case "popStash":
      refreshOrError(gitKeizu, msg.status, t("error.popStash"));
      break;
    case "pull":
      refreshOrError(gitKeizu, msg.status, t("error.pull"));
      break;
    case "push":
      switch (msg.phase) {
        case "selectRemote":
          showPushRemoteDialog(msg.repo, msg.operationId, msg.remotes, msg.defaultRemote);
          break;
        case "noRemotes":
          showErrorDialog(t("error.push"), t("error.pushNoRemotes"), null);
          break;
        case "completed":
          refreshOrError(gitKeizu, msg.status, t("error.push"));
          break;
      }
      break;
    case "pushStash":
      refreshOrError(gitKeizu, msg.status, t("error.pushStash"));
      break;
    case "getPushTagRemotes":
      receivePushTagRemotes(msg);
      break;
    case "pushTag":
      gitKeizu.receivePushTagResult(msg);
      break;
    case "removeWorktree":
      if (msg.status !== null) {
        showErrorDialog(t("error.removeWorktree"), msg.status, null);
      } else {
        gitKeizu.refresh("soft");
        if (typeof msg.branchStatus === "string") {
          showErrorDialog(t("error.deleteBranch"), msg.branchStatus, null);
        }
      }
      break;
    case "renameBranch":
      refreshOrError(gitKeizu, msg.status, t("error.renameBranch"));
      break;
    case "refresh":
      gitKeizu.refresh(msg.resume ? "resume" : "soft");
      break;
    case "resetToCommit":
      refreshOrError(gitKeizu, msg.status, t("error.resetToCommit"));
      break;
    case "resetUncommitted":
      refreshOrError(gitKeizu, msg.status, t("error.resetUncommitted"));
      break;
    case "revealWorktreeInOS":
      if (msg.status !== null) {
        showErrorDialog(t("error.revealWorktreeInOS"), msg.status, null);
      }
      break;
    case "revertCommit":
      refreshOrError(gitKeizu, msg.status, t("error.revertCommit"));
      break;
    case "selectRepo":
      gitKeizu.selectRepo(msg.repo);
      break;
    case "setShowRecentActions":
      gitKeizu.setShowRecentActions(msg.showRecentActions);
      break;
    case "setWorktreePath":
      gitKeizu.setWorktreePath(msg.worktreePath);
      break;
    case "viewDiff":
      if (msg.success === false) showErrorDialog(t("error.viewDiff"), null, null);
      break;
  }
}

function refreshOrError(gitKeizu: GitKeizuViewAPI, status: string | null, errorMessage: string) {
  refreshGraphOrDisplayError(status, errorMessage, () => gitKeizu.refresh("soft"), showErrorDialog);
}

const DELETE_BRANCH_NOT_FULLY_MERGED_PREFIX = "error: the branch '";
const DELETE_BRANCH_NOT_FULLY_MERGED_SUFFIX = "' is not fully merged.";

function isDeleteBranchNotFullyMergedStatus(rawStatus: string): boolean {
  return rawStatus
    .split("\n")
    .some(
      (line) =>
        line.startsWith(DELETE_BRANCH_NOT_FULLY_MERGED_PREFIX) &&
        line.endsWith(DELETE_BRANCH_NOT_FULLY_MERGED_SUFFIX) &&
        line.length >
          DELETE_BRANCH_NOT_FULLY_MERGED_PREFIX.length +
            DELETE_BRANCH_NOT_FULLY_MERGED_SUFFIX.length
    );
}
