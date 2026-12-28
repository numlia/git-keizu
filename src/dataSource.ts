import * as cp from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
import { constants } from "node:os";
import * as path from "node:path";

import { Uri } from "vscode";

import {
  BRANCH_SNAPSHOT_FORMAT,
  BranchSnapshotEntry,
  parseAheadBehind,
  parseBranchSnapshot,
  parseOriginHeadTarget,
  parseRemoteRefNames,
  REMOTE_REFS_FORMAT,
  resolveCompareBranch,
  synthesizeRows
} from "./branchCleanup";
import { getConfig } from "./config";
import {
  applyLineageRules,
  applyMergeRules,
  buildAncestryQueryArgs,
  buildLineageQueryArgs,
  buildMergeQueryArgs,
  FileHistoryRecordGroup,
  findLineageRename,
  LineageResult,
  normalizeFileHistoryPath,
  parseAncestryGraph,
  parseFileHistoryRecords,
  resolveFileHistoryEntries,
  spliceLineageContinuation
} from "./fileHistory";
import { DEFAULT_GIT_PATH, resolveGitExecutable } from "./gitExecutable";
import { GitHistorySearch, gitReadError, type SearchRefs } from "./gitHistorySearch";
import { t as hostT } from "./i18n";
import { isSafeGitRefArgument, isSafeRemoteName, isValidRefName } from "./refValidation";
import {
  BranchCleanupAheadBehind,
  BranchCleanupResult,
  CheckoutBranchResult,
  CommitOrdering,
  FileGraphQuery,
  FileGraphResult,
  FileHistoryEntry,
  FileResolution,
  FileRowEvidence,
  GitCommandStatus,
  GitCommit,
  GitCommitDetails,
  GitCommitNode,
  GitFileChange,
  GitFileChangeType,
  GitRefData,
  GitResetMode,
  GitStash,
  GitUnsavedChanges,
  HistorySearchValidation,
  isWorktreeHistoryMatch,
  MAX_COMMIT_LOAD_COUNT,
  MIN_COMMIT_LOAD_COUNT,
  normalizeCommitLoadCount,
  ProbeInput,
  ProbeResult,
  PushPreparation,
  PushTarget,
  RemoteBranchTarget,
  RequestLoadCommits,
  RequestStartHistorySearch,
  ResponseAppendCommits,
  SearchHistoryInfo,
  UNCOMMITTED_CHANGES_HASH,
  VALID_UNCOMMITTED_RESET_MODES,
  WorktreeCollection,
  WorktreeFile
} from "./types";
import { evalPromises, getPathFromStr, getPathFromUri, isValidCommitHash } from "./utils";
import { parseCheckedWorktreeList, parseLegacyWorktreeList, parseWorktreeList } from "./worktree";

const eolRegex = /\r\n|\r|\n/g;
const headRegex = /^\(HEAD detached (at|from) .+\)$/;
const gitLogSeparator = "XX7Nal-YARtTpjCikii9nJxER19D6diSyk-AWkPb";
const NO_QUOTE_PATH_CONFIG = ["-c", "core.quotePath=false"];
const LOG_FORMAT_FIELD_COUNT = 6;
const STASH_FORMAT_FIELD_COUNT = 7;
const STASH_SHOW_INCLUDE_UNTRACKED_OPTION = "-u";
const DIFF_FILTER_AMDR_OPTION = "--diff-filter=AMDR";
const COMMITTED_FILE_DIFF_FILTER = "--diff-filter=AMDRT";
const DIFF_FILTER_R_OPTION = "--diff-filter=R";
const DIFF_FIND_RENAMES_OPTION = "--find-renames";
const NULL_BYTE_OPTION = "-z";
const NULL_BYTE_SEPARATOR = "\0";
const NAME_STATUS_OPTION = "--name-status";
const NUMSTAT_OPTION = "--numstat";
const NO_WALK_SORTED_OPTION = "--no-walk=sorted";
const UTF8_OUTPUT_OPTION = "--encoding=UTF-8";
const TAB_SEPARATOR = "\t";
const VALID_FILE_CHANGE_TYPES: ReadonlySet<string> = new Set(["A", "M", "D", "R"]);
const BRANCH_COMPARISON_MAX_PARALLEL = 3;
const FILE_HISTORY_ANCESTRY_MIN_ENTRIES = 2;
const HISTORY_ANCESTRY_FILES = ["shallow", "info/grafts"];
const HISTORY_CONFIG_PATTERN = "^(core\\.usereplacerefs|mailmap\\.(file|blob)|log\\.mailmap)$";
const GIT_CONFIG_NO_MATCH = 1;
const FULL_OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const SHA1_HEX_LENGTH = 40;
const GIT_QUIET_NEGATIVE = 1;
const GIT_INITIAL_HEAD = "(initial)";
const GIT_DETACHED_HEAD = "(detached)";
const STATUS_HEAD_HEADER = "# branch.head ";
const STATUS_OID_HEADER = "# branch.oid ";
const UTF8_REPLACEMENT_CHARACTER = "\uFFFD";
const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export const COMMIT_ORDER_FLAGS: Readonly<Record<CommitOrdering, string>> = {
  date: "--date-order",
  topo: "--topo-order",
  "author-date": "--author-date-order"
};

/**
 * Commit details format field indices (used in gitCommitDetailsFormat and commitDetails parser).
 * Maps to: %H(hash), %P(parents), %an(author), %ae(email), dateType, %cn(committer), %ce(committerEmail)
 */
const COMMIT_DETAILS_FIELD = {
  HASH: 0,
  PARENTS: 1,
  AUTHOR: 2,
  EMAIL: 3,
  DATE: 4,
  COMMITTER: 5,
  COMMITTER_EMAIL: 6
} as const;

function splitNullSeparatedFields(stdout: string): string[] {
  return stdout.split(NULL_BYTE_SEPARATOR);
}

function authorFilterArgs(authors: string[]): string[] {
  if (authors.length === 0) return [];
  return ["--fixed-strings", ...authors.map((author) => `--author=${author}`)];
}

function buildMergeArgs(
  ref: string,
  createNewCommit: boolean,
  squash: boolean,
  noCommit: boolean
): string[] {
  const args = ["merge", ref];
  if (squash) {
    args.push("--squash");
  } else if (createNewCommit) {
    args.push("--no-ff");
  }
  if (noCommit) {
    args.push("--no-commit");
  }
  return args;
}

const VALID_GIT_REFS = new Set([
  "HEAD",
  "MERGE_HEAD",
  "ORIG_HEAD",
  "FETCH_HEAD",
  "CHERRY_PICK_HEAD"
]);
function isValidGitRef(ref: string): boolean {
  return VALID_GIT_REFS.has(ref);
}

const INVALID_COMMIT_HASH_MESSAGE = "Invalid commit hash.";
const INVALID_PARENT_INDEX_MESSAGE = "Invalid parent index.";
const INVALID_REF_NAME_MESSAGE = "Invalid ref name.";
const INVALID_REMOTE_NAME_MESSAGE = "Invalid remote name.";
const GIT_QUERY_FAILED_MESSAGE = "Git command failed.";
const REFS_HEADS_PREFIX = "refs/heads/";
export const REFS_TAGS_PREFIX = "refs/tags/";
const OPTION_ARG_PREFIX = "-";
const PUSH_REFSPEC_SEPARATOR = ":";

/**
 * Result of a read-only Git query that has to tell "the query ran and produced
 * this output" apart from "the query itself failed", so that a failure is never
 * mistaken for an empty result.
 */
type GitQueryResult = { kind: "ok"; stdout: string } | { kind: "error"; status: string };

// Exception messages may include private paths or URLs. Log only known system codes.
export function warnTagReadFailure(stage: string, error: unknown): void {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  const detail =
    typeof code === "string" && Object.prototype.hasOwnProperty.call(constants.errno, code)
      ? code
      : error instanceof Error
        ? "Error"
        : typeof error;
  process.emitWarning(`Git Keizu Push Tag: failed to read ${stage} (${detail})`);
}

type GitProcessExit = Extract<GitProcessResult, { kind: "exit" }>;

function commandOutput(raw: string): string {
  const lines = raw.split(eolRegex);
  if (lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}

function tagPushStatus(result: GitProcessExit, refspec: string): GitCommandStatus {
  if (result.code !== null && result.code !== 0) {
    // A later URL can fail on stderr after porcelain has reported success on stdout.
    return [result.stderr, result.stdout].map(commandOutput).filter(Boolean).join("\n");
  }
  // A negative refspec can filter out the only update while Git still exits 0.
  // In --porcelain output each destination ends with "Done", even if it sent no ref.
  const unconfirmed = () => {
    const message = hostT("Git did not confirm the requested tag destination.");
    const updates = result.stdout.split(eolRegex).filter((line) => line !== "Done");
    return [message, commandOutput(result.stderr), ...updates].filter(Boolean).join("\n");
  };
  // A signal can interrupt Git after it reported just the first of several destinations.
  if (result.code === null) return unconfirmed();
  let completed = false;
  let confirmed = false;
  for (const line of result.stdout.split(eolRegex)) {
    if (line.startsWith(`*\t${refspec}\t`) || line.startsWith(`=\t${refspec}\t`)) {
      if (confirmed) return unconfirmed();
      confirmed = true;
    } else if (line === "Done") {
      if (!confirmed) return unconfirmed();
      completed = true;
      confirmed = false;
    }
  }
  return completed && !confirmed ? null : unconfirmed();
}

type GitProcessResult =
  | { kind: "error"; error: Error }
  | { kind: "exit"; code: number | null; stdout: string; stdoutBytes: Buffer; stderr: string };

function invalidTagRemoteList(): null {
  process.emitWarning("Git Keizu Push Tag: invalid remote list");
  return null;
}

function warnTagProcessFailure(stage: string, result: GitProcessResult): void {
  if (result.kind === "error") {
    warnTagReadFailure(stage, result.error);
    return;
  }
  process.emitWarning(`Git Keizu Push Tag: failed to read ${stage} (exit ${result.code})`);
}

function successfulGitRead(
  result: GitProcessResult
): result is Extract<GitProcessResult, { kind: "exit" }> & { code: 0 } {
  return result.kind === "exit" && result.code === 0 && gitReadError(result.stderr) === undefined;
}

function successfulGitLine(result: GitProcessResult): string | null {
  return successfulGitRead(result) && result.stdout.endsWith("\n")
    ? result.stdout.slice(0, -1)
    : null;
}

function isQuietNegative(result: GitProcessResult): boolean {
  return (
    result.kind === "exit" &&
    result.code === GIT_QUIET_NEGATIVE &&
    result.stdout === "" &&
    result.stderr === ""
  );
}

function statusHeader(lines: readonly string[], prefix: string): string | null {
  const matches = lines.filter((line) => line.startsWith(prefix));
  return matches.length === 1 ? matches[0].slice(prefix.length) : null;
}

function classifyTreeEntry(stdout: string, file: WorktreeFile): FileResolution {
  if (stdout === "") return { kind: "absent", filePath: file.filePath };
  const tab = stdout.indexOf(TAB_SEPARATOR);
  if (tab < 0 || stdout.slice(tab + 1) !== `${file.filePath}\0`) return { kind: "error" };
  const header =
    /^(100644 blob|100755 blob|120000 blob|040000 tree|160000 commit) [a-f0-9]{40}$/.exec(
      stdout.slice(0, tab)
    );
  if (header === null) return { kind: "error" };
  return header[1].endsWith(" blob") ? { kind: "ok", file } : { kind: "ineligible" };
}

type RemoteNamesResult = { kind: "ok"; remotes: string[] } | { kind: "error"; status: string };

interface HistoryPage {
  token: number;
  query: string;
  refs: string;
  worktrees: string;
  loaded: number;
  next: GitCommit;
  linear: boolean;
  fileRowEvidence: FileRowEvidence;
}

interface CandidateEvidence {
  query: FileGraphQuery;
  snapshot: string;
}

interface FileHistoryAttempt {
  exhausted: CandidateEvidence[];
  proof?: CandidateEvidence & { id: string };
}

function historyQuery(
  repo: string,
  branches: string[],
  remotes: boolean,
  authors: string[],
  order: CommitOrdering,
  extraStarts: string[] = []
) {
  return JSON.stringify([
    repo,
    branches,
    remotes,
    authors,
    order,
    extraStarts,
    getConfig().showUncommittedChanges()
  ]);
}

function isRefNameSafe(refName: string): boolean {
  return !refName.startsWith(OPTION_ARG_PREFIX);
}

const VALID_RESET_MODES = new Set(["soft", "mixed", "hard"]);

function parseGitLogRecord(record: string) {
  const fields = record.split(gitLogSeparator);
  if (fields.length !== LOG_FORMAT_FIELD_COUNT) return undefined;
  const [hash, parents, author, email, timestamp, message] = fields;
  const parentHashes = parents.split(" ").filter(Boolean);
  const date = parseInt(timestamp, 10);
  const valid =
    FULL_OBJECT_ID.test(hash) &&
    parentHashes.every((parent) => FULL_OBJECT_ID.test(parent)) &&
    parentHashes.join(" ") === parents &&
    Number.isSafeInteger(date) &&
    String(date) === timestamp;
  return { commit: { hash, parentHashes, author, email, date, message }, valid };
}

function parseGitLogCommits(stdout: string) {
  // Git subjects can contain literal carriage returns, including consecutive ones.
  const lines = stdout.split(/\r?\n/);
  const gitCommits: GitCommit[] = [];
  let valid = true;
  for (let i = 0; i < lines.length - 1; i++) {
    const row = parseGitLogRecord(lines[i]);
    if (!row) break;
    if (!row.valid) valid = false;
    gitCommits.push(row.commit);
  }
  return {
    commits: gitCommits,
    complete: valid && lines[lines.length - 1] === "" && gitCommits.length === lines.length - 1
  };
}

/**
 * Collect the HEAD of every detached worktree, deduplicated and restricted to
 * hashes that pass validation, so that only safe values reach the Git arguments.
 */
function collectDetachedHeads(worktrees: WorktreeCollection): string[] {
  const heads = new Set<string>();
  for (const worktree of worktrees.detached) {
    if (isValidCommitHash(worktree.head)) heads.add(worktree.head);
  }
  return [...heads];
}

/**
 * A pinned commit normally goes after the loaded window, but when one of its
 * parents is already loaded it must precede that parent: the graph walks from a
 * child down to its parents and never terminates if a parent comes first.
 */
function findPinnedInsertIndex(commits: GitCommit[], pinnedCommit: GitCommit): number {
  const firstParentIndex = commits.findIndex((commit) =>
    pinnedCommit.parentHashes.includes(commit.hash)
  );
  return firstParentIndex === -1 ? commits.length : firstParentIndex;
}

/**
 * Order pinned commits so that a pinned parent is inserted before its pinned
 * child. Each insertion goes before the commit's earliest loaded parent, so a
 * child inserted while its parent is still pending would be left behind that
 * parent once the parent is inserted. History is acyclic, so a commit without
 * pending parents always exists; the fallback only guards malformed input.
 */
function orderPinnedParentsFirst(pinnedCommits: GitCommit[]): GitCommit[] {
  const ordered: GitCommit[] = [];
  const pending = [...pinnedCommits];
  while (pending.length > 0) {
    const index = pending.findIndex(
      (commit) =>
        !commit.parentHashes.some((parentHash) =>
          pending.some((other) => other.hash === parentHash)
        )
    );
    ordered.push(...pending.splice(index === -1 ? 0 : index, 1));
  }
  return ordered;
}

export class DataSource {
  private readonly fileHistoryAttempts = new WeakMap<AbortSignal, FileHistoryAttempt>();
  private historySearch?: GitHistorySearch;
  private historyPage?: HistoryPage;
  private historySequence = 0;
  private gitPath: string = DEFAULT_GIT_PATH;
  private gitLogFormat!: string;
  private gitStashFormat!: string;
  private gitCommitDetailsFormat!: string;

  constructor() {
    this.generateGitCommandFormats();
  }

  public async registerGitPath(): Promise<void> {
    this.gitPath = await resolveGitExecutable(getConfig().gitPath());
  }

  public generateGitCommandFormats() {
    this.historySequence++;
    this.historyPage = undefined;
    let dateType = getConfig().dateType() === "Author Date" ? "%at" : "%ct";
    this.gitLogFormat = ["%H", "%P", "%an", "%ae", dateType, "%s"].join(gitLogSeparator);
    this.gitStashFormat = ["%H", "%P", "%gD", "%an", "%ae", dateType, "%s"].join(gitLogSeparator);
    const commitDetailsFields = ["%H", "%P", "%an", "%ae", dateType, "%cn", "%ce"];
    this.gitCommitDetailsFormat = `${commitDetailsFields.join(gitLogSeparator)}%n%B`;
  }

  public getBranches(repo: string, showRemoteBranches: boolean, signal?: AbortSignal) {
    return this.spawnGit<{ branches: string[]; head: string | null; error: boolean }>(
      ["branch", ...(showRemoteBranches ? ["-a"] : [])],
      repo,
      (stdout) => {
        let branchData: { branches: string[]; head: string | null; error: boolean } = {
          branches: [],
          head: null,
          error: false
        };
        let lines = stdout.split(eolRegex);
        for (let i = 0; i < lines.length - 1; i++) {
          let name = lines[i].substring(2).split(" -> ")[0];
          if (name.match(headRegex) !== null) continue;
          if (name.startsWith("remotes/")) continue;

          if (lines[i][0] === "*") {
            branchData.head = name;
            branchData.branches.unshift(name);
          } else {
            branchData.branches.push(name);
          }
        }
        return branchData;
      },
      { branches: [], head: null, error: true },
      signal
    );
  }

  public async getCommits(
    repo: string,
    branches: string[],
    maxCommits: number,
    showRemoteBranches: boolean,
    authors: string[],
    commitOrdering: CommitOrdering,
    extraStarts: string[] = []
  ) {
    const token = ++this.historySequence;
    this.historyPage = undefined;
    const query = { repo, branches, authors, showRemoteBranches, commitOrdering, extraStarts };
    return (
      await this.readGraphWindow(
        query,
        normalizeCommitLoadCount(maxCommits, MIN_COMMIT_LOAD_COUNT),
        token
      )
    ).load;
  }

  private async readGraphRefsAndStashes(query: FileGraphQuery, signal?: AbortSignal) {
    const [refData, stashData] = await Promise.all([
      this.getRefs(query.repo, query.showRemoteBranches, signal),
      this.getStashes(query.repo, true, signal)
    ]);
    return {
      refData,
      stashes: stashData.stashes,
      stashComplete: stashData.complete,
      stashHashes: stashData.complete
        ? new Set(stashData.stashes.map((stash) => stash.hash))
        : await this.readStashMembership(query.repo, stashData.tip, signal)
    };
  }

  private async readGraphInputs(query: FileGraphQuery, signal?: AbortSignal) {
    const { repo, showRemoteBranches, authors } = query;
    const [listing, refsAndStashes] = await Promise.all([
      this.readWorktrees(repo, signal),
      this.readGraphRefsAndStashes(query, signal)
    ]);
    const { refData, stashComplete, stashHashes } = refsAndStashes;
    const heads = collectDetachedHeads(listing.worktrees);
    const pins = await this.getPinnedDetachedCommits(repo, heads, authors, signal);
    const snapshot =
      refData.searchSnapshot !== null &&
      listing.complete &&
      stashComplete &&
      stashHashes &&
      pins.complete
        ? createHash("sha256")
            .update(
              JSON.stringify([
                [
                  repo,
                  query.branches,
                  authors,
                  showRemoteBranches,
                  query.commitOrdering,
                  query.extraStarts
                ],
                this.gitLogFormat,
                refData.searchSnapshot,
                refData.remoteTips.filter(
                  ([name]) =>
                    showRemoteBranches ||
                    query.branches.some(
                      (branch) =>
                        branch === name ||
                        branch === `remotes/${name}` ||
                        branch === `refs/remotes/${name}`
                    )
                ),
                listing.worktrees.detached.map(({ path, head, isMain }) => [path, head, isMain]),
                pins.commits.map(({ hash, parentHashes }) => [hash, parentHashes]),
                [...stashHashes].sort()
              ])
            )
            .digest("hex")
        : null;
    return {
      worktrees: listing.worktrees,
      ...refsAndStashes,
      supplementalRowsComplete: listing.complete && pins.complete && stashComplete,
      pinnedCommits: pins.commits,
      snapshot
    };
  }

  private async readGraphWindow(
    query: FileGraphQuery,
    maxCommits: number,
    token?: number,
    signal?: AbortSignal
  ) {
    const { repo, branches, authors, showRemoteBranches, commitOrdering, extraStarts } = query;
    const inputs = await this.readGraphInputs(query, signal);
    const { refData, worktrees, stashes, pinnedCommits } = inputs;
    const [log, authorList] = await Promise.all([
      this.getGitLog(
        repo,
        branches,
        maxCommits + 1,
        showRemoteBranches,
        authors,
        commitOrdering,
        extraStarts,
        signal
      ),
      this.getAuthors(repo, signal, null)
    ]);

    const commits = log.commits;
    const completeLog = log.complete && commits.length <= maxCommits + 1;
    const moreCommitsAvailable = commits.length === maxCommits + 1;
    const next = moreCommitsAvailable ? commits.pop() : undefined;

    const hashes = commits.map((commit) => commit.hash);
    const knownHashes = new Set(hashes);
    const pendingPinnedCommits = pinnedCommits.filter((pinnedCommit) => {
      if (knownHashes.has(pinnedCommit.hash)) return false;
      knownHashes.add(pinnedCommit.hash);
      return true;
    });
    for (const pinnedCommit of orderPinnedParentsFirst(pendingPinnedCommits)) {
      commits.splice(findPinnedInsertIndex(commits, pinnedCommit), 0, pinnedCommit);
    }

    const showDirty = getConfig().showUncommittedChanges();
    let head = refData.head;
    let statusAvailable = true;
    if (showDirty && head === null && commits.length > 0) {
      // A failed ref listing may omit HEAD even though its dirty row is still in the window.
      const revision = await this.spawnGitProcess(
        ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"],
        repo,
        signal
      );
      const verified = successfulGitLine(revision);
      if (verified && FULL_OBJECT_ID.test(verified)) head = verified;
      else statusAvailable = isQuietNegative(revision);
    }
    if (head !== null) {
      for (let i = 0; i < commits.length; i++) {
        if (head === commits[i].hash) {
          const unsavedChanges = showDirty ? await this.getGitUnsavedChanges(repo, signal) : null;
          statusAvailable = unsavedChanges !== undefined;
          if (unsavedChanges) {
            commits.unshift({
              hash: UNCOMMITTED_CHANGES_HASH,
              parentHashes: [head],
              author: UNCOMMITTED_CHANGES_HASH,
              email: "",
              date: Math.round(new Date().getTime() / 1000),
              message: `Uncommitted Changes (${unsavedChanges.changes})`
            });
          }
          break;
        }
      }
    }

    const commitNodes: GitCommitNode[] = [];
    const commitLookup: { [hash: string]: number } = {};

    for (let i = 0; i < commits.length; i++) {
      commitLookup[commits[i].hash] = i;
      commitNodes.push({
        hash: commits[i].hash,
        parentHashes: commits[i].parentHashes,
        author: commits[i].author,
        email: commits[i].email,
        date: commits[i].date,
        message: commits[i].message,
        refs: [],
        stash: null
      });
    }
    const toInsert: { index: number; data: GitStash }[] = [];
    for (let i = 0; i < stashes.length; i++) {
      if (typeof commitLookup[stashes[i].hash] === "number") {
        commitNodes[commitLookup[stashes[i].hash]].stash = {
          selector: stashes[i].selector,
          baseHash: stashes[i].baseHash,
          untrackedFilesHash: stashes[i].untrackedFilesHash
        };
      } else if (typeof commitLookup[stashes[i].baseHash] === "number") {
        toInsert.push({ index: commitLookup[stashes[i].baseHash], data: stashes[i] });
      }
    }
    toInsert.sort((a, b) => (a.index !== b.index ? a.index - b.index : b.data.date - a.data.date));
    for (let i = toInsert.length - 1; i >= 0; i--) {
      const stash = toInsert[i].data;
      commitNodes.splice(toInsert[i].index, 0, {
        hash: stash.hash,
        parentHashes: [stash.baseHash],
        author: stash.author,
        email: stash.email,
        date: stash.date,
        message: stash.message,
        refs: [],
        stash: {
          selector: stash.selector,
          baseHash: stash.baseHash,
          untrackedFilesHash: stash.untrackedFilesHash
        }
      });
    }
    for (let i = 0; i < commitNodes.length; i++) {
      commitLookup[commitNodes[i].hash] = i;
    }

    for (let i = 0; i < refData.refs.length; i++) {
      if (typeof commitLookup[refData.refs[i].hash] === "number") {
        commitNodes[commitLookup[refData.refs[i].hash]].refs.push(refData.refs[i]);
      }
    }

    const checked = inputs.snapshot === null ? null : await this.readGraphInputs(query, signal);
    const closing = checked ?? (await this.readGraphRefsAndStashes(query, signal));
    const supplementalRowsComplete =
      inputs.supplementalRowsComplete &&
      (checked?.supplementalRowsComplete ?? closing.stashComplete);
    const after = closing.refData;
    const fileRowEvidence: FileRowEvidence =
      !completeLog || inputs.snapshot === null || !checked?.snapshot
        ? { kind: "unavailable" }
        : inputs.snapshot !== checked.snapshot
          ? { kind: "changed" }
          : { kind: "verified", snapshot: checked.snapshot };
    if (fileRowEvidence.kind !== "verified") {
      for (const node of commitNodes) {
        if (
          node.stash === null &&
          (inputs.stashHashes === null ||
            closing.stashHashes === null ||
            inputs.stashHashes.has(node.hash) ||
            closing.stashHashes.has(node.hash))
        )
          node.fileHistoryIneligible = true;
      }
    }
    let history: SearchHistoryInfo;
    if (
      refData.searchSnapshot !== null &&
      after.searchSnapshot !== null &&
      refData.searchSnapshot !== after.searchSnapshot
    ) {
      history = { kind: "historyChanged" };
    } else if (!completeLog || refData.searchSnapshot === null || after.searchSnapshot === null) {
      history = { kind: "unavailable" };
    } else {
      history = {
        kind: "verified",
        snapshot: after.searchSnapshot,
        hashes,
        requestedCount: maxCommits
      };
    }
    if (
      token !== undefined &&
      extraStarts.length === 0 &&
      next &&
      refData.snapshot !== null &&
      supplementalRowsComplete &&
      closing.stashes.length === 0 &&
      stashes.length === 0 &&
      worktrees.detached.length === 0 &&
      Object.keys(worktrees.branches).length > 0 &&
      commitNodes.length === maxCommits &&
      branches.every((branch) =>
        refData.refs.some((ref) => ref.name === branch || `remotes/${ref.name}` === branch)
      )
    ) {
      if (token === this.historySequence && after.snapshot === refData.snapshot) {
        this.historyPage = {
          token,
          fileRowEvidence,
          query: historyQuery(repo, branches, showRemoteBranches, authors, commitOrdering),
          refs: after.snapshot,
          worktrees: JSON.stringify(worktrees),
          loaded: maxCommits,
          next,
          linear:
            authors.length === 0 &&
            refData.singleTip === commits[0]?.hash &&
            commits.every(
              (row, index) =>
                row.parentHashes.length === 1 &&
                row.parentHashes[0] === (commits[index + 1] ?? next).hash
            )
        };
      }
    }
    return {
      stashes,
      authorsAvailable: authorList !== null,
      load: {
        ...(!statusAvailable ? { workingTreeStatusUnavailable: true as const } : {}),
        ...(fileRowEvidence.kind === "unavailable" ? { supplementalRowsComplete } : {}),
        ...(!completeLog ? { logIncomplete: true as const } : {}),
        commits: commitNodes,
        history,
        fileRowEvidence,
        pageToken: this.historyPage?.token === token ? token : undefined,
        head,
        moreCommitsAvailable: moreCommitsAvailable,
        authors: authorList ?? [],
        worktrees
      }
    };
  }

  public async commitDetails(
    repo: string,
    commitHash: string,
    hasParents: boolean,
    isStash: boolean
  ): Promise<GitCommitDetails | null> {
    if (!isValidCommitHash(commitHash)) {
      return null;
    }
    try {
      const nameStatusArgs = this.buildDiffArgs(
        isStash,
        hasParents,
        NAME_STATUS_OPTION,
        commitHash
      );
      const numStatArgs = this.buildDiffArgs(isStash, hasParents, NUMSTAT_OPTION, commitHash);
      const isRootCommit = !hasParents && !isStash;
      const splitDiffOutput = (
        stdout: string,
        bytes: Buffer
      ): { fields: string[]; lossyFields?: ReadonlySet<number> } => {
        const fields = splitNullSeparatedFields(stdout);
        if (isRootCommit) fields.shift();
        if (isStash || !stdout.includes(UTF8_REPLACEMENT_CHARACTER)) return { fields };

        // NUL separators survive decoding. Compare each suspect field to its original bytes.
        const lossyFields = new Set<number>();
        let start = isRootCommit ? bytes.indexOf(0) + 1 : 0;
        for (let i = 0; i < fields.length; i++) {
          const field = fields[i];
          const nextNul = bytes.indexOf(0, start);
          const end = nextNul === -1 ? bytes.length : nextNul;
          if (
            field.includes(UTF8_REPLACEMENT_CHARACTER) &&
            !Buffer.from(field).equals(bytes.subarray(start, end))
          ) {
            lossyFields.add(i);
          }
          start = end + 1;
        }
        return { fields, lossyFields };
      };
      const [details, nameStatus, numStat] = await Promise.all([
        this.spawnGit<GitCommitDetails | null>(
          [
            "show",
            "--no-show-signature",
            "--quiet",
            commitHash,
            `--format=${this.gitCommitDetailsFormat}`,
            "--"
          ],
          repo,
          (stdout) => {
            let lines = stdout.split(eolRegex);
            let lastLine = lines.length - 1;
            while (lines.length > 0 && lines[lastLine] === "") lastLine--;
            let commitInfo = lines[0].split(gitLogSeparator);
            return {
              hash: commitInfo[COMMIT_DETAILS_FIELD.HASH],
              parents: commitInfo[COMMIT_DETAILS_FIELD.PARENTS].split(" ").filter(Boolean),
              author: commitInfo[COMMIT_DETAILS_FIELD.AUTHOR],
              email: commitInfo[COMMIT_DETAILS_FIELD.EMAIL],
              date: parseInt(commitInfo[COMMIT_DETAILS_FIELD.DATE], 10),
              committer: commitInfo[COMMIT_DETAILS_FIELD.COMMITTER],
              committerEmail: commitInfo[COMMIT_DETAILS_FIELD.COMMITTER_EMAIL] ?? "",
              body: lines.slice(1, lastLine + 1).join("\n"),
              fileChanges: []
            };
          },
          null
        ),
        this.spawnGit(nameStatusArgs, repo, splitDiffOutput, { fields: [] }),
        this.spawnGit(numStatArgs, repo, splitDiffOutput, { fields: [] })
      ]);

      if (details === null) return null;

      const excludedImagePaths = isStash ? undefined : new Set<string>();
      const fileLookup = this.parseNameStatusRecords(
        nameStatus.fields,
        details.fileChanges,
        excludedImagePaths,
        nameStatus.lossyFields
      );
      this.applyNumStatRecords(
        numStat.fields,
        fileLookup,
        details.fileChanges,
        excludedImagePaths,
        numStat.lossyFields
      );
      return details;
    } catch {
      return null;
    }
  }

  public async getUncommittedDetails(repo: string): Promise<GitCommitDetails | null> {
    try {
      const [nameStatus, numStat, untrackedFiles] = await Promise.all([
        this.spawnGit<string[]>(
          this.buildDiffStatArgs(NAME_STATUS_OPTION, "HEAD"),
          repo,
          splitNullSeparatedFields,
          []
        ),
        this.spawnGit<string[]>(
          this.buildDiffStatArgs(NUMSTAT_OPTION, "HEAD"),
          repo,
          splitNullSeparatedFields,
          []
        ),
        this.listUntrackedFiles(repo)
      ]);

      const details: GitCommitDetails = {
        hash: UNCOMMITTED_CHANGES_HASH,
        parents: [],
        author: "",
        email: "",
        date: 0,
        committer: "",
        committerEmail: "",
        body: "",
        fileChanges: []
      };

      const fileLookup = this.parseNameStatusRecords(nameStatus, details.fileChanges);
      this.applyNumStatRecords(numStat, fileLookup, details.fileChanges);
      this.appendUntrackedFileChanges(untrackedFiles, fileLookup, details.fileChanges);

      return details;
    } catch {
      return null;
    }
  }

  public async getCommitComparison(
    repo: string,
    fromHash: string,
    toHash: string
  ): Promise<GitFileChange[] | null> {
    const isFromUncommitted = fromHash === UNCOMMITTED_CHANGES_HASH;
    const isToWorkingTree = isFromUncommitted || toHash === "";

    const diffBaseHash = isFromUncommitted ? toHash : fromHash;

    if (diffBaseHash !== "" && !isValidCommitHash(diffBaseHash)) {
      return null;
    }
    if (!isToWorkingTree && !isValidCommitHash(toHash)) {
      return null;
    }

    try {
      const diffRefs = isToWorkingTree ? [diffBaseHash] : [diffBaseHash, toHash];
      const gitCommands: Promise<string[]>[] = [
        this.spawnGit<string[]>(
          this.buildDiffStatArgs(NAME_STATUS_OPTION, ...diffRefs),
          repo,
          splitNullSeparatedFields,
          []
        ),
        this.spawnGit<string[]>(
          this.buildDiffStatArgs(NUMSTAT_OPTION, ...diffRefs),
          repo,
          splitNullSeparatedFields,
          []
        )
      ];
      if (isToWorkingTree) {
        gitCommands.push(this.listUntrackedFiles(repo));
      }

      const [nameStatus, numStat, untrackedFiles = []] = await Promise.all(gitCommands);

      const fileChanges: GitFileChange[] = [];
      const fileLookup = this.parseNameStatusRecords(nameStatus, fileChanges);
      this.applyNumStatRecords(numStat, fileLookup, fileChanges);
      this.appendUntrackedFileChanges(untrackedFiles, fileLookup, fileChanges);

      return fileChanges;
    } catch {
      return null;
    }
  }

  public getCommitFile(repo: string, commitHash: string, filePath: string) {
    const baseHash = commitHash.replace(/\^$/, "");
    if (!isValidCommitHash(baseHash) && !isValidGitRef(baseHash)) {
      return Promise.resolve("");
    }
    if (filePath.split("/").includes("..")) {
      return Promise.resolve("");
    }
    return this.spawnGit(["show", `${commitHash}:${filePath}`], repo, (stdout) => stdout, "");
  }

  public resolveRefToHash(repo: string, ref: string): Promise<string | null> {
    if (!isValidGitRef(ref)) {
      return Promise.resolve(null);
    }
    return this.spawnGit<string | null>(
      ["rev-parse", ref],
      repo,
      (stdout) => stdout.split(eolRegex)[0] || null,
      null
    );
  }

  public getNewPathOfRenamedFile(
    repo: string,
    commitHash: string,
    oldFilePath: string
  ): Promise<string | null> {
    if (!isValidCommitHash(commitHash)) {
      return Promise.resolve(null);
    }
    if (oldFilePath.split("/").includes("..")) {
      return Promise.resolve(null);
    }
    return this.spawnGit<string | null>(
      [
        "diff",
        NAME_STATUS_OPTION,
        DIFF_FILTER_R_OPTION,
        DIFF_FIND_RENAMES_OPTION,
        NULL_BYTE_OPTION,
        commitHash,
        "HEAD"
      ],
      repo,
      (stdout) => {
        // Format: status\0oldPath\0newPath\0...
        const fields = stdout.split(NULL_BYTE_SEPARATOR);
        let cursor = 0;
        while (cursor < fields.length && fields[cursor] !== "") {
          const statusChar = (fields[cursor] ?? "")[0] ?? "";
          if (!VALID_FILE_CHANGE_TYPES.has(statusChar)) break;
          if (statusChar === "R") {
            const oldPath = getPathFromStr(fields[cursor + 1] ?? "");
            if (oldPath === oldFilePath) {
              return getPathFromStr(fields[cursor + 2] ?? "");
            }
            cursor += 3;
          } else {
            cursor += 2;
          }
        }
        return null;
      },
      null
    );
  }

  public getRemoteUrl(repo: string) {
    return this.spawnGit<string | null>(
      ["config", "--get", "remote.origin.url"],
      repo,
      (stdout) => stdout.split(eolRegex)[0],
      null
    );
  }

  public isGitRepository(repo: string, signal?: AbortSignal): Promise<boolean>;
  public isGitRepository(
    repo: string,
    signal: undefined,
    verifyAbsence: true
  ): Promise<boolean | null>;
  public async isGitRepository(repo: string, signal?: AbortSignal, verifyAbsence = false) {
    const result = await this.spawnGitProcess(["rev-parse", "--git-dir"], repo, signal);
    if (result.kind === "exit" && result.code === 0) return true;
    if (!verifyAbsence) return false;
    const gitReportsAbsent =
      result.kind === "exit" &&
      result.code === 128 &&
      result.stderr.startsWith("fatal: not a git repository (or any");
    try {
      if (gitReportsAbsent) {
        // Git can report absence when the repository metadata exists but is unreadable.
        await lstat(path.join(repo, ".git"));
        return null;
      }
      return (await stat(repo)).isDirectory() ? null : false;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      return code === "ENOENT" || code === "ENOTDIR" ? false : null;
    }
  }

  public async getRepositoryStateWatchPaths(repo: string): Promise<string[]> {
    const readPath = (stdout: string) =>
      stdout.endsWith("\n") ? stdout.slice(0, -1) || null : null;
    const [gitDir, gitCommonDir] = await Promise.all([
      this.spawnGit<string | null>(["rev-parse", "--git-dir"], repo, readPath, null),
      this.spawnGit<string | null>(["rev-parse", "--git-common-dir"], repo, readPath, null)
    ]);

    const watchPaths = new Set<string>();
    for (const watchPath of [gitDir, gitCommonDir]) {
      if (watchPath === null || watchPath === "") continue;
      watchPaths.add(
        path.normalize(path.isAbsolute(watchPath) ? watchPath : path.resolve(repo, watchPath))
      );
    }

    return Array.from(watchPaths);
  }

  public addTag(
    repo: string,
    tagName: string,
    commitHash: string,
    lightweight: boolean,
    message: string
  ) {
    if (!isRefNameSafe(tagName)) {
      return Promise.resolve(INVALID_REF_NAME_MESSAGE);
    }
    let args = ["tag"];
    if (lightweight) {
      args.push(tagName);
    } else {
      args.push("-a", tagName, "-m", message);
    }
    args.push(commitHash);
    return this.runGitCommandSpawn(args, repo);
  }

  public deleteTag(repo: string, tagName: string) {
    return this.runGitCommandSpawn(["tag", "-d", tagName], repo);
  }

  /**
   * Push one verified tag object to the chosen remote as exactly `refs/tags/<tagName>`.
   * Git can match a bare object ID to a branch of that name. The ^{object} suffix
   * makes the source a revision expression and preserves an annotated tag itself.
   * The explicit destination and --no-follow-tags prevent remapping and extra tags.
   */
  public async pushTag(
    repo: string,
    tagName: string,
    selectedRemote: string,
    oid: string
  ): Promise<GitCommandStatus> {
    if (typeof repo !== "string" || repo === "" || typeof tagName !== "string" || tagName === "") {
      return INVALID_REF_NAME_MESSAGE;
    }
    const tagRef = `${REFS_TAGS_PREFIX}${tagName}`;
    if (!isSafeGitRefArgument(tagRef)) return INVALID_REF_NAME_MESSAGE;
    if (
      typeof selectedRemote !== "string" ||
      !isSafeRemoteName(selectedRemote) ||
      !isSafeGitRefArgument(selectedRemote)
    ) {
      return INVALID_REMOTE_NAME_MESSAGE;
    }
    if (typeof oid !== "string" || !FULL_OBJECT_ID.test(oid)) {
      return INVALID_COMMIT_HASH_MESSAGE;
    }
    const refspec = `${oid}^{object}:${tagRef}`;
    return this.runGitCommandSpawn(
      [
        "push",
        "--porcelain",
        "--no-follow-tags",
        "--",
        selectedRemote,
        refspec,
        // Git can expand even a full destination to a different advertised ref.
        `^*/${tagRef}`,
        `^refs/remotes/${tagRef}/HEAD`
      ],
      repo,
      (result) => tagPushStatus(result, refspec)
    );
  }

  /**
   * Registered remote names offered as tag push destinations, or `null` when the
   * list cannot be verified. Unlike the branch lookup, names are never trimmed or
   * filtered: one unusable line rejects the whole list, so a registration cannot
   * be hidden or merged with another one.
   */
  public async getTagPushRemotes(repo: string): Promise<string[] | null> {
    if (typeof repo !== "string" || repo === "") return null;
    const result = await this.spawnGitProcess(["remote"], repo, undefined, false);
    if (!successfulGitRead(result)) {
      warnTagProcessFailure("remote list", result);
      return null;
    }
    if (result.stdoutBytes.length === 0) return [];
    let output: string;
    try {
      output = strictUtf8.decode(result.stdoutBytes);
    } catch {
      return invalidTagRemoteList();
    }
    if (!output.endsWith("\n")) return invalidTagRemoteList();
    const names = output.slice(0, -1).split("\n");
    if (
      new Set(names).size !== names.length ||
      !names.every((name) => isSafeRemoteName(name) && isSafeGitRefArgument(name))
    ) {
      return invalidTagRemoteList();
    }
    return names.sort();
  }

  /**
   * Object ID the exact tag ref points at, or `null` when it cannot be read.
   * An annotated tag yields the tag object itself, not the commit it peels to.
   */
  public async getTagPushObjectId(repo: string, tagName: string): Promise<string | null> {
    if (typeof repo !== "string" || repo === "") return null;
    if (typeof tagName !== "string" || tagName === "") return null;
    const tagRef = `${REFS_TAGS_PREFIX}${tagName}`;
    if (!isSafeGitRefArgument(tagRef)) return null;
    const result = await this.spawnGitProcess(["show-ref", "--verify", "--hash", tagRef], repo);
    const objectId = successfulGitLine(result);
    if (objectId === null || !FULL_OBJECT_ID.test(objectId)) {
      warnTagProcessFailure("tag object", result);
      return null;
    }
    return objectId;
  }

  public createBranch(repo: string, branchName: string, commitHash: string) {
    if (!isRefNameSafe(branchName)) {
      return Promise.resolve(INVALID_REF_NAME_MESSAGE);
    }
    if (!isValidCommitHash(commitHash)) {
      return Promise.resolve(INVALID_COMMIT_HASH_MESSAGE);
    }
    return this.runGitCommandSpawn(["branch", branchName, commitHash], repo);
  }

  public async checkoutBranch(
    repo: string,
    branchName: string,
    remoteBranch: RemoteBranchTarget | null
  ): Promise<CheckoutBranchResult> {
    if (!isValidRefName(branchName)) {
      return { kind: "invalidRef" };
    }
    if (remoteBranch === null) {
      return {
        kind: "completed",
        status: await this.runGitCommandSpawn(["checkout", branchName], repo)
      };
    }
    if (
      typeof remoteBranch !== "object" ||
      typeof remoteBranch.remoteName !== "string" ||
      typeof remoteBranch.branchName !== "string"
    ) {
      return { kind: "invalidRef" };
    }
    const remoteTrackingRef = `${remoteBranch.remoteName}/${remoteBranch.branchName}`;
    if (
      !isSafeRemoteName(remoteBranch.remoteName) ||
      !isValidRefName(remoteBranch.branchName) ||
      !isValidRefName(remoteTrackingRef)
    ) {
      return { kind: "invalidRef" };
    }

    const existingBranch = await this.runGitQuery(["branch", "--list", branchName], repo);
    if (existingBranch.kind === "error") {
      return { kind: "completed", status: existingBranch.status };
    }
    if (existingBranch.stdout.trim() === "") {
      return {
        kind: "completed",
        status: await this.runGitCommandSpawn(
          ["checkout", "--track", "-b", branchName, remoteTrackingRef],
          repo
        )
      };
    }
    if (branchName !== remoteBranch.branchName) {
      return { kind: "branchExists" };
    }

    const remotes = await this.queryRemoteNames(repo);
    if (remotes.kind === "error") {
      return { kind: "completed", status: remotes.status };
    }
    if (!remotes.remotes.includes(remoteBranch.remoteName)) {
      return { kind: "remoteNotFound" };
    }

    const checkoutStatus = await this.runGitCommandSpawn(["checkout", branchName], repo);
    if (checkoutStatus !== null) {
      return { kind: "completed", status: checkoutStatus };
    }

    const pullStatus = await this.runGitCommandSpawn(
      ["pull", remoteBranch.remoteName, remoteBranch.branchName],
      repo
    );
    return pullStatus === null
      ? { kind: "completed", status: null }
      : { kind: "pullFailed", status: pullStatus };
  }

  public checkoutCommit(repo: string, commitHash: string) {
    if (!isValidCommitHash(commitHash)) {
      return Promise.resolve(INVALID_COMMIT_HASH_MESSAGE);
    }
    return this.runGitCommandSpawn(["checkout", commitHash], repo);
  }

  public deleteBranch(repo: string, branchName: string, forceDelete: boolean) {
    return this.runGitCommandSpawn(
      ["branch", "--delete", ...(forceDelete ? ["--force"] : []), branchName],
      repo
    );
  }

  public async renameBranch(
    repo: string,
    oldName: string,
    newName: string,
    updateUpstream: boolean
  ) {
    if (!isRefNameSafe(newName)) {
      return INVALID_REF_NAME_MESSAGE;
    }
    const status = await this.runGitCommandSpawn(["branch", "-m", oldName, newName], repo);
    if (status !== null || !updateUpstream) {
      return status;
    }
    // If no remote is configured for this branch (e.g. a newly created branch that was never
    // pushed), set it to "origin" so that subsequent pushes work without --set-upstream.
    const remoteConfigured = await this.runGitCommandSpawn(
      ["config", "--get", `branch.${newName}.remote`],
      repo
    );
    if (remoteConfigured !== null) {
      const setRemote = await this.runGitCommandSpawn(
        ["config", `branch.${newName}.remote`, "origin"],
        repo
      );
      if (setRemote !== null) return setRemote;
    }
    return this.runGitCommandSpawn(
      ["config", `branch.${newName}.merge`, `refs/heads/${newName}`],
      repo
    );
  }

  public mergeBranch(
    repo: string,
    branchName: string,
    createNewCommit: boolean,
    squash: boolean,
    noCommit: boolean
  ) {
    return this.runGitCommandSpawn(
      buildMergeArgs(branchName, createNewCommit, squash, noCommit),
      repo
    );
  }

  public deleteRemoteBranch(repo: string, remoteName: string, branchName: string) {
    return this.runGitCommandSpawn(["push", remoteName, "--delete", branchName], repo);
  }

  public rebaseBranch(repo: string, branchName: string) {
    return this.runGitCommandSpawn(["rebase", branchName], repo);
  }

  public mergeCommit(
    repo: string,
    commitHash: string,
    createNewCommit: boolean,
    squash: boolean,
    noCommit: boolean
  ) {
    if (!isValidCommitHash(commitHash)) {
      return Promise.resolve(INVALID_COMMIT_HASH_MESSAGE);
    }
    return this.runGitCommandSpawn(
      buildMergeArgs(commitHash, createNewCommit, squash, noCommit),
      repo
    );
  }

  public cherrypickCommit(
    repo: string,
    commitHash: string,
    parentIndex: number,
    recordOrigin: boolean,
    noCommit: boolean
  ) {
    if (!isValidCommitHash(commitHash)) {
      return Promise.resolve(INVALID_COMMIT_HASH_MESSAGE);
    }
    if (!Number.isInteger(parentIndex) || parentIndex < 0) {
      return Promise.resolve(INVALID_PARENT_INDEX_MESSAGE);
    }
    const args = ["cherry-pick", commitHash];
    if (parentIndex > 0) {
      args.push("-m", String(parentIndex));
    }
    if (recordOrigin) {
      args.push("-x");
    }
    if (noCommit) {
      args.push("--no-commit");
    }
    return this.runGitCommandSpawn(args, repo);
  }

  public revertCommit(repo: string, commitHash: string, parentIndex: number) {
    if (!isValidCommitHash(commitHash)) {
      return Promise.resolve(INVALID_COMMIT_HASH_MESSAGE);
    }
    if (!Number.isInteger(parentIndex) || parentIndex < 0) {
      return Promise.resolve(INVALID_PARENT_INDEX_MESSAGE);
    }
    return this.runGitCommandSpawn(
      ["revert", "--no-edit", commitHash, ...(parentIndex > 0 ? ["-m", String(parentIndex)] : [])],
      repo
    );
  }

  public resetToCommit(repo: string, commitHash: string, resetMode: GitResetMode) {
    if (!isValidCommitHash(commitHash)) {
      return Promise.resolve(INVALID_COMMIT_HASH_MESSAGE);
    }
    if (!VALID_RESET_MODES.has(resetMode)) {
      return Promise.resolve("Invalid reset mode.");
    }
    return this.runGitCommandSpawn(["reset", `--${resetMode}`, commitHash], repo);
  }

  public applyStash(repo: string, selector: string, reinstateIndex: boolean) {
    const args = ["stash", "apply"];
    if (reinstateIndex) args.push("--index");
    args.push(selector);
    return this.runGitCommandSpawn(args, repo);
  }

  public popStash(repo: string, selector: string, reinstateIndex: boolean) {
    const args = ["stash", "pop"];
    if (reinstateIndex) args.push("--index");
    args.push(selector);
    return this.runGitCommandSpawn(args, repo);
  }

  public dropStash(repo: string, selector: string) {
    return this.runGitCommandSpawn(["stash", "drop", selector], repo);
  }

  public branchFromStash(repo: string, branchName: string, selector: string) {
    return this.runGitCommandSpawn(["stash", "branch", branchName, selector], repo);
  }

  public pushStash(repo: string, message: string, includeUntracked: boolean) {
    const args = ["stash", "push"];
    if (message !== "") args.push("--message", message);
    if (includeUntracked) args.push("--include-untracked");
    return this.runGitCommandSpawn(args, repo);
  }

  public resetUncommitted(repo: string, mode: string) {
    if (!VALID_UNCOMMITTED_RESET_MODES.has(mode)) {
      return Promise.resolve("Invalid reset mode.");
    }
    return this.runGitCommandSpawn(["reset", `--${mode}`, "HEAD"], repo);
  }

  public cleanUntrackedFiles(repo: string, directories: boolean) {
    const args = ["clean", "-f"];
    if (directories) args.push("-d");
    return this.runGitCommandSpawn(args, repo);
  }

  public pull(repo: string) {
    return this.runGitCommandSpawn(["pull"], repo);
  }

  public async preparePush(repo: string): Promise<PushPreparation> {
    const currentBranch = await this.runGitQuery(["branch", "--show-current"], repo);
    if (currentBranch.kind === "error") {
      return { kind: "error", status: currentBranch.status };
    }

    // An empty current branch means a detached HEAD, which has no upstream to read.
    const branchName = currentBranch.stdout.split(eolRegex)[0] ?? "";
    if (branchName !== "") {
      const target = await this.readUpstreamTarget(repo, branchName);
      if (target !== null) {
        return { kind: "upstream", target };
      }
    }

    const remotes = await this.queryRemoteNames(repo);
    if (remotes.kind === "error") {
      return { kind: "error", status: remotes.status };
    }
    return { kind: "selectRemote", remotes: remotes.remotes };
  }

  public async getRemotes(repo: string): Promise<string[] | null> {
    const remotes = await this.queryRemoteNames(repo);
    return remotes.kind === "ok" ? remotes.remotes : null;
  }

  public pushToUpstream(repo: string, target: PushTarget): Promise<GitCommandStatus> {
    if (!isSafeRemoteName(target.remoteName)) {
      return Promise.resolve(INVALID_REMOTE_NAME_MESSAGE);
    }
    if (!isValidRefName(target.localBranchName) || !isValidRefName(target.upstreamBranchName)) {
      return Promise.resolve(INVALID_REF_NAME_MESSAGE);
    }
    const refspec = [target.localBranchName, target.upstreamBranchName].join(
      PUSH_REFSPEC_SEPARATOR
    );
    return this.runGitCommandSpawn(["push", target.remoteName, refspec], repo);
  }

  public pushWithUpstream(repo: string, remoteName: string): Promise<GitCommandStatus> {
    if (!isSafeRemoteName(remoteName)) {
      return Promise.resolve(INVALID_REMOTE_NAME_MESSAGE);
    }
    return this.runGitCommandSpawn(["push", "--set-upstream", remoteName, "HEAD"], repo);
  }

  private async readUpstreamTarget(repo: string, branchName: string): Promise<PushTarget | null> {
    const [remote, merge] = await Promise.all([
      this.runGitQuery(["config", "--get", `branch.${branchName}.remote`], repo),
      this.runGitQuery(["config", "--get", `branch.${branchName}.merge`], repo)
    ]);
    if (remote.kind === "error" || merge.kind === "error") {
      return null;
    }

    const remoteName = remote.stdout.split(eolRegex)[0] ?? "";
    const mergeRef = merge.stdout.split(eolRegex)[0] ?? "";
    if (!mergeRef.startsWith(REFS_HEADS_PREFIX)) {
      return null;
    }
    const upstreamBranch = mergeRef.substring(REFS_HEADS_PREFIX.length);
    if (!isSafeRemoteName(remoteName) || !isValidRefName(upstreamBranch)) {
      return null;
    }
    return {
      remoteName,
      localBranchName: branchName,
      upstreamBranchName: upstreamBranch
    };
  }

  private async queryRemoteNames(repo: string): Promise<RemoteNamesResult> {
    const result = await this.runGitQuery(["remote"], repo);
    if (result.kind === "error") {
      return { kind: "error", status: result.status };
    }
    const remotes = result.stdout
      .split(eolRegex)
      .map((line) => line.trim())
      .filter((line) => line !== "" && isSafeRemoteName(line))
      .sort();
    return { kind: "ok", remotes };
  }

  public fetch(repo: string) {
    return this.runGitCommandSpawn(["fetch", "--all", "--prune"], repo);
  }

  public async getWorktrees(repo: string): Promise<WorktreeCollection> {
    return (await this.readWorktrees(repo)).worktrees;
  }

  private async readWorktrees(repo: string, signal?: AbortSignal) {
    const args = ["worktree", "list", "--porcelain"];
    const result = await this.spawnGitProcess([...args, "-z"], repo, signal);
    // Git 2.32–2.35 only supports the line-delimited form.
    if (
      result.kind === "exit" &&
      result.code === 129 &&
      result.stderr.startsWith("error: unknown switch `z'")
    ) {
      const [legacy, registry] = await Promise.all([
        this.spawnGitProcess(args, repo, signal),
        this.readWorktreeRegistry(repo, signal)
      ]);
      if (legacy.kind !== "exit" || legacy.code !== 0 || !registry)
        return parseCheckedWorktreeList("");
      const listing = parseLegacyWorktreeList(legacy.stdout, registry.mainPath, registry.links);
      return {
        ...listing,
        complete: listing.complete && registry.complete && legacy.stderr === ""
      };
    }
    if (result.kind !== "exit" || result.code !== 0) return parseCheckedWorktreeList("");
    const listing = parseCheckedWorktreeList(result.stdout, "\0");
    if (!listing.complete || result.stderr) return { ...listing, complete: false };
    // Git can silently skip a linked checkout whose administrative backlink is unreadable.
    const registry = await this.readWorktreeRegistry(repo, signal);
    const linked = result.stdout
      .split("\0\0")
      .slice(1, -1)
      .map((record) => record.slice("worktree ".length, record.indexOf("\0")));
    return {
      ...listing,
      complete:
        !!registry?.complete &&
        linked.length === registry.links.size &&
        linked.every((name) => registry.links.has(name))
    };
  }

  private async readWorktreeRegistry(repo: string, signal?: AbortSignal) {
    const location = await this.runGitQuery(
      ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      repo,
      signal
    );
    if (location.kind !== "ok" || !location.stdout.endsWith("\n")) return null;
    const commonDir = location.stdout.slice(0, -1);
    if (!path.isAbsolute(commonDir)) return null;
    const admin = path.join(commonDir, "worktrees");
    const links = new Set<string>();
    let complete = true;
    try {
      for (const entry of await readdir(admin, { withFileTypes: true })) {
        if (signal?.aborted) return null;
        if (!entry.isDirectory()) continue;
        const dir = path.join(admin, entry.name);
        let backlink: string;
        try {
          backlink = strictUtf8.decode(await readFile(path.join(dir, "gitdir"), { signal }));
        } catch {
          complete = false;
          continue;
        }
        const gitdir = backlink.slice(0, -1);
        if (!backlink.endsWith("\n") || path.basename(gitdir) !== ".git") {
          complete = false;
          continue;
        }
        const linked = path.dirname(path.resolve(dir, gitdir));
        const name = process.platform === "win32" ? linked.split(path.sep).join("/") : linked;
        if (links.has(name)) complete = false;
        links.add(name);
      }
    } catch (error) {
      const fsError = error as NodeJS.ErrnoException;
      if (fsError.code !== "ENOENT" || fsError.path !== admin) complete = false;
    }
    // Legacy Git strips the final /.git from its common directory for the first record.
    return { mainPath: commonDir.replace(/\/\.git$/, ""), links, complete };
  }

  public addWorktree(repo: string, path: string, branchName: string, commitHash?: string) {
    if (commitHash !== undefined) {
      return this.runGitCommandSpawn(["worktree", "add", "-b", branchName, path, commitHash], repo);
    }
    return this.runGitCommandSpawn(["worktree", "add", path, branchName], repo);
  }

  public removeWorktree(repo: string, worktreePath: string) {
    return this.runGitCommandSpawn(["worktree", "remove", worktreePath], repo);
  }

  /**
   * Collect the branch cleanup facts: a single refs/heads snapshot decides the
   * row identities and the comparison target, while worktrees, remote names
   * and remote refs are fetched independently so that each failed collection
   * only degrades its own fact (unknown / null) instead of the whole result.
   * Only the snapshot's failure is a whole-result error; an empty snapshot is
   * a successful empty state.
   */
  public async getBranchCleanup(
    repo: string,
    requestedCompareBranch: string | null
  ): Promise<BranchCleanupResult> {
    const snapshotResult = await this.runGitQuery(
      ["for-each-ref", `--format=${BRANCH_SNAPSHOT_FORMAT}`, "--sort=refname", "refs/heads"],
      repo
    );
    if (snapshotResult.kind === "error") {
      return { kind: "error", status: snapshotResult.status };
    }
    const entries = parseBranchSnapshot(snapshotResult.stdout);

    const [worktreeResult, remoteNamesResult, remoteRefsResult] = await Promise.all([
      this.runGitQuery(["worktree", "list", "--porcelain"], repo),
      this.queryRemoteNames(repo),
      this.runGitQuery(["for-each-ref", `--format=${REMOTE_REFS_FORMAT}`, "refs/remotes"], repo)
    ]);
    const worktrees =
      worktreeResult.kind === "ok" ? parseWorktreeList(worktreeResult.stdout) : null;
    const remoteNames = remoteNamesResult.kind === "ok" ? remoteNamesResult.remotes : null;
    const remoteRefs =
      remoteRefsResult.kind === "ok" ? parseRemoteRefNames(remoteRefsResult.stdout) : null;
    const originHeadTarget =
      remoteRefsResult.kind === "ok" ? parseOriginHeadTarget(remoteRefsResult.stdout) : null;

    const compare = resolveCompareBranch(entries, originHeadTarget, requestedCompareBranch);
    const comparisons =
      compare !== null && compare.commitOid !== null
        ? await this.collectBranchComparisons(repo, compare.commitOid, entries)
        : new Map<string, BranchCleanupAheadBehind>();

    return {
      kind: "ok",
      compareBranch: compare === null ? null : compare.branchName,
      rows: synthesizeRows(entries, compare, comparisons, worktrees, remoteNames, remoteRefs)
    };
  }

  private async hasCloserGitDirectory(parent: string, root?: string): Promise<boolean> {
    for (let dir = parent; dir !== root; dir = path.dirname(dir)) {
      try {
        await lstat(path.join(dir, ".git"));
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      if (dir === path.dirname(dir)) break;
    }
    return false;
  }

  /**
   * Resolve directory aliases without dereferencing the selected leaf, which
   * may itself be a tracked (and possibly dangling) symlink.
   */
  public async resolveWorktreeFile(fsPath: string, signal: AbortSignal): Promise<FileResolution> {
    if (
      !path.isAbsolute(fsPath) ||
      Buffer.from(fsPath).toString() !== fsPath ||
      fsPath.includes("\0")
    ) {
      return { kind: "ineligible" };
    }
    if (signal.aborted) return { kind: "error" };
    try {
      const entry = await lstat(fsPath);
      if (!entry.isFile() && !entry.isSymbolicLink()) return { kind: "ineligible" };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      return { kind: code === "ENOENT" || code === "ENOTDIR" ? "ineligible" : "error" };
    }
    try {
      const parent = strictUtf8.decode(
        await realpath(path.dirname(fsPath), { encoding: "buffer" })
      );
      const rootResult = await this.spawnGitProcess(
        ["rev-parse", "--show-toplevel"],
        parent,
        signal
      );
      const topLevel = successfulGitLine(rootResult);
      if (topLevel === null) {
        if (
          rootResult.kind === "exit" &&
          rootResult.stderr.startsWith("fatal: this operation must be run in a work tree")
        )
          return { kind: "ineligible" };
        return rootResult.kind === "exit" &&
          rootResult.stderr.startsWith("fatal: not a git repository (or any ") &&
          !(await this.hasCloserGitDirectory(parent))
          ? { kind: "ineligible" }
          : { kind: "error" };
      }
      if (!path.isAbsolute(topLevel)) return { kind: "error" };
      const root = strictUtf8.decode(await realpath(topLevel, { encoding: "buffer" }));
      const repo = getPathFromUri(Uri.file(root));
      const relative = path.relative(root, path.join(parent, path.basename(fsPath)));
      const filePath = relative.split(path.sep).join("/");
      if (
        !path.isAbsolute(repo) ||
        path.relative(root, repo) !== "" ||
        path.isAbsolute(relative) ||
        filePath.split("/").includes(".git") ||
        normalizeFileHistoryPath(filePath) !== filePath
      ) {
        return { kind: "ineligible" };
      }
      if (await this.hasCloserGitDirectory(parent, root)) return { kind: "error" };
      const captured = await this.captureWorktreeHead(repo, filePath, signal);
      if (captured.kind !== "ok") return captured;
      const tree = await this.spawnGitProcess(
        [
          "--literal-pathspecs",
          "ls-tree",
          "-z",
          "--full-tree",
          captured.file.originHash,
          "--",
          filePath
        ],
        repo,
        signal
      );
      return tree.kind === "exit" && tree.code === 0 && !signal.aborted
        ? classifyTreeEntry(tree.stdout, captured.file)
        : { kind: "error" };
    } catch {
      return { kind: "error" };
    }
  }

  private async readWorktreeAttachment(
    repo: string,
    signal: AbortSignal
  ): Promise<string | null | undefined> {
    const result = await this.spawnGitProcess(["symbolic-ref", "--quiet", "HEAD"], repo, signal);
    if (isQuietNegative(result)) return null;
    const ref = successfulGitLine(result);
    return ref !== null && ref.startsWith(REFS_HEADS_PREFIX) && isSafeGitRefArgument(ref)
      ? ref
      : undefined;
  }

  private async captureWorktreeHead(
    repo: string,
    filePath: string,
    signal: AbortSignal
  ): Promise<FileResolution> {
    const branchRef = await this.readWorktreeAttachment(repo, signal);
    if (branchRef === undefined) return { kind: "error" };
    const revision = await this.spawnGitProcess(
      ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"],
      repo,
      signal
    );
    const originHash = successfulGitLine(revision);
    if (!isQuietNegative(revision) && (originHash === null || !FULL_OBJECT_ID.test(originHash)))
      return { kind: "error" };

    // Ask only for checkout headers. A status refresh must not update the user's index.
    const status = successfulGitLine(
      await this.spawnGitProcess(
        [
          "--no-optional-locks",
          "status",
          "--porcelain=v2",
          "--branch",
          "--untracked-files=no",
          "--no-ahead-behind",
          "--",
          ":(exclude,top)**"
        ],
        repo,
        signal
      )
    );
    if (status === null) return { kind: "error" };
    const lines = status.split("\n");
    const head = statusHeader(lines, STATUS_HEAD_HEADER);
    const oid = statusHeader(lines, STATUS_OID_HEADER);
    if (
      head === null ||
      oid === null ||
      (oid !== GIT_INITIAL_HEAD && !FULL_OBJECT_ID.test(oid)) ||
      (head !== GIT_DETACHED_HEAD && !isSafeGitRefArgument(`${REFS_HEADS_PREFIX}${head}`))
    )
      return { kind: "error" };
    // A real branch may be named "(detached)", the same spelling used by status.
    const closingRef = await this.readWorktreeAttachment(repo, signal);
    if (closingRef === undefined || signal.aborted) return { kind: "error" };
    if (
      closingRef !== branchRef ||
      head !== (branchRef?.slice(REFS_HEADS_PREFIX.length) ?? GIT_DETACHED_HEAD)
    ) {
      return { kind: "changed" };
    }
    if (originHash === null) {
      if (branchRef === null || oid !== GIT_INITIAL_HEAD) return { kind: "error" };
      const refs = await this.spawnGitProcess(
        ["for-each-ref", "--format=%(refname)", "--", branchRef],
        repo,
        signal
      );
      if (refs.kind !== "exit" || refs.code !== 0 || refs.stderr !== "" || signal.aborted)
        return { kind: "error" };
      // An unborn ref has no record. Git also lists its descendants, and warns on broken refs.
      const listing = successfulGitLine(refs);
      const absent =
        refs.stdout === "" ||
        (listing !== null &&
          listing
            .split("\n")
            .every((ref) => ref.startsWith(`${branchRef}/`) && isSafeGitRefArgument(ref)));
      return { kind: absent ? "unborn" : "error" };
    }
    if (oid !== originHash) return { kind: "changed" };
    if (originHash.length !== SHA1_HEX_LENGTH) return { kind: "unsupported" };
    return { kind: "ok", file: { repo, filePath, originHash, branchRef } };
  }

  /**
   * Resolve the history of one file from an anchor commit with the lineage
   * query (plus one continuation query per rename), then the merge and
   * ancestry queries. The merge query runs even when the lineage has no
   * entries, and the ancestry query only when a birth-merge candidate exists
   * among at least two entries. Any Git failure, malformed output or rule
   * violation yields null rather than a partial result.
   */
  public async getFileHistory(
    repo: string,
    anchorHash: string,
    filePath: string,
    signal?: AbortSignal,
    origin: "historical" | "worktree" = "historical"
  ): Promise<FileHistoryEntry[] | null> {
    const requestedPath = normalizeFileHistoryPath(filePath);
    if (!isValidCommitHash(anchorHash) || requestedPath === null) return null;

    const lineage = await this.queryFileHistoryLineage(
      repo,
      anchorHash,
      requestedPath,
      origin === "worktree",
      signal
    );
    if (lineage === null) return null;

    const boundaryHash = lineage.boundary === null ? null : lineage.boundary.hash;
    const mergeGroups = await this.queryFileHistoryRecords(
      buildMergeQueryArgs(anchorHash, boundaryHash, lineage.historicalPaths),
      repo,
      signal
    );
    if (mergeGroups === null) return null;
    const lineageHashes = new Set(lineage.entries.map((e) => e.hash));
    const merge = applyMergeRules(mergeGroups, lineage.historicalPaths, lineageHashes);
    if (merge === null) return null;

    const needsAncestry =
      merge.birthCandidateHashes.length > 0 &&
      lineage.entries.length + merge.entries.length >= FILE_HISTORY_ANCESTRY_MIN_ENTRIES;
    const ancestry = needsAncestry
      ? await this.queryFileHistoryAncestry(repo, anchorHash, lineage, signal)
      : null;
    if (signal?.aborted || (needsAncestry && ancestry === null)) return null;

    return resolveFileHistoryEntries({ requestedPath, lineage, merge, ancestry });
  }

  /**
   * Run the lineage query, then for each rename it follows a lineage query on
   * the old path whose groups after the rename replace the earlier ones.
   * Since Git 2.56, `--follow` keeps one path per commit and a commit reached
   * from two history lines takes the path of the line walked last, so the
   * history before a rename can be dropped; the continuation query recovers
   * it on every Git version. Each rename lies further along the shared walk,
   * so the loop ends after at most two queries per rename.
   */
  private async queryFileHistoryLineage(
    repo: string,
    anchorHash: string,
    requestedPath: string,
    copyBirths: boolean,
    signal?: AbortSignal
  ): Promise<LineageResult | null> {
    const readLineage = (revision: string, path: string) =>
      this.queryFileHistoryRecords(
        buildLineageQueryArgs(revision, path, copyBirths),
        repo,
        signal,
        copyBirths
      );
    let groups = await readLineage(anchorHash, requestedPath);
    let followedRenames = 0;
    while (groups !== null) {
      const lineage = applyLineageRules(groups, anchorHash, requestedPath);
      if (lineage === null) return null;
      const rename = findLineageRename(lineage, followedRenames);
      if (rename === null) return lineage;
      groups = await this.continueFileHistoryLineage(anchorHash, groups, rename, readLineage);
      followedRenames++;
    }
    return null;
  }

  /**
   * Query the lineage of the rename's old path from the anchor and splice it
   * after the rename commit. When a later commit renamed another file onto
   * the old path, `--follow` from the anchor tracks that file and never
   * reaches the rename, so the query is repeated from the rename commit,
   * whose ancestors only hold the renamed file at the old path.
   */
  private async continueFileHistoryLineage(
    anchorHash: string,
    groups: readonly FileHistoryRecordGroup[],
    rename: FileHistoryEntry,
    readLineage: (revision: string, path: string) => Promise<FileHistoryRecordGroup[] | null>
  ): Promise<FileHistoryRecordGroup[] | null> {
    for (const startHash of [anchorHash, rename.hash]) {
      const continuation = await readLineage(startHash, rename.oldFilePath);
      if (continuation === null) return null;
      const spliced = spliceLineageContinuation(groups, rename, continuation);
      if (spliced !== null) return spliced;
    }
    return null;
  }

  private async queryFileHistoryRecords(
    args: string[],
    repo: string,
    signal?: AbortSignal,
    copyBirths = false
  ): Promise<FileHistoryRecordGroup[] | null> {
    const result = await this.runGitQuery(args, repo, signal);
    return result.kind === "error" ? null : parseFileHistoryRecords(result.stdout, copyBirths);
  }

  private async queryFileHistoryAncestry(
    repo: string,
    anchorHash: string,
    lineage: LineageResult,
    signal?: AbortSignal
  ): Promise<Map<string, string[]> | null> {
    const boundaryParents = lineage.boundary === null ? [] : lineage.boundary.parentHashes;
    const result = await this.runGitQuery(
      buildAncestryQueryArgs(anchorHash, boundaryParents),
      repo,
      signal
    );
    return result.kind === "error" ? null : parseAncestryGraph(result.stdout);
  }

  /**
   * Run one rev-list comparison per snapshot entry that has a validated commit
   * OID, at most BRANCH_COMPARISON_MAX_PARALLEL at a time and in snapshot
   * order. Only Git-derived OIDs are put into the revspec, and a failed
   * rev-list degrades just that branch's entry to unknown.
   */
  private async collectBranchComparisons(
    repo: string,
    compareOid: string,
    entries: readonly BranchSnapshotEntry[]
  ): Promise<Map<string, BranchCleanupAheadBehind>> {
    const comparable: { branchName: string; commitOid: string }[] = [];
    for (const entry of entries) {
      if (entry.commitOid !== null) {
        comparable.push({ branchName: entry.branchName, commitOid: entry.commitOid });
      }
    }
    const results = await evalPromises(comparable, BRANCH_COMPARISON_MAX_PARALLEL, (branch) =>
      this.runGitQuery(
        ["rev-list", "--left-right", "--count", `${compareOid}...${branch.commitOid}`],
        repo
      )
    );
    const comparisons = new Map<string, BranchCleanupAheadBehind>();
    for (let i = 0; i < comparable.length; i++) {
      const result = results[i];
      comparisons.set(
        comparable[i].branchName,
        result.kind === "ok" ? parseAheadBehind(result.stdout) : { kind: "unknown" }
      );
    }
    return comparisons;
  }

  private async getRefs(repo: string, showRemoteBranches: boolean, signal?: AbortSignal) {
    const [data, ancestryFiles, historyConfig] = await Promise.all([
      this.readRefs(repo, showRemoteBranches, signal),
      this.getHistoryAncestryFiles(repo, signal),
      this.getHistoryConfigSnapshot(repo, signal)
    ]);
    // Git can change parents and canonical author names without moving any ref.
    const snapshot =
      data.snapshot !== null && ancestryFiles !== null && historyConfig !== null
        ? JSON.stringify([data.snapshot, ancestryFiles, historyConfig])
        : null;
    const searchSnapshot =
      data.searchRefs !== null && ancestryFiles !== null && historyConfig !== null
        ? createHash("sha256")
            .update(JSON.stringify([data.searchRefs, ancestryFiles, historyConfig]))
            .digest("hex")
        : null;
    return { ...data, snapshot, searchSnapshot };
  }

  private async getSearchRefs(
    repo: string,
    showRemoteBranches: boolean,
    snapshot: string
  ): Promise<SearchRefs> {
    const data = await this.getRefs(repo, showRemoteBranches);
    if (data.searchSnapshot === null) {
      return { kind: "error", message: "Unable to verify the repository history." };
    }
    return data.searchSnapshot === snapshot
      ? { kind: "ok", refs: data.refs }
      : { kind: "historyChanged" };
  }

  public async verifyHistorySearch(
    repo: string,
    showRemoteBranches: boolean,
    snapshot: string
  ): Promise<HistorySearchValidation> {
    try {
      const result = await this.getSearchRefs(repo, showRemoteBranches, snapshot);
      return result.kind === "ok" ? { kind: "ok" } : result;
    } catch (error) {
      return { kind: "error", message: error instanceof Error ? error.message : String(error) };
    }
  }

  private async verifyFileCandidates(
    candidates: readonly CandidateEvidence[],
    signal: AbortSignal
  ): Promise<"changed" | "error" | "cancelled" | null> {
    for (const candidate of candidates) {
      const { snapshot } = await this.readGraphInputs(candidate.query, signal);
      if (signal.aborted) return "cancelled";
      if (snapshot === null) return "error";
      if (snapshot !== candidate.snapshot) return "changed";
    }
    return null;
  }

  public async probeFileHistory(
    input: ProbeInput,
    hashes: ReadonlySet<string>,
    signal: AbortSignal
  ): Promise<ProbeResult> {
    if (signal.aborted) return { kind: "cancelled" };
    const { query, depth, appliedRows, prefix } = input;
    if (appliedRows?.kind === "changed") return { kind: "changed" };
    if (
      !Number.isSafeInteger(depth) ||
      depth < 1 ||
      depth > MAX_COMMIT_LOAD_COUNT ||
      (appliedRows === null) !== (prefix === null) ||
      appliedRows?.kind === "unavailable" ||
      (prefix && prefix.hashes.length > depth)
    )
      return { kind: "error" };
    if (
      !query.branches.every(isSafeGitRefArgument) ||
      !query.extraStarts.every((hash) => FULL_OBJECT_ID.test(hash))
    ) {
      return { kind: "error" };
    }
    const attempt: FileHistoryAttempt = {
      exhausted: [...(this.fileHistoryAttempts.get(signal)?.exhausted ?? [])]
    };
    this.fileHistoryAttempts.set(signal, attempt);
    try {
      const window = await this.readGraphWindow(
        query,
        prefix?.hashes.length ?? depth,
        undefined,
        signal
      );
      if (signal.aborted) return { kind: "cancelled" };
      const { history, fileRowEvidence, commits, moreCommitsAvailable } = window.load;
      if (history.kind === "unavailable" || fileRowEvidence.kind === "unavailable")
        return { kind: "error" };
      if (history.kind !== "verified" || fileRowEvidence.kind !== "verified")
        return { kind: "changed" };
      if (
        prefix !== null &&
        (prefix.snapshot !== history.snapshot ||
          prefix.hashes.length !== history.hashes.length ||
          prefix.hashes.some((hash, index) => hash !== history.hashes[index]) ||
          appliedRows?.kind !== "verified" ||
          appliedRows.snapshot !== fileRowEvidence.snapshot)
      )
        return { kind: "changed" };
      const candidate = { query, snapshot: fileRowEvidence.snapshot };
      let winner = commits.find((row) => isWorktreeHistoryMatch(row, hashes))?.hash;
      let position: number | null = null;
      if (!winner && moreCommitsAvailable) {
        const result = await this.scanFileCandidate(
          candidate,
          history.hashes.length,
          hashes,
          window.stashes,
          signal
        );
        if (result.kind !== "found" && result.kind !== "end") return result;
        if (result.kind === "found") {
          winner = result.hash;
          position = result.position;
        }
      }
      const invalid = await this.verifyFileCandidates([...attempt.exhausted, candidate], signal);
      if (this.fileHistoryAttempts.get(signal) !== attempt || signal.aborted)
        return { kind: "cancelled" };
      if (invalid) return { kind: invalid };
      if (winner === undefined) {
        attempt.exhausted.push(candidate);
        return { kind: "end" };
      }
      const proofId = randomUUID();
      attempt.proof = { ...candidate, id: proofId };
      return { kind: "found", proofId, hash: winner, query, position };
    } catch {
      return { kind: signal.aborted ? "cancelled" : "error" };
    }
  }

  private async scanFileCandidate(
    candidate: CandidateEvidence,
    skip: number,
    hashes: ReadonlySet<string>,
    stashes: GitStash[],
    signal: AbortSignal
  ): Promise<
    | { kind: "found"; hash: string; position: number }
    | { kind: "end" | "changed" | "error" | "cancelled" }
  > {
    const { query } = candidate;
    const args = this.gitLogArgs(
      query.branches,
      { skip },
      query.showRemoteBranches,
      query.authors,
      query.commitOrdering,
      query.extraStarts
    );
    const stashIds = new Set(stashes.map((stash) => stash.hash));
    const matches = (hash: string) => hashes.has(hash) && !stashIds.has(hash);
    const reader = new GitHistorySearch(
      skip,
      undefined,
      async () => {
        const { snapshot, refData } = await this.readGraphInputs(query, signal);
        if (snapshot === null) return { kind: "error", message: GIT_QUERY_FAILED_MESSAGE };
        return snapshot === candidate.snapshot
          ? { kind: "ok", refs: refData.refs }
          : { kind: "historyChanged" };
      },
      () => this.spawnGitChild(args, query.repo),
      (line) => {
        const record = parseGitLogRecord(line);
        return record?.valid ? record.commit : undefined;
      },
      matches
    );
    const abort = () => {
      void reader.close();
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      for (;;) {
        if (signal.aborted) return { kind: "cancelled" };
        const batch = await reader.next();
        if (signal.aborted) return { kind: "cancelled" };
        if (batch.kind !== "ok")
          return { kind: batch.kind === "historyChanged" ? "changed" : "error" };
        const match = batch.commits[0];
        if (match) return { kind: "found", hash: match.hash, position: batch.firstPosition };
        if (!batch.hasMore) return { kind: "end" };
      }
    } finally {
      signal.removeEventListener("abort", abort);
      await reader.close();
    }
  }

  public async materializeFileHistory(
    proofId: string,
    depth: number,
    signal: AbortSignal
  ): Promise<FileGraphResult> {
    if (signal.aborted) return { kind: "cancelled" };
    const attempt = this.fileHistoryAttempts.get(signal);
    const proof = attempt?.proof;
    if (!attempt || !proof || proof.id !== proofId) return { kind: "cancelled" };
    if (!Number.isSafeInteger(depth) || depth < 1 || depth > MAX_COMMIT_LOAD_COUNT)
      return { kind: "error" };
    try {
      const invalid = await this.verifyFileCandidates([...attempt.exhausted, proof], signal);
      if (invalid) return { kind: invalid };
      const { load, authorsAvailable } = await this.readGraphWindow(
        proof.query,
        depth,
        undefined,
        signal
      );
      if (signal.aborted || this.fileHistoryAttempts.get(signal) !== attempt)
        return { kind: "cancelled" };
      if (
        !authorsAvailable ||
        load.workingTreeStatusUnavailable ||
        load.history.kind === "unavailable" ||
        load.fileRowEvidence.kind === "unavailable"
      )
        return { kind: "error" };
      if (
        load.fileRowEvidence.kind !== "verified" ||
        load.fileRowEvidence.snapshot !== proof.snapshot
      )
        return { kind: "changed" };
      const changed = await this.verifyFileCandidates(attempt.exhausted, signal);
      if (changed) return { kind: changed };
      if (signal.aborted || this.fileHistoryAttempts.get(signal) !== attempt)
        return { kind: "cancelled" };
      return { kind: "ready", load: { command: "loadCommits", hard: true, ...load } };
    } catch {
      return { kind: signal.aborted ? "cancelled" : "error" };
    }
  }

  public createHistorySearch(request: RequestStartHistorySearch): GitHistorySearch {
    const { repo, branches, authors, showRemoteBranches, commitOrdering, skip, snapshot } = request;
    const args = this.gitLogArgs(
      branches,
      { skip },
      showRemoteBranches,
      authors,
      commitOrdering,
      request.extraStarts
    );
    this.historySearch = new GitHistorySearch(
      skip,
      this.historySearch?.close(),
      () => this.getSearchRefs(repo, showRemoteBranches, snapshot),
      () => this.spawnGitChild(args, repo),
      (line) => {
        const record = parseGitLogRecord(line);
        return record?.valid ? record.commit : undefined;
      }
    );
    return this.historySearch;
  }

  private async getHistoryConfigSnapshot(
    repo: string,
    signal?: AbortSignal
  ): Promise<string | null> {
    const config = await this.spawnGitProcess(
      ["config", "--null", "--get-regexp", HISTORY_CONFIG_PATTERN],
      repo,
      signal
    );
    if (config.kind !== "exit" || (config.code !== 0 && config.code !== GIT_CONFIG_NO_MATCH)) {
      return null;
    }
    // A bare log.mailmap has no LF or value. Its presence is part of the raw snapshot below.
    const settings = new Map<string, string>();
    for (const entry of splitNullSeparatedFields(config.stdout)) {
      const separator = entry.indexOf("\n");
      if (separator !== -1) settings.set(entry.slice(0, separator), entry.slice(separator + 1));
      else if (entry === "mailmap.file" || entry === "mailmap.blob") return null;
    }
    // Let Git expand configured paths, including ~/ and %(prefix)/, only for the file setting.
    const file = settings.has("mailmap.file")
      ? await this.spawnGit(
          ["config", "--null", "--type=path", "--get", "mailmap.file"],
          repo,
          (out) => splitNullSeparatedFields(out)[0],
          null,
          signal
        )
      : "";
    if (file === null) return null;
    const blob = settings.get("mailmap.blob");
    const sources = await Promise.all([
      this.getMailmapFileHash(repo, ".mailmap", lstat, signal),
      file ? this.getMailmapFileHash(repo, file, stat, signal) : "",
      blob
        ? this.spawnGit(
            ["rev-parse", "--verify", "--end-of-options", blob],
            repo,
            (out) => out.trimEnd(),
            null,
            signal
          )
        : ""
    ]);
    return sources.includes(null)
      ? null
      : JSON.stringify([config.stdout, process.env.GIT_NO_REPLACE_OBJECTS, ...sources]);
  }

  private async getMailmapFileHash(
    repo: string,
    file: string,
    readStat: typeof stat,
    signal?: AbortSignal
  ): Promise<string | null> {
    const location = path.resolve(repo, file);
    try {
      if (!(await readStat(location)).isFile()) return null;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ENOENT" ? "" : null;
    }
    return this.spawnGit(
      ["hash-object", "--no-filters", "--", location],
      repo,
      (out) => out.trimEnd(),
      null,
      signal
    );
  }

  private async getHistoryAncestryFiles(repo: string, signal?: AbortSignal) {
    const contents = await Promise.all(
      HISTORY_ANCESTRY_FILES.map(async (name) => {
        // A path can contain newlines. Request each location separately to preserve its bytes.
        const location = await this.runGitQuery(["rev-parse", "--git-path", name], repo, signal);
        if (location.kind !== "ok" || !location.stdout.endsWith("\n") || location.stdout.length < 2)
          return null;
        const file = location.stdout.slice(0, -1);
        try {
          return await readFile(path.resolve(repo, file), "utf8");
        } catch (error) {
          return (error as NodeJS.ErrnoException).code === "ENOENT" ? false : null;
        }
      })
    );
    return contents.includes(null) ? null : contents;
  }

  private async readRefs(repo: string, showRemoteBranches: boolean, signal?: AbortSignal) {
    const result = await this.spawnGitProcess(["show-ref", "-d", "--head"], repo, signal);
    if (result.kind === "exit" && result.code === 0 && result.stderr === "") {
      return this.parseRefs(result.stdout, showRemoteBranches);
    }
    // A broken hidden remote may leave the local graph and its labels fully readable.
    const visible = !showRemoteBranches
      ? await this.runGitQuery(["show-ref", "-d", "--head", "--heads", "--tags"], repo, signal)
      : null;
    const stdout =
      visible?.kind === "ok" ? visible.stdout : result.kind === "exit" ? result.stdout : "";
    return { ...this.parseRefs(stdout, showRemoteBranches), snapshot: null, searchRefs: null };
  }

  private parseRefs(stdout: string, showRemoteBranches: boolean) {
    const refData: GitRefData = { head: null, refs: [] };
    const tips = new Set<string>();
    const replacements: string[] = [];
    const remoteTips: [string, string][] = [];
    const replaceBase = process.env.GIT_REPLACE_REF_BASE || "refs/replace/";
    let valid = true;
    let pageable = true;
    let lines = stdout.split(eolRegex);
    for (let i = 0; i < lines.length - 1; i++) {
      let line = lines[i].split(" ");
      if (line.length !== 2 || !FULL_OBJECT_ID.test(line[0]) || !line[1]) valid = false;
      if (line.length < 2) continue;

      let hash = line.shift()!;
      let ref = line.join(" ");
      if (ref.startsWith("refs/remotes/")) remoteTips.push([ref.substring(13), hash]);
      if (ref.startsWith(replaceBase)) replacements.push(`${ref}\0${hash}`);
      // Stashes can insert rows anywhere in the graph. Their reflog is not part of the normal walk.
      if (ref === "refs/stash") pageable = false;

      if (ref.startsWith("refs/heads/")) {
        refData.refs.push({ hash: hash, name: ref.substring(11), type: "head" });
      } else if (ref.startsWith("refs/tags/")) {
        refData.refs.push({
          hash: hash,
          name: ref.endsWith("^{}") ? ref.substring(10, ref.length - 3) : ref.substring(10),
          type: "tag"
        });
      } else if (showRemoteBranches && ref.startsWith("refs/remotes/")) {
        const name = ref.substring(13);
        tips.add(hash);
        if (name.endsWith("/HEAD")) continue;
        refData.refs.push({ hash: hash, name: name, type: "remote" });
      } else if (ref === "HEAD") {
        refData.head = hash;
      }
      if (ref.startsWith("refs/heads/") || ref.startsWith("refs/tags/")) tips.add(hash);
    }
    return {
      ...refData,
      remoteTips: remoteTips.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      snapshot: pageable && refData.head !== null ? stdout : null,
      searchRefs:
        valid && refData.head !== null && lines[lines.length - 1] === ""
          ? [
              refData.head,
              ...refData.refs.map(({ type, name, hash }) => `${type}\0${name}\0${hash}`).sort(),
              ...replacements.sort()
            ]
          : null,
      singleTip: tips.size === 1 ? tips.values().next().value : undefined
    };
  }

  public async getNextHistoryPage(
    request: RequestLoadCommits
  ): Promise<ResponseAppendCommits | undefined> {
    const page = this.historyPage;
    const { repo, branches, authors, showRemoteBranches, commitOrdering, maxCommits } = request;
    if (
      !page ||
      page.token !== request.pageToken ||
      !Number.isSafeInteger(maxCommits) ||
      maxCommits > MAX_COMMIT_LOAD_COUNT ||
      maxCommits <= page.loaded ||
      page.query !==
        historyQuery(
          repo,
          branches,
          showRemoteBranches,
          authors,
          commitOrdering,
          request.extraStarts
        )
    ) {
      return undefined;
    }

    const before = await this.getRefs(repo, showRemoteBranches);
    if (before.snapshot !== page.refs) return undefined;
    const size = maxCommits - page.loaded;
    // A single remaining lineage can restart at its next parent. Multiple tips or an
    // author filter need Git's original traversal order, including its tie-breaking.
    const linear = page.linear && page.next.parentHashes.length <= 1;
    const args = this.gitLogArgs(
      linear ? page.next.parentHashes : branches,
      size,
      showRemoteBranches,
      authors,
      commitOrdering
    );
    if (!linear) args.splice(1, 0, `--skip=${page.loaded + 1}`);
    const fresh =
      linear && page.next.parentHashes.length === 0
        ? []
        : await this.spawnGit<GitCommit[] | null>(
            args,
            repo,
            (stdout) => {
              const log = parseGitLogCommits(stdout);
              return log.complete ? log.commits : null;
            },
            null
          );
    if (fresh === null) return undefined;
    const query = { repo, branches, authors, showRemoteBranches, commitOrdering, extraStarts: [] };
    const [closing, dirty] = await Promise.all([
      this.readGraphInputs(query),
      getConfig().showUncommittedChanges() ? this.getGitUnsavedChanges(repo) : null
    ]);
    const { refData: after, worktrees } = closing;
    const fileRowEvidence: FileRowEvidence =
      page.fileRowEvidence.kind === "verified" && closing.snapshot === page.fileRowEvidence.snapshot
        ? page.fileRowEvidence
        : { kind: "unavailable" };
    if (
      after.snapshot !== page.refs ||
      !closing.supplementalRowsComplete ||
      closing.stashes.length > 0 ||
      JSON.stringify(worktrees) !== page.worktrees ||
      dirty !== null ||
      this.historyPage !== page
    ) {
      return undefined;
    }

    const rows = [page.next, ...fresh];
    const next = rows.length > size ? rows.pop() : undefined;
    this.historyPage = next
      ? {
          ...page,
          fileRowEvidence,
          next,
          token: ++this.historySequence,
          loaded: maxCommits,
          linear: linear && rows.every((row) => row.parentHashes.length === 1)
        }
      : undefined;
    return {
      command: "appendCommits",
      requestId: request.requestId,
      repo,
      from: page.token,
      baseCount: page.loaded,
      fileRowEvidence,
      commits: rows.map((row) => ({
        ...row,
        stash: null,
        refs: after.refs.filter((ref) => ref.hash === row.hash)
      })),
      moreCommitsAvailable: next !== undefined,
      pageToken: this.historyPage?.token
    };
  }

  private getGitLog(
    repo: string,
    branches: string[],
    num: number,
    showRemoteBranches: boolean,
    authors: string[],
    commitOrdering: CommitOrdering,
    extraStarts: string[] = [],
    signal?: AbortSignal
  ) {
    return this.spawnGit(
      this.gitLogArgs(branches, num, showRemoteBranches, authors, commitOrdering, extraStarts),
      repo,
      parseGitLogCommits,
      { commits: [], complete: false },
      signal
    );
  }

  private gitLogArgs(
    branches: string[],
    window: number | { skip: number },
    showRemoteBranches: boolean,
    authors: string[],
    commitOrdering: CommitOrdering,
    extraStarts: string[] = []
  ) {
    const args = [
      "log",
      typeof window === "number" ? `--max-count=${window}` : `--skip=${window.skip}`,
      "--no-show-signature",
      UTF8_OUTPUT_OPTION,
      `--format=${this.gitLogFormat}`,
      COMMIT_ORDER_FLAGS[commitOrdering],
      ...authorFilterArgs(authors)
    ];
    if (branches.length > 0) {
      args.push(...branches);
    } else {
      args.push("--branches", "--tags");
      if (showRemoteBranches) args.push("--remotes");
    }

    for (const hash of new Set(extraStarts)) {
      if (!FULL_OBJECT_ID.test(hash)) throw new Error(INVALID_COMMIT_HASH_MESSAGE);
      if (!branches.includes(hash)) args.push(hash);
    }
    args.push("--");
    return args;
  }

  /**
   * Fetch the given detached worktree HEADs themselves, without walking their
   * history, so that a HEAD outside the normal commit window can still be shown.
   * The author filter is shared with the normal log, the branch filter is not.
   */
  private async getPinnedDetachedCommits(
    repo: string,
    heads: string[],
    authors: string[],
    signal?: AbortSignal
  ) {
    if (heads.length === 0) return { commits: [], complete: true };

    const args = [
      "log",
      NO_WALK_SORTED_OPTION,
      "--no-show-signature",
      UTF8_OUTPUT_OPTION,
      `--format=${this.gitLogFormat}`,
      ...authorFilterArgs(authors),
      ...heads,
      "--"
    ];

    const result = await this.spawnGitProcess(args, repo, signal);
    if (!successfulGitRead(result)) return { commits: [], complete: false };
    const log = parseGitLogCommits(result.stdout);
    const returned = new Set(log.commits.map((row) => row.hash));
    if (
      !log.complete ||
      returned.size !== log.commits.length ||
      log.commits.some((row) => !heads.includes(row.hash))
    )
      return { commits: log.commits, complete: false };
    if (returned.size === heads.length || authors.length === 0)
      return { commits: log.commits, complete: returned.size === heads.length };
    // Filtering can legitimately omit heads. Verify the projected IDs before accepting a short read.
    const ids = await this.runGitQuery(
      [
        "log",
        NO_WALK_SORTED_OPTION,
        "--no-show-signature",
        "--format=%H",
        ...authorFilterArgs(authors),
        ...heads,
        "--"
      ],
      repo,
      signal
    );
    return {
      commits: log.commits,
      complete:
        ids.kind === "ok" && ids.stdout === log.commits.map((row) => `${row.hash}\n`).join("")
    };
  }

  private getGitUnsavedChanges(repo: string, signal?: AbortSignal) {
    return this.spawnGit<GitUnsavedChanges | null | undefined>(
      [
        ...(signal ? ["--no-optional-locks"] : []),
        "status",
        "-s",
        "--branch",
        "--untracked-files",
        "--porcelain"
      ],
      repo,
      (stdout) => {
        let lines = stdout.split(eolRegex);
        return lines.length > 2
          ? { branch: lines[0].substring(3).split("...")[0], changes: lines.length - 2 }
          : null;
      },
      undefined,
      signal
    );
  }

  private getAuthors(repo: string, signal?: AbortSignal, fallback: string[] | null = []) {
    return this.spawnGit<string[] | null>(
      ["shortlog", UTF8_OUTPUT_OPTION, "-s", "HEAD", "--"],
      repo,
      (stdout) => {
        const lines = stdout.split(eolRegex);
        const authors: string[] = [];
        for (let i = 0; i < lines.length; i++) {
          const tabIndex = lines[i].indexOf("\t");
          if (tabIndex === -1) continue;
          const name = lines[i].substring(tabIndex + 1);
          if (name !== "") {
            authors.push(name);
          }
        }
        return authors.sort();
      },
      fallback,
      signal
    );
  }

  private getStashes(repo: string): Promise<GitStash[]>;
  private getStashes(
    repo: string,
    checked: true,
    signal?: AbortSignal
  ): Promise<{ stashes: GitStash[]; complete: boolean; tip?: string }>;
  private async getStashes(repo: string, checked = false, signal?: AbortSignal) {
    const ref = "refs/stash";
    const [log, listing] = await Promise.all([
      this.spawnGitProcess(
        [
          "reflog",
          "--no-show-signature",
          UTF8_OUTPUT_OPTION,
          `--format=${this.gitStashFormat}`,
          ref,
          "--"
        ],
        repo,
        signal
      ),
      checked
        ? this.spawnGitProcess(
            ["for-each-ref", "--format=%(objectname) %(refname)", "--", ref],
            repo,
            signal
          )
        : null
    ]);
    const success = successfulGitRead(log);
    const lines = success ? log.stdout.split(/\r?\n/) : [""];
    const stashes: GitStash[] = [];
    let complete = lines.pop() === "" && success;
    for (const record of lines) {
      const fields = record.split(gitLogSeparator);
      if (fields.length !== STASH_FORMAT_FIELD_COUNT || fields[1] === "") {
        complete = false;
        continue;
      }
      const [hash, parents, selector, author, email, timestamp, message] = fields;
      const parentHashes = parents.split(" ");
      const date = parseInt(timestamp, 10);
      if (
        !FULL_OBJECT_ID.test(hash) ||
        !parentHashes.every((parent) => FULL_OBJECT_ID.test(parent)) ||
        selector !== `${ref}@{${stashes.length}}` ||
        !Number.isSafeInteger(date) ||
        String(date) !== timestamp
      )
        complete = false;
      stashes.push({
        hash,
        baseHash: parentHashes[0],
        untrackedFilesHash: parentHashes.length === 3 ? parentHashes[2] : null,
        selector,
        author,
        email,
        date,
        message
      });
    }
    if (!checked) return stashes;
    if (listing?.kind !== "exit" || listing.code !== 0 || listing.stderr !== "")
      return { stashes, complete: false };
    const refs = listing.stdout.split("\n");
    if (refs.pop() !== "") return { stashes, complete: false };
    let tip: string | undefined;
    for (const row of refs) {
      const [hash, name, ...rest] = row.split(" ");
      if (
        rest.length ||
        !FULL_OBJECT_ID.test(hash) ||
        !name ||
        (name !== ref && !(name.startsWith(`${ref}/`) && isSafeGitRefArgument(name)))
      )
        return { stashes, complete: false };
      if (name === ref) {
        if (tip !== undefined) return { stashes, complete: false };
        tip = hash;
      }
    }
    if (tip === undefined) {
      // for-each-ref silently omits dangling symbolic refs. rev-parse warns for them.
      const exact = await this.spawnGitProcess(
        ["rev-parse", "--verify", "--quiet", "--end-of-options", ref],
        repo,
        signal
      );
      return {
        stashes,
        complete: isQuietNegative(exact) && (log.kind === "error" || log.stdout === "")
      };
    }
    if (!complete || tip !== stashes[0]?.hash) return { stashes, complete: false, tip };
    // A reflog that stops on a whole-record boundary can still omit older stash IDs.
    const count = await this.runGitQuery(
      ["rev-list", "--walk-reflogs", "--count", ref, "--"],
      repo,
      signal
    );
    if (count.kind !== "ok" || count.stdout !== `${stashes.length}\n`)
      return { stashes, complete: false, tip };
    return {
      stashes,
      tip,
      complete: await this.verifyStashReflog(
        repo,
        stashes.map((stash) => stash.hash),
        signal
      )
    };
  }

  private async readStashMembership(repo: string, tip: string | undefined, signal?: AbortSignal) {
    if (!tip) return null;
    const read = await this.runGitQuery(
      ["rev-list", "--walk-reflogs", "refs/stash", "--"],
      repo,
      signal
    );
    if (read.kind !== "ok") return null;
    const hashes = read.stdout.split("\n");
    if (
      hashes.pop() !== "" ||
      hashes[0] !== tip ||
      !hashes.every((hash) => FULL_OBJECT_ID.test(hash))
    )
      return null;
    const count = await this.runGitQuery(
      ["rev-list", "--walk-reflogs", "--count", "refs/stash", "--"],
      repo,
      signal
    );
    if (count.kind !== "ok" || count.stdout !== `${hashes.length}\n`) return null;
    return (await this.verifyStashReflog(repo, hashes, signal)) ? new Set(hashes) : null;
  }

  private async verifyStashReflog(repo: string, hashes: readonly string[], signal?: AbortSignal) {
    const location = await this.runGitQuery(
      ["rev-parse", "--git-path", "logs/refs/stash"],
      repo,
      signal
    );
    if (location.kind !== "ok" || !location.stdout.endsWith("\n") || location.stdout.length < 2)
      return false;
    try {
      // Both Git projections skip malformed lines. Compare every raw record with its displayed stash.
      const raw = await readFile(path.resolve(repo, location.stdout.slice(0, -1)), {
        encoding: "latin1",
        signal
      });
      const records = raw.split("\n");
      if (records.pop() !== "" || records.length !== hashes.length) return false;
      return records.every((line, i) => {
        const hash = hashes[hashes.length - 1 - i];
        return (
          FULL_OBJECT_ID.test(line.slice(0, hash.length)) &&
          line.startsWith(` ${hash} `, hash.length)
        );
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return false;
      // Reftable stores reflogs in its tables. Its records were checked through the Git reads above.
      const format = await this.runGitQuery(["rev-parse", "--show-ref-format"], repo, signal);
      return format.kind === "ok" && format.stdout === "reftable\n";
    }
  }

  private buildDiffStatArgs(statOption: string, ...refs: string[]): string[] {
    return [
      ...NO_QUOTE_PATH_CONFIG,
      "diff",
      statOption,
      DIFF_FIND_RENAMES_OPTION,
      DIFF_FILTER_AMDR_OPTION,
      NULL_BYTE_OPTION,
      ...refs
    ];
  }

  private listUntrackedFiles(repo: string) {
    return this.spawnGit<string[]>(
      [...NO_QUOTE_PATH_CONFIG, "ls-files", "--others", "--exclude-standard", NULL_BYTE_OPTION],
      repo,
      splitNullSeparatedFields,
      []
    );
  }

  /**
   * Parses NUL-separated name-status fields ("status\0path" pairs, or
   * "R\0old\0new" triples) into fileChanges, returning a new-path lookup used
   * to attach numstat counts and to skip untracked files already in the diff.
   */
  private parseNameStatusRecords(
    nameStatusFields: string[],
    fileChanges: GitFileChange[],
    excludedImagePaths?: Set<string>,
    lossyFields?: ReadonlySet<number>
  ): { [file: string]: number } {
    const fileLookup: { [file: string]: number } = {};
    let ns = 0;
    while (ns < nameStatusFields.length && nameStatusFields[ns] !== "") {
      const gitStatus = (nameStatusFields[ns] ?? "")[0] ?? "";
      const statusChar = gitStatus === "T" ? "M" : gitStatus;
      if (!VALID_FILE_CHANGE_TYPES.has(statusChar)) break;
      const isRename = statusChar === "R";
      const rawOldPath = nameStatusFields[ns + 1] ?? "";
      const rawNewPath = isRename ? (nameStatusFields[ns + 2] ?? "") : rawOldPath;
      const oldFilePath = getPathFromStr(rawOldPath);
      const newFilePath = isRename ? getPathFromStr(rawNewPath) : oldFilePath;
      if (
        excludedImagePaths !== undefined &&
        (typeof fileLookup[newFilePath] === "number" ||
          rawOldPath !== oldFilePath ||
          rawNewPath !== newFilePath ||
          lossyFields?.has(ns + 1) ||
          (isRename && lossyFields?.has(ns + 2)))
      ) {
        excludedImagePaths.add(newFilePath);
      }
      fileLookup[newFilePath] = fileChanges.length;
      fileChanges.push({
        oldFilePath,
        newFilePath,
        type: statusChar as GitFileChangeType,
        additions: null,
        deletions: null
      });
      ns += isRename ? 3 : 2;
    }
    return fileLookup;
  }

  private appendUntrackedFileChanges(
    untrackedFiles: string[],
    fileLookup: { [file: string]: number },
    fileChanges: GitFileChange[]
  ) {
    for (const filePath of untrackedFiles) {
      if (filePath === "" || typeof fileLookup[filePath] === "number") continue;
      fileChanges.push({
        oldFilePath: filePath,
        newFilePath: filePath,
        type: "A",
        additions: null,
        deletions: null
      });
    }
  }

  private buildDiffArgs(
    isStash: boolean,
    hasParents: boolean,
    statOption: string,
    commitHash: string
  ): string[] {
    if (isStash) {
      return [
        "stash",
        "show",
        STASH_SHOW_INCLUDE_UNTRACKED_OPTION,
        statOption,
        DIFF_FIND_RENAMES_OPTION,
        DIFF_FILTER_AMDR_OPTION,
        NULL_BYTE_OPTION,
        commitHash
      ];
    }
    if (hasParents) {
      return [
        "diff",
        statOption,
        DIFF_FIND_RENAMES_OPTION,
        COMMITTED_FILE_DIFF_FILTER,
        NULL_BYTE_OPTION,
        `${commitHash}^`,
        commitHash
      ];
    }
    return [
      "diff-tree",
      statOption,
      "-r",
      "--root",
      DIFF_FIND_RENAMES_OPTION,
      COMMITTED_FILE_DIFF_FILTER,
      NULL_BYTE_OPTION,
      commitHash
    ];
  }

  /**
   * Applies additions/deletions from NUL-separated numstat fields onto fileChanges.
   * Record forms: "add\tdel\tpath" (cursor +1), or rename "add\tdel\t" with the old/new
   * paths in the following two NUL fields (cursor +3). Only the first two TABs delimit
   * the numeric fields, so paths containing TABs are preserved in full. A malformed
   * record (fewer than two TABs) is skipped on its own; subsequent records are parsed.
   */
  private applyNumStatRecords(
    numStatFields: string[],
    fileLookup: { [file: string]: number },
    fileChanges: GitFileChange[],
    excludedImagePaths?: ReadonlySet<string>,
    lossyFields?: ReadonlySet<number>
  ) {
    const binaryCount = "-";
    let ni = 0;
    while (ni < numStatFields.length && numStatFields[ni] !== "") {
      const record = numStatFields[ni];
      const firstTab = record.indexOf(TAB_SEPARATOR);
      const secondTab = firstTab === -1 ? -1 : record.indexOf(TAB_SEPARATOR, firstTab + 1);
      if (secondTab === -1) {
        ni += 1;
        continue;
      }
      const rawAdditions = record.substring(0, firstTab);
      const rawDeletions = record.substring(firstTab + 1, secondTab);
      const additions = parseInt(rawAdditions, 10);
      const deletions = parseInt(rawDeletions, 10);
      const rawPath = record.substring(secondTab + 1);
      const isRenameRecord = rawPath === "";
      const rawOldPath = isRenameRecord ? (numStatFields[ni + 1] ?? "") : rawPath;
      const rawNewPath = isRenameRecord ? (numStatFields[ni + 2] ?? "") : rawPath;
      const filePath = getPathFromStr(rawNewPath);
      const hasLossyPath =
        lossyFields?.has(ni) ||
        (isRenameRecord && (lossyFields?.has(ni + 1) || lossyFields?.has(ni + 2)));
      ni += isRenameRecord ? 3 : 1;

      const idx = fileLookup[filePath];
      const fileChange = typeof idx === "number" ? fileChanges[idx] : undefined;
      if (fileChange === undefined) continue;
      fileChange.additions = Number.isNaN(additions) ? null : additions;
      fileChange.deletions = Number.isNaN(deletions) ? null : deletions;

      if (excludedImagePaths === undefined || excludedImagePaths.has(filePath)) continue;
      const matchesPaths =
        !hasLossyPath &&
        isRenameRecord === (fileChange.type === "R") &&
        rawOldPath !== "" &&
        rawNewPath !== "" &&
        rawOldPath === fileChange.oldFilePath &&
        rawNewPath === fileChange.newFilePath;
      if (matchesPaths && rawAdditions === binaryCount && rawDeletions === binaryCount) {
        fileChange.binaryNumstat = true;
      } else if (fileChange.binaryNumstat === true) {
        delete fileChange.binaryNumstat;
      }
    }
  }

  public async readHistoricalBlob(repo: string, ref: string, filePath: string): Promise<Buffer> {
    const result = await this.spawnGitProcess(
      ["cat-file", "blob", `${ref}:${filePath}`],
      repo,
      undefined,
      false
    );
    if (result.kind === "error") throw result.error;
    if (result.code !== 0) {
      throw new Error(result.stderr.trim() || "Unable to read historical image blob.");
    }
    return result.stdoutBytes;
  }

  public async historicalBlobSize(repo: string, ref: string, filePath: string): Promise<number> {
    const result = await this.runGitQuery(["cat-file", "-s", `${ref}:${filePath}`], repo);
    if (result.kind !== "ok") throw new Error(result.status);
    const match = /^([0-9]+)\n$/.exec(result.stdout);
    const size = match === null ? Number.NaN : Number(match[1]);
    if (!Number.isSafeInteger(size)) {
      throw new Error("Git returned an invalid historical image blob size.");
    }
    return size;
  }

  private async runGitCommandSpawn(
    args: string[],
    repo: string,
    readStatus?: (result: GitProcessExit) => GitCommandStatus
  ): Promise<GitCommandStatus> {
    const result = await this.spawnGitProcess(args, repo);
    if (result.kind === "error") {
      return result.error.message.split(eolRegex).join("\n");
    }
    if (readStatus) return readStatus(result);
    return result.code === 0 ? null : commandOutput(result.stdout || result.stderr);
  }

  private async runGitQuery(
    args: string[],
    repo: string,
    signal?: AbortSignal
  ): Promise<GitQueryResult> {
    const result = await this.spawnGitProcess(args, repo, signal);
    if (result.kind === "error") {
      return { kind: "error", status: result.error.message.split(eolRegex).join("\n") };
    }
    if (successfulGitRead(result)) {
      return { kind: "ok", stdout: result.stdout };
    }
    const lines = (result.stderr !== "" ? result.stderr : result.stdout).split(eolRegex);
    if (lines[lines.length - 1] === "") lines.pop();
    const message = lines.join("\n");
    return { kind: "error", status: message !== "" ? message : GIT_QUERY_FAILED_MESSAGE };
  }

  private async spawnGit<T>(
    args: string[],
    repo: string,
    successValue: { (stdout: string, stdoutBytes: Buffer): T },
    errorValue: T,
    signal?: AbortSignal
  ): Promise<T> {
    const result = await this.spawnGitProcess(args, repo, signal);
    return successfulGitRead(result) ? successValue(result.stdout, result.stdoutBytes) : errorValue;
  }

  private spawnGitChild(args: string[], repo: string) {
    return cp.spawn(this.gitPath, args, { cwd: repo, env: { ...process.env, LC_ALL: "C" } });
  }

  private spawnGitProcess(
    args: string[],
    repo: string,
    signal?: AbortSignal,
    decodeStdout = true
  ): Promise<GitProcessResult> {
    return new Promise((resolve) => {
      const cancelled = () => resolve({ kind: "error", error: new Error("Git read cancelled.") });
      if (signal?.aborted) return cancelled();
      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let err = false;
      const cmd = this.spawnGitChild(args, repo);
      const abort = () => {
        cmd.kill();
        cancelled();
      };
      signal?.addEventListener("abort", abort, { once: true });
      cmd.stdout.on("data", (d: string | Buffer) => {
        stdoutChunks.push(Buffer.from(d));
      });
      cmd.stderr.on("data", (d: string | Buffer) => {
        stderrChunks.push(Buffer.from(d));
      });
      cmd.on("error", (e: Error) => {
        signal?.removeEventListener("abort", abort);
        resolve({ kind: "error", error: e });
        err = true;
      });
      cmd.on("close", (code: number | null) => {
        signal?.removeEventListener("abort", abort);
        if (err) return;
        if (signal?.aborted) return cancelled();
        const bytes = Buffer.concat(stdoutChunks);
        try {
          resolve({
            kind: "exit",
            code,
            stdout: decodeStdout
              ? signal === undefined
                ? bytes.toString()
                : strictUtf8.decode(bytes)
              : "",
            stdoutBytes: bytes,
            stderr: Buffer.concat(stderrChunks).toString()
          });
        } catch (error) {
          resolve({ kind: "error", error: error as Error });
        }
      });
    });
  }
}
