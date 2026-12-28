/* Git Interfaces / Types */

export interface GitCommitStash {
  selector: string;
  baseHash: string;
  untrackedFilesHash: string | null;
}

export interface GitStash {
  hash: string;
  selector: string;
  baseHash: string;
  untrackedFilesHash: string | null;
  author: string;
  email: string;
  date: number;
  message: string;
}

export interface GitCommitNode {
  hash: string;
  parentHashes: string[];
  author: string;
  email: string;
  date: number;
  message: string;
  refs: GitRef[];
  stash: GitCommitStash | null;
  /** The row is a stash or its membership could not be determined. */
  fileHistoryIneligible?: true;
}

export interface GitCommit {
  hash: string;
  parentHashes: string[];
  author: string;
  email: string;
  date: number;
  message: string;
}

export interface GitCommitDetails {
  hash: string;
  parents: string[];
  author: string;
  email: string;
  date: number;
  committer: string;
  committerEmail: string;
  body: string;
  fileChanges: GitFileChange[];
}

export interface GitRef {
  hash: string;
  name: string;
  type: "head" | "tag" | "remote";
}

export interface GitRefData {
  head: string | null;
  refs: GitRef[];
}

export type RecentActionId =
  | "commit.addTag"
  | "commit.cherryPick"
  | "commit.createBranch"
  | "commit.createWorktree"
  | "commit.merge"
  | "commit.resetToCommit"
  | "file.openFile"
  | "ref.checkoutBranch"
  | "ref.createWorktree"
  | "ref.deleteBranch"
  | "ref.deleteRemoteBranch"
  | "ref.mergeBranch"
  | "ref.openTerminal"
  | "ref.openWorktreeInNewWindow"
  | "ref.pull"
  | "ref.push"
  | "ref.removeWorktree"
  | "ref.revealWorktreeInOS";

export type GitRepoSet = { [repo: string]: GitRepoState };
export interface GitRepoState {
  columnWidths: number[] | null;
  commitOrdering?: RepoCommitOrdering;
  fileViewType?: "tree" | "list";
  recentActions?: RecentActionId[];
}

export interface GitUnsavedChanges {
  branch: string;
  changes: number;
}

export interface KeybindingConfig {
  find: string | null;
  refresh: string | null;
  scrollToHead: string | null;
  scrollToStash: string | null;
}

export interface MuteCommitsConfig {
  readonly mergeCommits: boolean;
  readonly commitsNotAncestorsOfHead: boolean;
}

export interface DialogDefaults {
  readonly merge: {
    readonly noFastForward: boolean;
    readonly squashCommits: boolean;
    readonly noCommit: boolean;
  };
  readonly cherryPick: {
    readonly recordOrigin: boolean;
    readonly noCommit: boolean;
  };
  readonly stashUncommittedChanges: {
    readonly includeUntracked: boolean;
  };
  readonly createWorktree: {
    readonly openTerminal: boolean;
  };
  readonly removeWorktree: {
    readonly deleteBranch: boolean;
  };
}

export interface WorktreePathViewState {
  readonly template: string;
  readonly homeDir: string;
  readonly platform: "posix" | "win32";
  readonly cwd: string;
  readonly driveCwd: Readonly<Record<string, string>>;
}

export interface GitKeizuViewState {
  viewId: string;
  commitOrdering: CommitOrdering;
  dateFormat: DateFormat;
  dialogDefaults: DialogDefaults;
  fetchAvatars: boolean;
  graphColours: string[];
  graphStyle: GraphStyle;
  initialLoadCommits: number;
  keybindings: KeybindingConfig;
  lastActiveRepo: string | null;
  loadMoreCommits: number;
  loadMoreCommitsAutomatically: boolean;
  mute: MuteCommitsConfig;
  repos: GitRepoSet;
  showCurrentBranchByDefault: boolean;
  showRecentActions: boolean;
  worktreePath: WorktreePathViewState;
  /**
   * Main worktree path per repository path the graph opens (the key may be a linked worktree).
   * Set on each commit load; falls back to the repository path itself when `git worktree list`
   * has no main entry.
   */
  mainWorktreePaths?: Readonly<Record<string, string>>;
}

export interface GitFileChange {
  oldFilePath: string;
  newFilePath: string;
  type: GitFileChangeType;
  additions: number | null;
  deletions: number | null;
  binaryNumstat?: true;
}

const HISTORICAL_IMAGE_FILE_SUFFIX = /\.(?:png|jpe?g|gif|webp|bmp|ico)$/i;

export function isHistoricalImagePath(filePath: string): boolean {
  return HISTORICAL_IMAGE_FILE_SUFFIX.test(filePath);
}

export interface Avatar {
  image: string;
  timestamp: number;
  identicon: boolean;
}
export type AvatarCache = { [email: string]: Avatar };

export type DateFormat = "Date & Time" | "Date Only" | "Relative";
export type DateType = "Author Date" | "Commit Date";
export type GraphStyle = "rounded" | "angular";
export type TabIconColourTheme = "colour" | "grey";
export type GitCommandStatus = string | null;

/* Worktree Types */

export interface WorktreeInfo {
  path: string;
  isMain: boolean;
}

export interface DetachedWorktreeInfo extends WorktreeInfo {
  head: string;
}

export type WorktreeMap = { [branchName: string]: WorktreeInfo };

export interface WorktreeCollection {
  branches: WorktreeMap;
  detached: DetachedWorktreeInfo[];
}

export type CommitOrdering = "date" | "topo" | "author-date";
export type RepoCommitOrdering = CommitOrdering | "default";
export type GitResetMode = "soft" | "mixed" | "hard";
export type GitFileChangeType = "A" | "M" | "D" | "R";

/* Checkout / Push Result Types */

export interface RemoteBranchTarget {
  remoteName: string;
  branchName: string;
}

export type CheckoutBranchResult =
  | { kind: "branchExists" }
  | { kind: "invalidRef" }
  | { kind: "remoteNotFound" }
  | { kind: "pullFailed"; status: string }
  | { kind: "completed"; status: GitCommandStatus };

export interface PushTarget {
  remoteName: string;
  localBranchName: string;
  upstreamBranchName: string;
}

export type PushPreparation =
  | { kind: "upstream"; target: PushTarget }
  | { kind: "selectRemote"; remotes: string[] }
  | { kind: "error"; status: string };

/* Branch Cleanup Diagnostics Types */

export type BranchCleanupAncestry = "ancestor" | "notAncestor" | "unknown" | "notSelected";
export type BranchCleanupTreeDifference = "same" | "different" | "unknown" | "notSelected";
export type BranchCleanupAheadBehind =
  | { kind: "known"; ahead: number; behind: number }
  | { kind: "unknown" }
  | { kind: "notSelected" };
export type BranchCleanupUpstream =
  | { kind: "unset" }
  | { kind: "present"; name: string }
  | { kind: "gone"; name: string }
  | { kind: "unknown" };
export type BranchCleanupWorktree =
  | { kind: "unused" }
  | { kind: "used"; path: string; isMain: boolean }
  | { kind: "unknown" };
export type BranchCleanupLastCommit = { kind: "known"; unixSeconds: number } | { kind: "unknown" };

export interface BranchCleanupRow {
  branchName: string;
  isCurrent: boolean | null;
  ancestry: BranchCleanupAncestry;
  aheadBehind: BranchCleanupAheadBehind;
  treeDifference: BranchCleanupTreeDifference;
  upstream: BranchCleanupUpstream;
  worktree: BranchCleanupWorktree;
  lastCommit: BranchCleanupLastCommit;
  remotes: string[] | null;
}

export type BranchCleanupResult =
  | { kind: "ok"; compareBranch: string | null; rows: BranchCleanupRow[] }
  | { kind: "error"; status: string };

/* Named Constants */

export const UNCOMMITTED_CHANGES_HASH = "*";
export const VALID_UNCOMMITTED_RESET_MODES: ReadonlySet<string> = new Set(["mixed", "hard"]);

/* Request / Response Messages */

export interface RequestAddTag {
  command: "addTag";
  repo: string;
  commitHash: string;
  tagName: string;
  lightweight: boolean;
  message: string;
}
export interface ResponseAddTag {
  command: "addTag";
  status: GitCommandStatus;
}

export interface RequestCheckoutBranch {
  command: "checkoutBranch";
  repo: string;
  branchName: string;
  remoteBranch: RemoteBranchTarget | null;
}
export type ResponseCheckoutBranch =
  | { command: "checkoutBranch"; kind: "branchExists" }
  | { command: "checkoutBranch"; kind: "invalidRef" }
  | { command: "checkoutBranch"; kind: "remoteNotFound" }
  | { command: "checkoutBranch"; kind: "pullFailed"; status: string }
  | { command: "checkoutBranch"; kind: "completed"; status: GitCommandStatus };

export interface RequestCheckoutCommit {
  command: "checkoutCommit";
  repo: string;
  commitHash: string;
}
export interface ResponseCheckoutCommit {
  command: "checkoutCommit";
  status: GitCommandStatus;
}

export interface RequestCherrypickCommit {
  command: "cherrypickCommit";
  repo: string;
  commitHash: string;
  parentIndex: number;
  recordOrigin: boolean;
  noCommit: boolean;
}
export interface ResponseCherrypickCommit {
  command: "cherrypickCommit";
  status: GitCommandStatus;
}

export interface RequestCommitDetails {
  command: "commitDetails";
  searchKey?: SearchRequestKey;
  repo: string;
  commitHash: string;
  hasParents: boolean;
  isStash: boolean;
}
export interface ResponseCommitDetails {
  command: "commitDetails";
  searchKey?: SearchRequestKey;
  commitDetails: GitCommitDetails | null;
}

export interface RequestCopyToClipboard {
  command: "copyToClipboard";
  type: string;
  data: string;
}
export interface ResponseCopyToClipboard {
  command: "copyToClipboard";
  type: string;
  success: boolean;
}

export interface RequestCreateBranch {
  command: "createBranch";
  repo: string;
  commitHash: string;
  branchName: string;
  checkout: boolean;
}
export interface ResponseCreateBranch {
  command: "createBranch";
  status: GitCommandStatus;
}

export interface RequestDeleteBranch {
  command: "deleteBranch";
  repo: string;
  branchName: string;
  forceDelete: boolean;
  deleteOnRemotes: string[];
}
export interface ResponseDeleteBranch {
  command: "deleteBranch";
  status: GitCommandStatus;
}

export interface RequestDeleteRemoteBranch {
  command: "deleteRemoteBranch";
  repo: string;
  remoteName: string;
  branchName: string;
}
export interface ResponseDeleteRemoteBranch {
  command: "deleteRemoteBranch";
  status: GitCommandStatus;
}

export interface RequestRebaseBranch {
  command: "rebaseBranch";
  repo: string;
  branchName: string;
}
export interface ResponseRebaseBranch {
  command: "rebaseBranch";
  status: GitCommandStatus;
}

export interface RequestDeleteTag {
  command: "deleteTag";
  repo: string;
  tagName: string;
}
export interface ResponseDeleteTag {
  command: "deleteTag";
  status: GitCommandStatus;
}

export interface RequestFetchAvatar {
  command: "fetchAvatar";
  repo: string;
  email: string;
  commits: string[];
}
export interface ResponseFetchAvatar {
  command: "fetchAvatar";
  email: string;
  image: string;
}

export type FileHistoryChangeType = "A" | "M" | "D" | "R";

export interface WorktreeFile {
  repo: string;
  originHash: string;
  filePath: string;
  branchRef: string | null;
}

export function isWorktreeHistoryMatch(row: GitCommitNode, hashes: ReadonlySet<string>): boolean {
  return (
    row.hash !== UNCOMMITTED_CHANGES_HASH &&
    row.stash === null &&
    !row.fileHistoryIneligible &&
    hashes.has(row.hash)
  );
}

export type FileResolution =
  | { kind: "ok"; file: WorktreeFile }
  | { kind: "absent"; filePath: string }
  | { kind: "ineligible" | "unborn" | "unsupported" | "changed" | "error" };

export interface EntryKey {
  invocationId: string;
  viewId: string;
  repo: string;
  originHash: string;
}

export function sameEntryKey(a: EntryKey, b: EntryKey): boolean {
  return (
    a.viewId === b.viewId &&
    a.invocationId === b.invocationId &&
    a.repo === b.repo &&
    a.originHash === b.originHash
  );
}

export type WorktreeHistoryRequest =
  | { command: "fileHistoryViewReady"; viewId: string }
  | ({ command: "worktreeHistoryApplied" } & EntryKey)
  | ({ command: "probeWorktreeHistory"; serial: number; input: ProbeInput } & EntryKey)
  | ({ command: "applyWorktreeHistory"; serial: number; proofId: string; depth: number } & EntryKey)
  | ({
      command: "finishWorktreeHistory";
      outcome: "selected" | "cancelled";
      loaded?: true;
    } & EntryKey)
  | {
      command: "worktreeHistoryViewAction";
      viewId: string;
      invocationId: string;
      action: "interrupt" | "leave";
    };

export type WorktreeHistoryEvent =
  | { command: "armWorktreeHistory"; viewId: string; invocationId: string }
  | ({
      command: "beginWorktreeHistory";
      file: WorktreeFile;
      refresh?: true;
      focusGraph?: true;
    } & EntryKey)
  | ({ command: "worktreeHistoryFocusLost" } & EntryKey)
  | ({ command: "worktreeHistoryProbe"; serial: number; result: ProbeResult } & EntryKey)
  | ({
      command: "worktreeHistoryGraph";
      serial: number;
      proofId: string;
      result:
        | Exclude<FileGraphResult, { kind: "ready" }>
        | {
            kind: "ready";
            load: ResponseLoadCommits;
            branches: Pick<ResponseLoadBranches, "branches" | "head">;
          };
    } & EntryKey)
  | ({
      command: "worktreeHistoryEntries";
      entries: FileHistoryEntry[] | null;
    } & EntryKey)
  | ({ command: "revokeWorktreeHistory" } & EntryKey);

export interface FileHistoryEntry {
  hash: string;
  parentHashes: string[];
  type: FileHistoryChangeType;
  oldFilePath: string;
  newFilePath: string;
  historicalPath: string;
  isMerge: boolean;
}

export interface RequestFileHistory {
  viewId: string;
  command: "fileHistory";
  repo: string;
  requestId: number;
  anchorHash: string;
  filePath: string;
}
export interface ResponseFileHistory extends RequestFileHistory {
  entries: FileHistoryEntry[] | null;
}

export interface RequestLoadBranchCleanup {
  command: "loadBranchCleanup";
  repo: string;
  requestId: number;
  compareBranch: string | null;
}
export interface ResponseLoadBranchCleanup {
  command: "loadBranchCleanup";
  repo: string;
  requestId: number;
  result: BranchCleanupResult;
}

export interface RequestLoadBranches {
  command: "loadBranches";
  viewId: string;
  selectionGeneration: number;
  requestId: string;
  repo: string;
  showRemoteBranches: boolean;
  hard: boolean;
}
export interface ResponseLoadBranches {
  error?: true;
  command: "loadBranches";
  requestId: string;
  branches: string[];
  head: string | null;
  hard: boolean;
  isRepo: boolean;
}

export interface RequestLoadCommits {
  command: "loadCommits";
  requestId?: string;
  pageToken?: number;
  repo: string;
  branches: string[];
  extraStarts?: string[];
  worktreeOwner?: EntryKey;
  maxCommits: number;
  showRemoteBranches: boolean;
  hard: boolean;
  authors: string[];
  commitOrdering: CommitOrdering;
}

export type SearchHistoryInfo =
  | { kind: "verified"; snapshot: string; hashes: string[]; requestedCount: number }
  | { kind: "historyChanged" }
  | { kind: "unavailable" };

export type FileGraphQuery = Pick<
  RequestLoadCommits,
  "repo" | "branches" | "authors" | "showRemoteBranches" | "commitOrdering"
> & { extraStarts: string[] };

export const MIN_COMMIT_LOAD_COUNT = 1;
// Git stores --max-count in a signed 32-bit integer. Reserve one row for lookahead.
export const MAX_COMMIT_LOAD_COUNT = 2_147_483_646;

export function normalizeCommitLoadCount(value: number, defaultValue: number): number {
  const count = Number.isFinite(value) ? value : defaultValue;
  return Math.min(MAX_COMMIT_LOAD_COUNT, Math.max(MIN_COMMIT_LOAD_COUNT, Math.floor(count)));
}

export function projectHistoryDepth(
  depth: number,
  position: number | null,
  increment: number
): number {
  return normalizeCommitLoadCount(
    position === null ? depth : Math.max(depth, position + increment),
    depth
  );
}

export type FileRowEvidence =
  | { kind: "verified"; snapshot: string }
  | { kind: "changed" | "unavailable" };

export interface ProbeInput {
  query: FileGraphQuery;
  depth: number;
  prefix: Extract<SearchHistoryInfo, { kind: "verified" }> | null;
  appliedRows: FileRowEvidence | null;
}

export type ProbeResult =
  | { kind: "found"; proofId: string; query: FileGraphQuery; hash: string; position: number | null }
  | { kind: "end" | "changed" | "error" | "cancelled" };

export type FileGraphResult =
  | { kind: "ready"; load: ResponseLoadCommits }
  | { kind: "changed" | "error" | "cancelled" };

export interface SearchOwner {
  viewId: string;
  repo: string;
  generation: number;
}

export interface SearchRequestKey extends SearchOwner {
  requestId: number;
}

export interface RequestStartHistorySearch extends SearchRequestKey {
  command: "startHistorySearch";
  branches: string[];
  extraStarts?: string[];
  authors: string[];
  showRemoteBranches: boolean;
  commitOrdering: CommitOrdering;
  skip: number;
  snapshot: string;
}

export interface RequestNextHistorySearch extends SearchRequestKey {
  command: "nextHistorySearch";
}

export interface RequestCancelHistorySearch extends SearchOwner {
  command: "cancelHistorySearch";
}

export interface RequestVerifyHistorySearch extends SearchRequestKey {
  command: "verifyHistorySearch";
  snapshot: string;
  showRemoteBranches: boolean;
}

export type HistorySearchValidation =
  | { kind: "ok" }
  | { kind: "historyChanged" }
  | { kind: "error"; message: string };

export type HistorySearchBatch =
  | { kind: "ok"; commits: GitCommitNode[]; hasMore: boolean; firstPosition: number }
  | Exclude<HistorySearchValidation, { kind: "ok" }>;

export type ResponseHistorySearchValidation = SearchRequestKey & {
  command: "historySearchValidation";
} & HistorySearchValidation;

export type ResponseHistorySearchBatch = SearchRequestKey & {
  command: "historySearchBatch";
} & HistorySearchBatch;

// Request-to-match timings across three starting offsets: docs/testing/history-search-calibration.md.
export const HISTORY_SEARCH_BATCH_SIZE = 26_000;

export interface ResponseLoadCommits {
  logIncomplete?: true;
  /** Whether the displayed window includes all supplemental worktree and stash rows. */
  supplementalRowsComplete?: boolean;
  workingTreeStatusUnavailable?: true;
  command: "loadCommits";
  requestId?: string;
  pageToken?: number;
  history?: SearchHistoryInfo;
  fileRowEvidence?: FileRowEvidence;
  commits: GitCommitNode[];
  head: string | null;
  moreCommitsAvailable: boolean;
  hard: boolean;
  authors?: string[];
  worktrees?: WorktreeCollection;
}

export interface ResponseAppendCommits {
  command: "appendCommits";
  requestId?: string;
  repo: string;
  from: number;
  baseCount: number;
  fileRowEvidence?: FileRowEvidence;
  commits: GitCommitNode[];
  moreCommitsAvailable: boolean;
  pageToken?: number;
}

export interface RequestLoadRepos {
  command: "loadRepos";
  check: boolean;
}
export interface ResponseLoadRepos {
  command: "loadRepos";
  repos: GitRepoSet;
  lastActiveRepo: string | null;
}

export interface RequestMergeBranch {
  command: "mergeBranch";
  repo: string;
  branchName: string;
  createNewCommit: boolean;
  squash: boolean;
  noCommit: boolean;
}
export interface ResponseMergeBranch {
  command: "mergeBranch";
  status: GitCommandStatus;
}

export interface RequestMergeCommit {
  command: "mergeCommit";
  repo: string;
  commitHash: string;
  createNewCommit: boolean;
  squash: boolean;
  noCommit: boolean;
}
export interface ResponseMergeCommit {
  command: "mergeCommit";
  status: GitCommandStatus;
}

export interface RequestGetPushTagRemotes {
  command: "getPushTagRemotes";
  repo: string;
  tagName: string;
  requestId: string;
}
export interface ResponseGetPushTagRemotes extends RequestGetPushTagRemotes {
  remotes: string[] | null;
}

export interface RequestPushTag {
  command: "pushTag";
  repo: string;
  tagName: string;
  selectedRemote: string;
}
// `reason` reports a request stopped before Git was asked to push; `status` is the outcome
// of the push itself. A reply carries exactly one of them.
export type ResponsePushTag = { command: "pushTag"; repo: string; tagName: string } & (
  | { reason: "invalidTarget" | "lookupFailed"; status?: never }
  | { status: GitCommandStatus; reason?: never }
);

export interface ResponseRefresh {
  command: "refresh";
  resume?: true;
}

export interface ResponseSelectRepo {
  command: "selectRepo";
  repo: string;
}

export interface ResponseSetShowRecentActions {
  command: "setShowRecentActions";
  showRecentActions: boolean;
}

export interface ResponseSetCommitOrdering {
  command: "setCommitOrdering";
  ordering: CommitOrdering;
}

export interface ResponseSetWorktreePath {
  command: "setWorktreePath";
  worktreePath: WorktreePathViewState;
}

export interface RequestRenameBranch {
  command: "renameBranch";
  repo: string;
  oldName: string;
  newName: string;
  updateUpstream: boolean;
}
export interface ResponseRenameBranch {
  command: "renameBranch";
  status: GitCommandStatus;
}

export interface RequestResetToCommit {
  command: "resetToCommit";
  repo: string;
  commitHash: string;
  resetMode: GitResetMode;
}
export interface ResponseResetToCommit {
  command: "resetToCommit";
  status: GitCommandStatus;
}

export interface RequestRevertCommit {
  command: "revertCommit";
  repo: string;
  commitHash: string;
  parentIndex: number;
}
export interface ResponseRevertCommit {
  command: "revertCommit";
  status: GitCommandStatus;
}

export interface RequestSaveRepoState {
  command: "saveRepoState";
  repo: string;
  state: GitRepoState;
}

export interface RequestCompareCommits {
  command: "compareCommits";
  requestId: string;
  repo: string;
  fromHash: string;
  toHash: string;
}
export interface ResponseCompareCommits {
  command: "compareCommits";
  requestId: string;
  fileChanges: GitFileChange[] | null;
  fromHash: string;
  toHash: string;
}

export interface RequestViewDiff {
  command: "viewDiff";
  repo: string;
  commitHash: string;
  oldFilePath: string;
  newFilePath: string;
  type: GitFileChangeType;
  compareWithHash?: string;
  image?: true;
}
export interface ResponseViewDiff {
  command: "viewDiff";
  success: boolean;
}

export interface RequestApplyStash {
  command: "applyStash";
  repo: string;
  selector: string;
  reinstateIndex: boolean;
}
export interface ResponseApplyStash {
  command: "applyStash";
  status: GitCommandStatus;
}

export interface RequestPopStash {
  command: "popStash";
  repo: string;
  selector: string;
  reinstateIndex: boolean;
}
export interface ResponsePopStash {
  command: "popStash";
  status: GitCommandStatus;
}

export interface RequestDropStash {
  command: "dropStash";
  repo: string;
  selector: string;
}
export interface ResponseDropStash {
  command: "dropStash";
  status: GitCommandStatus;
}

export interface RequestBranchFromStash {
  command: "branchFromStash";
  repo: string;
  selector: string;
  branchName: string;
}
export interface ResponseBranchFromStash {
  command: "branchFromStash";
  status: GitCommandStatus;
}

export interface RequestPushStash {
  command: "pushStash";
  repo: string;
  message: string;
  includeUntracked: boolean;
}
export interface ResponsePushStash {
  command: "pushStash";
  status: GitCommandStatus;
}

export interface RequestCreateWorktree {
  command: "createWorktree";
  repo: string;
  path: string;
  branchName: string;
  commitHash?: string;
  openTerminal: boolean;
}
export interface ResponseCreateWorktree {
  command: "createWorktree";
  status: GitCommandStatus;
}

interface RequestRemoveWorktreeBase {
  command: "removeWorktree";
  repo: string;
  worktreePath: string;
}

export type RequestRemoveWorktree =
  | (RequestRemoveWorktreeBase & {
      deleteBranch?: false;
      branchName?: string;
    })
  | (RequestRemoveWorktreeBase & {
      deleteBranch: true;
      branchName: string;
    });
export interface ResponseRemoveWorktree {
  command: "removeWorktree";
  status: GitCommandStatus;
  branchStatus?: GitCommandStatus;
}

export interface RequestOpenFile {
  command: "openFile";
  repo: string;
  filePath: string;
  commitHash: string;
}
export interface ResponseOpenFile {
  command: "openFile";
  status: GitCommandStatus;
}

export interface RequestOpenTerminal {
  command: "openTerminal";
  repo: string;
  path: string;
  name: string;
}
export interface ResponseOpenTerminal {
  command: "openTerminal";
}

export interface RequestOpenWorktreeInNewWindow {
  command: "openWorktreeInNewWindow";
  repo: string;
  path: string;
}
export interface ResponseOpenWorktreeInNewWindow {
  command: "openWorktreeInNewWindow";
  status: GitCommandStatus;
}

export interface RequestRevealWorktreeInOS {
  command: "revealWorktreeInOS";
  repo: string;
  path: string;
}
export interface ResponseRevealWorktreeInOS {
  command: "revealWorktreeInOS";
  status: GitCommandStatus;
}

export interface RequestFetch {
  command: "fetch";
  repo: string;
}
export interface ResponseFetch {
  command: "fetch";
  status: GitCommandStatus;
}

export interface RequestPull {
  command: "pull";
  repo: string;
}
export interface ResponsePull {
  command: "pull";
  status: GitCommandStatus;
}

export interface RequestPush {
  command: "push";
  repo: string;
  operationId: string;
  selectedRemote: string | null;
}
export type ResponsePush =
  | {
      command: "push";
      repo: string;
      operationId: string;
      phase: "selectRemote";
      remotes: string[];
      defaultRemote: string;
    }
  | { command: "push"; repo: string; operationId: string; phase: "noRemotes" }
  | {
      command: "push";
      repo: string;
      operationId: string;
      phase: "completed";
      status: GitCommandStatus;
    };

export interface RequestResetUncommitted {
  command: "resetUncommitted";
  repo: string;
  mode: string;
}
export interface ResponseResetUncommitted {
  command: "resetUncommitted";
  status: GitCommandStatus;
}

export interface RequestCleanUntrackedFiles {
  command: "cleanUntrackedFiles";
  repo: string;
  directories: boolean;
}
export interface ResponseCleanUntrackedFiles {
  command: "cleanUntrackedFiles";
  status: GitCommandStatus;
}

export type RequestMessage =
  | WorktreeHistoryRequest
  | RequestStartHistorySearch
  | RequestNextHistorySearch
  | RequestCancelHistorySearch
  | RequestVerifyHistorySearch
  | RequestAddTag
  | RequestApplyStash
  | RequestBranchFromStash
  | RequestCheckoutBranch
  | RequestCheckoutCommit
  | RequestCherrypickCommit
  | RequestCleanUntrackedFiles
  | RequestCommitDetails
  | RequestCreateWorktree
  | RequestCompareCommits
  | RequestCopyToClipboard
  | RequestCreateBranch
  | RequestDeleteBranch
  | RequestDeleteRemoteBranch
  | RequestDeleteTag
  | RequestDropStash
  | RequestFetch
  | RequestFetchAvatar
  | RequestFileHistory
  | RequestGetPushTagRemotes
  | RequestPull
  | RequestPush
  | RequestLoadBranchCleanup
  | RequestLoadBranches
  | RequestLoadCommits
  | RequestLoadRepos
  | RequestMergeBranch
  | RequestMergeCommit
  | RequestOpenFile
  | RequestOpenTerminal
  | RequestOpenWorktreeInNewWindow
  | RequestPopStash
  | RequestPushStash
  | RequestPushTag
  | RequestRebaseBranch
  | RequestRemoveWorktree
  | RequestRenameBranch
  | RequestResetToCommit
  | RequestResetUncommitted
  | RequestRevealWorktreeInOS
  | RequestRevertCommit
  | RequestSaveRepoState
  | RequestViewDiff;

export type ResponseMessage =
  | WorktreeHistoryEvent
  | ResponseHistorySearchBatch
  | ResponseHistorySearchValidation
  | ResponseAddTag
  | ResponseAppendCommits
  | ResponseApplyStash
  | ResponseBranchFromStash
  | ResponseCheckoutBranch
  | ResponseCheckoutCommit
  | ResponseCherrypickCommit
  | ResponseCleanUntrackedFiles
  | ResponseCommitDetails
  | ResponseCreateWorktree
  | ResponseCompareCommits
  | ResponseCopyToClipboard
  | ResponseCreateBranch
  | ResponseDeleteBranch
  | ResponseDeleteRemoteBranch
  | ResponseDeleteTag
  | ResponseDropStash
  | ResponseFetch
  | ResponseFetchAvatar
  | ResponseFileHistory
  | ResponseGetPushTagRemotes
  | ResponsePull
  | ResponsePush
  | ResponseLoadBranchCleanup
  | ResponseLoadBranches
  | ResponseLoadCommits
  | ResponseLoadRepos
  | ResponseMergeBranch
  | ResponseMergeCommit
  | ResponseOpenFile
  | ResponseOpenTerminal
  | ResponseOpenWorktreeInNewWindow
  | ResponsePopStash
  | ResponsePushStash
  | ResponsePushTag
  | ResponseRebaseBranch
  | ResponseRefresh
  | ResponseRemoveWorktree
  | ResponseSelectRepo
  | ResponseSetCommitOrdering
  | ResponseSetShowRecentActions
  | ResponseSetWorktreePath
  | ResponseRenameBranch
  | ResponseResetToCommit
  | ResponseResetUncommitted
  | ResponseRevealWorktreeInOS
  | ResponseRevertCommit
  | ResponseViewDiff;
