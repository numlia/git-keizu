import * as GG from "../src/types";

declare global {
  function acquireVsCodeApi(): {
    getState(): WebViewState | null;
    postMessage(message: GG.RequestMessage): void;
    setState(state: WebViewState): void;
  };

  var viewState: GG.GitKeizuViewState;
  var webviewLocale: "en" | "ja";
  var webviewMessages: Record<string, string>;

  interface Config {
    fetchAvatars: boolean;
    graphColours: string[];
    graphStyle: "rounded" | "angular";
    grid: { x: number; y: number; offsetX: number; offsetY: number; expandY: number };
    initialLoadCommits: number;
    keybindings: GG.KeybindingConfig;
    loadMoreCommits: number;
    loadMoreCommitsAutomatically: boolean;
    mute: { mergeCommits: boolean; commitsNotAncestorsOfHead: boolean };
    showCurrentBranchByDefault: boolean;
  }

  interface ContextMenuItem {
    title: string;
    onClick: () => void;
    recentActionId?: GG.RecentActionId;
  }

  interface ContextMenuSubmenu {
    title: string;
    submenu: ContextMenuElement[];
  }

  interface ContextMenuLabel {
    kind: "label";
    title: string;
    icon?: string;
  }

  type ContextMenuElement = ContextMenuItem | ContextMenuSubmenu | ContextMenuLabel | null;

  // UI-only menu trigger: a pointer event or the ContextMenu / Shift+F10 keydown; not a host request.
  type ContextMenuTrigger = MouseEvent | KeyboardEvent;

  // Menus opened from a transient list: Tab leaves from `tabOrigin` after `onTabExit` closed the list.
  interface ContextMenuFocusOptions {
    readonly tabOrigin: HTMLElement;
    readonly onTabExit: () => void;
  }

  interface DialogTextInput {
    type: "text";
    name: string;
    default: string;
    placeholder: string | null;
  }
  interface DialogTextRefInput {
    type: "text-ref";
    name: string;
    default: string;
  }
  interface DialogSelectInput {
    type: "select";
    name: string;
    options: { name: string; value: string }[];
    default: string;
  }
  interface DialogCheckboxInput {
    type: "checkbox";
    name: string;
    value: boolean;
    info?: string;
  }
  type DialogInput = DialogTextInput | DialogTextRefInput | DialogSelectInput | DialogCheckboxInput;
  type DialogInputValue = string | boolean;

  interface ExpandedCommit {
    id: number;
    hash: string;
    srcElem: HTMLElement | null;
    compareWithHash: string | null;
    compareWithSrcElem: HTMLElement | null;
    commitDetails: GG.GitCommitDetails | null;
    fileTree: GitFolder | null;
    loading: boolean;
  }

  interface GitFile {
    type: "file";
    name: string;
    index: number;
  }

  interface GitFolder {
    type: "folder";
    name: string;
    folderPath: string;
    contents: GitFolderContents;
    open: boolean;
  }

  type GitFolderOrFile = GitFolder | GitFile;
  type GitFolderContents = { [name: string]: GitFolderOrFile };

  interface Point {
    x: number;
    y: number;
  }
  interface Line {
    p1: Point;
    p2: Point;
    lockedFirst: boolean; // TRUE => The line is locked to p1, FALSE => The line is locked to p2
    readonly edgeKeys: ReadonlySet<string>; // Logical child→parent connections (pathEdgeKey) this line belongs to; empty when none is loaded
  }

  interface Pixel {
    x: number;
    y: number;
  }
  interface PlacedLine {
    p1: Pixel;
    p2: Pixel;
    isCommitted: boolean;
    lockedFirst: boolean; // TRUE => The line is locked to p1, FALSE => The line is locked to p2
    readonly edgeKeys: ReadonlySet<string>; // Carried over from the Line this placed line was derived from
  }

  type AvatarImageCollection = { [email: string]: string };

  interface FindWidgetState {
    text: string;
    currentHash: string | null;
    visible: boolean;
    caseSensitive: boolean;
    regex: boolean;
    openCdvEnabled?: boolean;
  }

  interface GraphFileHistoryHighlight {
    matchHashes: ReadonlySet<string>;
    currentHash: string | null;
  }

  interface FileHistoryExpandedSnapshot {
    hash: string;
    compareWithHash: string | null;
    commitDetails: GG.GitCommitDetails;
    fileTree: GitFolder;
  }

  interface FileHistoryRestoreSnapshot {
    expanded: FileHistoryExpandedSnapshot | null;
    scrollTop: number;
  }

  interface WebViewState {
    rowTarget?: import("./keyboardNavigation").RowTarget | null;
    gitRepos: GG.GitRepoSet;
    gitBranches: string[];
    gitBranchHead: string | null;
    commits: GG.GitCommitNode[];
    commitHead: string | null;
    avatars: AvatarImageCollection;
    selectedBranches: string[];
    currentRepo: string;
    moreCommitsAvailable: boolean;
    maxCommits: number;
    showRemoteBranches: boolean;
    expandedCommit: ExpandedCommit | null;
    findWidgetState: FindWidgetState | null;
    selectedAuthors: string[];
    scrollTop?: number;
    worktrees?: GG.WorktreeCollection;
  }
}

export as namespace GG;
export = GG;
