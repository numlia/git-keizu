import * as vscode from "vscode";

import { AvatarManager } from "./avatarManager";
import { DataSource } from "./dataSource";
import { DiffDocProvider } from "./diffDocProvider";
import { ExtensionState } from "./extensionState";
import { GitKeizuView } from "./gitGraphView";
import { HistoricalImageFileSystem } from "./historicalImageFileSystem";
import { RepoManager } from "./repoManager";
import { SavedDiffFileSystem } from "./savedDiffFileSystem";
import { StatusBarItem } from "./statusBarItem";

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const outputChannel = vscode.window.createOutputChannel("Git Keizu");
  const extensionState = new ExtensionState(context);
  const dataSource = new DataSource();
  // Dependent managers must not start Git commands before the git path is resolved.
  await dataSource.registerGitPath();
  const avatarManager = new AvatarManager(dataSource, extensionState);
  const statusBarItem = new StatusBarItem(context);
  const repoManager = new RepoManager(dataSource, extensionState, statusBarItem);
  const diffDocProvider = new DiffDocProvider(dataSource);
  const savedDiffs = new SavedDiffFileSystem();
  const historicalImages = new HistoricalImageFileSystem(dataSource, (repo) =>
    Object.prototype.hasOwnProperty.call(repoManager.getRepos(), repo)
  );

  const showFileHistory = (getResource: () => unknown) =>
    GitKeizuView.showFileHistory(
      getResource,
      context,
      dataSource,
      extensionState,
      avatarManager,
      repoManager,
      savedDiffs
    );

  context.subscriptions.push(
    outputChannel,
    vscode.commands.registerCommand("git-keizu.view", (arg?: unknown) => {
      // When invoked from SCM title bar, arg is a SourceControl object with rootUri property.
      // When invoked from command palette or programmatically, arg may be a Uri or undefined.
      let rootUri: vscode.Uri | undefined;
      if (arg instanceof vscode.Uri) {
        rootUri = arg;
      } else if (arg !== null && arg !== undefined && typeof arg === "object" && "rootUri" in arg) {
        const candidate = (arg as { rootUri?: unknown }).rootUri;
        if (candidate instanceof vscode.Uri) {
          rootUri = candidate;
        }
      }
      return GitKeizuView.createOrShow(
        context.extensionPath,
        dataSource,
        extensionState,
        avatarManager,
        repoManager,
        savedDiffs,
        rootUri
      );
    }),
    vscode.commands.registerCommand("git-keizu.clearAvatarCache", () => {
      avatarManager.clearCache();
    }),
    vscode.commands.registerCommand("git-keizu.showFileHistory", (...args: unknown[]) =>
      showFileHistory(() =>
        args.length === 0 ? vscode.window.activeTextEditor?.document.uri : args[0]
      )
    ),
    vscode.commands.registerCommand("git-keizu.showFileHistoryFromExplorer", (resource?: unknown) =>
      showFileHistory(() => resource)
    ),
    // Register both the provider instance and the registration disposable: unregistering alone
    // does not release the provider's internal subscription and event emitter.
    diffDocProvider,
    vscode.workspace.registerTextDocumentContentProvider(DiffDocProvider.scheme, diffDocProvider),
    savedDiffs,
    vscode.workspace.registerFileSystemProvider(SavedDiffFileSystem.scheme, savedDiffs, {
      isReadonly: true,
      isCaseSensitive: true
    }),
    historicalImages,
    vscode.workspace.registerFileSystemProvider(
      HistoricalImageFileSystem.scheme,
      historicalImages,
      {
        isReadonly: true,
        isCaseSensitive: true
      }
    ),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("git-keizu.showStatusBarItem")) {
        statusBarItem.refresh();
      }
      if (e.affectsConfiguration("git-keizu.dateType")) {
        dataSource.generateGitCommandFormats();
      }
      if (e.affectsConfiguration("git-keizu.maxDepthOfRepoSearch")) {
        repoManager.maxDepthOfRepoSearchChanged();
      }
      if (e.affectsConfiguration("git.path")) {
        // Fire-and-forget: the previous git path stays in effect until resolution completes.
        void dataSource.registerGitPath();
      }
      if (e.affectsConfiguration("git-keizu.menu.showRecentActions")) {
        GitKeizuView.currentPanel?.notifyShowRecentActionsChanged();
      }
      if (e.affectsConfiguration("git-keizu.worktreePathTemplate")) {
        GitKeizuView.currentPanel?.notifyWorktreePathChanged();
      }
    }),
    avatarManager,
    repoManager
  );

  outputChannel.appendLine("Extension activated successfully");
}

export function deactivate() {}
