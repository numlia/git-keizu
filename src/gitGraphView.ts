import * as crypto from "node:crypto";
import { homedir } from "node:os";
import * as path from "node:path";

import * as vscode from "vscode";

import { AvatarManager } from "./avatarManager";
import { getConfig } from "./config";
import { COMMIT_ORDER_FLAGS, DataSource, REFS_TAGS_PREFIX } from "./dataSource";
import { encodeDiffDocUri, encodeEmptyDiffDocUri } from "./diffDocProvider";
import { ExtensionState } from "./extensionState";
import { historicalImageUri } from "./historicalImageFileSystem";
import { getLocale, loadWebviewMessages, t as hostT } from "./i18n";
import { isSafeGitRefArgument, isSafeRemoteName } from "./refValidation";
import { RepoFileWatcher } from "./repoFileWatcher";
import { RepoManager } from "./repoManager";
import type { SavedDiffFileSystem } from "./savedDiffFileSystem";
import {
  type CheckoutBranchResult,
  type EntryKey,
  type FileGraphQuery,
  type FileHistoryEntry,
  type FileResolution,
  type GitCommandStatus,
  GitFileChangeType,
  GitKeizuViewState,
  GitRepoSet,
  MAX_COMMIT_LOAD_COUNT,
  MIN_COMMIT_LOAD_COUNT,
  normalizeCommitLoadCount,
  type ProbeInput,
  type ProbeResult,
  projectHistoryDepth,
  type RequestCancelHistorySearch,
  type RequestLoadBranches,
  RequestMessage,
  type RequestNextHistorySearch,
  type RequestPush,
  type RequestPushTag,
  type RequestStartHistorySearch,
  type RequestVerifyHistorySearch,
  type ResponseCheckoutBranch,
  ResponseMessage,
  type ResponsePush,
  type ResponsePushTag,
  sameEntryKey,
  type SearchOwner,
  UNCOMMITTED_CHANGES_HASH,
  type WorktreeFile,
  type WorktreeHistoryEvent,
  type WorktreeHistoryRequest,
  WorktreePathViewState
} from "./types";
import {
  abbrevCommit,
  copyToClipboard,
  getPathFromUri,
  isValidCommitHash,
  openFile
} from "./utils";
import { windowsDriveDirectories } from "./worktreePath";

const CONFIG_SECTION = "git-keizu";
const CSS_COLOR_VAR_PREFIX = "--git-keizu-color";
const DEFAULT_PUSH_REMOTE = "origin";
const INVALID_REF_NAME_MESSAGE = "Invalid ref name.";
const MISSING_BRANCH_NAME_MESSAGE = "Branch name is required to delete the branch.";
const BRANCH_ALREADY_EXISTS_MESSAGE = "A branch with this name already exists.";
const INVALID_REMOTE_NAME_MESSAGE = "Invalid remote name.";
const REMOTE_LOOKUP_FAILED_MESSAGE = "Unable to read the remotes of this repository.";
const UNREGISTERED_REMOTE_MESSAGE = "The selected remote is not registered in this repository.";

interface GitExtensionExports {
  enabled: boolean;
  getAPI(version: 1): {
    getRepository(uri: vscode.Uri): { rootUri: vscode.Uri } | null;
  };
}

function validSearchStart(request: RequestStartHistorySearch): boolean {
  return (
    Number.isSafeInteger(request.skip) &&
    request.skip >= 0 &&
    request.skip < Number.MAX_SAFE_INTEGER &&
    typeof request.snapshot === "string" &&
    request.snapshot !== "" &&
    typeof request.showRemoteBranches === "boolean" &&
    Object.prototype.hasOwnProperty.call(COMMIT_ORDER_FLAGS, request.commitOrdering) &&
    Array.isArray(request.branches) &&
    request.branches.every(
      (branch) =>
        typeof branch === "string" &&
        branch !== "" &&
        !branch.startsWith("-") &&
        !branch.includes("\0")
    ) &&
    Array.isArray(request.authors) &&
    request.authors.every((author) => typeof author === "string" && !author.includes("\0"))
  );
}

function currentWorktreePathViewState(): WorktreePathViewState {
  return {
    template: getConfig().worktreePathTemplate(),
    homeDir: homedir(),
    platform: process.platform === "win32" ? "win32" : "posix",
    cwd: process.cwd(),
    driveCwd: windowsDriveDirectories(process.env)
  };
}

interface WorktreeLaunch {
  releaseFocus?: () => void;
  id: string;
  controller: AbortController;
  phase:
    | "resolving"
    | "opening"
    | "bound"
    | "walking"
    | "entries"
    | "probing"
    | "found"
    | "applying"
    | "ready"
    | "ended";
  file?: WorktreeFile;
  key?: EntryKey;
  entries?: FileHistoryEntry[] | null;
  serial: number;
  pagedDepth?: number;
  proof?: { found: Extract<ProbeResult, { kind: "found" }>; depth: number };
}

function validFileProbe(
  input: ProbeInput,
  file: WorktreeFile,
  activeStarts: readonly string[]
): boolean {
  const query = input?.query;
  if (!query || query.repo !== file.repo || !Array.isArray(query.extraStarts)) return false;
  const allowed = new Set(activeStarts);
  if (file.branchRef === null) allowed.add(file.originHash);
  const prefix = input.prefix;
  return (
    Number.isSafeInteger(input.depth) &&
    input.depth >= MIN_COMMIT_LOAD_COUNT &&
    input.depth <= MAX_COMMIT_LOAD_COUNT &&
    typeof query.showRemoteBranches === "boolean" &&
    Object.prototype.hasOwnProperty.call(COMMIT_ORDER_FLAGS, query.commitOrdering) &&
    Array.isArray(query.branches) &&
    query.branches.every((branch) => typeof branch === "string") &&
    Array.isArray(query.authors) &&
    query.authors.every((author) => typeof author === "string" && !author.includes("\0")) &&
    query.extraStarts.every((start) => allowed.has(start)) &&
    query.extraStarts.length === new Set(query.extraStarts).size &&
    ((prefix === null && input.appliedRows === null) ||
      (prefix?.kind === "verified" &&
        typeof prefix.snapshot === "string" &&
        Array.isArray(prefix.hashes) &&
        prefix.hashes.length <= input.depth &&
        input.appliedRows?.kind === "verified" &&
        typeof input.appliedRows.snapshot === "string"))
  );
}

function worktreeResourcePath(resource: unknown, context: vscode.ExtensionContext): string | null {
  if (!(resource instanceof vscode.Uri) || resource.query || resource.fragment) return null;
  if (resource.scheme === "file") return path.isAbsolute(resource.fsPath) ? resource.fsPath : null;
  if (
    resource.scheme !== "vscode-remote" ||
    !resource.authority ||
    !vscode.env.remoteName ||
    context.extension.extensionKind !== vscode.ExtensionKind.Workspace
  )
    return null;
  const roots = [
    context.extensionUri,
    vscode.workspace.workspaceFile,
    ...(vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri)
  ];
  if (
    !roots.some((root) => root?.scheme === resource.scheme && root.authority === resource.authority)
  )
    return null;
  const native = resource.with({ scheme: "file", authority: "" }).fsPath;
  return path.isAbsolute(native) && vscode.Uri.file(native).path === resource.path ? native : null;
}

function fileResolutionMessage(result: Exclude<FileResolution, { kind: "ok" }>): string {
  switch (result.kind) {
    case "absent":
      return hostT("“{0}” is absent from this worktree’s HEAD.", result.filePath);
    case "ineligible":
      return hostT("Choose a file in a Git worktree to show its history.");
    case "unborn":
      return hostT("This worktree has no HEAD commit yet.");
    case "unsupported":
      return hostT("File history requires a repository with 40-character commit IDs.");
    case "changed":
      return hostT("The worktree checkout changed. Run Show File History again.");
    case "error":
      return hostT("Unable to look up file history in this worktree.");
  }
}

export class GitKeizuView {
  public static currentPanel: GitKeizuView | undefined;
  // Opens are applied in invocation order: several SCM buttons can be pressed before their
  // registration checks resolve, and the most recently pressed repository must end up selected
  // regardless of which check finishes first.
  private static lastOpen: Promise<void> = Promise.resolve();
  // Closing the panel or starting a file-menu command supersedes older queued SCM opens.
  private static openGeneration = 0;
  private static launch?: WorktreeLaunch;

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionPath: string;
  private readonly avatarManager: AvatarManager;
  private readonly dataSource: DataSource;
  private readonly extensionState: ExtensionState;
  private readonly repoFileWatcher: RepoFileWatcher;
  private readonly repoManager: RepoManager;
  private readonly savedDiffs: SavedDiffFileSystem;
  private readonly retainContextWhenHidden: boolean;
  private disposables: vscode.Disposable[] = [];
  private isGraphViewLoaded: boolean = false;
  private isPanelVisible: boolean = true;
  // The retained webview keeps the config and repo set it was rendered with; these flags record
  // what changed since then so a reveal can decide between a soft refresh and a full rebuild.
  private configChangedSinceRender: boolean = false;
  private reposChangedWhileHidden: boolean = false;
  private currentRepo: string | null = null;
  private viewId?: string;
  private historyReady = false;
  private historyLoadIncrement = MIN_COMMIT_LOAD_COUNT;
  private selection?: RequestLoadBranches;
  private watchedRepo: string | null = null;
  private activeWorktree?: { key: EntryKey; starts: string[] };
  private searchGeneration = 0;
  private search?: {
    owner: SearchOwner;
    scan: ReturnType<DataSource["createHistorySearch"]>;
    snapshot: string;
    showRemoteBranches: boolean;
    lastRequest: number;
    pending: boolean;
  };

  public static async showFileHistory(
    getResource: () => unknown,
    context: vscode.ExtensionContext,
    dataSource: DataSource,
    extensionState: ExtensionState,
    avatarManager: AvatarManager,
    repoManager: RepoManager,
    savedDiffs: SavedDiffFileSystem
  ): Promise<void> {
    GitKeizuView.revokeLaunch();
    GitKeizuView.invalidateOpenQueue();
    const launch: WorktreeLaunch = {
      id: crypto.randomUUID(),
      controller: new AbortController(),
      serial: 0,
      phase: "resolving"
    };
    GitKeizuView.launch = launch;
    const owner = () => GitKeizuView.launch === launch;
    GitKeizuView.currentPanel?.armLaunch(launch);
    const initialEditor = vscode.window.activeTextEditor;
    const tabs = vscode.window.tabGroups;
    const initialTab = tabs.activeTabGroup.activeTab;
    const interrupt = () => {
      if (owner() && launch.phase === "resolving") GitKeizuView.revokeLaunch();
    };
    const checkTab = () => {
      if (tabs.activeTabGroup.activeTab !== initialTab) interrupt();
    };
    const listeners = [
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (editor !== initialEditor) interrupt();
      }),
      tabs.onDidChangeTabs(checkTab),
      tabs.onDidChangeTabGroups(checkTab),
      vscode.window.onDidChangeWindowState((state) => {
        if (!state.focused) interrupt();
      })
    ];
    const release = () => {
      for (const listener of listeners.splice(0)) listener.dispose();
    };
    launch.controller.signal.addEventListener("abort", release, { once: true });
    const fail = (result: Exclude<FileResolution, { kind: "ok" }>) => {
      if (!owner()) return;
      GitKeizuView.revokeLaunch();
      void vscode.window.showInformationMessage(fileResolutionMessage(result));
    };
    try {
      const native = worktreeResourcePath(getResource(), context);
      // A sidebar can take focus without changing the active editor, tab, or window.
      // Hold an observable workbench focus owner until the panel can take over.
      if (native !== null) {
        const progress = vscode.window.createQuickPick();
        progress.placeholder = hostT("Looking up file history…");
        progress.busy = true;
        progress.ignoreFocusOut = false;
        const releaseFocus = () => {
          launch.releaseFocus = undefined;
          launch.controller.signal.removeEventListener("abort", releaseFocus);
          progress.dispose();
        };
        launch.releaseFocus = releaseFocus;
        progress.onDidHide(() => {
          if (owner() && launch.releaseFocus === releaseFocus) GitKeizuView.revokeLaunch();
        });
        launch.controller.signal.addEventListener("abort", releaseFocus, { once: true });
        progress.show();
      }
      const result =
        native === null
          ? { kind: "ineligible" as const }
          : await dataSource.resolveWorktreeFile(native, launch.controller.signal);
      if (!owner()) return;
      if (result.kind !== "ok") {
        fail(result);
        return;
      }
      const root = vscode.Uri.file(result.file.repo);
      if (getPathFromUri(root) !== result.file.repo) {
        fail({ kind: "ineligible" });
        return;
      }
      await repoManager.registerRepoFromUri(root, launch.controller.signal);
      if (!owner()) return;
      if (!Object.prototype.hasOwnProperty.call(repoManager.getRepos(), result.file.repo)) {
        fail({ kind: "error" });
        return;
      }
      // From here the active tab/editor transition belongs to our synchronous reveal.
      launch.phase = "opening";
      launch.file = result.file;
      release();
      const panel = GitKeizuView.currentPanel;
      if (panel) {
        if (!panel.panel.visible) panel.panel.reveal(initialEditor?.viewColumn, true);
        if (panel.isPanelVisible && panel.panel.visible) panel.deliverLaunch();
      } else {
        GitKeizuView.createPanel(
          context.extensionPath,
          dataSource,
          extensionState,
          avatarManager,
          repoManager,
          savedDiffs,
          initialEditor?.viewColumn,
          true
        );
      }
    } catch {
      fail({ kind: "error" });
    } finally {
      release();
      launch.controller.signal.removeEventListener("abort", release);
    }
  }

  private static revokeLaunch(): void {
    const launch = GitKeizuView.launch;
    if (!launch) return;
    GitKeizuView.launch = undefined;
    launch.controller.abort();
    if (launch.key)
      GitKeizuView.currentPanel?.sendMessage({ command: "revokeWorktreeHistory", ...launch.key });
  }

  private armLaunch(launch: WorktreeLaunch): void {
    if (this.historyReady && this.viewId && this.panel.visible) {
      this.sendMessage({
        command: "armWorktreeHistory",
        invocationId: launch.id,
        viewId: this.viewId
      });
    }
  }

  private deliverLaunch(refresh = false): boolean {
    const launch = GitKeizuView.launch;
    if (
      !launch ||
      launch.phase !== "opening" ||
      !launch.file ||
      !this.historyReady ||
      !this.viewId ||
      !this.panel.visible
    )
      return false;
    const key = {
      invocationId: launch.id,
      viewId: this.viewId,
      repo: launch.file.repo,
      originHash: launch.file.originHash
    };
    // A retained document can miss the launch while hidden and still hold an older arm.
    // Bind the visible document to this invocation before it receives the captured file.
    this.armLaunch(launch);
    launch.key = key;
    launch.phase = "bound";
    launch.releaseFocus?.();
    this.panel.reveal(this.panel.viewColumn);
    const focusListener = vscode.window.onDidChangeWindowState((state) => {
      if (!state.focused && GitKeizuView.launch === launch)
        this.sendMessage({ command: "worktreeHistoryFocusLost", ...key });
    });
    launch.controller.signal.addEventListener("abort", () => focusListener.dispose(), {
      once: true
    });
    this.sendMessage({
      command: "beginWorktreeHistory",
      ...key,
      focusGraph: true,
      file: launch.file,
      ...(refresh ? { refresh: true } : {})
    });
    return true;
  }

  private async handleWorktreeHistory(msg: WorktreeHistoryRequest): Promise<void> {
    if (!this.viewId || msg.viewId !== this.viewId) return;
    const launch = GitKeizuView.launch;
    if (msg.command === "fileHistoryViewReady") {
      this.historyReady = true;
      if (launch?.phase === "resolving") this.armLaunch(launch);
      this.deliverLaunch();
      return;
    }
    if (msg.command === "worktreeHistoryViewAction") {
      if (launch?.id === msg.invocationId) GitKeizuView.revokeLaunch();
      if (msg.action === "leave" && this.activeWorktree?.key.invocationId === msg.invocationId)
        this.activeWorktree = undefined;
      return;
    }
    if (!launch?.key || !launch.file || !sameEntryKey(msg, launch.key)) return;
    const { key, file } = launch;
    if (msg.command === "finishWorktreeHistory") {
      if (msg.outcome === "selected") {
        const loaded = msg.loaded && !!launch.entries?.length;
        if (
          !loaded &&
          launch.phase !== "ready" &&
          (launch.phase !== "entries" || launch.serial !== 0)
        )
          return;
        const starts =
          !loaded && launch.proof
            ? launch.proof.found.query.extraStarts
            : this.worktreeStarts(file.repo);
        this.activeWorktree = { key, starts };
      }
      GitKeizuView.launch = undefined;
      launch.controller.abort();
      return;
    }
    if (msg.command === "probeWorktreeHistory" || msg.command === "applyWorktreeHistory") {
      if (msg.serial !== launch.serial + 1 || !Number.isSafeInteger(msg.serial)) return;
      if (msg.command === "probeWorktreeHistory") {
        if (launch.phase !== "entries" || !launch.entries?.length) return;
        if (!validFileProbe(msg.input, file, this.worktreeStarts(file.repo))) {
          launch.serial = msg.serial;
          launch.phase = "ended";
          this.sendMessage({
            command: "worktreeHistoryProbe",
            ...key,
            serial: msg.serial,
            result: { kind: "error" }
          });
          return;
        }
        launch.serial = msg.serial;
        launch.phase = "probing";
        let result: ProbeResult;
        try {
          result = await this.dataSource.probeFileHistory(
            msg.input,
            new Set(launch.entries.map((entry) => entry.hash)),
            launch.controller.signal
          );
        } catch {
          result = { kind: "error" };
        }
        if (GitKeizuView.launch !== launch || this.viewId !== key.viewId) return;
        if (result.kind === "found") {
          launch.proof = {
            found: result,
            depth: projectHistoryDepth(msg.input.depth, result.position, this.historyLoadIncrement)
          };
          launch.phase = "found";
        } else launch.phase = result.kind === "end" ? "entries" : "ended";
        this.sendMessage({ command: "worktreeHistoryProbe", ...key, serial: msg.serial, result });
      } else {
        const proof = launch.proof;
        if (
          (launch.phase !== "found" && launch.phase !== "ready") ||
          !proof ||
          msg.proofId !== proof.found.proofId
        )
          return;
        launch.serial = msg.serial;
        if (
          !Number.isSafeInteger(msg.depth) ||
          (msg.depth !== proof.depth && msg.depth !== Math.max(proof.depth, launch.pagedDepth ?? 0))
        ) {
          launch.phase = "ended";
          this.sendMessage({
            command: "worktreeHistoryGraph",
            ...key,
            serial: msg.serial,
            proofId: msg.proofId,
            result: { kind: "error" }
          });
          return;
        }
        launch.phase = "applying";
        const result = await this.stageFileGraph(
          proof.found.query,
          msg.proofId,
          msg.depth,
          launch.controller.signal
        );
        if (GitKeizuView.launch !== launch || this.viewId !== key.viewId) return;
        launch.phase = result.kind === "ready" ? "ready" : "ended";
        this.sendMessage({
          command: "worktreeHistoryGraph",
          ...key,
          serial: msg.serial,
          proofId: msg.proofId,
          result
        });
      }
      return;
    }
    if (launch.phase !== "bound") return;
    launch.phase = "walking";
    let entries: FileHistoryEntry[] | null;
    try {
      entries = await this.dataSource.getFileHistory(
        file.repo,
        file.originHash,
        file.filePath,
        launch.controller.signal,
        "worktree"
      );
    } catch {
      entries = null;
    }
    if (GitKeizuView.launch !== launch || this.viewId !== key.viewId) return;
    launch.entries = entries;
    launch.phase = "entries";
    this.sendMessage({
      command: "worktreeHistoryEntries",
      ...key,
      entries
    });
  }

  private worktreeStarts(repo: string): string[] {
    return this.activeWorktree?.key.repo === repo ? this.activeWorktree.starts : [];
  }

  private allowsWorktreeStarts(repo: string, starts?: string[]): boolean {
    if (starts === undefined) return true;
    if (!Array.isArray(starts)) return false;
    const approved = this.worktreeStarts(repo);
    return (
      starts.length === 0 ||
      (starts.length === approved.length && starts.every((start, i) => start === approved[i]))
    );
  }

  private async stageFileGraph(
    query: FileGraphQuery,
    proofId: string,
    depth: number,
    signal: AbortSignal
  ): Promise<Extract<WorktreeHistoryEvent, { command: "worktreeHistoryGraph" }>["result"]> {
    try {
      const branches = await this.dataSource.getBranches(
        query.repo,
        query.showRemoteBranches,
        signal
      );
      if (signal.aborted) return { kind: "cancelled" };
      if (branches.error) return { kind: "error" };
      if (query.branches.some((branch) => !branches.branches.includes(branch)))
        return { kind: "changed" };
      const result = await this.dataSource.materializeFileHistory(proofId, depth, signal);
      return result.kind === "ready"
        ? { ...result, branches: { branches: branches.branches, head: branches.head } }
        : result;
    } catch {
      return { kind: signal.aborted ? "cancelled" : "error" };
    }
  }

  public static createOrShow(
    extensionPath: string,
    dataSource: DataSource,
    extensionState: ExtensionState,
    avatarManager: AvatarManager,
    repoManager: RepoManager,
    savedDiffs: SavedDiffFileSystem,
    rootUri?: vscode.Uri
  ): Promise<void> {
    GitKeizuView.revokeLaunch();
    const previousOpen = GitKeizuView.lastOpen;
    const currentOpen = GitKeizuView.open(
      previousOpen,
      extensionPath,
      dataSource,
      extensionState,
      avatarManager,
      repoManager,
      savedDiffs,
      rootUri
    );
    GitKeizuView.lastOpen = GitKeizuView.settled(previousOpen, currentOpen);
    return currentOpen;
  }

  private static invalidateOpenQueue(): void {
    GitKeizuView.openGeneration++;
    GitKeizuView.lastOpen = Promise.resolve();
  }

  // The queue link must cover the predecessor as well as this open: an open that fails
  // registration never waits for its predecessor itself, and a later open must not skip that
  // predecessor because of it. The failure is already delivered to the caller of that open.
  private static async settled(
    previousOpen: Promise<void>,
    currentOpen: Promise<void>
  ): Promise<void> {
    await previousOpen;
    try {
      await currentOpen;
    } catch {
      // Reported to the caller of that open.
    }
  }

  private static async open(
    previousOpen: Promise<void>,
    extensionPath: string,
    dataSource: DataSource,
    extensionState: ExtensionState,
    avatarManager: AvatarManager,
    repoManager: RepoManager,
    savedDiffs: SavedDiffFileSystem,
    rootUri?: vscode.Uri
  ): Promise<void> {
    const column = vscode.window.activeTextEditor
      ? vscode.window.activeTextEditor.viewColumn
      : undefined;
    const generation = GitKeizuView.openGeneration;

    const repo = rootUri && getPathFromUri(rootUri);
    if (rootUri !== undefined) {
      // The first render reads the registered repo set, so the SCM repo must be registered
      // before the panel exists; otherwise a workspace whose root is not a repo gets the
      // "unable to load" page.
      await repoManager.registerRepoFromUri(rootUri);
      await previousOpen;
    }

    if (generation !== GitKeizuView.openGeneration) {
      return;
    }

    const panel = GitKeizuView.currentPanel;
    if (panel && rootUri && repo !== undefined && !(repo in repoManager.getRepos())) {
      await repoManager.registerRepoFromUri(rootUri);
      if (generation !== GitKeizuView.openGeneration || panel !== GitKeizuView.currentPanel) return;
    }
    if (repo !== undefined) extensionState.setLastActiveRepo(repo);
    if (panel) {
      panel.panel.reveal(column);
      if (repo !== undefined) panel.sendMessage({ command: "selectRepo", repo });
      return;
    }

    GitKeizuView.createPanel(
      extensionPath,
      dataSource,
      extensionState,
      avatarManager,
      repoManager,
      savedDiffs,
      column
    );
  }

  private static createPanel(
    extensionPath: string,
    dataSource: DataSource,
    extensionState: ExtensionState,
    avatarManager: AvatarManager,
    repoManager: RepoManager,
    savedDiffs: SavedDiffFileSystem,
    column: vscode.ViewColumn | undefined,
    preserveFocus = false
  ): void {
    // The panel option is fixed at creation, so the same value must drive the re-show behaviour.
    const retainContextWhenHidden = getConfig().retainContextWhenHidden();
    const panel = vscode.window.createWebviewPanel(
      "git-keizu",
      "Git Keizu",
      preserveFocus
        ? { viewColumn: column ?? vscode.ViewColumn.One, preserveFocus }
        : (column ?? vscode.ViewColumn.One),
      {
        enableScripts: true,
        retainContextWhenHidden: retainContextWhenHidden,
        localResourceRoots: [
          vscode.Uri.file(path.join(extensionPath, "media")),
          vscode.Uri.file(path.join(extensionPath, "out"))
        ]
      }
    );

    GitKeizuView.currentPanel = new GitKeizuView(
      panel,
      extensionPath,
      dataSource,
      extensionState,
      avatarManager,
      repoManager,
      savedDiffs,
      retainContextWhenHidden
    );
  }

  private constructor(
    panel: vscode.WebviewPanel,
    extensionPath: string,
    dataSource: DataSource,
    extensionState: ExtensionState,
    avatarManager: AvatarManager,
    repoManager: RepoManager,
    savedDiffs: SavedDiffFileSystem,
    retainContextWhenHidden: boolean
  ) {
    this.panel = panel;
    this.extensionPath = extensionPath;
    this.retainContextWhenHidden = retainContextWhenHidden;
    this.avatarManager = avatarManager;
    this.dataSource = dataSource;
    this.extensionState = extensionState;
    this.repoManager = repoManager;
    this.savedDiffs = savedDiffs;
    this.avatarManager.registerView(this);

    panel.iconPath =
      getConfig().tabIconColourTheme() === "colour"
        ? this.getUri("resources", "webview-icon.svg")
        : {
            light: this.getUri("resources", "webview-icon-light.svg"),
            dark: this.getUri("resources", "webview-icon-dark.svg")
          };

    this.update();
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    this.panel.onDidChangeViewState(
      () => {
        const launch = GitKeizuView.launch;
        if (!this.panel.active && launch?.key && launch.key.viewId === this.viewId)
          this.sendMessage({ command: "worktreeHistoryFocusLost", ...launch.key });
        if (this.panel.visible !== this.isPanelVisible) {
          if (this.panel.visible) {
            if (this.canReuseRetainedWebview()) {
              this.refreshRetainedWebview();
            } else {
              this.update();
            }
          } else {
            if (!this.retainContextWhenHidden) this.invalidateSearchView();
            this.currentRepo = null;
            this.selection = undefined;
            this.watchedRepo = null;
            this.repoFileWatcher.stop();
          }
          this.isPanelVisible = this.panel.visible;
        }
      },
      null,
      this.disposables
    );

    vscode.workspace.onDidChangeConfiguration(
      (event) => {
        if (
          this.panel.visible &&
          (event.affectsConfiguration("git-keizu.dateType") ||
            event.affectsConfiguration("git-keizu.dateFormat"))
        ) {
          void this.update();
          return;
        }
        if (event.affectsConfiguration(CONFIG_SECTION)) {
          this.configChangedSinceRender = true;
        }
        if (
          this.panel.visible &&
          event.affectsConfiguration("git-keizu.repository.commits.order")
        ) {
          this.sendMessage({
            command: "setCommitOrdering",
            ordering: getConfig().commitOrdering()
          });
        }
      },
      null,
      this.disposables
    );

    this.repoFileWatcher = new RepoFileWatcher(() => {
      if (this.panel.visible) {
        this.sendMessage({ command: "refresh" });
      }
    });
    this.repoManager.registerViewCallback((repos: GitRepoSet, numRepos: number) => {
      if (this.search && !Object.prototype.hasOwnProperty.call(repos, this.search.owner.repo)) {
        this.cancelSearch();
      }
      if (!this.panel.visible) {
        this.reposChangedWhileHidden = true;
        return;
      }
      if (this.isGraphViewStale(numRepos)) {
        this.update();
      } else {
        this.respondLoadRepos(repos);
      }
    });

    this.panel.webview.onDidReceiveMessage(
      async (msg: RequestMessage) => {
        if (msg.command === "getPushTagRemotes") {
          // The webview waits for this reply, so an unavailable target is answered with
          // `remotes: null` instead of being dropped by the guards below.
          let remotes: string[] | null = null;
          if (this.dataSource !== null && this.hasTagRepository(msg.repo)) {
            this.repoFileWatcher.mute();
            try {
              remotes = await this.dataSource.getTagPushRemotes(msg.repo);
            } catch {
              // A thrown read is reported like a failed one.
            } finally {
              this.repoFileWatcher.unmute();
            }
          }
          this.sendMessage({
            command: "getPushTagRemotes",
            repo: echoedString(msg.repo),
            tagName: echoedString(msg.tagName),
            requestId: echoedString(msg.requestId),
            remotes
          });
          return;
        }
        if (msg.command === "pushTag") {
          this.sendMessage(await this.resolvePushTag(msg));
          return;
        }
        if (this.dataSource === null) return;
        switch (msg.command) {
          case "fileHistoryViewReady":
          case "worktreeHistoryApplied":
          case "probeWorktreeHistory":
          case "applyWorktreeHistory":
          case "finishWorktreeHistory":
          case "worktreeHistoryViewAction":
            await this.handleWorktreeHistory(msg);
            return;
          case "startHistorySearch":
          case "nextHistorySearch":
          case "verifyHistorySearch":
          case "cancelHistorySearch":
            await this.handleHistorySearch(msg);
            return;
        }
        if (msg.command !== "copyToClipboard" && msg.command !== "loadRepos" && "repo" in msg) {
          const repos = this.repoManager.getRepos();
          const isImageDiff = msg.command === "viewDiff" && msg.image === true;
          const isRegistered = isImageDiff
            ? Object.prototype.hasOwnProperty.call(repos, msg.repo)
            : msg.repo in repos;
          if (!isRegistered) {
            if (isImageDiff) this.sendMessage({ command: "viewDiff", success: false });
            return;
          }
        }
        this.repoFileWatcher.mute();
        try {
          switch (msg.command) {
            case "addTag":
              this.sendMessage({
                command: "addTag",
                status: await this.dataSource.addTag(
                  msg.repo,
                  msg.tagName,
                  msg.commitHash,
                  msg.lightweight,
                  msg.message
                )
              });
              break;
            case "fetchAvatar":
              this.avatarManager.fetchAvatarImage(msg.email, msg.repo, msg.commits);
              break;
            case "fileHistory":
              if (
                this.viewId &&
                msg.viewId === this.viewId &&
                Number.isSafeInteger(msg.requestId) &&
                msg.requestId > 0
              ) {
                const entries = await this.dataSource.getFileHistory(
                  msg.repo,
                  msg.anchorHash,
                  msg.filePath
                );
                if (msg.viewId === this.viewId) this.sendMessage({ ...msg, entries });
              }
              break;
            case "checkoutBranch": {
              const checkoutResult = await this.dataSource.checkoutBranch(
                msg.repo,
                msg.branchName,
                msg.remoteBranch
              );
              this.sendMessage(buildCheckoutBranchResponse(checkoutResult));
              break;
            }
            case "checkoutCommit":
              this.sendMessage({
                command: "checkoutCommit",
                status: await this.dataSource.checkoutCommit(msg.repo, msg.commitHash)
              });
              break;
            case "cherrypickCommit":
              this.sendMessage({
                command: "cherrypickCommit",
                status: await this.dataSource.cherrypickCommit(
                  msg.repo,
                  msg.commitHash,
                  msg.parentIndex,
                  msg.recordOrigin,
                  msg.noCommit
                )
              });
              break;
            case "commitDetails":
              this.sendMessage({
                command: "commitDetails",
                ...(msg.searchKey ? { searchKey: msg.searchKey } : {}),
                commitDetails:
                  msg.commitHash === UNCOMMITTED_CHANGES_HASH
                    ? await this.dataSource.getUncommittedDetails(msg.repo)
                    : await this.dataSource.commitDetails(
                        msg.repo,
                        msg.commitHash,
                        msg.hasParents,
                        msg.isStash
                      )
              });
              break;
            case "compareCommits":
              this.sendMessage({
                command: "compareCommits",
                requestId: msg.requestId,
                fileChanges: await this.dataSource.getCommitComparison(
                  msg.repo,
                  msg.fromHash,
                  msg.toHash
                ),
                fromHash: msg.fromHash,
                toHash: msg.toHash
              });
              break;
            case "copyToClipboard":
              this.sendMessage({
                command: "copyToClipboard",
                type: msg.type,
                success: await copyToClipboard(msg.data)
              });
              break;
            case "createBranch": {
              const createStatus = await this.dataSource.createBranch(
                msg.repo,
                msg.branchName,
                msg.commitHash
              );
              let status: GitCommandStatus = createStatus;
              if (createStatus === null && msg.checkout) {
                const checkoutStatus = describeCheckoutResult(
                  await this.dataSource.checkoutBranch(msg.repo, msg.branchName, null)
                );
                if (checkoutStatus !== null) {
                  status = `Branch '${msg.branchName}' was created, but checkout failed: ${checkoutStatus}`;
                }
              }
              this.sendMessage({ command: "createBranch", status });
              break;
            }
            case "deleteBranch": {
              const localStatus = await this.dataSource.deleteBranch(
                msg.repo,
                msg.branchName,
                msg.forceDelete
              );
              this.sendMessage({
                command: "deleteBranch",
                status: localStatus
              });
              if (localStatus === null && msg.deleteOnRemotes.length > 0) {
                await this.deleteRemoteBranches(msg.repo, msg.branchName, msg.deleteOnRemotes);
              }
              break;
            }
            case "deleteRemoteBranch":
              this.sendMessage({
                command: "deleteRemoteBranch",
                status: await this.dataSource.deleteRemoteBranch(
                  msg.repo,
                  msg.remoteName,
                  msg.branchName
                )
              });
              break;
            case "deleteTag":
              this.sendMessage({
                command: "deleteTag",
                status: await this.dataSource.deleteTag(msg.repo, msg.tagName)
              });
              break;
            case "loadBranchCleanup":
              if (Number.isSafeInteger(msg.requestId) && msg.requestId > 0) {
                this.sendMessage({
                  command: "loadBranchCleanup",
                  repo: msg.repo,
                  requestId: msg.requestId,
                  result: await this.dataSource.getBranchCleanup(msg.repo, msg.compareBranch)
                });
              }
              break;
            case "loadBranches":
              await this.loadBranches(msg);
              break;
            case "loadCommits": {
              const ownsStarts = () =>
                this.allowsWorktreeStarts(msg.repo, msg.extraStarts) &&
                (!msg.extraStarts?.length ||
                  (!!msg.worktreeOwner &&
                    !!this.activeWorktree &&
                    sameEntryKey(msg.worktreeOwner, this.activeWorktree.key)));
              if (!ownsStarts()) break;
              const launch = GitKeizuView.launch;
              if (
                launch?.key?.repo === msg.repo &&
                launch.key.viewId === this.viewId &&
                Number.isSafeInteger(msg.maxCommits) &&
                msg.maxCommits <= MAX_COMMIT_LOAD_COUNT
              ) {
                launch.pagedDepth = Math.max(launch.pagedDepth ?? 0, msg.maxCommits);
              }
              if (msg.pageToken !== undefined) {
                const page = await this.dataSource.getNextHistoryPage(msg);
                if (!ownsStarts()) break;
                if (page !== undefined) {
                  this.sendMessage(page);
                  break;
                }
              }
              this.sendMessage({
                command: "loadCommits",
                requestId: msg.requestId,
                ...(await this.dataSource.getCommits(
                  msg.repo,
                  msg.branches,
                  normalizeCommitLoadCount(msg.maxCommits, MIN_COMMIT_LOAD_COUNT),
                  msg.showRemoteBranches,
                  msg.authors,
                  msg.commitOrdering,
                  ...(msg.extraStarts?.length ? [msg.extraStarts] : [])
                )),
                hard: msg.hard
              });
              break;
            }
            case "loadRepos":
              if (!msg.check || !(await this.repoManager.checkReposExist())) {
                // If not required to check repos, or no changes were found when checking, respond with repos
                this.respondLoadRepos(this.repoManager.getRepos());
              }
              break;
            case "mergeBranch":
              this.sendMessage({
                command: "mergeBranch",
                status: await this.dataSource.mergeBranch(
                  msg.repo,
                  msg.branchName,
                  msg.createNewCommit,
                  msg.squash,
                  msg.noCommit
                )
              });
              break;
            case "mergeCommit":
              this.sendMessage({
                command: "mergeCommit",
                status: await this.dataSource.mergeCommit(
                  msg.repo,
                  msg.commitHash,
                  msg.createNewCommit,
                  msg.squash,
                  msg.noCommit
                )
              });
              break;
            case "rebaseBranch":
              this.sendMessage({
                command: "rebaseBranch",
                status: await this.dataSource.rebaseBranch(msg.repo, msg.branchName)
              });
              break;
            case "pull":
              this.sendMessage({
                command: "pull",
                status: await this.dataSource.pull(msg.repo)
              });
              break;
            case "push":
              this.sendMessage(await this.resolvePush(msg));
              break;
            case "renameBranch":
              this.sendMessage({
                command: "renameBranch",
                status: await this.dataSource.renameBranch(
                  msg.repo,
                  msg.oldName,
                  msg.newName,
                  msg.updateUpstream
                )
              });
              break;
            case "resetToCommit":
              this.sendMessage({
                command: "resetToCommit",
                status: await this.dataSource.resetToCommit(msg.repo, msg.commitHash, msg.resetMode)
              });
              break;
            case "revertCommit":
              this.sendMessage({
                command: "revertCommit",
                status: await this.dataSource.revertCommit(
                  msg.repo,
                  msg.commitHash,
                  msg.parentIndex
                )
              });
              break;
            case "applyStash":
              this.sendMessage({
                command: "applyStash",
                status: await this.dataSource.applyStash(msg.repo, msg.selector, msg.reinstateIndex)
              });
              break;
            case "popStash":
              this.sendMessage({
                command: "popStash",
                status: await this.dataSource.popStash(msg.repo, msg.selector, msg.reinstateIndex)
              });
              break;
            case "dropStash":
              this.sendMessage({
                command: "dropStash",
                status: await this.dataSource.dropStash(msg.repo, msg.selector)
              });
              break;
            case "branchFromStash":
              this.sendMessage({
                command: "branchFromStash",
                status: await this.dataSource.branchFromStash(
                  msg.repo,
                  msg.branchName,
                  msg.selector
                )
              });
              break;
            case "pushStash":
              this.sendMessage({
                command: "pushStash",
                status: await this.dataSource.pushStash(msg.repo, msg.message, msg.includeUntracked)
              });
              break;
            case "resetUncommitted":
              this.sendMessage({
                command: "resetUncommitted",
                status: await this.dataSource.resetUncommitted(msg.repo, msg.mode)
              });
              break;
            case "cleanUntrackedFiles":
              this.sendMessage({
                command: "cleanUntrackedFiles",
                status: await this.dataSource.cleanUntrackedFiles(msg.repo, msg.directories)
              });
              break;
            case "createWorktree": {
              const wtStatus = await this.dataSource.addWorktree(
                msg.repo,
                msg.path,
                msg.branchName,
                msg.commitHash
              );
              if (wtStatus === null && msg.openTerminal) {
                const terminal = vscode.window.createTerminal({
                  name: `Worktree: ${msg.branchName}`,
                  cwd: path.resolve(msg.repo, msg.path)
                });
                terminal.show();
              }
              this.sendMessage({ command: "createWorktree", status: wtStatus });
              break;
            }
            case "removeWorktree": {
              if (
                msg.deleteBranch === true &&
                (typeof msg.branchName !== "string" || msg.branchName.length === 0)
              ) {
                this.sendMessage({
                  command: "removeWorktree",
                  status: MISSING_BRANCH_NAME_MESSAGE
                });
                break;
              }
              const wtStatus = await this.dataSource.removeWorktree(msg.repo, msg.worktreePath);
              if (wtStatus !== null) {
                this.sendMessage({ command: "removeWorktree", status: wtStatus });
              } else if (msg.deleteBranch === true) {
                const branchStatus = await this.dataSource.deleteBranch(
                  msg.repo,
                  msg.branchName,
                  false
                );
                this.sendMessage({ command: "removeWorktree", status: null, branchStatus });
              } else {
                this.sendMessage({ command: "removeWorktree", status: null });
              }
              break;
            }
            case "openTerminal": {
              const terminal = vscode.window.createTerminal({
                name: msg.name,
                cwd: path.resolve(msg.repo, msg.path)
              });
              terminal.show();
              this.sendMessage({ command: "openTerminal" });
              break;
            }
            case "openWorktreeInNewWindow":
              try {
                await vscode.commands.executeCommand(
                  "vscode.openFolder",
                  vscode.Uri.file(path.resolve(msg.repo, msg.path)),
                  { forceNewWindow: true }
                );
                this.sendMessage({ command: "openWorktreeInNewWindow", status: null });
              } catch (error) {
                this.sendMessage({
                  command: "openWorktreeInNewWindow",
                  status: error instanceof Error ? error.message : String(error)
                });
              }
              break;
            case "revealWorktreeInOS":
              try {
                await vscode.commands.executeCommand(
                  "revealFileInOS",
                  vscode.Uri.file(path.resolve(msg.repo, msg.path))
                );
                this.sendMessage({ command: "revealWorktreeInOS", status: null });
              } catch (error) {
                this.sendMessage({
                  command: "revealWorktreeInOS",
                  status: error instanceof Error ? error.message : String(error)
                });
              }
              break;
            case "fetch":
              this.sendMessage({
                command: "fetch",
                status: await this.dataSource.fetch(msg.repo)
              });
              break;
            case "saveRepoState":
              this.repoManager.setRepoState(msg.repo, msg.state);
              break;
            case "viewDiff":
              this.sendMessage({
                command: "viewDiff",
                success: await this.viewDiff(
                  msg.repo,
                  msg.commitHash,
                  msg.oldFilePath,
                  msg.newFilePath,
                  msg.type,
                  msg.compareWithHash,
                  msg.image
                )
              });
              break;
            case "openFile": {
              const viewColumn = getConfig().openNewTabEditorGroup();
              const status = await openFile(
                msg.repo,
                msg.filePath,
                msg.commitHash,
                this.dataSource,
                viewColumn
              );
              this.sendMessage({ command: "openFile", status });
              break;
            }
          }
        } finally {
          this.repoFileWatcher.unmute();
        }
      },
      null,
      this.disposables
    );
  }

  private async loadBranches(msg: RequestLoadBranches): Promise<void> {
    const previous = this.selection;
    if (
      !this.viewId ||
      msg.viewId !== this.viewId ||
      !this.panel.visible ||
      !Number.isSafeInteger(msg.selectionGeneration) ||
      msg.selectionGeneration < 0 ||
      (previous &&
        (msg.selectionGeneration < previous.selectionGeneration ||
          (msg.selectionGeneration === previous.selectionGeneration && msg.repo !== previous.repo)))
    )
      return;
    this.selection = msg;
    // Once the webview selects a repository, its graph and watcher outlive the lookup.
    const current = () =>
      this.selection === msg && this.viewId === msg.viewId && this.panel.visible;
    const data = await this.dataSource.getBranches(msg.repo, msg.showRemoteBranches);
    if (!current()) return;
    const isRepo = !data.error || (await this.dataSource.isGitRepository(msg.repo));
    if (!current()) return;
    this.sendMessage({
      command: "loadBranches",
      requestId: msg.requestId,
      branches: data.branches,
      head: data.head,
      hard: msg.hard,
      ...(data.error ? { error: true as const } : {}),
      isRepo
    });
    if (this.currentRepo !== msg.repo) {
      this.currentRepo = msg.repo;
      this.extensionState.setLastActiveRepo(msg.repo);
    }
    if (this.watchedRepo === msg.repo) return;
    const roots = await this.dataSource.getRepositoryStateWatchPaths(msg.repo);
    if (!current()) return;
    this.repoFileWatcher.start(roots);
    this.watchedRepo = msg.repo;
  }

  public sendMessage(msg: ResponseMessage) {
    this.panel.webview.postMessage(msg);
  }

  private cancelSearch() {
    void this.search?.scan.close();
    this.search = undefined;
  }

  private invalidateSearchView() {
    if (this.viewId && GitKeizuView.launch?.key?.viewId === this.viewId)
      GitKeizuView.revokeLaunch();
    this.activeWorktree = undefined;
    this.selection = undefined;
    this.historyReady = false;
    this.viewId = undefined;
    this.searchGeneration = 0;
    this.cancelSearch();
  }

  private async handleHistorySearch(
    msg:
      | RequestStartHistorySearch
      | RequestNextHistorySearch
      | RequestVerifyHistorySearch
      | RequestCancelHistorySearch
  ) {
    const { viewId, repo, generation } = msg;
    if (
      !this.viewId ||
      viewId !== this.viewId ||
      !Number.isSafeInteger(generation) ||
      generation < 1
    )
      return;
    const owner = { viewId, repo, generation };
    if (msg.command === "cancelHistorySearch") {
      if (this.search?.owner.generation === generation && this.search.owner.repo === repo)
        this.cancelSearch();
      return;
    }
    const requestId = msg.requestId;
    if (
      !Number.isSafeInteger(requestId) ||
      requestId < 1 ||
      !Object.prototype.hasOwnProperty.call(this.repoManager.getRepos(), repo)
    )
      return;
    const key = { ...owner, requestId };
    if (msg.command === "startHistorySearch") {
      if (generation <= this.searchGeneration) return;
      this.cancelSearch();
      this.searchGeneration = generation;
      if (!validSearchStart(msg) || !this.allowsWorktreeStarts(msg.repo, msg.extraStarts)) {
        this.sendMessage({
          command: "historySearchBatch",
          ...key,
          kind: "error",
          message: "Invalid history search parameters."
        });
        return;
      }
      this.search = {
        owner,
        scan: this.dataSource.createHistorySearch(msg),
        snapshot: msg.snapshot,
        showRemoteBranches: msg.showRemoteBranches,
        lastRequest: 0,
        pending: false
      };
    }
    const search = this.search;
    if (
      !search ||
      search.owner.repo !== repo ||
      search.owner.generation !== generation ||
      search.pending ||
      requestId <= search.lastRequest
    )
      return;
    search.lastRequest = requestId;
    search.pending = true;
    try {
      let response: ResponseMessage;
      if (msg.command === "verifyHistorySearch") {
        const result =
          search.snapshot === msg.snapshot && search.showRemoteBranches === msg.showRemoteBranches
            ? await this.dataSource.verifyHistorySearch(repo, msg.showRemoteBranches, msg.snapshot)
            : { kind: "error" as const, message: "Invalid history verification parameters." };
        response = { command: "historySearchValidation", ...key, ...result };
      } else {
        const result = await search.scan.next();
        response = { command: "historySearchBatch", ...key, ...result };
      }
      if (this.search !== search) return;
      if (response.kind !== "ok") this.cancelSearch();
      this.sendMessage(response);
    } finally {
      search.pending = false;
    }
  }

  public notifyShowRecentActionsChanged() {
    this.sendMessage({
      command: "setShowRecentActions",
      showRecentActions: getConfig().showRecentActions()
    });
  }

  public notifyWorktreePathChanged() {
    this.sendMessage({
      command: "setWorktreePath",
      worktreePath: currentWorktreePathViewState()
    });
  }

  public dispose() {
    GitKeizuView.revokeLaunch();
    this.invalidateSearchView();
    GitKeizuView.currentPanel = undefined;
    GitKeizuView.invalidateOpenQueue();
    this.panel.dispose();
    this.avatarManager.deregisterView();
    this.repoFileWatcher.stop();
    this.repoManager.deregisterViewCallback();
    while (this.disposables.length) {
      const x = this.disposables.pop();
      if (x) x.dispose();
    }
  }

  private async update() {
    this.invalidateSearchView();
    const viewId = crypto.randomUUID();
    this.viewId = viewId;
    this.configChangedSinceRender = false;
    this.reposChangedWhileHidden = false;
    const html = await this.getHtmlForWebview(viewId);
    if (this.viewId === viewId) this.panel.webview.html = html;
  }

  // The graph page and the "unable to load" page are different HTML, so crossing the zero-repo
  // boundary always needs a rebuild.
  private isGraphViewStale(numRepos: number): boolean {
    return (numRepos === 0 && this.isGraphViewLoaded) || (numRepos > 0 && !this.isGraphViewLoaded);
  }

  private canReuseRetainedWebview(): boolean {
    return (
      this.retainContextWhenHidden &&
      !this.configChangedSinceRender &&
      !this.isGraphViewStale(Object.keys(this.repoManager.getRepos()).length)
    );
  }

  // The retained webview still holds its DOM and state, so it only needs the data it missed.
  private refreshRetainedWebview() {
    if (this.reposChangedWhileHidden) {
      this.reposChangedWhileHidden = false;
      this.respondLoadRepos(this.repoManager.getRepos());
    }
    if (!this.deliverLaunch(true))
      this.sendMessage({ command: "refresh", ...(this.historyReady ? { resume: true } : {}) });
  }

  private async getHtmlForWebview(viewId: string) {
    const config = getConfig(),
      nonce = getNonce();
    const locale = getLocale();
    const webviewMessages = await loadWebviewMessages(this.extensionPath);
    await this.extensionState.waitForAvatarStorage();
    const viewState: GitKeizuViewState = {
      viewId,
      commitOrdering: config.commitOrdering(),
      dateFormat: config.dateFormat(),
      dialogDefaults: config.dialogDefaults(),
      fetchAvatars: config.fetchAvatars() && this.extensionState.isAvatarStorageAvailable(),
      graphColours: config.graphColours(),
      graphStyle: config.graphStyle(),
      initialLoadCommits: config.initialLoadCommits(),
      keybindings: {
        find: config.keyboardShortcutFind(),
        refresh: config.keyboardShortcutRefresh(),
        scrollToHead: config.keyboardShortcutScrollToHead(),
        scrollToStash: config.keyboardShortcutScrollToStash()
      },
      lastActiveRepo: this.extensionState.getLastActiveRepo(),
      loadMoreCommits: config.loadMoreCommits(),
      loadMoreCommitsAutomatically: config.loadMoreCommitsAutomatically(),
      mute: {
        mergeCommits: config.muteCommitsMergeCommits(),
        commitsNotAncestorsOfHead: config.muteCommitsNotAncestorsOfHead()
      },
      repos: this.repoManager.getRepos(),
      showCurrentBranchByDefault: config.showCurrentBranchByDefault(),
      showRecentActions: config.showRecentActions(),
      worktreePath: currentWorktreePathViewState()
    };
    if (this.viewId === viewId) this.historyLoadIncrement = viewState.loadMoreCommits;

    let body,
      numRepos = Object.keys(viewState.repos).length,
      colorVars = "",
      colorParams = "";
    for (let i = 0; i < viewState.graphColours.length; i++) {
      colorVars += `${CSS_COLOR_VAR_PREFIX}${i}:${viewState.graphColours[i]}; `;
      colorParams += `[data-color="${i}"]{${CSS_COLOR_VAR_PREFIX}:var(${CSS_COLOR_VAR_PREFIX}${i});} `;
    }
    if (numRepos > 0) {
      body = `<body style="${colorVars}">
			<div id="controls">
				<span id="repoControl"><span class="unselectable">${hostT("Repo:")} </span><div id="repoSelect" class="dropdown"></div></span>
				<span id="branchControl"><span class="unselectable">${hostT("Branches:")} </span><div id="branchSelect" class="dropdown"></div></span>
				<span id="authorControl"><span class="unselectable">${hostT("Authors:")} </span><div id="authorSelect" class="dropdown"></div></span>
				<label id="showRemoteBranchesControl"><input type="checkbox" id="showRemoteBranchesCheckbox" value="1" checked><span class="customCheckbox"></span>${hostT("Show Remote Branches")}</label>
				${toolbarButton("branchCleanupBtn", hostT("Branch Cleanup"))}
				${toolbarButton("searchBtn", hostT("Search"))}
				${toolbarButton("fetchBtn", hostT("Fetch --prune"))}
				${toolbarButton("currentBtn", hostT("Current"))}
				${toolbarButton("refreshBtn", hostT("Refresh"))}
			</div>
			<div id="branchCleanupPanel" hidden></div>
			<div id="statusNotice" class="visuallyHidden" role="status" aria-live="polite" aria-label="${hostT("Git Keizu status")}"></div>
			<div id="scrollContainer">
				<div id="scrollShadow"></div>
				<div id="content">
					<div id="commitGraph"></div>
					<div id="commitTable" aria-label="${hostT("Commit history")}"></div>
				</div>
				<div id="footer"></div>
			</div>
			<ul id="contextMenu"></ul>
			<div id="dialogBacking"></div>
			<div id="dialog"></div>
			<script nonce="${nonce}">var webviewLocale = ${this.serializeJsonForScript(locale)}; var webviewMessages = ${this.serializeJsonForScript(webviewMessages)};</script>
			<script nonce="${nonce}">var viewState = ${this.serializeJsonForScript(viewState)};</script>
			<script src="${this.getCompiledOutputUri("web.min.js")}"></script>
			</body>`;
    } else {
      body = `<body class="unableToLoad" style="${colorVars}">
			<h2>${hostT("Unable to load Git Keizu")}</h2>
			<p>${hostT("Either the current workspace does not contain a Git repository, or the Git executable could not be found.")}</p>
			<p>${hostT('If you are using a portable Git installation, make sure you have set the Visual Studio Code Setting "git.path" to the path of your portable installation (e.g. "C:\\\\Program Files\\\\Git\\\\bin\\\\git.exe" on Windows).')}</p>
			</body>`;
    }
    if (this.viewId === viewId) this.isGraphViewLoaded = numRepos > 0;

    // CSP: font-src is required for codicon.ttf loaded by codicon.css
    return `<!DOCTYPE html>
		<html lang="${locale}">
			<head>
				<meta charset="UTF-8">
				<meta http-equiv="Content-Security-Policy" content="default-src 'none'; font-src ${this.panel.webview.cspSource}; style-src ${this.panel.webview.cspSource} 'unsafe-inline'; script-src ${this.panel.webview.cspSource} 'nonce-${nonce}'; img-src data:;">
				<meta name="viewport" content="width=device-width, initial-scale=1.0">
				<link rel="stylesheet" type="text/css" href="${this.getMediaUri("main.css")}">
				<link rel="stylesheet" type="text/css" href="${this.getMediaUri("dropdown.css")}">
				<link rel="stylesheet" type="text/css" href="${this.getMediaUri("codicon.css")}">
				<link rel="stylesheet" type="text/css" href="${this.getMediaUri("codicon-overrides.css")}">
				<link rel="stylesheet" type="text/css" href="${this.getMediaUri("findwidget.css")}">
				<title>Git Keizu</title>
				<style>${colorParams}</style>
			</head>
			${body}
		</html>`;
  }

  // Escapes "<" in the serialized output (not the input value) so values containing
  // "</script>" cannot terminate the inline <script> element they are embedded in.
  private serializeJsonForScript(value: unknown): string {
    return JSON.stringify(value).replace(/</g, "\\u003c");
  }

  private getMediaUri(file: string) {
    return this.panel.webview.asWebviewUri(this.getUri("media", file));
  }

  private getCompiledOutputUri(file: string) {
    return this.panel.webview.asWebviewUri(this.getUri("out", file));
  }

  private getUri(...pathComps: string[]) {
    return vscode.Uri.file(path.join(this.extensionPath, ...pathComps));
  }

  private respondLoadRepos(repos: GitRepoSet) {
    this.sendMessage({
      command: "loadRepos",
      repos: repos,
      lastActiveRepo: this.extensionState.getLastActiveRepo()
    });
  }

  private async resolvePush(msg: RequestPush): Promise<ResponsePush> {
    const selectedRemote = msg.selectedRemote;
    if (selectedRemote === null) {
      return this.preparePushResponse(msg.repo, msg.operationId);
    }
    return this.pushToSelectedRemote(msg.repo, msg.operationId, selectedRemote);
  }

  private async preparePushResponse(repo: string, operationId: string): Promise<ResponsePush> {
    const preparation = await this.dataSource.preparePush(repo);
    switch (preparation.kind) {
      case "upstream":
        return completedPush(
          repo,
          operationId,
          await this.dataSource.pushToUpstream(repo, preparation.target)
        );
      case "selectRemote":
        return buildRemoteSelectionResponse(repo, operationId, preparation.remotes);
      case "error":
        return completedPush(repo, operationId, preparation.status);
    }
  }

  // The selected remote comes back from the webview, so it is re-checked against the
  // current `git remote` output before it can reach a push command.
  private async pushToSelectedRemote(
    repo: string,
    operationId: string,
    selectedRemote: string
  ): Promise<ResponsePush> {
    if (!isSafeRemoteName(selectedRemote)) {
      return completedPush(repo, operationId, INVALID_REMOTE_NAME_MESSAGE);
    }
    const remotes = await this.dataSource.getRemotes(repo);
    if (remotes === null) {
      return completedPush(repo, operationId, REMOTE_LOOKUP_FAILED_MESSAGE);
    }
    if (!remotes.includes(selectedRemote)) {
      return completedPush(repo, operationId, UNREGISTERED_REMOTE_MESSAGE);
    }
    return completedPush(
      repo,
      operationId,
      await this.dataSource.pushWithUpstream(repo, selectedRemote)
    );
  }

  // Tag commands answer every request, so they check the repository here instead of
  // relying on the handler's silent guard. Only an own key is a registered repository:
  // an inherited name such as `toString` is not.
  private hasTagRepository(repo: unknown): repo is string {
    return (
      typeof repo === "string" &&
      repo !== "" &&
      Object.prototype.hasOwnProperty.call(this.repoManager.getRepos(), repo)
    );
  }

  // The request arrives after the user confirmed a destination in the webview. It is
  // untrusted and the repository may have changed while the dialog was open, so the tag and
  // the remote list are read again here and nothing from an earlier lookup is reused.
  private async resolvePushTag(msg: RequestPushTag): Promise<ResponsePushTag> {
    const echoedRepo = echoedString(msg.repo);
    const echoedTagName = echoedString(msg.tagName);
    const stopped = (reason: "invalidTarget" | "lookupFailed"): ResponsePushTag => ({
      command: "pushTag",
      repo: echoedRepo,
      tagName: echoedTagName,
      reason
    });
    const { repo, tagName, selectedRemote } = msg;
    if (
      this.dataSource === null ||
      !this.hasTagRepository(repo) ||
      !isTagPushName(tagName) ||
      !isTagPushRemote(selectedRemote)
    ) {
      return stopped("invalidTarget");
    }
    this.repoFileWatcher.mute();
    try {
      let oid: string | null = null;
      try {
        oid = await this.dataSource.getTagPushObjectId(repo, tagName);
      } catch {
        // A thrown read is reported like a failed one.
      }
      if (oid === null) return stopped("invalidTarget");
      let remotes: string[] | null = null;
      try {
        remotes = await this.dataSource.getTagPushRemotes(repo);
      } catch {
        // A thrown read is reported like a failed one.
      }
      if (remotes === null) return stopped("lookupFailed");
      // The repository can be removed while the reads are awaited.
      if (!remotes.includes(selectedRemote) || !this.hasTagRepository(repo)) {
        return stopped("invalidTarget");
      }
      let status: GitCommandStatus;
      try {
        status = await this.dataSource.pushTag(repo, tagName, selectedRemote, oid);
      } catch (error) {
        status = error instanceof Error ? error.message : String(error);
      }
      return { command: "pushTag", repo: echoedRepo, tagName: echoedTagName, status };
    } finally {
      this.repoFileWatcher.unmute();
    }
  }

  private async deleteRemoteBranches(
    repo: string,
    branchName: string,
    remotes: string[]
  ): Promise<void> {
    const remoteErrors: string[] = [];
    for (const remote of remotes) {
      const remoteStatus = await this.dataSource.deleteRemoteBranch(repo, remote, branchName);
      if (remoteStatus !== null) {
        remoteErrors.push(`${remote}: ${remoteStatus}`);
      }
    }
    if (remoteErrors.length > 0) {
      this.sendMessage({
        command: "deleteRemoteBranch",
        status: remoteErrors.join("\n")
      });
    }
    this.sendMessage({ command: "refresh" });
  }

  private async viewDiff(
    repo: string,
    commitHash: string,
    oldFilePath: string,
    newFilePath: string,
    type: GitFileChangeType,
    compareWithHash?: string,
    image?: true
  ): Promise<boolean> {
    if (
      image === true &&
      (compareWithHash !== undefined ||
        commitHash === UNCOMMITTED_CHANGES_HASH ||
        typeof commitHash !== "string" ||
        !isValidCommitHash(commitHash) ||
        (type !== "A" && type !== "D" && type !== "M" && type !== "R"))
    ) {
      return false;
    }

    const pathComponents = newFilePath.split("/");
    const fileName = pathComponents[pathComponents.length - 1];

    if (compareWithHash !== undefined) {
      const [fromHash, toHash] =
        commitHash === UNCOMMITTED_CHANGES_HASH
          ? [compareWithHash, commitHash]
          : [commitHash, compareWithHash];
      const isWorkingTreeTarget = toHash === UNCOMMITTED_CHANGES_HASH;
      if (isWorkingTreeTarget && (typeof fromHash !== "string" || !isValidCommitHash(fromHash))) {
        return false;
      }

      let savedUri: vscode.Uri | undefined;
      try {
        const abbrevTo = isWorkingTreeTarget ? hostT("Uncommitted") : abbrevCommit(toHash);
        const title = hostT("{0} ({1} ↔ {2})", fileName, abbrevCommit(fromHash), abbrevTo);
        const leftUri =
          isWorkingTreeTarget && type === "A"
            ? encodeEmptyDiffDocUri(repo, oldFilePath, fromHash)
            : encodeDiffDocUri(repo, oldFilePath, fromHash);
        if (isWorkingTreeTarget) {
          savedUri = await this.savedDiffs.capture(
            repo,
            type === "D" ? oldFilePath : newFilePath,
            type
          );
        }
        const rightUri = savedUri
          ? await this.savedDiffs.editorUri(savedUri)
          : encodeDiffDocUri(repo, newFilePath, toHash);

        await vscode.commands.executeCommand("vscode.diff", leftUri, rightUri, title, {
          preview: true
        });
        return true;
      } catch {
        if (savedUri !== undefined) this.savedDiffs.release(savedUri);
        return false;
      }
    }

    if (commitHash === UNCOMMITTED_CHANGES_HASH) {
      const changeDescription =
        type === "A" ? hostT("Added") : type === "D" ? hostT("Deleted") : hostT("Modified");
      const title = hostT("{0} (Uncommitted - {1})", fileName, changeDescription);
      try {
        const resolvedHead = (await this.dataSource.resolveRefToHash(repo, "HEAD")) ?? "HEAD";
        const leftUri =
          type === "A"
            ? encodeDiffDocUri(repo, newFilePath, resolvedHead)
            : encodeDiffDocUri(repo, oldFilePath, resolvedHead);
        const rightUri =
          type === "D"
            ? encodeDiffDocUri(repo, oldFilePath, UNCOMMITTED_CHANGES_HASH, Date.now().toString())
            : vscode.Uri.file(path.join(repo, newFilePath));
        await vscode.commands.executeCommand("vscode.diff", leftUri, rightUri, title, {
          preview: true
        });
        return true;
      } catch {
        return false;
      }
    }

    const abbrevHash = abbrevCommit(commitHash);
    const changeDescription =
      type === "A"
        ? hostT("Added in {0}", abbrevHash)
        : type === "D"
          ? hostT("Deleted in {0}", abbrevHash)
          : `${abbrevHash}^ ↔ ${abbrevHash}`;
    const title = `${fileName} (${changeDescription})`;

    try {
      if (image === true) {
        const extension = vscode.extensions.getExtension<GitExtensionExports>("vscode.git");
        const git = await extension?.activate();
        if (
          !git?.enabled ||
          !Object.prototype.hasOwnProperty.call(this.repoManager.getRepos(), repo)
        ) {
          return false;
        }
        const api = git.getAPI(1);
        if (!api) return false;

        const getHistoricalImageUri = (filePath: string, ref: string): vscode.Uri => {
          const absolutePath = path.join(repo, filePath);
          const relativePath = path.relative(repo, absolutePath);
          if (
            path.isAbsolute(filePath) ||
            path.isAbsolute(relativePath) ||
            relativePath === "" ||
            relativePath === ".." ||
            relativePath.startsWith(`..${path.sep}`)
          ) {
            throw new Error("The historical file path is outside the repository.");
          }
          const uri = vscode.Uri.file(absolutePath);
          const repository = api.getRepository(uri);
          if (!repository || path.relative(repo, repository.rootUri.fsPath) !== "") {
            throw new Error("The Git extension did not resolve the requested repository.");
          }
          return historicalImageUri(repo, ref, filePath);
        };

        if (type === "A" || type === "D") {
          const uri =
            type === "A"
              ? getHistoricalImageUri(newFilePath, commitHash)
              : getHistoricalImageUri(oldFilePath, `${commitHash}^`);
          await vscode.commands.executeCommand("vscode.open", uri, { preview: true });
        } else {
          const leftUri = getHistoricalImageUri(oldFilePath, `${commitHash}^`);
          const rightUri = getHistoricalImageUri(newFilePath, commitHash);
          await vscode.commands.executeCommand("vscode.diff", leftUri, rightUri, title, {
            preview: true
          });
        }
        return true;
      }

      await vscode.commands.executeCommand(
        "vscode.diff",
        encodeDiffDocUri(repo, oldFilePath, `${commitHash}^`),
        encodeDiffDocUri(repo, newFilePath, commitHash),
        title,
        { preview: true }
      );
      return true;
    } catch {
      return false;
    }
  }
}

function buildCheckoutBranchResponse(result: CheckoutBranchResult): ResponseCheckoutBranch {
  switch (result.kind) {
    case "branchExists":
    case "invalidRef":
    case "remoteNotFound":
      return { command: "checkoutBranch", kind: result.kind };
    case "pullFailed":
      return { command: "checkoutBranch", kind: "pullFailed", status: result.status };
    case "completed":
      return { command: "checkoutBranch", kind: "completed", status: result.status };
  }
}

function describeCheckoutResult(result: CheckoutBranchResult): GitCommandStatus {
  switch (result.kind) {
    case "completed":
      return result.status;
    case "branchExists":
      return BRANCH_ALREADY_EXISTS_MESSAGE;
    case "invalidRef":
      return INVALID_REF_NAME_MESSAGE;
    case "remoteNotFound":
      return UNREGISTERED_REMOTE_MESSAGE;
    case "pullFailed":
      return result.status;
  }
}

function buildRemoteSelectionResponse(
  repo: string,
  operationId: string,
  remotes: string[]
): ResponsePush {
  const [firstRemote] = remotes;
  if (firstRemote === undefined) {
    return { command: "push", repo, operationId, phase: "noRemotes" };
  }
  return {
    command: "push",
    repo,
    operationId,
    phase: "selectRemote",
    remotes,
    defaultRemote: remotes.includes(DEFAULT_PUSH_REMOTE) ? DEFAULT_PUSH_REMOTE : firstRemote
  };
}

// A request field is untrusted at runtime, while the reply contract carries strings only.
function echoedString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function isTagPushName(tagName: unknown): tagName is string {
  return (
    typeof tagName === "string" &&
    tagName !== "" &&
    isSafeGitRefArgument(`${REFS_TAGS_PREFIX}${tagName}`)
  );
}

function isTagPushRemote(remote: unknown): remote is string {
  return typeof remote === "string" && isSafeRemoteName(remote) && isSafeGitRefArgument(remote);
}

function completedPush(repo: string, operationId: string, status: GitCommandStatus): ResponsePush {
  return { command: "push", repo, operationId, phase: "completed", status };
}

// The toolbar icon buttons have no text, so the host title doubles as the accessible name.
function toolbarButton(id: string, name: string): string {
  return `<button type="button" id="${id}" title="${name}" aria-label="${name}"></button>`;
}

function getNonce() {
  return crypto.randomBytes(16).toString("hex");
}
