// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { GitCommitNode, GitRef, WorktreeCollection } from "../../src/types";
import { vscode } from "../../web/utils";
import { dispatchHostMessage as dispatchMessage } from "./setup";

/*
 * Integration tests for web/main.ts with the real RefOverflowController, the real FindWidget and
 * the real contextMenu / dialogs modules (wrapped in call-through spies). They live apart from
 * tests/web/main.test.ts because that file replaces FindWidget and contextMenu with stubs for the
 * whole module graph. This file imports nothing from web/refOverflow.ts so the regression case
 * (TC-475) also runs against the commit before the feature and fails there for a missing counter.
 */

/* ------------------------------------------------------------------ */
/* Hoisted mock state                                                 */
/* ------------------------------------------------------------------ */

const { dropdowns, MENU_ITEMS, graphSetPathHighlight } = vi.hoisted(() => ({
  dropdowns: {} as Record<
    string,
    {
      callback: ((value: never) => void) | undefined;
      open: boolean;
      close: ReturnType<typeof vi.fn>;
      cancelAndClose: ReturnType<typeof vi.fn>;
    }
  >,
  // Identity of the builder result forwarded to showContextMenu.
  MENU_ITEMS: [] as unknown[],
  // Captures the highlight handed to the mocked Graph by the real PathHighlightController.
  graphSetPathHighlight: vi.fn()
}));

/* ------------------------------------------------------------------ */
/* Mocks: collaborators outside the scope of these tests              */
/* ------------------------------------------------------------------ */

vi.mock("../../web/fileHistory", () => ({
  CLASS_FILE_HISTORY_CURRENT: "fileHistoryCurrent",
  CLASS_FILE_HISTORY_NOTE: "fileHistoryNote",
  FILE_HISTORY_BAR_ID: "fileHistoryBar",
  FileHistoryController: vi.fn(function () {
    return {
      request: vi.fn(),
      handleResponse: vi.fn(),
      onCommitsRendered: vi.fn(),
      onRepositoryChanged: vi.fn(),
      handleCommitRowClick: vi.fn(),
      exit: vi.fn(),
      isActive: vi.fn(() => false),
      isPending: vi.fn(() => false),
      getCurrentHash: vi.fn(() => null),
      getHistoricalPathFor: vi.fn(() => null)
    };
  })
}));

vi.mock("../../web/graph", () => ({
  Graph: vi.fn(function () {
    return {
      loadCommits: vi.fn(),
      render: vi.fn(),
      clear: vi.fn(),
      getVertexColour: vi.fn(() => 0),
      getMutedCommits: vi.fn(() => []),
      getFirstParentIndex: vi.fn(() => -1),
      getFirstChildIndex: vi.fn(() => -1),
      getAlternativeParentIndex: vi.fn(() => -1),
      getAlternativeChildIndex: vi.fn(() => -1),
      getWidth: vi.fn(() => 100),
      getHeight: vi.fn(() => 500),
      limitMaxWidth: vi.fn(),
      setFileHistoryHighlight: vi.fn(),
      setPathHighlight: graphSetPathHighlight
    };
  })
}));

vi.mock("../../web/dropdown", () => ({
  Dropdown: vi.fn(function (id: string, _showInfo: boolean, _label: string, callback?: never) {
    const entry = { callback, open: false, close: vi.fn(), cancelAndClose: vi.fn() };
    dropdowns[id] = entry;
    return {
      setOptions: vi.fn(),
      refresh: vi.fn(),
      isOpen: vi.fn(() => entry.open),
      close: entry.close,
      cancelAndClose: entry.cancelAndClose
    };
  })
}));

vi.mock("../../web/branchCleanupPanel", () => ({
  BranchCleanupPanel: vi.fn(function () {
    return {
      toggle: vi.fn(),
      refresh: vi.fn(),
      selectRepository: vi.fn(),
      handleResponse: vi.fn(),
      isOpen: vi.fn(() => false)
    };
  })
}));

vi.mock("../../web/dates", () => ({
  getCommitDate: vi.fn(() => ({ title: "2026-01-01", value: "2026-01-01" }))
}));

vi.mock("../../web/fileTree", () => ({
  alterGitFileTree: vi.fn(),
  generateGitFileTree: vi.fn(() => ({
    type: "folder",
    name: "",
    folderPath: "",
    contents: {},
    open: true
  })),
  generateGitFileTreeHtml: vi.fn(() => "<table></table>"),
  generateGitFileListHtml: vi.fn(() => '<ul class="gitFolderContents"></ul>')
}));

/* ------------------------------------------------------------------ */
/* Mocks: menu builders (argument capture) and call-through spies     */
/* ------------------------------------------------------------------ */

vi.mock("../../web/refMenu", () => ({
  buildRefContextMenuItems: vi.fn(() => MENU_ITEMS),
  checkoutBranchAction: vi.fn(),
  clearPendingPushTagLookup: vi.fn(),
  receivePushTagRemotes: vi.fn(),
  showCreateWorktreeDialog: vi.fn(),
  showDeleteBranchDialog: vi.fn()
}));

vi.mock("../../web/worktreeMenu", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../web/worktreeMenu")>();
  return { ...actual, buildDetachedWorktreeContextMenuItems: vi.fn(() => MENU_ITEMS) };
});

vi.mock("../../web/stashMenu", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../web/stashMenu")>();
  return {
    ...actual,
    buildStashContextMenuItems: vi.fn(actual.buildStashContextMenuItems)
  };
});

// The real menu keeps its DOM behaviour; the spies only record calls made from other modules.
vi.mock("../../web/contextMenu", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../web/contextMenu")>();
  return {
    ...actual,
    showContextMenu: vi.fn(actual.showContextMenu),
    hideContextMenu: vi.fn(actual.hideContextMenu),
    hideContextMenuListener: vi.fn(actual.hideContextMenuListener),
    isContextMenuActive: vi.fn(actual.isContextMenuActive)
  };
});

vi.mock("../../web/dialogs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../web/dialogs")>();
  return {
    ...actual,
    showConfirmationDialog: vi.fn(actual.showConfirmationDialog),
    showFormDialog: vi.fn(actual.showFormDialog),
    hideDialog: vi.fn(actual.hideDialog),
    isDialogActive: vi.fn(actual.isDialogActive)
  };
});

// The real handler runs; the spy only exposes the view instance it receives (S61 guard cases).
vi.mock("../../web/messageHandler", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../web/messageHandler")>();
  return { ...actual, handleMessage: vi.fn(actual.handleMessage) };
});

/* ------------------------------------------------------------------ */
/* Constants and fixtures                                             */
/* ------------------------------------------------------------------ */

const TEST_REPO = "/test/repo";
const OTHER_REPO = "/test/other";
const RECENT_ACTIONS = ["ref.openTerminal"];

// Five long linked-worktree branch names (AC-01).
const LONG_WORKTREES = [
  "worktree-branch-with-a-long-name-amber",
  "worktree-branch-with-a-long-name-birch",
  "worktree-branch-with-a-long-name-cedar",
  "worktree-branch-with-a-long-name-dune",
  "worktree-branch-with-a-long-name-elm"
];
// Outer widths of AC-01: combined main | origin, then the five worktree branches (plan §3.6).
const AC01_OUTER: Readonly<Record<string, number>> = {
  main: 96.4,
  [LONG_WORKTREES[0]]: 232.8,
  [LONG_WORKTREES[1]]: 284.1,
  [LONG_WORKTREES[2]]: 232.8,
  [LONG_WORKTREES[3]]: 284.1,
  [LONG_WORKTREES[4]]: 232.8
};
const AC01_COUNTER = 30.7;
// Description cell border-box for W = 700: padding 4 + 4 and HEAD dot 10 + margin 5.
const AC01_CELL_WIDTH = 723;
// Header outer widths of the graph, date, author and commit columns (sum 330).
const OTHER_HEADER_WIDTHS = [40, 80, 120, 90];
const BADGE_MARGIN = 5;
const DEFAULT_BADGE_OUTER = 50;
const ORIGINAL_REF_WIDTH = 9999;

const FIXTURE_CSS = [
  "#commitTable td { padding-left: 4px; padding-right: 4px; border-left-width: 0px; border-right-width: 0px; }",
  "#commitTable th { padding-left: 12px; padding-right: 12px; border-left-width: 0px; border-right-width: 0px; }",
  "#commitTable table { border-left-width: 0px; border-right-width: 0px; }",
  ".gitRef, .refOverflowCounter, .commitHeadDot { margin-right: 5px; }",
  ".commitMessage { font-size: 13px; }"
].join("\n");

interface MainLayoutFixture {
  cellWidth: number;
  headerClientWidth: number;
  otherHeaderWidths: number[];
  badgeOuter: Record<string, number>;
  counterOuter: number;
  zero: boolean;
  onMeasureRef: ((clone: HTMLElement) => void) | null;
}

const layout: MainLayoutFixture = {
  cellWidth: AC01_CELL_WIDTH,
  headerClientWidth: 200,
  otherHeaderWidths: OTHER_HEADER_WIDTHS,
  badgeOuter: { ...AC01_OUTER },
  counterOuter: AC01_COUNTER,
  zero: false,
  onMeasureRef: null
};

function resetLayout(): void {
  layout.cellWidth = AC01_CELL_WIDTH;
  layout.headerClientWidth = 200;
  layout.otherHeaderWidths = OTHER_HEADER_WIDTHS;
  layout.badgeOuter = { ...AC01_OUTER };
  layout.counterOuter = AC01_COUNTER;
  layout.zero = false;
  layout.onMeasureRef = null;
}

function makeRect(width: number): DOMRect {
  return {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    width,
    height: 18,
    right: width,
    bottom: 18,
    toJSON: () => ({})
  } as DOMRect;
}

function badgeKey(elem: HTMLElement): string {
  return elem.dataset.name ?? elem.dataset.worktreePath ?? elem.textContent ?? "";
}

function fixtureWidth(elem: Element): number {
  if (layout.zero || !(elem instanceof HTMLElement)) return 0;
  const inMeasure = elem.closest(".refOverflowMeasure") !== null;
  if (elem instanceof HTMLTableCellElement && elem.closest("#commitTable") !== null) {
    if (elem.tagName === "TH") {
      return elem.cellIndex === 1
        ? layout.cellWidth
        : layout.otherHeaderWidths[elem.cellIndex === 0 ? 0 : elem.cellIndex - 1];
    }
    return elem.cellIndex === 1 ? layout.cellWidth : 0;
  }
  if (elem.classList.contains("commitHeadDot")) return 10;
  if (elem.classList.contains("gitRef")) {
    if (!inMeasure) return ORIGINAL_REF_WIDTH;
    layout.onMeasureRef?.(elem);
    return (layout.badgeOuter[badgeKey(elem)] ?? DEFAULT_BADGE_OUTER) - BADGE_MARGIN;
  }
  if (elem.classList.contains("refOverflowCounter") && inMeasure) {
    return layout.counterOuter - BADGE_MARGIN;
  }
  return 0;
}

/* --- Frames and observers ------------------------------------------ */

const frames = { queue: new Map<number, FrameRequestCallback>(), nextId: 1, requested: 0 };

function flushFrames(): void {
  const pending = [...frames.queue.values()];
  frames.queue.clear();
  for (const callback of pending) callback(0);
}

class FakeResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

type SavedProperty = [object, string, PropertyDescriptor | undefined];
// File-wide stubs (frames, observers) and per-test stubs (window size) are restored separately.
const fileStubs: SavedProperty[] = [];
const testStubs: SavedProperty[] = [];
function stubProperty(
  target: object,
  key: string,
  value: unknown,
  store: SavedProperty[] = testStubs
): void {
  store.push([target, key, Object.getOwnPropertyDescriptor(target, key)]);
  Object.defineProperty(target, key, { configurable: true, writable: true, value });
}
function restoreProperties(store: SavedProperty[] = testStubs): void {
  for (const [target, key, descriptor] of store.splice(0).reverse()) {
    if (descriptor === undefined) {
      delete (target as Record<string, unknown>)[key];
    } else {
      Object.defineProperty(target, key, descriptor);
    }
  }
}

/* --- Commits ---------------------------------------------------------- */

function hashOf(index: number): string {
  return index.toString(16).padStart(40, "0");
}

function commitOf(
  index: number,
  refs: [string, GitRef["type"]][],
  overrides: Partial<GitCommitNode> = {}
): GitCommitNode {
  return {
    hash: hashOf(index),
    parentHashes: [hashOf(index + 1)],
    author: "Author",
    email: "author@example.com",
    date: 1700000000,
    message: `message ${index}`,
    refs: refs.map(([name, type]) => ({ hash: hashOf(index), name, type })),
    stash: null,
    ...overrides
  };
}

// AC-01: main with origin/main (one combined badge) and five long worktree branches.
function ac01Commits(): GitCommitNode[] {
  return [
    commitOf(1, [
      ["main", "head"],
      ["origin/main", "remote"],
      ...LONG_WORKTREES.map((name): [string, GitRef["type"]] => [name, "head"])
    ]),
    commitOf(2, [], { parentHashes: [] })
  ];
}

const AC01_WORKTREES: WorktreeCollection = {
  branches: Object.fromEntries(
    LONG_WORKTREES.map((name, index) => [name, { path: `/worktrees/${index + 1}`, isMain: false }])
  ),
  detached: []
};

interface LoadOptions {
  readonly commits?: GitCommitNode[];
  readonly worktrees?: WorktreeCollection;
  readonly hard?: boolean;
  readonly flush?: boolean;
}

function loadCommits(options: LoadOptions = {}): void {
  dispatchMessage({
    command: "loadCommits",
    commits: options.commits ?? ac01Commits(),
    head: hashOf(1),
    moreCommitsAvailable: false,
    hard: options.hard ?? true,
    worktrees: options.worktrees ?? AC01_WORKTREES
  });
  if (options.flush ?? true) flushFrames();
}

function loadRepos(columnWidths: number[] | null, repos: string[] = [TEST_REPO, OTHER_REPO]): void {
  dispatchMessage({
    command: "loadRepos",
    repos: Object.fromEntries(
      repos.map((repo) => [
        repo,
        {
          columnWidths: repo === TEST_REPO ? columnWidths : null,
          recentActions: repo === TEST_REPO ? RECENT_ACTIONS : []
        }
      ])
    ),
    lastActiveRepo: TEST_REPO
  });
}

function currentRepoState(): { columnWidths: number[] | null } {
  return (globalThis as unknown as { viewState: { repos: Record<string, never> } }).viewState.repos[
    TEST_REPO
  ];
}

/* --- DOM queries --------------------------------------------------- */

function commitRow(index = 0): HTMLTableRowElement {
  return document.querySelectorAll<HTMLTableRowElement>("#commitTable tr.commit")[index];
}

function descriptionCell(index = 0): HTMLTableCellElement {
  return commitRow(index).cells[1];
}

function directRefs(cell: HTMLElement): HTMLElement[] {
  return Array.from(cell.querySelectorAll<HTMLElement>(":scope > .gitRef"));
}

function counters(): HTMLButtonElement[] {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>("#commitTable button.refOverflowCounter")
  );
}

function popups(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".refOverflowPopup"));
}

function tableElem(): HTMLTableElement {
  return document.querySelector<HTMLTableElement>("#commitTable table")!;
}

function contentElem(): HTMLElement {
  return document.getElementById("content")!;
}

function otherHeaders(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("#tableColHeaders > th")).filter(
    (_header, index) => index !== 1
  );
}

function fire(target: Element | Document, type: string, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

// The menu source is the badge's operable button (061-05 Task 7): the part the event hit, else
// the badge's first part; row-level sources stay the row itself.
function menuSourceOf(target: Element): Element {
  const badge = target.closest(".gitRef");
  if (badge === null) return target;
  return (
    target.closest("button.gitRefButton") ?? badge.querySelector("button.gitRefButton") ?? badge
  );
}

function openList(rowIndex = 0): HTMLElement {
  const counter = descriptionCell(rowIndex).querySelector(":scope > button.refOverflowCounter")!;
  fire(counter, "click");
  const list = popups();
  expect(list).toHaveLength(1);
  return list[0];
}

/** main.ts closes one layer per Escape keydown (13-keyboard-accessibility-01.md S72). */
function pressEscape(): void {
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
  );
}

function pressEscapeOn(target: EventTarget): void {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
  );
}

function pressShortcut(key: string): void {
  document.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: true, bubbles: true }));
}

function postedMessages(command: string): Record<string, unknown>[] {
  return vi
    .mocked(vscode.postMessage)
    .mock.calls.map((call) => call[0] as unknown as Record<string, unknown>)
    .filter((message) => message.command === command);
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolveTask) => setTimeout(resolveTask, 0));
}

/* --- Modules loaded after the webview DOM exists -------------------- */

type ContextMenuModule = typeof import("../../web/contextMenu");
type DialogsModule = typeof import("../../web/dialogs");
type RefMenuModule = typeof import("../../web/refMenu");
type WorktreeMenuModule = typeof import("../../web/worktreeMenu");
type StashMenuModule = typeof import("../../web/stashMenu");
type FindWidgetModule = typeof import("../../web/findWidget");
type MessageHandlerModule = typeof import("../../web/messageHandler");

let contextMenu: ContextMenuModule;
let dialogs: DialogsModule;
let refMenu: RefMenuModule;
let worktreeMenu: WorktreeMenuModule;
let stashMenu: StashMenuModule;
let findWidgetModule: FindWidgetModule;
let messageHandler: MessageHandlerModule;
let findWidgetClose: ReturnType<typeof vi.spyOn>;
let styleElem: HTMLStyleElement;

function setupWebviewDom(): void {
  document.body.innerHTML = [
    '<div id="controls">',
    '<span id="repoControl"><div id="repoSelect" class="dropdown"></div></span>',
    '<div id="branchSelect" class="dropdown"></div>',
    '<div id="authorSelect" class="dropdown"></div>',
    '<input type="checkbox" id="showRemoteBranchesCheckbox" value="1" checked>',
    '<div id="branchCleanupBtn"></div><div id="searchBtn"></div><div id="fetchBtn"></div>',
    '<div id="currentBtn"></div><div id="refreshBtn"></div>',
    "</div>",
    '<div id="branchCleanupPanel" hidden></div>',
    '<div id="scrollContainer"><div id="scrollShadow"></div>',
    '<div id="content"><div id="commitGraph"></div><div id="commitTable"></div></div>',
    '<div id="footer"></div></div>',
    '<ul id="contextMenu"></ul><div id="dialogBacking"></div><div id="dialog"></div>'
  ].join("");
  (globalThis as Record<string, unknown>).viewState = {
    repos: {
      [TEST_REPO]: { columnWidths: null, recentActions: RECENT_ACTIONS },
      [OTHER_REPO]: { columnWidths: null, recentActions: [] }
    },
    lastActiveRepo: TEST_REPO,
    dateFormat: "Date & Time",
    fetchAvatars: false,
    graphColours: ["#0085d9"],
    graphStyle: "rounded",
    initialLoadCommits: 300,
    keybindings: { find: "f", refresh: "r", scrollToHead: "h", scrollToStash: "s" },
    loadMoreCommits: 100,
    loadMoreCommitsAutomatically: false,
    showCurrentBranchByDefault: false,
    showRecentActions: true,
    commitOrdering: "date",
    mute: { mergeCommits: false, commitsNotAncestorsOfHead: false },
    dialogDefaults: {
      merge: { noFastForward: true, squashCommits: false, noCommit: false },
      cherryPick: { recordOrigin: false, noCommit: false },
      stashUncommittedChanges: { includeUntracked: false },
      createWorktree: { openTerminal: true },
      removeWorktree: { deleteBranch: true }
    }
  };
}

// Closes whatever a previous test left open, then renders the given commits again.
async function resetView(columnWidths: number[] | null, options: LoadOptions = {}): Promise<void> {
  await flushMicrotasks();
  flushFrames();
  for (const entry of Object.values(dropdowns)) entry.open = false;
  if (contextMenu.isContextMenuActive()) contextMenu.hideContextMenu();
  if (dialogs.isDialogActive()) dialogs.hideDialog();
  if (popups().length > 0) fire(document.body, "click");
  const findInput = document.getElementById("findInput") as HTMLInputElement | null;
  if (findInput !== null && document.querySelector(".findWidget.active") !== null) {
    fire(document.getElementById("findClose")!, "click");
  }
  if (document.getElementById("commitDetails") !== null) pressEscape();
  resetLayout();
  loadRepos(columnWidths);
  loadCommits(options);
  await flushMicrotasks();
  flushFrames();
  vi.clearAllMocks();
  frames.requested = 0;
}

beforeAll(async () => {
  styleElem = document.createElement("style");
  styleElem.textContent = FIXTURE_CSS;
  document.head.appendChild(styleElem);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return makeRect(fixtureWidth(this));
  });
  const clientWidthGetter = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth")!.get!;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
    this: HTMLElement
  ) {
    return this instanceof HTMLTableCellElement && this.tagName === "TH" && this.cellIndex === 1
      ? layout.headerClientWidth
      : clientWidthGetter.call(this);
  });
  stubProperty(
    globalThis,
    "requestAnimationFrame",
    (callback: FrameRequestCallback) => {
      const id = frames.nextId++;
      frames.queue.set(id, callback);
      frames.requested++;
      return id;
    },
    fileStubs
  );
  stubProperty(
    globalThis,
    "cancelAnimationFrame",
    (id: number) => {
      frames.queue.delete(id);
    },
    fileStubs
  );
  stubProperty(globalThis, "ResizeObserver", FakeResizeObserver, fileStubs);
  setupWebviewDom();

  await import("../../web/main");
  contextMenu = await import("../../web/contextMenu");
  dialogs = await import("../../web/dialogs");
  refMenu = await import("../../web/refMenu");
  worktreeMenu = await import("../../web/worktreeMenu");
  stashMenu = await import("../../web/stashMenu");
  findWidgetModule = await import("../../web/findWidget");
  messageHandler = await import("../../web/messageHandler");
  findWidgetClose = vi.spyOn(findWidgetModule.FindWidget.prototype, "close");

  dispatchMessage({
    command: "loadBranches",
    branches: ["main"],
    head: "main",
    hard: false,
    isRepo: true
  });
});

afterEach(() => {
  restoreProperties(testStubs);
});

afterAll(() => {
  restoreProperties(fileStubs);
  vi.restoreAllMocks();
  styleElem.remove();
});

/* ------------------------------------------------------------------ */
/* S60: rendering connection and description minimum width            */
/* ------------------------------------------------------------------ */

// @see docs/testing/perspectives/web/main-test/01-rendering-03.md
describe("ref overflow rendering and the description column width (S60)", () => {
  beforeEach(async () => {
    await resetView(null);
  });

  it("folds the AC-01 row to the first two badges and +4 and lists the other four (TC-475)", () => {
    // Case: TC-475 (AC-01, main regression)
    // Given: W = 700, outer widths [96.4, 232.8, 284.1, 232.8, 284.1, 232.8] and counter 30.7
    // When: the commits were loaded and the layout frame ran (resetView)
    const cell = descriptionCell(0);
    const refs = directRefs(cell);

    // Then: exactly one +4 counter in the row
    const rowCounters = Array.from(cell.querySelectorAll(":scope > button.refOverflowCounter"));
    expect(rowCounters.map((counter) => counter.textContent)).toEqual(["+4"]);
    // The combined badge and the first worktree stay; the other four keep their order hidden
    expect(refs.map((ref) => ref.dataset.name)).toEqual(["main", ...LONG_WORKTREES]);
    expect(refs.map((ref) => ref.classList.contains("refOverflowHidden"))).toEqual([
      false,
      false,
      true,
      true,
      true,
      true
    ]);

    // When: +4 is clicked
    const list = openList(0);

    // Then: all four hidden worktree branches are listed in order
    const clones = Array.from(list.children) as HTMLElement[];
    expect(clones.map((clone) => clone.dataset.name)).toEqual(LONG_WORKTREES.slice(1));

    // When: the third listed badge is right-clicked
    fire(clones[2], "contextmenu");

    // Then: the menu builder receives the hidden branch and its worktree
    expect(refMenu.buildRefContextMenuItems).toHaveBeenCalledTimes(1);
    expect(refMenu.buildRefContextMenuItems).toHaveBeenCalledWith(
      TEST_REPO,
      LONG_WORKTREES[3],
      clones[2],
      false,
      "main",
      undefined,
      { path: "/worktrees/4", isMainWorktree: false },
      expect.any(Function)
    );
  });

  it("never lets existing ref listeners reach the measuring clones (TC-476)", () => {
    // Case: TC-476
    // Given: contextmenu and dblclick dispatched on every clone while it is being measured
    let measuredClones = 0;
    layout.onMeasureRef = (clone) => {
      measuredClones++;
      fire(clone, "contextmenu");
      fire(clone, "dblclick");
    };

    // When: the table is rendered and measured
    loadCommits();

    // Then: neither the menu nor a checkout was triggered
    expect(measuredClones).toBe(6);
    expect(contextMenu.showContextMenu).not.toHaveBeenCalled();
    expect(refMenu.checkoutBranchAction).not.toHaveBeenCalled();
  });

  it("keeps the in-row dblclick checkout on a visible badge (TC-477)", () => {
    // Case: TC-477 (AC-14)
    // Given: the folded AC-01 row
    const badge = descriptionCell(0).querySelector<HTMLElement>('.gitRef[data-name="main"]')!;

    // When: the visible combined badge body is double-clicked
    fire(badge.querySelector(".gitRefName")!, "dblclick");

    // Then: checkout runs once with the raw local name
    expect(refMenu.checkoutBranchAction).toHaveBeenCalledTimes(1);
    expect(refMenu.checkoutBranchAction).toHaveBeenCalledWith(TEST_REPO, badge, "main");
  });

  it("adds nothing to a table without badges (TC-478)", () => {
    // Case: TC-478 (AC-13, onMinimumWidth(null) path)
    // Given/When: only rows without refs are rendered
    loadCommits({ commits: [commitOf(1, []), commitOf(2, [], { parentHashes: [] })] });

    // Then: no counter, unchanged markup and no extra min-width
    expect(counters()).toHaveLength(0);
    expect(descriptionCell(0).innerHTML).toBe(
      '<span class="commitHeadDot"></span><span class="commitMessage"><b>message 1</b></span>'
    );
    expect(contentElem().style.minWidth).toBe("");
    expect(tableElem().style.minWidth).toBe("");
  });

  it("keeps a row whose badges all fit without a counter (TC-479)", () => {
    // Case: TC-479 (AC-13, full-fit row; the minimum still comes from the counter candidates, §3.4)
    // Given/When: a row with two small badges that fit B = 420
    loadCommits({
      commits: [
        commitOf(1, [
          ["main", "head"],
          ["dev", "head"]
        ]),
        commitOf(2, [], { parentHashes: [] })
      ],
      worktrees: { branches: {}, detached: [] }
    });

    // Then: no counter and no hidden ref; the numeric minimum is applied (§3.4 / TC-046)
    expect(counters()).toHaveLength(0);
    expect(descriptionCell(0).querySelectorAll(".refOverflowHidden")).toHaveLength(0);
    expect(directRefs(descriptionCell(0)).map((ref) => ref.dataset.name)).toEqual(["main", "dev"]);
    expect(tableElem().style.minWidth).toBe("405px");
  });

  it("applies other columns + M to #content and the table (TC-480)", () => {
    // Case: TC-480 (AC-11, AC-12)
    // Given: counter candidates 35px wide → M = ceil(8 + 15 + 35 / 0.6) = 82
    layout.counterOuter = 35;

    // When: the table is rendered
    loadCommits();

    // Then: 40 + 80 + 120 + 90 + 82 = 412px on both
    expect(contentElem().style.minWidth).toBe("412px");
    expect(tableElem().style.minWidth).toBe("412px");
  });

  it("distinguishes a valid 64 from null (TC-481)", () => {
    // Case: TC-481
    // Given: counter 20px → 8 + 15 + max(33.3, 32.5) = 56.3 → floor 64
    layout.counterOuter = 20;
    loadCommits();
    // Then: 330 + 64 = 394px
    expect(contentElem().style.minWidth).toBe("394px");
    expect(tableElem().style.minWidth).toBe("394px");

    // When: a table without badges is rendered (null)
    loadCommits({ commits: [commitOf(1, []), commitOf(2, [], { parentHashes: [] })] });
    // Then: both are cleared
    expect(contentElem().style.minWidth).toBe("");
    expect(tableElem().style.minWidth).toBe("");
  });

  it("keeps the applied minimum while the cell cannot be measured (TC-482)", () => {
    // Case: TC-482
    // Given: M = 82 applied
    layout.counterOuter = 35;
    loadCommits();
    expect(tableElem().style.minWidth).toBe("412px");

    // When: every size drops to 0 and a resize triggers a layout
    layout.zero = true;
    window.dispatchEvent(new Event("resize"));
    flushFrames();

    // Then: the previous minimum stays
    expect(contentElem().style.minWidth).toBe("412px");
    expect(tableElem().style.minWidth).toBe("412px");
  });

  it("pins the other columns for display only in auto layout (TC-489)", () => {
    // Case: TC-489
    // Given/When: the auto layout table was rendered and measured (resetView)
    // Then: the other headers are pinned to their content widths (outer − padding 24)
    expect(document.getElementById("commitTable")!.className).toBe("autoLayout");
    expect(otherHeaders().map((header) => header.style.width)).toEqual([
      "16px",
      "56px",
      "96px",
      "66px"
    ]);
    expect(currentRepoState().columnWidths).toBeNull();
    expect(postedMessages("saveRepoState")).toHaveLength(0);
  });

  it.each([
    { branch: "unchanged outer size", outerWidth: null },
    { branch: "changed outer size", outerWidth: 1500 }
  ])("releases the pinned widths and schedules a layout on resize ($branch) (TC-490)", (entry) => {
    // Case: TC-490
    // Given: the pinned auto layout
    if (entry.outerWidth !== null) stubProperty(globalThis, "outerWidth", entry.outerWidth);

    // When: the window is resized
    window.dispatchEvent(new Event("resize"));

    // Then: the pins are released before the layout frame runs, which pins them again
    expect(frames.requested).toBe(1);
    expect(otherHeaders().map((header) => header.style.width)).toEqual(["", "", "", ""]);
    flushFrames();
    expect(otherHeaders().map((header) => header.style.width)).toEqual([
      "16px",
      "56px",
      "96px",
      "66px"
    ]);
  });

  it("keeps the minimum without saving when the window shrinks (TC-487)", () => {
    // Case: TC-487 (AC-11)
    // Given: M = 82 applied
    layout.counterOuter = 35;
    loadCommits();
    vi.mocked(vscode.postMessage).mockClear();

    // When: the window shrinks and the layout runs again
    layout.cellWidth = 300;
    stubProperty(globalThis, "outerWidth", 600);
    window.dispatchEvent(new Event("resize"));
    flushFrames();

    // Then: 412px stays and nothing is saved
    expect(tableElem().style.minWidth).toBe("412px");
    expect(contentElem().style.minWidth).toBe("412px");
    expect(postedMessages("saveRepoState")).toHaveLength(0);
  });

  it("uses a single controller across re-renders (TC-493)", () => {
    // Case: TC-493 (AC-17)
    // Given: the table re-rendered three times
    loadCommits();
    loadCommits();
    loadCommits();
    frames.requested = 0;

    // When: the window is resized once
    window.dispatchEvent(new Event("resize"));

    // Then: one layout frame
    expect(frames.requested).toBe(1);
  });

  it("wires the real FindWidget to the counter highlight (TC-492)", async () => {
    // Case: TC-492 (AC-08)
    // Given: the folded AC-01 row and the real find widget opened with Ctrl+F
    pressShortcut("f");
    const input = document.getElementById("findInput") as HTMLInputElement;

    // When: a term only found in a hidden worktree branch is searched
    input.value = "dune";
    input.dispatchEvent(new KeyboardEvent("keyup", { key: "e", bubbles: true }));
    await new Promise((resolveSearch) =>
      setTimeout(resolveSearch, findWidgetModule.SEARCH_DEBOUNCE_MS + 50)
    );

    // Then: one commit matches, the counter is highlighted and the list stays closed
    expect(document.getElementById("findPosition")!.textContent).toBe("1 of 1");
    const counter = counters()[0];
    expect(counter.classList.contains("refOverflowMatch")).toBe(true);
    expect(counter.textContent).toBe("+4");
    expect(popups()).toHaveLength(0);
    const hidden = descriptionCell(0).querySelector(`[data-name="${LONG_WORKTREES[3]}"]`)!;
    expect(hidden.classList.contains("refOverflowHidden")).toBe(true);
    expect(hidden.querySelectorAll(".findMatch")).toHaveLength(1);
  });

  describe("fixed layout column resizing", () => {
    const SAVED_WIDTHS = [100, 100, 100, 100];

    beforeEach(async () => {
      await resetView([...SAVED_WIDTHS]);
      layout.counterOuter = 35;
      layout.cellWidth = 120;
      loadCommits();
      vi.clearAllMocks();
      frames.requested = 0;
    });

    function drag(col: number, from: number, to: number): HTMLElement {
      const handle = document.querySelector<HTMLElement>(`.resizeCol[data-col="${col}"]`)!;
      fire(handle, "mousedown", { clientX: from });
      const header = document.getElementById("tableColHeaders")!;
      fire(header, "mousemove", { clientX: to });
      return header;
    }

    function savedColumnWidths(): number[][] {
      return postedMessages("saveRepoState").map(
        (message) => (message.state as { columnWidths: number[] }).columnWidths
      );
    }

    function headerWidths(): string[] {
      return Array.from(document.querySelectorAll<HTMLElement>("#tableColHeaders > th")).map(
        (header) => header.style.width
      );
    }

    it("stops case 0 at the description inner width − M (TC-483)", () => {
      // Case: TC-483 (AC-11)
      // Given: M = 82 and a description cell inner width of 120
      // When: the graph / description boundary is dragged 100px right and released
      const header = drag(0, 100, 200);
      fire(header, "mouseup");

      // Then: the delta is limited to 120 − 82 = 38
      expect(headerWidths()[0]).toBe("138px");
      expect(savedColumnWidths()).toEqual([[138, 100, 100, 100]]);
    });

    it("stops case 1 at the description inner width − M (TC-484)", () => {
      // Case: TC-484 (AC-11)
      // When: the description / date boundary is dragged 100px left and released
      const header = drag(1, 200, 100);
      fire(header, "mouseup");

      // Then: the delta is limited to −38 and the date column grows by 38
      expect(headerWidths()[2]).toBe("138px");
      expect(savedColumnWidths()).toEqual([[100, 138, 100, 100]]);
    });

    it("keeps the 40px floor between the other columns (TC-485)", () => {
      // Case: TC-485
      // When: the date / author boundary is dragged 100px left and released
      const header = drag(2, 200, 100);
      fire(header, "mouseup");

      // Then: the date column stops at 40 and the author column takes the rest
      expect(headerWidths()[2]).toBe("40px");
      expect(headerWidths()[3]).toBe("160px");
      expect(savedColumnWidths()).toEqual([[100, 40, 160, 100]]);
    });

    it("applies the minimum to a narrow saved width without saving (TC-486)", async () => {
      // Case: TC-486 (AC-11)
      // Given: narrow saved widths [400, 100, 100, 100] whose headers are 424 / 124 / 124 / 124
      await resetView([400, 100, 100, 100]);
      layout.counterOuter = 35;
      layout.cellWidth = 120;
      layout.otherHeaderWidths = [424, 124, 124, 124];

      // When: the table is rendered with M = 82
      loadCommits();

      // Then: 796 + 82 = 878px keeps the description cell ≥ 82 while the saved widths stay
      expect(tableElem().style.minWidth).toBe("878px");
      expect(contentElem().style.minWidth).toBe("878px");
      expect(document.getElementById("commitTable")!.className).toBe("fixedLayout");
      expect(currentRepoState().columnWidths).toEqual([400, 100, 100, 100]);
      expect(postedMessages("saveRepoState")).toHaveLength(0);
    });

    it("saves only the user's drag, not the automatic correction (TC-488)", () => {
      // Case: TC-488 (AC-11)
      // Given/When: a user drag of case 0 (+20) followed by a resize and another layout
      const header = drag(0, 100, 120);
      fire(header, "mouseup");
      window.dispatchEvent(new Event("resize"));
      flushFrames();

      // Then: exactly one save carrying the dragged widths
      expect(savedColumnWidths()).toEqual([[120, 100, 100, 100]]);
    });

    it("schedules a layout during and after a drag, once per frame (TC-491)", () => {
      // Case: TC-491 (AC-11)
      // When: mousemove twice and mouseup happen in one frame
      const header = drag(0, 100, 110);
      fire(header, "mousemove", { clientX: 115 });
      fire(header, "mouseup");

      // Then: one frame was requested
      expect(frames.requested).toBe(1);

      // When: that frame ran and another drag ends with mouseup alone
      flushFrames();
      frames.requested = 0;
      fire(document.querySelector('.resizeCol[data-col="0"]')!, "mousedown", { clientX: 100 });
      fire(header, "mouseup");

      // Then: mouseup schedules its own layout
      expect(frames.requested).toBe(1);
    });

    it("falls back to the header 64px limit when M is null (TC-481)", () => {
      // Case: TC-481 (null path of the drag limit)
      // Given: a table without badges (M = null) and a description header clientWidth of 200
      loadCommits({ commits: [commitOf(1, []), commitOf(2, [], { parentHashes: [] })] });
      expect(tableElem().style.minWidth).toBe("");

      // When: the description / date boundary is dragged 300px left and released
      const header = drag(1, 400, 100);
      fire(header, "mouseup");

      // Then: the delta stops at −(200 − 64) = −136
      expect(headerWidths()[2]).toBe("236px");
    });
  });
});

/* ------------------------------------------------------------------ */
/* S57: right-click from the row and from the list                    */
/* ------------------------------------------------------------------ */

// Row 1: every kind below an oversized checked-out branch, so all of them are in the list.
function menuCommits(): GitCommitNode[] {
  return [
    commitOf(1, [
      ["main", "head"],
      ["origin/main", "remote"],
      ["feature/x", "head"],
      ["origin/feature/x", "remote"],
      ["origin/dev", "remote"],
      ["v1.0", "tag"],
      ["feat&x", "head"]
    ]),
    commitOf(2, [["stash-side", "head"]], {
      parentHashes: [],
      stash: { selector: "stash@{0}", baseHash: hashOf(3), untrackedFilesHash: null }
    })
  ];
}

const MENU_WORKTREES: WorktreeCollection = {
  branches: { "feature/x": { path: "/tmp/wtx", isMain: false } },
  detached: [{ path: "/tmp/wt8", isMain: false, head: hashOf(1) }]
};

function loadMenuCommits(): void {
  layout.badgeOuter = { main: 900, "@{0}": 900 };
  loadCommits({ commits: menuCommits(), worktrees: MENU_WORKTREES });
  vi.clearAllMocks();
}

function inRow(name: string, rowIndex = 0): HTMLElement {
  return descriptionCell(rowIndex).querySelector<HTMLElement>(
    `:scope > .gitRef[data-name="${name}"]`
  )!;
}

function lastBuilderArgs(): unknown[] {
  const calls = vi.mocked(refMenu.buildRefContextMenuItems).mock.calls;
  expect(calls).toHaveLength(1);
  return calls[0];
}

// The path highlight callback (8th argument) is a fresh closure per menu, so only the first 7 compare.
const BUILDER_ARG_COUNT = 7;
function withoutSource(args: unknown[]): unknown[] {
  return args.slice(0, BUILDER_ARG_COUNT).filter((_arg, index) => index !== 2);
}

function rightClickInRowAndInList(
  pickRow: () => Element,
  pickClone: (list: HTMLElement) => Element,
  rowIndex = 0
): { row: unknown[]; list: unknown[]; clone: Element } {
  fire(pickRow(), "contextmenu");
  const row = lastBuilderArgs();
  vi.clearAllMocks();
  const list = openList(rowIndex);
  const target = pickClone(list);
  fire(target, "contextmenu");
  return { row, list: lastBuilderArgs(), clone: target.closest(".gitRef")! };
}

// @see docs/testing/perspectives/web/main-test/02-context-menu-01.md
describe("ref badge right-click from the row and the list (S57)", () => {
  beforeEach(async () => {
    await resetView(null);
    loadMenuCommits();
  });

  it("passes the existing arguments for an in-row worktree branch (TC-445)", () => {
    // Case: TC-445 (menu source is the launching button: 13-keyboard-accessibility-02.md S78 TC-743)
    // Given: the in-row badge of feature/x (worktree /tmp/wtx, remote origin)
    const badge = inRow("feature/x");

    // When: its body is right-clicked
    fire(badge, "contextmenu");

    // Then: the builder and showContextMenu receive the pre-existing arguments
    expect(refMenu.buildRefContextMenuItems).toHaveBeenCalledTimes(1);
    expect(refMenu.buildRefContextMenuItems).toHaveBeenCalledWith(
      TEST_REPO,
      "feature/x",
      badge,
      false,
      "main",
      ["origin"],
      { path: "/tmp/wtx", isMainWorktree: false },
      expect.any(Function)
    );
    const showArgs = vi.mocked(contextMenu.showContextMenu).mock.calls[0];
    expect(showArgs[1]).toBe(MENU_ITEMS);
    expect(showArgs[2]).toBe(menuSourceOf(badge));
  });

  it("selects the remote of a combined badge (TC-446)", () => {
    // Case: TC-446
    // When: the combined remote label of main is right-clicked
    fire(inRow("main").querySelector(".gitRefHeadRemote")!, "contextmenu");

    // Then: origin/main is handled as a remote without worktree info
    const args = lastBuilderArgs();
    expect([args[1], args[3], args[6]]).toEqual(["origin/main", true, null]);
  });

  it("selects the remote through a search mark inside the remote label (TC-447)", () => {
    // Case: TC-447 (AC-09)
    // Given: the remote label text wrapped in a search mark
    const remote = inRow("main").querySelector(".gitRefHeadRemote")!;
    remote.innerHTML = '<span class="findMatch">ori</span>gin';

    // When: the mark itself is right-clicked
    fire(remote.querySelector(".findMatch")!, "contextmenu");

    // Then: the same arguments as TC-446
    const args = lastBuilderArgs();
    expect([args[1], args[3], args[6]]).toEqual(["origin/main", true, null]);
  });

  it.each([
    { part: "icon", selector: ".codicon" },
    { part: "name", selector: ".gitRefName" }
  ])("selects the local branch for the $part of a combined badge (TC-448)", (entry) => {
    // Case: TC-448
    // When: a non-remote child of the combined badge is right-clicked
    fire(inRow("main").querySelector(entry.selector)!, "contextmenu");

    // Then: the local branch main is used
    const args = lastBuilderArgs();
    expect([args[1], args[3]]).toEqual(["main", false]);
  });

  it("passes the in-row arguments for the listed worktree branch (TC-449)", () => {
    // Case: TC-449 (AC-03; the menu source is the clone's button: 13-keyboard-accessibility-02.md S78 TC-743)
    // When: feature/x is right-clicked in the row and then in the list
    const result = rightClickInRowAndInList(
      () => inRow("feature/x"),
      (list) => list.querySelector('[data-name="feature/x"]')!
    );

    // Then: every argument but the source element matches, and the clone's button is the menu source
    expect(withoutSource(result.list)).toEqual(withoutSource(result.row));
    expect(result.list[2]).toBe(result.clone);
    expect(vi.mocked(contextMenu.showContextMenu).mock.calls[0][2]).toBe(
      menuSourceOf(result.clone)
    );
  });

  it("selects the remote of a listed combined badge (TC-450)", () => {
    // Case: TC-450 (AC-03)
    // When: the remote label of the listed feature/x | origin clone is right-clicked
    openList(0);
    fire(popups()[0].querySelector('[data-name="feature/x"] .gitRefHeadRemote')!, "contextmenu");

    // Then: origin/feature/x as a remote
    const args = lastBuilderArgs();
    expect([args[1], args[3]]).toEqual(["origin/feature/x", true]);
  });

  it("uses the detached worktree builder for a listed detached worktree (TC-451)", () => {
    // Case: TC-451 (AC-03)
    // When: the listed detached worktree is right-clicked
    const list = openList(0);
    fire(list.querySelector('[data-worktree-path="/tmp/wt8"]')!, "contextmenu");

    // Then: only the detached worktree builder runs with the repo and the path
    expect(worktreeMenu.buildDetachedWorktreeContextMenuItems).toHaveBeenCalledTimes(1);
    expect(worktreeMenu.buildDetachedWorktreeContextMenuItems).toHaveBeenCalledWith(
      TEST_REPO,
      "/tmp/wt8"
    );
    expect(refMenu.buildRefContextMenuItems).not.toHaveBeenCalled();
  });

  it.each(["v1.0", "origin/dev"])("passes the in-row arguments for listed %s (TC-452)", (name) => {
    // Case: TC-452 (AC-03)
    // When: the ref is right-clicked in the row and then in the list
    const result = rightClickInRowAndInList(
      () => inRow(name),
      (list) => list.querySelector(`[data-name="${name}"]`)!
    );

    // Then: identical arguments apart from the source element
    expect(result.list[1]).toBe(name);
    expect(withoutSource(result.list)).toEqual(withoutSource(result.row));
  });

  it("opens the stash menu from the stash badge in the row and in the list (TC-453)", () => {
    // Case: TC-453 (AC-14; the stash label source is the button: 13-keyboard-accessibility-02.md S78 TC-744)
    // Given: the stash row (hashOf(2), stash@{0}) and its in-row stash badge
    const row = commitRow(1);
    const rowBadge = descriptionCell(1).querySelector<HTMLElement>(":scope > .gitRef.stash")!;
    expect(rowBadge.getAttribute("data-stash-hash")).toBe(hashOf(2));
    expect(inRow("stash-side", 1).getAttribute("data-stash-hash")).toBeNull();

    // When: the in-row badge is right-clicked
    fire(rowBadge, "contextmenu");

    // Then: the stash builder gets the original row and the badge is the menu source
    expect(stashMenu.buildStashContextMenuItems).toHaveBeenCalledTimes(1);
    const rowBuilderArgs = vi.mocked(stashMenu.buildStashContextMenuItems).mock.calls[0];
    expect(rowBuilderArgs[0]).toBe(TEST_REPO);
    expect(rowBuilderArgs[1]).toBe(hashOf(2));
    expect(rowBuilderArgs[2]).toBe("stash@{0}");
    expect(rowBuilderArgs[3]).toBe(row);
    expect(contextMenu.showContextMenu).toHaveBeenCalledTimes(1);
    const rowShowArgs = vi.mocked(contextMenu.showContextMenu).mock.calls[0];
    expect(rowShowArgs[2]).toBe(menuSourceOf(rowBadge));
    expect(rowShowArgs[3]).toEqual(RECENT_ACTIONS);
    expect(refMenu.buildRefContextMenuItems).not.toHaveBeenCalled();
    expect(worktreeMenu.buildDetachedWorktreeContextMenuItems).not.toHaveBeenCalled();

    // When: the listed clone of the same badge is right-clicked
    vi.mocked(stashMenu.buildStashContextMenuItems).mockClear();
    vi.mocked(contextMenu.showContextMenu).mockClear();
    const list = openList(1);
    const clone = list.querySelector<HTMLElement>(".gitRef.stash")!;
    expect(clone).not.toBe(rowBadge);
    expect(clone.getAttribute("data-stash-hash")).toBe(hashOf(2));
    fire(clone, "contextmenu");

    // Then: the builder still gets the original row while the clone is the menu source
    expect(stashMenu.buildStashContextMenuItems).toHaveBeenCalledTimes(1);
    const listBuilderArgs = vi.mocked(stashMenu.buildStashContextMenuItems).mock.calls[0];
    expect(listBuilderArgs[0]).toBe(TEST_REPO);
    expect(listBuilderArgs[1]).toBe(hashOf(2));
    expect(listBuilderArgs[2]).toBe("stash@{0}");
    expect(listBuilderArgs[3]).toBe(row);
    expect(contextMenu.showContextMenu).toHaveBeenCalledTimes(1);
    const listShowArgs = vi.mocked(contextMenu.showContextMenu).mock.calls[0];
    expect(listShowArgs[2]).toBe(menuSourceOf(clone));
    expect(listShowArgs[3]).toEqual(RECENT_ACTIONS);
    expect(refMenu.buildRefContextMenuItems).not.toHaveBeenCalled();
    expect(worktreeMenu.buildDetachedWorktreeContextMenuItems).not.toHaveBeenCalled();
  });

  it("passes a raw special-character name from the list (TC-454)", () => {
    // Case: TC-454
    // When: the listed feat&x is right-clicked
    const list = openList(0);
    fire(list.querySelector('[data-name="feat&x"]')!, "contextmenu");

    // Then: the builder receives the raw name
    expect(lastBuilderArgs()[1]).toBe("feat&x");
  });

  it("forwards the recent actions for a listed badge (TC-456)", () => {
    // Case: TC-456
    // When: a listed badge is right-clicked
    const list = openList(0);
    fire(list.querySelector('[data-name="v1.0"]')!, "contextmenu");

    // Then: showContextMenu receives the repository's recent actions
    expect(vi.mocked(contextMenu.showContextMenu).mock.calls[0][3]).toEqual(RECENT_ACTIONS);
  });
});

// @see docs/testing/perspectives/web/main-test/02-context-menu-01.md
describe("listed badge operations through the real context menu (S57)", () => {
  beforeEach(async () => {
    await resetView(null);
    const actual = await vi.importActual<RefMenuModule>("../../web/refMenu");
    vi.mocked(refMenu.buildRefContextMenuItems).mockImplementation(actual.buildRefContextMenuItems);
    loadMenuCommits();
  });

  afterEach(() => {
    vi.mocked(refMenu.buildRefContextMenuItems).mockImplementation(() => MENU_ITEMS as never);
    if (dialogs.isDialogActive()) dialogs.hideDialog();
  });

  function runRemoveWorktree(badge: Element): { dialogHtml: string; payload: unknown } {
    fire(badge, "contextmenu");
    const more = Array.from(
      document.querySelectorAll<HTMLElement>("#contextMenu li.contextMenuParent")
    ).find((item) => item.textContent?.startsWith("More"))!;
    more.dispatchEvent(new MouseEvent("mouseenter"));
    const item = Array.from(
      document.querySelectorAll<HTMLElement>("ul.contextMenuSubmenu li.contextMenuItem")
    ).find((entry) => entry.textContent?.startsWith("Remove Worktree"))!;
    const listOpenWithMenu = popups().length;
    fire(item, "click");
    const listOpenAfterItem = popups().length;
    const dialogHtml = document.getElementById("dialog")!.innerHTML;
    vi.mocked(vscode.postMessage).mockClear();
    fire(document.getElementById("dialogAction")!, "click");
    const payload = postedMessages("removeWorktree")[0];
    return { dialogHtml, payload: { payload, listOpenWithMenu, listOpenAfterItem } };
  }

  // @see docs/testing/perspectives/web/main-test/13-keyboard-accessibility-02.md
  it("passes the list's focus options on a keyboard launch from a clone (TC-725)", () => {
    // Case: TC-725 (K37); S75 owner case placed here because this file wires the real menu spy
    // Given: the in-row menu of feature/x as the reference, then its listed clone focused
    const titlesOf = (items: unknown): (string | null)[] =>
      (items as ContextMenuElement[]).map((item) => (item === null ? null : item.title));
    fire(inRow("feature/x"), "contextmenu");
    const rowTitles = titlesOf(vi.mocked(contextMenu.showContextMenu).mock.calls[0][1]);
    contextMenu.hideContextMenu();
    vi.clearAllMocks();
    const list = openList(0);
    const counter = descriptionCell(0).querySelector("button.refOverflowCounter");
    const part = list.querySelector<HTMLElement>('[data-name="feature/x"] button.gitRefButton')!;
    part.focus();

    // When: Shift+F10 is pressed on the clone
    const event = new KeyboardEvent("keydown", {
      key: "F10",
      shiftKey: true,
      bubbles: true,
      cancelable: true
    });
    part.dispatchEvent(event);

    // Then: the same menu opens from the clone with the counter as Tab origin; onTabExit closes the list
    expect(contextMenu.showContextMenu).toHaveBeenCalledTimes(1);
    const [trigger, items, source, , focusOptions] = vi.mocked(contextMenu.showContextMenu).mock
      .calls[0] as [unknown, unknown, unknown, unknown, ContextMenuFocusOptions];
    expect(trigger).toBe(event);
    expect(source).toBe(part);
    expect(titlesOf(items)).toEqual(rowTitles);
    expect(focusOptions.tabOrigin).toBe(counter);
    expect(contextMenu.isContextMenuActive()).toBe(true);
    expect(popups()).toEqual([list]);
    focusOptions.onTabExit();
    expect(popups()).toHaveLength(0);
    contextMenu.hideContextMenu();
  });

  it("runs More › Remove Worktree from the list exactly like from the row (TC-455)", () => {
    // Case: TC-455 (AC-03)
    // Given: the same worktree branch in the row and in the list
    // When: More › Remove Worktree… is chosen and confirmed from the row
    const fromRow = runRemoveWorktree(inRow("feature/x"));
    // When: the same is done from the listed clone
    const list = openList(0);
    const fromList = runRemoveWorktree(list.querySelector('[data-name="feature/x"]')!);

    // Then: the same confirmation dialog and the same message
    expect(fromList.dialogHtml).toBe(fromRow.dialogHtml);
    expect(fromRow.dialogHtml).toContain("/tmp/wtx");
    expect(fromList.payload).toEqual({
      payload: {
        command: "removeWorktree",
        repo: TEST_REPO,
        worktreePath: "/tmp/wtx",
        branchName: "feature/x",
        deleteBranch: true
      },
      listOpenWithMenu: 1,
      listOpenAfterItem: 1
    });
    expect((fromRow.payload as { payload: unknown }).payload).toEqual(
      (fromList.payload as { payload: unknown }).payload
    );
  });
});

/* ------------------------------------------------------------------ */
/* S58: Escape closes the list step by step                           */
/* ------------------------------------------------------------------ */

function expandCommitDetails(): void {
  fire(commitRow(1), "click");
  dispatchMessage({
    command: "commitDetails",
    commitDetails: {
      hash: hashOf(2),
      parents: [],
      author: "",
      email: "",
      date: 0,
      committer: "",
      committerEmail: "",
      body: "",
      fileChanges: []
    }
  });
  expect(document.getElementById("commitDetails")).not.toBeNull();
}

// @see docs/testing/perspectives/web/main-test/04-keyboard-selection-01.md
describe("handleEscape with the ref list (S58)", () => {
  beforeEach(async () => {
    await resetView(null);
  });

  it("closes the list-origin menu first, then only the list (TC-457, TC-458)", () => {
    // Case: TC-457 / TC-458 (AC-04)
    // Given: details expanded, find open, the list open and a menu opened from a clone
    expandCommitDetails();
    pressShortcut("f");
    const list = openList(0);
    fire(list.children[0], "contextmenu");
    expect(contextMenu.isContextMenuActive()).toBe(true);
    vi.clearAllMocks();

    // When: Escape is pressed once (TC-457)
    pressEscape();
    // Then: only the menu closes
    expect(contextMenu.hideContextMenu).toHaveBeenCalledTimes(1);
    expect(dialogs.hideDialog).not.toHaveBeenCalled();
    expect(popups()).toHaveLength(1);

    // When: Escape is pressed again (TC-458)
    pressEscape();
    // Then: only the list closes; find and details stay
    expect(popups()).toHaveLength(0);
    expect(findWidgetClose).not.toHaveBeenCalled();
    expect(document.getElementById("commitDetails")).not.toBeNull();
  });

  it("closes an open dialog before the list (TC-459)", () => {
    // Case: TC-459
    // Given: the list and a dialog
    openList(0);
    dialogs.showConfirmationDialog("Confirm?", () => {}, null);
    vi.clearAllMocks();

    // When: Escape is pressed
    pressEscape();

    // Then: only the dialog closes
    expect(dialogs.hideDialog).toHaveBeenCalledTimes(1);
    expect(popups()).toHaveLength(1);
  });

  it.each(["repoSelect", "branchSelect", "authorSelect"])(
    "cancels the open %s dropdown before the list (TC-460)",
    (id) => {
      // Case: TC-460 (the dropdown stage cancels instead of applying: S72 TC-692)
      // Given: the list and one open dropdown
      openList(0);
      dropdowns[id].open = true;

      // When: Escape is pressed
      pressEscape();

      // Then: only that dropdown is cancelled
      expect(dropdowns[id].cancelAndClose).toHaveBeenCalledTimes(1);
      expect(dropdowns[id].close).not.toHaveBeenCalled();
      expect(popups()).toHaveLength(1);
    }
  );

  it("closes the list before find and details (TC-461)", () => {
    // Case: TC-461 (AC-04)
    // Given: details expanded, find open and the list open
    expandCommitDetails();
    pressShortcut("f");
    openList(0);

    // When: Escape is pressed
    pressEscape();

    // Then: only the list closes
    expect(popups()).toHaveLength(0);
    expect(findWidgetClose).not.toHaveBeenCalled();
    expect(document.getElementById("commitDetails")).not.toBeNull();
  });

  it("falls through to find when no list is open (TC-462)", () => {
    // Case: TC-462
    // Given: find open and no list
    pressShortcut("f");

    // When: Escape is pressed
    pressEscape();

    // Then: find closes
    expect(findWidgetClose).toHaveBeenCalledTimes(1);
  });

  it("does nothing when nothing is open (TC-463)", () => {
    // Case: TC-463
    // When: Escape is pressed with everything closed
    pressEscape();

    // Then: no hide / close call and no list
    expect(contextMenu.hideContextMenu).not.toHaveBeenCalled();
    expect(dialogs.hideDialog).not.toHaveBeenCalled();
    for (const entry of Object.values(dropdowns)) {
      expect(entry.close).not.toHaveBeenCalled();
      expect(entry.cancelAndClose).not.toHaveBeenCalled();
    }
    expect(findWidgetClose).not.toHaveBeenCalled();
    expect(popups()).toHaveLength(0);
  });

  // @see docs/testing/perspectives/web/main-test/13-keyboard-accessibility-01.md
  it("closes the clone menu, then the list, and lands on the counter (TC-697)", async () => {
    // Case: TC-697 (S72; S58 TC-457 / TC-458 / TC-461 carried over with the real focus moves).
    // A keyboard launch needs actionable items, so the real ref builder is used here.
    const actual = await vi.importActual<RefMenuModule>("../../web/refMenu");
    vi.mocked(refMenu.buildRefContextMenuItems).mockImplementation(actual.buildRefContextMenuItems);
    // Given: details expanded, find open, the list open and a menu opened by keyboard from a clone
    expandCommitDetails();
    pressShortcut("f");
    const list = openList(0);
    const part = requireElement(
      list.children[0].querySelector<HTMLElement>("button.gitRefButton"),
      "listed clone button"
    );
    part.focus();
    part.dispatchEvent(
      new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true })
    );
    vi.mocked(refMenu.buildRefContextMenuItems).mockImplementation(() => MENU_ITEMS as never);
    expect(contextMenu.isContextMenuActive()).toBe(true);
    expect(document.activeElement).toBe(document.querySelector("#contextMenu li.contextMenuItem"));
    const counter = requireElement(
      descriptionCell(0).querySelector<HTMLElement>(":scope > button.refOverflowCounter"),
      "counter"
    );
    vi.clearAllMocks();

    // When: Escape is pressed once on the focused item
    pressEscapeOn(document.activeElement!);

    // Then: only the menu closes and focus returns to the clone
    expect(contextMenu.isContextMenuActive()).toBe(false);
    expect(popups()).toEqual([list]);
    expect(document.activeElement).toBe(list.querySelector("button.gitRefButton"));

    // When: Escape is pressed again on the clone
    pressEscapeOn(document.activeElement!);

    // Then: only the list closes, focus lands on the counter, find and details stay
    expect(popups()).toHaveLength(0);
    expect(document.activeElement).toBe(counter);
    expect(findWidgetClose).not.toHaveBeenCalled();
    expect(document.querySelector(".findWidget.active")).not.toBeNull();
    expect(document.getElementById("commitDetails")).not.toBeNull();
    expect(vscode.postMessage).not.toHaveBeenCalled();
  });

  // @see docs/testing/perspectives/web/main-test/13-keyboard-accessibility-01.md
  it("closes a real dialog and a dropdown before the list (TC-698)", () => {
    // Case: TC-698 (S72; S58 TC-459 / TC-460 carried over). The dialog is the real component;
    // the dropdowns are this file's mocks, so their stage only fixes the order here and the
    // cancel semantics are main.keyboard.test.ts TC-692.
    // Given: the list and a confirmation dialog
    const list = openList(0);
    dialogs.showConfirmationDialog("Confirm?", () => {}, null);
    expect(dialogs.isDialogActive()).toBe(true);
    vi.clearAllMocks();

    // When: Escape is pressed
    pressEscape();

    // Then: only the dialog closes
    expect(dialogs.isDialogActive()).toBe(false);
    expect(popups()).toEqual([list]);

    // Given / When: each toolbar dropdown reports itself open while the list stays
    for (const id of ["repoSelect", "branchSelect", "authorSelect"]) {
      dropdowns[id].open = true;
      pressEscape();
      dropdowns[id].open = false;

      // Then: that dropdown is cancelled (not applied) and the list is untouched
      expect(dropdowns[id].cancelAndClose).toHaveBeenCalledTimes(1);
      expect(dropdowns[id].close).not.toHaveBeenCalled();
      expect(popups()).toEqual([list]);
    }
  });
});

/* ------------------------------------------------------------------ */
/* S59: list and controller lifecycle                                 */
/* ------------------------------------------------------------------ */

function openListWithMenu(): { list: HTMLElement; clone: HTMLElement } {
  const list = openList(0);
  const clone = list.children[0] as HTMLElement;
  fire(clone, "contextmenu");
  expect(menuSourceOf(clone).classList.contains("contextMenuActive")).toBe(true);
  vi.clearAllMocks();
  return { list, clone };
}

async function restoreTestRepo(): Promise<void> {
  dispatchMessage({ command: "selectRepo", repo: TEST_REPO });
  dispatchMessage({
    command: "loadBranches",
    branches: ["main"],
    head: "main",
    hard: true,
    isRepo: true
  });
  await resetView(null);
}

// @see docs/testing/perspectives/web/main-test/05-state-response-02.md
describe("ref list lifecycle on replacement, switching and scrolling (S59)", () => {
  beforeEach(async () => {
    await resetView(null);
  });

  it("closes the list and its menu when changed refs replace the table (TC-464)", () => {
    // Case: TC-464 (AC-06)
    // Given: the list and a list-origin menu
    const { list, clone } = openListWithMenu();

    // When: commits with a new tag are loaded
    const commits = ac01Commits();
    commits[0].refs.push({ hash: hashOf(1), name: "v2.0", type: "tag" });
    loadCommits({ commits });

    // Then: the menu was hidden, the old list is gone and the new table has its counter
    expect(contextMenu.hideContextMenu).toHaveBeenCalled();
    expect(list.isConnected).toBe(false);
    expect(clone.isConnected).toBe(false);
    expect(counters().map((counter) => counter.textContent)).toEqual(["+5"]);
  });

  it("keeps the list on an unchanged update (TC-465)", () => {
    // Case: TC-465 (AC-07)
    // Given: the list open and the applied minimum
    const list = openList(0);
    const minWidth = tableElem().style.minWidth;
    vi.clearAllMocks();

    // When: the same commits arrive without forceRender
    loadCommits({ hard: false });

    // Then: the same list stays and the minimum is untouched
    expect(popups()).toEqual([list]);
    expect(contextMenu.hideContextMenu).not.toHaveBeenCalled();
    expect(minWidth).toBe("405px");
    expect(tableElem().style.minWidth).toBe(minWidth);
    expect(contentElem().style.minWidth).toBe(minWidth);
  });

  it("closes the list when more commits are loaded (TC-466)", () => {
    // Case: TC-466 (AC-06)
    // Given: the list open
    const list = openList(0);
    const clone = list.children[0];

    // When: more commits arrive
    const commits = ac01Commits();
    commits[1].parentHashes = [hashOf(3)];
    commits.push(commitOf(3, [], { parentHashes: [] }));
    loadCommits({ commits });

    // Then: the old list and clones are gone
    expect(popups()).toHaveLength(0);
    expect(clone.isConnected).toBe(false);
  });

  it("closes and detaches before the repository dropdown requests data (TC-467)", async () => {
    // Case: TC-467 (AC-06)
    // Given: the list open; every posted message records the UI state at that moment
    openList(0);
    const states: string[] = [];
    const postMessage = vi.mocked(vscode.postMessage);
    const post = postMessage.getMockImplementation()!;

    // When: another repository is chosen
    await postMessage.withImplementation(
      (message) => {
        const command = (message as { command: string }).command;
        states.push(`${command}:${popups().length}:${contentElem().style.minWidth}`);
        post(message);
      },
      () => dropdowns.repoSelect.callback!(OTHER_REPO as never)
    );

    // Then: the load request is sent with no list and no minimum
    expect(states).toContain("loadBranches:0:");
    expect(states.every((state) => state.endsWith(":0:"))).toBe(true);
    dropdowns.repoSelect.callback!(TEST_REPO as never);
    await restoreTestRepo();
  });

  it("closes and detaches on selectRepo for a known repository (TC-468)", async () => {
    // Case: TC-468 (AC-06)
    // Given: the list open
    openList(0);

    // When: another known repository is selected
    dispatchMessage({ command: "selectRepo", repo: OTHER_REPO });

    // Then: no list; the controller is detached (minimum cleared, no layout on resize)
    expect(popups()).toHaveLength(0);
    expect(contentElem().style.minWidth).toBe("");
    frames.requested = 0;
    window.dispatchEvent(new Event("resize"));
    expect(frames.requested).toBe(0);
    await restoreTestRepo();
  });

  it("keeps the list when selectRepo names an unknown repository (TC-469)", () => {
    // Case: TC-469
    // Given: the list open
    const list = openList(0);

    // When: an unknown repository is selected
    dispatchMessage({ command: "selectRepo", repo: "/test/unknown" });

    // Then: the early return keeps the list
    expect(popups()).toEqual([list]);
  });

  it("closes and detaches when loadRepos drops the current repository (TC-470)", async () => {
    // Case: TC-470 (AC-06)
    // Given: the list open
    openList(0);

    // When: the repository list no longer contains the current repository
    loadRepos(null, [OTHER_REPO]);

    // Then: no list and no minimum
    expect(popups()).toHaveLength(0);
    expect(contentElem().style.minWidth).toBe("");
    loadRepos(null);
    await restoreTestRepo();
  });

  it("keeps the list when loadRepos still contains the current repository (TC-471)", () => {
    // Case: TC-471
    // Given: the list open
    const list = openList(0);

    // When: the repository list is reloaded with the current repository
    loadRepos(null);

    // Then: the list stays
    expect(popups()).toEqual([list]);
  });

  it("closes and detaches when a hard refresh shows the loading header (TC-472)", async () => {
    // Case: TC-472
    // Given: the list open
    openList(0);

    // When: a hard refresh is requested with Ctrl+R
    pressShortcut("r");

    // Then: the loading header replaced the table with no list and no minimum
    expect(document.getElementById("loadingHeader")).not.toBeNull();
    expect(popups()).toHaveLength(0);
    expect(contentElem().style.minWidth).toBe("");
    await restoreTestRepo();
  });

  it("closes the list and its menu when the table scrolls (TC-473)", () => {
    // Case: TC-473 (AC-06)
    // Given: the list and a list-origin menu
    openListWithMenu();

    // When: the scroll container scrolls
    document.getElementById("scrollContainer")!.dispatchEvent(new Event("scroll"));

    // Then: the list closes and the menu was hidden once
    expect(popups()).toHaveLength(0);
    expect(contextMenu.hideContextMenu).toHaveBeenCalledTimes(1);
  });

  it("keeps the list when the list itself scrolls (TC-474)", () => {
    // Case: TC-474 (AC-07)
    // Given: the list open
    const list = openList(0);

    // When: the list scrolls
    list.dispatchEvent(new Event("scroll"));

    // Then: the list stays
    expect(popups()).toEqual([list]);
  });
});

/* ------------------------------------------------------------------ */
/* S61: stash label right-click, operations and lifecycle             */
/* ------------------------------------------------------------------ */

interface StashFixture {
  readonly name: string;
  readonly index: number;
  readonly hash: string;
  readonly selector: string;
  readonly rowIndex: number;
}

// Two stashes whose numbers match neither their row index nor each other (plan §3.6).
const STASH_A: StashFixture = {
  name: "A",
  index: 11,
  hash: hashOf(11),
  selector: "stash@{2}",
  rowIndex: 0
};
const STASH_B: StashFixture = {
  name: "B",
  index: 22,
  hash: hashOf(22),
  selector: "stash@{7}",
  rowIndex: 1
};
const STASHES = [STASH_A, STASH_B];
const NORMAL_COMMIT_ROW = 2;
const STASH_HASH_ATTRIBUTE = "data-stash-hash";
const STASH_LABEL_SELECTOR = ".gitRef.stash";
const ROW_BODY_SELECTOR = ".commitMessage";
const HIDDEN_CLASS = "refOverflowHidden";
const CONTEXT_MENU_ACTIVE_CLASS = "contextMenuActive";
const DIALOG_ACTIVE_CLASS = "dialogActive";
const FIND_MATCH_CLASS = "findMatch";
const UNKNOWN_HASH = hashOf(99);
const OUT_OF_RANGE_INDEX = 99;
const OVERSIZED_BADGE_OUTER = 900;
const CREATE_BRANCH_NAME = "from-stash-test";
const SIBLING_WORKTREE_PATH = "/tmp/wtx";
const DETACHED_WORKTREE_PATH = "/tmp/wt8";
const FIND_TERM = `message ${STASH_A.index}`;
const STASH_WORKTREES: WorktreeCollection = {
  branches: { "feature/wt": { path: SIBLING_WORKTREE_PATH, isMain: false } },
  detached: [{ path: DETACHED_WORKTREE_PATH, isMain: false, head: STASH_A.hash }]
};
// Rendered texts: the stash keys fall back to themselves, "context.more" comes from the catalogue.
const MENU_APPLY = "Apply Stash…";
const MENU_POP = "Pop Stash…";
const MENU_MORE = "More...";
const MENU_CREATE_BRANCH = "Create Branch from Stash…";
const MENU_DROP = "Drop Stash…";
const MENU_COPY_NAME = "Copy Stash Name to Clipboard";
const MENU_COPY_HASH = "Copy Stash Hash to Clipboard";
const MENU_COPY_COMMIT_HASH = "Copy Commit Hash to Clipboard";
const STASH_MENU_STRUCTURE = [
  { kind: "item", text: MENU_APPLY },
  { kind: "item", text: MENU_POP },
  { kind: "divider" },
  { kind: "parent", text: MENU_MORE, children: [MENU_CREATE_BRANCH, MENU_DROP] },
  { kind: "divider" },
  { kind: "item", text: MENU_COPY_NAME },
  { kind: "item", text: MENU_COPY_HASH }
];

type Placement = "row" | "list";
const PLACEMENTS: Placement[] = ["row", "list"];
type LabelPart = "icon" | "search mark" | "body";
type MenuPath = "row body" | "in-row label" | "list clone";
const MENU_PATHS: MenuPath[] = ["row body", "in-row label", "list clone"];

// Narrow structural view of the instance handed to handleMessage; only the guard cases replace
// its lookup / commits with copies and restore the originals afterwards.
interface ViewInternals {
  commitLookup: Record<string, unknown>;
  commits: Array<GitCommitNode | undefined>;
}
let view: ViewInternals;

function stashCommit(stash: StashFixture, refs: [string, GitRef["type"]][]): GitCommitNode {
  return commitOf(stash.index, refs, {
    parentHashes: [hashOf(1)],
    stash: { selector: stash.selector, baseHash: hashOf(1), untrackedFilesHash: null }
  });
}

// Row A carries every non-stash label kind next to its stash label (TC-515 – TC-520).
function stashCommits(): GitCommitNode[] {
  return [
    stashCommit(STASH_A, [
      ["main", "head"],
      ["origin/main", "remote"],
      ["feature/x", "head"],
      ["origin/dev", "remote"],
      ["v1.0", "tag"],
      ["feature/wt", "head"]
    ]),
    stashCommit(STASH_B, []),
    commitOf(1, [], { parentHashes: [] })
  ];
}

function stashDisplay(stash: StashFixture): string {
  return stash.selector.substring("stash".length);
}

function latestView(): ViewInternals {
  const calls = vi.mocked(messageHandler.handleMessage).mock.calls;
  expect(calls.length).toBeGreaterThan(0);
  return calls[calls.length - 1][1] as unknown as ViewInternals;
}

// folded: the stash label is oversized, so it and every label behind it move into the list.
function loadStashCommits(folded: boolean): void {
  layout.badgeOuter = folded
    ? {
        [stashDisplay(STASH_A)]: OVERSIZED_BADGE_OUTER,
        [stashDisplay(STASH_B)]: OVERSIZED_BADGE_OUTER
      }
    : {};
  loadCommits({ commits: stashCommits(), worktrees: STASH_WORKTREES });
  view = latestView();
  vi.clearAllMocks();
}

function requireElement<T extends Element>(elem: T | null | undefined, description: string): T {
  if (elem === null || elem === undefined) throw new Error(`${description} is not rendered`);
  return elem;
}

function rowBody(stash: StashFixture): HTMLElement {
  return requireElement(
    commitRow(stash.rowIndex).querySelector<HTMLElement>(ROW_BODY_SELECTOR),
    `row body of stash ${stash.name}`
  );
}

function rowStashLabel(stash: StashFixture): HTMLElement {
  const label = requireElement(
    descriptionCell(stash.rowIndex).querySelector<HTMLElement>(`:scope > ${STASH_LABEL_SELECTOR}`),
    `in-row stash label ${stash.name}`
  );
  expect(label.classList.contains(HIDDEN_CLASS)).toBe(false);
  return label;
}

function listedStashClone(stash: StashFixture): HTMLElement {
  const hidden = requireElement(
    descriptionCell(stash.rowIndex).querySelector<HTMLElement>(`:scope > ${STASH_LABEL_SELECTOR}`),
    `folded stash label ${stash.name}`
  );
  expect(hidden.classList.contains(HIDDEN_CLASS)).toBe(true);
  const clone = requireElement(
    openList(stash.rowIndex).querySelector<HTMLElement>(STASH_LABEL_SELECTOR),
    `listed stash clone ${stash.name}`
  );
  expect(clone).not.toBe(hidden);
  return clone;
}

function stashLabelAt(stash: StashFixture, placement: Placement): HTMLElement {
  return placement === "row" ? rowStashLabel(stash) : listedStashClone(stash);
}

// Replaces the text node of the label's button with a search mark, as the real FindWidget does.
function wrapTextInFindMatch(label: HTMLElement): HTMLElement {
  const part = requireElement(label.querySelector("button.gitRefButton"), "stash label button");
  const text = Array.from(part.childNodes).find((node) => node.nodeType === Node.TEXT_NODE);
  if (text === undefined) throw new Error("stash label has no text node");
  const mark = document.createElement("span");
  mark.className = FIND_MATCH_CLASS;
  mark.textContent = text.textContent;
  part.replaceChild(mark, text);
  return mark;
}

// The label body stands in for its padding; real padding coordinates are a manual check.
function labelTarget(label: HTMLElement, part: LabelPart): Element {
  if (part === "icon") return requireElement(label.querySelector(".codicon"), "stash icon");
  if (part === "search mark") return wrapTextInFindMatch(label);
  return label;
}

// A listener that throws is reported by jsdom as a window error instead of from dispatchEvent.
function fireCountingWindowErrors(target: Element, type: string): number {
  const onError = vi.fn();
  window.addEventListener("error", onError);
  try {
    fire(target, type);
  } finally {
    window.removeEventListener("error", onError);
  }
  return onError.mock.calls.length;
}

function postedPayloads(): unknown[] {
  return vi.mocked(vscode.postMessage).mock.calls.map((call) => call[0]);
}

function expectStashMenuFrom(stash: StashFixture, source: HTMLElement): void {
  const row = commitRow(stash.rowIndex);
  expect(row.dataset.hash).toBe(stash.hash);
  expect(stashMenu.buildStashContextMenuItems).toHaveBeenCalledTimes(1);
  const builder = vi.mocked(stashMenu.buildStashContextMenuItems).mock;
  expect(builder.calls[0][0]).toBe(TEST_REPO);
  expect(builder.calls[0][1]).toBe(stash.hash);
  expect(builder.calls[0][2]).toBe(stash.selector);
  expect(builder.calls[0][3]).toBe(row);
  expect(contextMenu.showContextMenu).toHaveBeenCalledTimes(1);
  const showArgs = vi.mocked(contextMenu.showContextMenu).mock.calls[0];
  expect(showArgs[1]).toBe(builder.results[0].value);
  expect(showArgs[2]).toBe(menuSourceOf(source));
  expect(showArgs[3]).toEqual(RECENT_ACTIONS);
  expect(refMenu.buildRefContextMenuItems).not.toHaveBeenCalled();
  expect(worktreeMenu.buildDetachedWorktreeContextMenuItems).not.toHaveBeenCalled();
}

function expectNotAimedAt(other: StashFixture): void {
  const builderArgs = vi.mocked(stashMenu.buildStashContextMenuItems).mock.calls[0];
  expect(builderArgs[1]).not.toBe(other.hash);
  expect(builderArgs[2]).not.toBe(other.selector);
  expect(builderArgs[3]).not.toBe(commitRow(other.rowIndex));
}

function expectNothingOpened(windowErrors: number): void {
  expect(windowErrors).toBe(0);
  expect(contextMenu.showContextMenu).not.toHaveBeenCalled();
  expect(contextMenu.isContextMenuActive()).toBe(false);
  expect(stashMenu.buildStashContextMenuItems).not.toHaveBeenCalled();
  expect(refMenu.buildRefContextMenuItems).not.toHaveBeenCalled();
  expect(worktreeMenu.buildDetachedWorktreeContextMenuItems).not.toHaveBeenCalled();
  expect(vscode.postMessage).not.toHaveBeenCalled();
}

function commitsWithStash(
  stash: StashFixture,
  value: GitCommitNode["stash"] | undefined
): Array<GitCommitNode | undefined> {
  return view.commits.map((commit) =>
    commit !== undefined && commit.hash === stash.hash
      ? ({ ...commit, stash: value } as GitCommitNode)
      : commit
  );
}

function commitsWithSelector(
  stash: StashFixture,
  selector: string
): Array<GitCommitNode | undefined> {
  return view.commits.map((commit) =>
    commit !== undefined && commit.hash === stash.hash && commit.stash !== null
      ? { ...commit, stash: { ...commit.stash, selector } }
      : commit
  );
}

/* --- Real menu and dialog DOM ---------------------------------------- */

function menuItems(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("#contextMenu > li"));
}

function openMore(): HTMLElement {
  const more = requireElement(
    document.querySelector<HTMLElement>("#contextMenu li.contextMenuParent"),
    "More item"
  );
  more.dispatchEvent(new MouseEvent("mouseenter"));
  return requireElement(
    document.querySelector<HTMLElement>("ul.contextMenuSubmenu.active"),
    "More submenu"
  );
}

// Reads the rendered menu: item texts, dividers and the More children once it is opened.
function menuStructure(): unknown[] {
  return menuItems().map((item) => {
    if (item.classList.contains("contextMenuDivider")) return { kind: "divider" };
    if (item.classList.contains("contextMenuParent")) {
      const children = Array.from(openMore().querySelectorAll("li"));
      return {
        kind: "parent",
        text: item.childNodes[0].textContent,
        children: children.map((child) => child.textContent)
      };
    }
    return { kind: "item", text: item.textContent };
  });
}

function clickMenuItem(text: string): void {
  const item = menuItems().find((entry) => entry.textContent === text);
  fire(requireElement(item, `menu item ${text}`), "click");
}

function clickMoreItem(text: string): void {
  const item = Array.from(openMore().querySelectorAll<HTMLElement>("li.contextMenuItem")).find(
    (entry) => entry.textContent === text
  );
  fire(requireElement(item, `More item ${text}`), "click");
}

function dialogElem(): HTMLElement {
  return requireElement(document.getElementById("dialog"), "dialog");
}

function dialogInput(): HTMLInputElement {
  return requireElement(document.querySelector<HTMLInputElement>("#dialogInput0"), "dialog input");
}

function clickDialogButton(id: "dialogAction" | "dialogDismiss"): void {
  fire(requireElement(document.getElementById(id), id), "click");
}

function confirmCheckboxDialog(reinstateIndex: boolean): void {
  const box = dialogInput();
  expect(box.type).toBe("checkbox");
  expect(box.checked).toBe(false);
  box.checked = reinstateIndex;
  clickDialogButton("dialogAction");
}

function submitRefInputDialog(name: string): void {
  const input = dialogInput();
  expect(input.type).toBe("text");
  expect(input.value).toBe("");
  input.value = name;
  input.dispatchEvent(new Event("input"));
  clickDialogButton("dialogAction");
}

function confirmDeleteDialog(selector: string): void {
  expect(dialogs.isDialogActive()).toBe(true);
  expect(document.getElementById("dialogInput0")).toBeNull();
  expect(dialogElem().textContent).toContain(selector);
  clickDialogButton("dialogAction");
}

function applyStashPayload(stash: StashFixture, reinstateIndex: boolean): Record<string, unknown> {
  return { command: "applyStash", repo: TEST_REPO, selector: stash.selector, reinstateIndex };
}

function popStashPayload(stash: StashFixture, reinstateIndex: boolean): Record<string, unknown> {
  return { command: "popStash", repo: TEST_REPO, selector: stash.selector, reinstateIndex };
}

function branchFromStashPayload(stash: StashFixture): Record<string, unknown> {
  return {
    command: "branchFromStash",
    repo: TEST_REPO,
    branchName: CREATE_BRANCH_NAME,
    selector: stash.selector
  };
}

function dropStashPayload(stash: StashFixture): Record<string, unknown> {
  return { command: "dropStash", repo: TEST_REPO, selector: stash.selector };
}

function copyPayload(type: string, data: string): Record<string, unknown> {
  return { command: "copyToClipboard", type, data };
}

interface StashOperation {
  readonly id: string;
  readonly operation: string;
  readonly run: (stash: StashFixture) => void;
  readonly expected: (stash: StashFixture) => Record<string, unknown>;
}

const STASH_OPERATIONS: StashOperation[] = [
  {
    id: "TC-522",
    operation: "Apply Stash with Reinstate Index off",
    run: () => {
      clickMenuItem(MENU_APPLY);
      confirmCheckboxDialog(false);
    },
    expected: (stash) => applyStashPayload(stash, false)
  },
  {
    id: "TC-523",
    operation: "Apply Stash with Reinstate Index on",
    run: () => {
      clickMenuItem(MENU_APPLY);
      confirmCheckboxDialog(true);
    },
    expected: (stash) => applyStashPayload(stash, true)
  },
  {
    id: "TC-524",
    operation: "Pop Stash with Reinstate Index off",
    run: () => {
      clickMenuItem(MENU_POP);
      confirmCheckboxDialog(false);
    },
    expected: (stash) => popStashPayload(stash, false)
  },
  {
    id: "TC-525",
    operation: "Pop Stash with Reinstate Index on",
    run: () => {
      clickMenuItem(MENU_POP);
      confirmCheckboxDialog(true);
    },
    expected: (stash) => popStashPayload(stash, true)
  },
  {
    id: "TC-526",
    operation: "More > Create Branch from Stash",
    run: () => {
      clickMoreItem(MENU_CREATE_BRANCH);
      submitRefInputDialog(CREATE_BRANCH_NAME);
    },
    expected: branchFromStashPayload
  },
  {
    id: "TC-527",
    operation: "More > Drop Stash",
    run: (stash) => {
      clickMoreItem(MENU_DROP);
      confirmDeleteDialog(stash.selector);
    },
    expected: dropStashPayload
  },
  {
    id: "TC-528",
    operation: "Copy Stash Name",
    run: () => {
      clickMenuItem(MENU_COPY_NAME);
      expect(dialogs.isDialogActive()).toBe(false);
    },
    expected: (stash) => copyPayload("Stash Name", stash.selector)
  },
  {
    id: "TC-529",
    operation: "Copy Stash Hash",
    run: () => {
      clickMenuItem(MENU_COPY_HASH);
      expect(dialogs.isDialogActive()).toBe(false);
    },
    expected: (stash) => copyPayload("Stash Hash", stash.hash)
  }
];

const OPERATION_CASES = STASH_OPERATIONS.flatMap((operation) =>
  STASHES.flatMap((stash) =>
    MENU_PATHS.map((path) => ({
      id: operation.id,
      operationName: operation.operation,
      command: operation.expected(stash).command,
      stashName: stash.name,
      selector: stash.selector,
      operation,
      stash,
      path
    }))
  )
);

function menuTarget(stash: StashFixture, path: MenuPath): Element {
  if (path === "row body") return rowBody(stash);
  return path === "in-row label" ? rowStashLabel(stash) : listedStashClone(stash);
}

// Opens the real menu from the target, runs the operation and returns every message it posted.
function runStashOperation(
  target: Element,
  operation: StashOperation,
  stash: StashFixture
): unknown[] {
  fire(target, "contextmenu");
  expect(contextMenu.isContextMenuActive()).toBe(true);
  vi.mocked(vscode.postMessage).mockClear();
  operation.run(stash);
  expect(dialogs.isDialogActive()).toBe(false);
  return postedPayloads();
}

/* --- Routing ----------------------------------------------------------- */

interface RoutingInput {
  readonly id: string;
  readonly stash: StashFixture;
  readonly stashName: string;
  readonly selector: string;
  readonly placement: Placement;
  readonly part: LabelPart;
}

function routingInput(
  id: string,
  stash: StashFixture,
  placement: Placement,
  part: LabelPart
): RoutingInput {
  return { id, stash, stashName: stash.name, selector: stash.selector, placement, part };
}

const ROUTING_INPUTS: RoutingInput[] = [
  routingInput("TC-494", STASH_A, "row", "icon"),
  routingInput("TC-495", STASH_A, "row", "search mark"),
  routingInput("TC-496", STASH_A, "row", "body"),
  routingInput("TC-497", STASH_A, "list", "icon"),
  routingInput("TC-498", STASH_A, "list", "search mark"),
  routingInput("TC-499", STASH_A, "list", "body"),
  routingInput("TC-500", STASH_B, "row", "icon"),
  routingInput("TC-501", STASH_B, "row", "search mark"),
  routingInput("TC-502", STASH_B, "row", "body"),
  routingInput("TC-503", STASH_B, "list", "icon"),
  routingInput("TC-504", STASH_B, "list", "search mark"),
  routingInput("TC-505", STASH_B, "list", "body")
];

interface InvalidStateContext {
  readonly label: HTMLElement;
  readonly row: HTMLTableRowElement;
  readonly placement: Placement;
}

interface InvalidState {
  readonly id: string;
  readonly state: string;
  readonly apply: (context: InvalidStateContext) => void;
}

const INVALID_STATES: InvalidState[] = [
  {
    id: "TC-506",
    state: "the hash attribute is removed",
    apply: ({ label }) => label.removeAttribute(STASH_HASH_ATTRIBUTE)
  },
  {
    id: "TC-507",
    state: "the hash attribute is empty",
    apply: ({ label }) => label.setAttribute(STASH_HASH_ATTRIBUTE, "")
  },
  {
    id: "TC-508",
    state: "the hash attribute is unknown",
    apply: ({ label }) => label.setAttribute(STASH_HASH_ATTRIBUTE, UNKNOWN_HASH)
  },
  {
    id: "TC-509",
    state: "the lookup value is a string",
    apply: () => {
      view.commitLookup = { ...view.commitLookup, [STASH_A.hash]: "0" };
    }
  },
  {
    id: "TC-510",
    state: "the lookup index is out of range",
    apply: () => {
      view.commitLookup = { ...view.commitLookup, [STASH_A.hash]: OUT_OF_RANGE_INDEX };
    }
  },
  {
    id: "TC-511",
    state: "the lookup points at another hash",
    apply: () => {
      view.commitLookup = { ...view.commitLookup, [STASH_A.hash]: view.commitLookup[STASH_B.hash] };
    }
  },
  {
    id: "TC-512",
    state: "the commit has a null stash",
    apply: () => {
      view.commits = commitsWithStash(STASH_A, null);
    }
  },
  {
    id: "TC-513",
    state: "the commit has an undefined stash",
    apply: () => {
      // Test-only invalid input: the product type never carries an undefined stash.
      view.commits = commitsWithStash(STASH_A, undefined);
    }
  },
  {
    id: "TC-514",
    state: "the original row is gone",
    apply: ({ row, placement }) => {
      if (placement === "row") {
        row.dataset.hash = UNKNOWN_HASH;
      } else {
        row.remove();
      }
    }
  }
];

const INVALID_CASES = INVALID_STATES.flatMap((entry) =>
  PLACEMENTS.map((placement) => ({ ...entry, placement }))
);

interface SiblingLabel {
  readonly id: string;
  readonly kind: string;
  readonly selector: string;
  readonly builder: "ref" | "detached";
  readonly expectedArgs: (badge: HTMLElement) => unknown[];
}

const SIBLING_LABELS: SiblingLabel[] = [
  {
    id: "TC-515",
    kind: "local branch",
    selector: '.gitRef[data-name="feature/x"]',
    builder: "ref",
    expectedArgs: (badge) => [
      TEST_REPO,
      "feature/x",
      badge,
      false,
      "main",
      undefined,
      null,
      expect.any(Function)
    ]
  },
  {
    id: "TC-516",
    kind: "combined remote",
    selector: '.gitRef[data-name="main"] > .gitRefHeadRemote',
    builder: "ref",
    expectedArgs: (badge) => [
      TEST_REPO,
      "origin/main",
      badge,
      true,
      "main",
      ["origin"],
      null,
      expect.any(Function)
    ]
  },
  {
    id: "TC-517",
    kind: "standalone remote",
    selector: '.gitRef[data-name="origin/dev"]',
    builder: "ref",
    expectedArgs: (badge) => [
      TEST_REPO,
      "origin/dev",
      badge,
      false,
      "main",
      undefined,
      null,
      expect.any(Function)
    ]
  },
  {
    id: "TC-518",
    kind: "tag",
    selector: '.gitRef[data-name="v1.0"]',
    builder: "ref",
    expectedArgs: (badge) => [TEST_REPO, "v1.0", badge, false, "main", undefined, null]
  },
  {
    id: "TC-519",
    kind: "worktree branch",
    selector: '.gitRef[data-name="feature/wt"]',
    builder: "ref",
    expectedArgs: (badge) => [
      TEST_REPO,
      "feature/wt",
      badge,
      false,
      "main",
      undefined,
      { path: SIBLING_WORKTREE_PATH, isMainWorktree: false },
      expect.any(Function)
    ]
  },
  {
    id: "TC-520",
    kind: "detached worktree",
    selector: `.gitRef[data-worktree-path="${DETACHED_WORKTREE_PATH}"]`,
    builder: "detached",
    expectedArgs: () => [TEST_REPO, DETACHED_WORKTREE_PATH]
  }
];

const SIBLING_CASES = SIBLING_LABELS.flatMap((entry) =>
  PLACEMENTS.map((placement) => ({ ...entry, placement }))
);

// @see docs/testing/perspectives/web/main-test/02-context-menu-02.md
describe("stash label routing (S61)", () => {
  beforeEach(async () => {
    await resetView(null);
  });

  it.each(ROUTING_INPUTS)(
    "opens the stash menu of stash $stashName ($selector) from the $placement label $part ($id)",
    (input) => {
      // Case: TC-494 – TC-505 (input.id)
      // Given: both stashes rendered; the label is visible in the row or cloned into the list
      loadStashCommits(input.placement === "list");
      const label = stashLabelAt(input.stash, input.placement);

      // When: the icon, the search mark or the label body is right-clicked
      fire(labelTarget(label, input.part), "contextmenu");

      // Then: the stash builder gets this stash and its original row; the label is the menu source
      expectStashMenuFrom(input.stash, label);
      expect(label.getAttribute(STASH_HASH_ATTRIBUTE)).toBe(input.stash.hash);
      if (input.stash === STASH_B) expectNotAimedAt(STASH_A);
    }
  );

  it.each(INVALID_CASES)("opens nothing from the $placement label when $state ($id)", (entry) => {
    // Case: TC-506 – TC-514 (entry.id), in the row and in the list
    // Given: stash A's label, then the invalid state injected right before the event
    loadStashCommits(entry.placement === "list");
    const label = stashLabelAt(STASH_A, entry.placement);
    const original = { commitLookup: view.commitLookup, commits: view.commits };
    try {
      entry.apply({ label, row: commitRow(STASH_A.rowIndex), placement: entry.placement });

      // When: the label is right-clicked
      const windowErrors = fireCountingWindowErrors(label, "contextmenu");

      // Then: no menu, no builder, no request and no exception
      expectNothingOpened(windowErrors);
    } finally {
      view.commitLookup = original.commitLookup;
      view.commits = original.commits;
    }
  });

  it.each(SIBLING_CASES)(
    "routes the $kind next to the stash label to its own builder in the $placement ($id)",
    (entry) => {
      // Case: TC-515 – TC-520 (entry.id), in the row and in the list
      // Given: the non-stash label on stash A's row, visible or listed
      loadStashCommits(entry.placement === "list");
      const scope: ParentNode =
        entry.placement === "row" ? descriptionCell(STASH_A.rowIndex) : openList(STASH_A.rowIndex);
      const target = requireElement(scope.querySelector<HTMLElement>(entry.selector), entry.kind);
      const badge = requireElement(target.closest<HTMLElement>(".gitRef"), `${entry.kind} badge`);

      // When: it is right-clicked
      fire(target, "contextmenu");

      // Then: only its own builder runs with the pre-existing arguments
      const [own, other] =
        entry.builder === "ref"
          ? [refMenu.buildRefContextMenuItems, worktreeMenu.buildDetachedWorktreeContextMenuItems]
          : [worktreeMenu.buildDetachedWorktreeContextMenuItems, refMenu.buildRefContextMenuItems];
      expect(own).toHaveBeenCalledTimes(1);
      expect(own).toHaveBeenCalledWith(...entry.expectedArgs(badge));
      expect(other).not.toHaveBeenCalled();
      expect(stashMenu.buildStashContextMenuItems).not.toHaveBeenCalled();
      expect(contextMenu.showContextMenu).toHaveBeenCalledTimes(1);
      expect(vi.mocked(contextMenu.showContextMenu).mock.calls[0][2]).toBe(menuSourceOf(target));
    }
  );

  it("keeps the commit menu for a normal commit row (TC-543)", () => {
    // Case: TC-543
    // Given: the normal commit row
    loadStashCommits(false);
    const row = commitRow(NORMAL_COMMIT_ROW);
    expect(row.dataset.hash).toBe(hashOf(1));

    // When: its body is right-clicked
    fire(requireElement(row.querySelector(ROW_BODY_SELECTOR), "normal row body"), "contextmenu");

    // Then: the commit menu opens from the row and the stash builder is not used
    expect(stashMenu.buildStashContextMenuItems).not.toHaveBeenCalled();
    expect(contextMenu.showContextMenu).toHaveBeenCalledTimes(1);
    expect(vi.mocked(contextMenu.showContextMenu).mock.calls[0][2]).toBe(row);
    const texts = menuItems().map((item) => item.textContent);
    expect(texts).toContain(MENU_COPY_COMMIT_HASH);
    expect(texts).not.toContain(MENU_APPLY);
  });

  it("keeps the stash menu from the stash row body (TC-544)", () => {
    // Case: TC-544
    // Given: stash A's row
    loadStashCommits(false);

    // When: the row body is right-clicked
    fire(rowBody(STASH_A), "contextmenu");

    // Then: the stash builder runs once and the row is the menu source
    expectStashMenuFrom(STASH_A, commitRow(STASH_A.rowIndex));
  });

  it("uses the selector current at menu build time, not at render or confirm time (TC-545)", () => {
    // Case: TC-545
    // Given: stash A rendered with @{2}, then its selector replaced by stash@{3} in the data
    loadStashCommits(false);
    const label = rowStashLabel(STASH_A);
    expect(label.textContent).toBe(stashDisplay(STASH_A));
    const originalCommits = view.commits;
    try {
      view.commits = commitsWithSelector(STASH_A, "stash@{3}");

      // When: the menu is opened from the label
      fire(label, "contextmenu");

      // Then: the builder receives the current selector, not the rendered text
      expect(stashMenu.buildStashContextMenuItems).toHaveBeenCalledTimes(1);
      expect(vi.mocked(stashMenu.buildStashContextMenuItems).mock.calls[0][2]).toBe("stash@{3}");

      // When: the selector changes again after the menu was built and Apply is confirmed
      view.commits = commitsWithSelector(STASH_A, "stash@{4}");
      vi.mocked(vscode.postMessage).mockClear();
      clickMenuItem(MENU_APPLY);
      confirmCheckboxDialog(false);

      // Then: the request carries the value captured at build time
      expect(postedPayloads()).toEqual([
        { command: "applyStash", repo: TEST_REPO, selector: "stash@{3}", reinstateIndex: false }
      ]);
      expect(label.textContent).toBe(stashDisplay(STASH_A));
    } finally {
      view.commits = originalCommits;
    }
  });
});

/* --- Operations -------------------------------------------------------- */

// @see docs/testing/perspectives/web/main-test/02-context-menu-02.md
describe("stash label operations (S61)", () => {
  beforeEach(async () => {
    await resetView(null);
  });

  afterEach(() => {
    if (dialogs.isDialogActive()) dialogs.hideDialog();
  });

  it.each(MENU_PATHS.map((path) => ({ path })))(
    "renders the same seven-element stash menu from the $path (TC-521)",
    ({ path }) => {
      // Case: TC-521
      // Given: stash A's menu opened from the row body, the in-row label or the list clone
      loadStashCommits(path === "list clone");
      fire(menuTarget(STASH_A, path), "contextmenu");
      expect(contextMenu.showContextMenu).toHaveBeenCalledTimes(1);

      // When: the menu is read and More is opened with mouseenter
      // Then: Apply, Pop, divider, More (Create Branch, Drop), divider, Copy Name, Copy Hash
      expect(menuStructure()).toEqual(STASH_MENU_STRUCTURE);
    }
  );

  it.each(OPERATION_CASES)(
    "sends $command for stash $stashName ($selector) from the $path via $operationName ($id)",
    (entry) => {
      // Case: TC-522 – TC-529 (entry.id), stash A / B × row body, in-row label, list clone
      // Given: the stash rendered for the path
      loadStashCommits(entry.path === "list clone");

      // When: the operation is chosen from the real menu and confirmed in the real dialog
      const fromPath = runStashOperation(
        menuTarget(entry.stash, entry.path),
        entry.operation,
        entry.stash
      );

      // Then: exactly the §3.5 payload for this stash
      expect(fromPath).toEqual([entry.operation.expected(entry.stash)]);

      // And: the row body produces the identical message
      if (entry.path !== "row body") {
        const fromRowBody = runStashOperation(rowBody(entry.stash), entry.operation, entry.stash);
        expect(fromRowBody).toEqual(fromPath);
      }
    }
  );
});

/* --- Lifecycle and clicks ---------------------------------------------- */

interface ListDialogOperation {
  readonly id: string;
  readonly operation: string;
  readonly open: () => void;
  readonly confirm: (stash: StashFixture) => void;
  readonly expected: (stash: StashFixture) => Record<string, unknown>;
}

const LIST_DIALOG_OPERATIONS: ListDialogOperation[] = [
  {
    id: "TC-532",
    operation: "Apply Stash",
    open: () => clickMenuItem(MENU_APPLY),
    confirm: () => confirmCheckboxDialog(false),
    expected: (stash) => applyStashPayload(stash, false)
  },
  {
    id: "TC-533",
    operation: "Pop Stash",
    open: () => clickMenuItem(MENU_POP),
    confirm: () => confirmCheckboxDialog(false),
    expected: (stash) => popStashPayload(stash, false)
  },
  {
    id: "TC-534",
    operation: "Create Branch from Stash",
    open: () => clickMoreItem(MENU_CREATE_BRANCH),
    confirm: () => submitRefInputDialog(CREATE_BRANCH_NAME),
    expected: branchFromStashPayload
  },
  {
    id: "TC-535",
    operation: "Drop Stash",
    open: () => clickMoreItem(MENU_DROP),
    confirm: (stash) => confirmDeleteDialog(stash.selector),
    expected: dropStashPayload
  }
];

// Opens the operation's dialog from the listed clone of stash A, then closes the list.
function openListDialogAndCloseList(operation: ListDialogOperation): {
  row: HTMLTableRowElement;
  clone: HTMLElement;
} {
  loadStashCommits(true);
  const row = commitRow(STASH_A.rowIndex);
  const clone = listedStashClone(STASH_A);
  fire(clone, "contextmenu");
  operation.open();
  expect(dialogs.isDialogActive()).toBe(true);
  expect(row.classList.contains(DIALOG_ACTIVE_CLASS)).toBe(true);
  expect(clone.classList.contains(DIALOG_ACTIVE_CLASS)).toBe(false);
  expect(clone).not.toBe(row);
  vi.mocked(vscode.postMessage).mockClear();
  fire(document.body, "click");
  expect(popups()).toHaveLength(0);
  expect(dialogs.isDialogActive()).toBe(true);
  return { row, clone };
}

// @see docs/testing/perspectives/web/main-test/02-context-menu-02.md
describe("stash label lifecycle and clicks (S61)", () => {
  beforeEach(async () => {
    await resetView(null);
  });

  afterEach(() => {
    if (dialogs.isDialogActive()) dialogs.hideDialog();
  });

  it("closes the menu and its More submenu when the list is closed without a choice (TC-530)", () => {
    // Case: TC-530
    // Given: the list, a menu opened from stash A's clone and its More submenu
    loadStashCommits(true);
    const clone = listedStashClone(STASH_A);
    const list = popups()[0];
    fire(clone, "contextmenu");
    expect(menuSourceOf(clone).classList.contains(CONTEXT_MENU_ACTIVE_CLASS)).toBe(true);
    openMore();
    expect(popups()).toEqual([list]);
    vi.mocked(vscode.postMessage).mockClear();

    // When: the body is clicked without choosing an item
    fire(document.body, "click");

    // Then: the list, the menu and the submenu are gone and nothing was requested
    expect(popups()).toHaveLength(0);
    expect(contextMenu.isContextMenuActive()).toBe(false);
    expect(menuItems()).toHaveLength(0);
    expect(document.querySelectorAll("ul.contextMenuSubmenu")).toHaveLength(0);
    expect(vscode.postMessage).not.toHaveBeenCalled();
  });

  it("keeps the list menu when a find update regenerates the clones (TC-531)", async () => {
    // Case: TC-531; its "menu closes on re-clone" expectation is superseded by 061-05 R4.7,
    // web/refOverflow-test.md S6 TC-102 and 13-keyboard-accessibility-02.md S78 TC-745: a clone-only
    // DOM update keeps the open menu
    // Given: the real find widget open, the list and a menu opened from stash A's clone
    loadStashCommits(true);
    pressShortcut("f");
    const clone = listedStashClone(STASH_A);
    const list = popups()[0];
    fire(clone, "contextmenu");
    expect(menuSourceOf(clone).classList.contains(CONTEXT_MENU_ACTIVE_CLASS)).toBe(true);
    vi.clearAllMocks();

    // When: a search term is typed and the debounce elapses
    const input = document.getElementById("findInput") as HTMLInputElement;
    input.value = FIND_TERM;
    input.dispatchEvent(new KeyboardEvent("keyup", { key: "1", bubbles: true }));
    await new Promise((resolveSearch) =>
      setTimeout(resolveSearch, findWidgetModule.SEARCH_DEBOUNCE_MS + 50)
    );

    // Then: the old clone is gone, the menu stays open, the list holds a new clone, no request
    expect(clone.isConnected).toBe(false);
    expect(contextMenu.isContextMenuActive()).toBe(true);
    expect(contextMenu.hideContextMenu).not.toHaveBeenCalled();
    expect(popups()).toEqual([list]);
    const regenerated = requireElement(
      list.querySelector<HTMLElement>(STASH_LABEL_SELECTOR),
      "regenerated clone"
    );
    expect(regenerated).not.toBe(clone);
    expect(regenerated.getAttribute(STASH_HASH_ATTRIBUTE)).toBe(STASH_A.hash);
    expect(vscode.postMessage).not.toHaveBeenCalled();
  });

  it.each(LIST_DIALOG_OPERATIONS)(
    "confirms $operation for the original row after the list is closed ($id)",
    (entry) => {
      // Case: TC-532 – TC-535 (entry.id)
      // Given: the dialog opened from the listed clone, the list closed afterwards
      const { row } = openListDialogAndCloseList(entry);

      // When: the dialog is confirmed
      entry.confirm(STASH_A);

      // Then: one request for the stash captured at build time, the row released
      expect(postedPayloads()).toEqual([entry.expected(STASH_A)]);
      expect(dialogs.isDialogActive()).toBe(false);
      expect(row.classList.contains(DIALOG_ACTIVE_CLASS)).toBe(false);
    }
  );

  it.each(LIST_DIALOG_OPERATIONS)(
    "sends nothing when $operation is dismissed after the list is closed (TC-536)",
    (entry) => {
      // Case: TC-536 (each of the four operations)
      // Given: the dialog opened from the listed clone, the list closed afterwards
      const { row } = openListDialogAndCloseList(entry);

      // When: the dialog is dismissed
      clickDialogButton("dialogDismiss");

      // Then: no request, the dialog closed and the row released
      expect(vscode.postMessage).not.toHaveBeenCalled();
      expect(dialogs.isDialogActive()).toBe(false);
      expect(row.classList.contains(DIALOG_ACTIVE_CLASS)).toBe(false);
    }
  );

  it("keeps a left click on the in-row stash label away from the row (TC-537)", () => {
    // Case: TC-537
    // Given: stash A's in-row label
    loadStashCommits(false);
    const label = rowStashLabel(STASH_A);

    // When: it is left-clicked
    fire(label, "click");

    // Then: no details request, no request at all and no menu
    expect(vscode.postMessage).not.toHaveBeenCalled();
    expect(contextMenu.showContextMenu).not.toHaveBeenCalled();
    expect(document.getElementById("commitDetails")).toBeNull();
    expect(commitRow(STASH_A.rowIndex).classList.contains("commitDetailsOpen")).toBe(false);
  });

  it("closes the menu and dialog on an in-row stash label dblclick without a checkout (TC-538)", async () => {
    // Case: TC-538
    // Given: a menu opened from stash A's label and a dialog on top, the real checkout action
    loadStashCommits(false);
    const label = rowStashLabel(STASH_A);
    fire(label, "contextmenu");
    expect(contextMenu.isContextMenuActive()).toBe(true);
    dialogs.showConfirmationDialog("Confirm?", () => {}, null);
    expect(dialogs.isDialogActive()).toBe(true);
    const actual = await vi.importActual<RefMenuModule>("../../web/refMenu");
    vi.mocked(refMenu.checkoutBranchAction).mockImplementation(actual.checkoutBranchAction);
    vi.mocked(vscode.postMessage).mockClear();

    try {
      // When: the label is double-clicked
      fire(label, "dblclick");

      // Then: the existing handler ran with the label and requested no checkout
      expect(refMenu.checkoutBranchAction).toHaveBeenCalledTimes(1);
      expect(vi.mocked(refMenu.checkoutBranchAction).mock.calls[0][1]).toBe(label);
    } finally {
      vi.mocked(refMenu.checkoutBranchAction).mockReset();
    }
    expect(contextMenu.isContextMenuActive()).toBe(false);
    expect(dialogs.isDialogActive()).toBe(false);
    expect(vscode.postMessage).not.toHaveBeenCalled();
    expect(document.getElementById("commitDetails")).toBeNull();
  });

  it("stops a click on the listed stash clone inside the list (TC-539)", () => {
    // Case: TC-539
    // Given: stash A's clone in the list and a bubbling listener on the document
    loadStashCommits(true);
    const clone = listedStashClone(STASH_A);
    const list = popups()[0];
    const reachedDocument = vi.fn();
    document.addEventListener("click", reachedDocument);

    // When: the clone is clicked
    try {
      fire(clone, "click");
    } finally {
      document.removeEventListener("click", reachedDocument);
    }

    // Then: the event stopped in the list; no checkout, no details, no request
    expect(reachedDocument).not.toHaveBeenCalled();
    expect(popups()).toEqual([list]);
    expect(refMenu.checkoutBranchAction).not.toHaveBeenCalled();
    expect(vscode.postMessage).not.toHaveBeenCalled();
    expect(document.getElementById("commitDetails")).toBeNull();
  });

  it("hands a dblclick on the listed stash clone to the checkout action (TC-540)", () => {
    // Case: TC-540
    // Given: stash A's clone in the list and a bubbling listener on the document
    loadStashCommits(true);
    const clone = listedStashClone(STASH_A);
    const list = popups()[0];
    const reachedDocument = vi.fn();
    document.addEventListener("dblclick", reachedDocument);

    // When: the clone is double-clicked
    try {
      fire(clone, "dblclick");
    } finally {
      document.removeEventListener("dblclick", reachedDocument);
    }

    // Then: the event stopped in the list and the shared action got the clone with its raw
    // (absent) name and no further arguments; the list stays open, no details. The stub sends
    // nothing, so the request count is not evidence that a stash cannot be checked out (TC-775).
    expect(reachedDocument).not.toHaveBeenCalled();
    expect(refMenu.checkoutBranchAction).toHaveBeenCalledTimes(1);
    const call = vi.mocked(refMenu.checkoutBranchAction).mock.calls[0];
    expect(call).toHaveLength(3);
    expect(call[1]).toBe(clone);
    expect(call[2]).toBe(clone.dataset.name);
    expect(popups()).toEqual([list]);
    expect(vscode.postMessage).not.toHaveBeenCalled();
    expect(document.getElementById("commitDetails")).toBeNull();
  });

  it("requests the stash details from a left click on the row body (TC-541)", () => {
    // Case: TC-541
    // Given: stash A's row
    loadStashCommits(false);

    // When: the row body is left-clicked
    fire(rowBody(STASH_A), "click");

    // Then: exactly one commitDetails request for the stash
    expect(postedPayloads()).toEqual([
      {
        command: "commitDetails",
        repo: TEST_REPO,
        commitHash: STASH_A.hash,
        hasParents: true,
        isStash: true
      }
    ]);
    expect(document.getElementById("commitDetails")).not.toBeNull();
  });

  it("sends nothing for a dblclick alone on the row body (TC-542)", () => {
    // Case: TC-542
    // Given: stash A's row
    loadStashCommits(false);

    // When: only a dblclick reaches the row body
    fire(rowBody(STASH_A), "dblclick");

    // Then: no request and no details view
    expect(vscode.postMessage).not.toHaveBeenCalled();
    expect(document.getElementById("commitDetails")).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* S67 / S20 / S21: refresh-driven closing keeps error dialogs open    */
/* ------------------------------------------------------------------ */

const BRANCH_ERROR_TITLE = "Unable to Delete Branch";
const BRANCH_ERROR_REASON = "error: the branch 'feature' is not fully merged.";
const PULL_ERROR_TITLE = "Unable to Pull";
const PULL_ERROR_REASON = "CONFLICT";
const CONFIRMATION_MESSAGE = "Are you sure?";
// Responses needed to drain a load chain left by an earlier test: branches, commits, queued commits.
const SETTLE_ROUNDS = 3;
const NEW_COMMIT_INDEX = 9;

// The last linked worktree is gone after a successful removal; its branch remains.
const WORKTREES_AFTER_REMOVAL: WorktreeCollection = {
  branches: Object.fromEntries(Object.entries(AC01_WORKTREES.branches).slice(0, -1)),
  detached: []
};

function loadBranchesResponse(hard: boolean): void {
  dispatchMessage({
    command: "loadBranches",
    branches: ["main"],
    head: "main",
    hard,
    isRepo: true
  });
}

// Adds one commit on top of the AC-01 commits so the commit list counts as changed.
function commitsWithNewCommit(): GitCommitNode[] {
  return [commitOf(NEW_COMMIT_INDEX, [], { parentHashes: [hashOf(1)] }), ...ac01Commits()];
}

// Answers any load still in flight with the current data, so each case starts idle.
function settleLoads(): void {
  for (let round = 0; round < SETTLE_ROUNDS; round++) {
    loadBranchesResponse(false);
    loadCommits({ hard: false });
  }
  vi.clearAllMocks();
}

function isDialogOpen(): boolean {
  return dialogElem().classList.contains("active");
}

function loadingHeader(): HTMLElement | null {
  return document.getElementById("loadingHeader");
}

function expectErrorDialog(title: string, reason: string): void {
  expect(isDialogOpen()).toBe(true);
  expect(dialogElem().textContent).toContain(title);
  expect(dialogElem().querySelector(".errorReason")!.textContent).toBe(reason);
}

// Starts a soft refresh from idle; exactly one soft branch request proves nothing was in flight.
function startSoftRefresh(): void {
  dispatchMessage({ command: "refresh" });
  expect(postedMessages("loadBranches")).toEqual([expect.objectContaining({ hard: false })]);
}

function answerSoftRefreshWithChanges(): void {
  loadBranchesResponse(false);
  loadCommits({ commits: commitsWithNewCommit(), hard: false });
}

// @see docs/testing/perspectives/web/main-test/08-request-queue-01.md
describe("refresh-driven closing keeps error dialogs open (S67)", () => {
  beforeEach(async () => {
    await resetView(null);
    settleLoads();
  });

  afterEach(() => {
    settleLoads();
  });

  // Case: TC-623
  it("keeps an error dialog open on a soft refresh with changes (TC-623)", () => {
    // Given: an error dialog is open
    dialogs.showErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON, null);
    expect(dialogs.isErrorDialogActive()).toBe(true);
    expect(dialogs.isDialogActive()).toBe(true);
    vi.clearAllMocks();

    // When: a soft refresh receives a commit list with changes
    startSoftRefresh();
    answerSoftRefreshWithChanges();

    // Then: the error dialog was not hidden and is still open
    expect(dialogs.hideDialog).not.toHaveBeenCalled();
    expectErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON);

    // And: the graph shows the new commit
    expect(document.querySelectorAll("#commitTable tr.commit")).toHaveLength(3);
  });

  // Case: TC-624
  it("keeps an error dialog open on a forceRender refresh (TC-624)", () => {
    // Given: an error dialog is open
    dialogs.showErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON, null);
    vi.clearAllMocks();

    // When: a forceRender refresh receives its branch and commit responses
    dispatchMessage({ command: "checkoutBranch", kind: "completed", status: null });
    expect(postedMessages("loadBranches")).toEqual([expect.objectContaining({ hard: true })]);
    loadBranchesResponse(true);
    loadCommits({ hard: true });

    // Then: the error dialog was not hidden, is still open, and no loading view was shown
    expect(dialogs.hideDialog).not.toHaveBeenCalled();
    expectErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON);
    expect(loadingHeader()).toBeNull();
  });

  // Case: TC-625
  it("still closes a confirmation dialog on a soft refresh with changes (TC-625)", () => {
    // Given: a confirmation dialog is open
    dialogs.showConfirmationDialog(CONFIRMATION_MESSAGE, vi.fn(), null);
    expect(dialogs.isErrorDialogActive()).toBe(false);
    vi.clearAllMocks();

    // When: a soft refresh receives a commit list with changes
    startSoftRefresh();
    answerSoftRefreshWithChanges();

    // Then: the dialog was hidden once and is closed
    expect(dialogs.hideDialog).toHaveBeenCalledTimes(1);
    expect(isDialogOpen()).toBe(false);
  });

  // Case: TC-626
  it("closes the context menu while keeping the error dialog open (TC-626)", () => {
    // Given: the context menu is active and an error dialog is open
    contextMenu.showContextMenu(
      new MouseEvent("contextmenu", { clientX: 10, clientY: 10 }),
      [{ title: "Item", onClick: vi.fn() }],
      commitRow(0)
    );
    dialogs.showErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON, null);
    expect(contextMenu.isContextMenuActive()).toBe(true);
    vi.clearAllMocks();

    // When: a soft refresh receives a commit list with changes
    startSoftRefresh();
    answerSoftRefreshWithChanges();

    // Then: only the context menu was hidden
    expect(contextMenu.hideContextMenu).toHaveBeenCalledTimes(1);
    expect(contextMenu.isContextMenuActive()).toBe(false);
    expect(dialogs.hideDialog).not.toHaveBeenCalled();
    expectErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON);
  });

  // Case: TC-627
  it("closes a confirmation dialog opened after an error dialog (TC-627)", () => {
    // Given: an error dialog is replaced by a confirmation dialog
    dialogs.showErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON, null);
    dialogs.showConfirmationDialog(CONFIRMATION_MESSAGE, vi.fn(), null);
    vi.clearAllMocks();

    // When: a soft refresh receives a commit list with changes
    startSoftRefresh();
    answerSoftRefreshWithChanges();

    // Then: the confirmation dialog was hidden once and is closed
    expect(dialogs.hideDialog).toHaveBeenCalledTimes(1);
    expect(isDialogOpen()).toBe(false);
  });

  // Case: TC-628
  it("closes an error dialog on a hard refresh before any response (TC-628)", () => {
    // Given: an error dialog is open
    dialogs.showErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON, null);
    vi.clearAllMocks();

    // When: a hard refresh starts from the refresh button
    fire(document.getElementById("refreshBtn")!, "click");

    // Then: the loading view replaced the graph and the error dialog was hidden once
    expect(loadingHeader()).not.toBeNull();
    expect(dialogs.hideDialog).toHaveBeenCalledTimes(1);
    expect(isDialogOpen()).toBe(false);

    // And: no load response has arrived yet
    expect(postedMessages("loadBranches")).toEqual([expect.objectContaining({ hard: true })]);
    expect(postedMessages("loadCommits")).toHaveLength(0);
  });

  // Case: TC-629
  it("keeps a confirmation dialog open when the refresh finds no changes (TC-629)", () => {
    // Given: a confirmation dialog is open
    dialogs.showConfirmationDialog(CONFIRMATION_MESSAGE, vi.fn(), null);
    vi.clearAllMocks();

    // When: a soft refresh receives branches and commits identical to the current data
    startSoftRefresh();
    loadBranchesResponse(false);
    loadCommits({ hard: false });

    // Then: nothing was hidden and the dialog is still open
    expect(dialogs.hideDialog).not.toHaveBeenCalled();
    expect(contextMenu.hideContextMenu).not.toHaveBeenCalled();
    expect(isDialogOpen()).toBe(true);
    expect(dialogElem().textContent).toContain(CONFIRMATION_MESSAGE);
  });
});

const REMOVE_WORKTREE_BRANCH_FAILURE = {
  command: "removeWorktree",
  status: null,
  branchStatus: BRANCH_ERROR_REASON
};

// @see docs/testing/perspectives/web/messageHandler-test/02-worktree-and-details-01.md
describe("branch deletion error after worktree removal across the refresh (S20)", () => {
  beforeEach(async () => {
    await resetView(null);
    settleLoads();
  });

  afterEach(() => {
    settleLoads();
  });

  // Case: TC-087
  it("keeps the branch deletion error open after the refresh responses (TC-087)", () => {
    // Given: the graph is loaded and no load is in flight
    // When: the removal succeeds but the branch deletion fails
    dispatchMessage(REMOVE_WORKTREE_BRANCH_FAILURE);

    // Then: one soft branch request is posted and the error is shown before any response
    expect(postedMessages("loadBranches")).toEqual([expect.objectContaining({ hard: false })]);
    expectErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON);

    // When: the refresh responses arrive without the removed worktree
    loadBranchesResponse(false);
    loadCommits({ worktrees: WORKTREES_AFTER_REMOVAL, hard: false });

    // Then: the same error is still open
    expectErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON);

    // When: the user clicks Dismiss
    document.getElementById("dialogDismiss")!.click();

    // Then: the error dialog closes
    expect(isDialogOpen()).toBe(false);
  });

  // Case: TC-088
  it("keeps the branch deletion error open across a queued refresh (TC-088)", () => {
    // Given: a soft branch load is already in flight
    startSoftRefresh();

    // When: the removal response arrives and its refresh is queued
    dispatchMessage(REMOVE_WORKTREE_BRANCH_FAILURE);
    expect(postedMessages("loadBranches")).toHaveLength(1);
    expectErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON);

    // And: the in-flight branch load returns, which also starts the queued refresh
    loadBranchesResponse(false);
    expect(postedMessages("loadBranches")).toHaveLength(2);
    expectErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON);

    // And: the in-flight commit load returns with changes
    loadCommits({ worktrees: WORKTREES_AFTER_REMOVAL, hard: false });
    expectErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON);

    // And: the queued branch and commit loads return with changes
    loadBranchesResponse(false);
    expectErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON);
    loadCommits({
      commits: commitsWithNewCommit(),
      worktrees: WORKTREES_AFTER_REMOVAL,
      hard: false
    });

    // Then: the error is still open after every response
    expect(postedMessages("loadCommits")).toHaveLength(2);
    expectErrorDialog(BRANCH_ERROR_TITLE, BRANCH_ERROR_REASON);
  });
});

// @see docs/testing/perspectives/web/messageHandler-test/03-git-operation-responses-01.md
describe("pull error after checkout across the forceRender refresh (S21)", () => {
  beforeEach(async () => {
    await resetView(null);
    settleLoads();
  });

  afterEach(() => {
    settleLoads();
  });

  // Case: TC-089
  it("keeps the pull error open after the forced load responses (TC-089)", () => {
    // Given: the graph is loaded and no load is in flight
    // When: the checkout succeeds but the pull fails
    dispatchMessage({ command: "checkoutBranch", kind: "pullFailed", status: PULL_ERROR_REASON });
    expect(postedMessages("loadBranches")).toEqual([expect.objectContaining({ hard: true })]);

    // And: the forced branch and commit responses arrive
    loadBranchesResponse(true);
    expect(postedMessages("loadCommits")).toEqual([expect.objectContaining({ hard: true })]);
    loadCommits({ hard: true });

    // Then: the pull error is still open and no loading view was shown
    expectErrorDialog(PULL_ERROR_TITLE, PULL_ERROR_REASON);
    expect(loadingHeader()).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* S68: branch target resolution from the row and the list            */
/* ------------------------------------------------------------------ */

const PATH_HIGHLIGHT_TITLE = "Highlight path";
const ALL_ANCESTORS_TITLE = "All ancestors";
const BRANCH_AT_SELECTION_TEXT = "Branch at selection";
const PATH_ROW_INDEX = 1;
const OVERSIZED_FEATURE_BADGE = 900;
// Standard fixture of the path highlight perspectives: N(1) -> M(2) -> A(3) / B(4); U(5); R(6); X(7).
const PATH_N = 1;
const PATH_M = 2;
const PATH_A = 3;
const PATH_B = 4;
const PATH_U = 5;
const PATH_R = 6;
const PATH_X = 7;
const M_ALL_ANCESTORS = new Set([hashOf(PATH_M), hashOf(PATH_A), hashOf(PATH_B), hashOf(PATH_R)]);

function pathCommits(
  refsOfM: [string, GitRef["type"]][] = [
    ["feature", "head"],
    ["hotfix", "head"],
    ["origin/feature", "remote"]
  ],
  refsOfA: [string, GitRef["type"]][] = []
): GitCommitNode[] {
  return [
    commitOf(PATH_N, [], { parentHashes: [hashOf(PATH_M)] }),
    commitOf(PATH_M, refsOfM, { parentHashes: [hashOf(PATH_A), hashOf(PATH_B)] }),
    commitOf(PATH_A, refsOfA, { parentHashes: [hashOf(PATH_R)] }),
    commitOf(PATH_B, [], { parentHashes: [hashOf(PATH_R)] }),
    commitOf(PATH_U, [], { parentHashes: [hashOf(PATH_R)] }),
    commitOf(PATH_R, [], { parentHashes: [] }),
    commitOf(PATH_X, [], { parentHashes: [] })
  ];
}

function chooseAllAncestors(target: Element): void {
  fire(target, "contextmenu");
  const parent = Array.from(
    document.querySelectorAll<HTMLElement>("#contextMenu li.contextMenuParent")
  ).find((item) => item.textContent?.startsWith(PATH_HIGHLIGHT_TITLE));
  expect(parent, `"${PATH_HIGHLIGHT_TITLE}" submenu`).toBeDefined();
  const submenu = document.getElementById(`contextSubmenu_${parent!.dataset.submenuIndex}`);
  expect(submenu).not.toBeNull();
  const item = Array.from(submenu!.querySelectorAll<HTMLElement>("li")).find(
    (candidate) => candidate.textContent === ALL_ANCESTORS_TITLE
  );
  expect(item, ALL_ANCESTORS_TITLE).toBeDefined();
  fire(item!, "click");
}

function pathBarState(): {
  active: boolean;
  name: string | null;
  kind: string | null;
  hashTitle: string | null;
} {
  const bar = document.getElementById("pathHighlightBar");
  expect(bar).not.toBeNull();
  return {
    active: bar!.classList.contains("active"),
    name: document.getElementById("pathHighlightName")!.textContent,
    kind: document.getElementById("pathHighlightKind")!.textContent,
    hashTitle: document.getElementById("pathHighlightHash")!.getAttribute("title")
  };
}

function lastPathHighlightHashes(): Set<string> {
  const calls = graphSetPathHighlight.mock.calls;
  expect(calls.length).toBeGreaterThan(0);
  const highlight = calls[calls.length - 1][0] as { hashes: Set<string> } | null;
  expect(highlight).not.toBeNull();
  return highlight!.hashes;
}

// @see docs/testing/perspectives/web/main-test/12-path-highlight-01.md
describe("branch path targets from the row and the ref list (S68)", () => {
  beforeEach(async () => {
    await resetView(null);
    const actual = await vi.importActual<RefMenuModule>("../../web/refMenu");
    vi.mocked(refMenu.buildRefContextMenuItems).mockImplementation(actual.buildRefContextMenuItems);
  });

  afterEach(() => {
    vi.mocked(refMenu.buildRefContextMenuItems).mockImplementation(() => MENU_ITEMS as never);
    const clear = document.getElementById("pathHighlightClear");
    if (clear !== null && pathBarState().active) fire(clear, "click");
  });

  it.each([
    ["the row", false],
    ["the ref list", true]
  ])("resolves feature at M from %s by ref type and name (TC-639)", (_label, listed) => {
    // Case: TC-639
    // Given: the standard fixture, with feature folded into the list when requested
    if (listed) layout.badgeOuter = { feature: OVERSIZED_FEATURE_BADGE };
    loadCommits({ commits: pathCommits() });
    vi.clearAllMocks();
    const target = listed
      ? openList(PATH_ROW_INDEX).querySelector('[data-name="feature"]')
      : inRow("feature", PATH_ROW_INDEX);
    expect(target).not.toBeNull();

    // When: All ancestors is chosen from the real menu of that label
    chooseAllAncestors(target!);

    // Then: the bar names feature at M and the graph receives M's ancestors
    expect(pathBarState()).toEqual({
      active: true,
      name: "feature",
      kind: BRANCH_AT_SELECTION_TEXT,
      hashTitle: hashOf(PATH_M)
    });
    expect(lastPathHighlightHashes()).toEqual(M_ALL_ANCESTORS);
  });

  it.each([
    [
      "the remote part of feature | origin",
      () => pathCommits(),
      () => inRow("feature", PATH_ROW_INDEX).querySelector(".gitRefHeadRemote"),
      "origin/feature"
    ],
    [
      "the head part of feature | origin",
      () => pathCommits(),
      () => inRow("feature", PATH_ROW_INDEX),
      "feature"
    ],
    [
      "hotfix on the same tip",
      () => pathCommits(),
      () => inRow("hotfix", PATH_ROW_INDEX),
      "hotfix"
    ],
    [
      "origin/feature at M while head feature is at A",
      () => pathCommits([["origin/feature", "remote"]], [["feature", "head"]]),
      () => inRow("origin/feature", PATH_ROW_INDEX),
      "origin/feature"
    ]
  ])("distinguishes %s (TC-640)", (_label, commits, pick, expectedName) => {
    // Case: TC-640
    loadCommits({ commits: commits() });
    vi.clearAllMocks();
    const target = pick();
    expect(target).not.toBeNull();

    // When: All ancestors is chosen from the real menu of that label
    chooseAllAncestors(target!);

    // Then: the selected name and type map to M, never to another ref on the same or another row
    expect(pathBarState()).toEqual({
      active: true,
      name: expectedName,
      kind: BRANCH_AT_SELECTION_TEXT,
      hashTitle: hashOf(PATH_M)
    });
    expect(lastPathHighlightHashes()).toEqual(M_ALL_ANCESTORS);
  });
});

/* ------------------------------------------------------------------ */
/* S85: double-click checkout parity between the row and the list     */
/* ------------------------------------------------------------------ */

const PARITY_ROW = 0;
const PARITY_STASH_ROW = 1;
const LOCAL_FEATURE = "feature/x";
const COMBINED_ORIGIN_NAME = "origin/feature/x";
const COMBINED_UPSTREAM_NAME = "upstream/feature/x";
const STANDALONE_REMOTE_NAME = "origin/dev";
const STANDALONE_REMOTE_BRANCH = "dev";
const SPECIAL_NAME = "feat&x";
const CURRENT_BRANCH = "main";
const TAG_NAME = "v1.0";
const RENAMED_FEATURE = "local/x";
const RENAMED_DEV = "local-dev";
const INVALID_REF_NAME = "bad..name";
const ORIGIN_REMOTE = "origin";
const UPSTREAM_REMOTE = "upstream";
const LOCAL_FEATURE_SELECTOR = `.gitRef[data-name="${LOCAL_FEATURE}"]`;
const STANDALONE_REMOTE_SELECTOR = `.gitRef.remote[data-name="${STANDALONE_REMOTE_NAME}"]`;
const SPECIAL_NAME_SELECTOR = `.gitRef[data-name="${SPECIAL_NAME}"]`;
const CURRENT_BRANCH_SELECTOR = `.gitRef[data-name="${CURRENT_BRANCH}"]`;
const TAG_SELECTOR = `.gitRef.tag[data-name="${TAG_NAME}"]`;
const DETACHED_SELECTOR = ".gitRef.detachedWorktree";
const COUNTER_SELECTOR = ":scope > button.refOverflowCounter";
const DIALOG_ACTION_ID = "dialogAction";
const DIALOG_INPUT_ID = "dialogInput0";
const NO_INPUT_CLASS = "noInput";
const INPUT_INVALID_CLASS = "inputInvalid";
// Rounds that drain a load chain left by an earlier test before a refresh is observed (S67).
const PARITY_SETTLE_ROUNDS = 3;

type CheckoutKind = "local" | "remote" | "tag" | "stash" | "detached";

interface ParityBadge {
  readonly badge: HTMLElement;
  readonly list: HTMLElement | null;
}

interface Bubbles {
  readonly row: number;
  readonly document: number;
}

// The menu fixture plus an upstream remote of feature/x, so its combined badge has two parts.
function parityCommits(): GitCommitNode[] {
  const [first, ...rest] = menuCommits();
  return [
    {
      ...first,
      refs: [...first.refs, { hash: first.hash, name: COMBINED_UPSTREAM_NAME, type: "remote" }]
    },
    ...rest
  ];
}

// list: the oversized main and stash fold everything behind them; row: every badge fits.
function loadParityCommits(placement: Placement): void {
  layout.badgeOuter =
    placement === "list" ? { main: OVERSIZED_BADGE_OUTER, "@{0}": OVERSIZED_BADGE_OUTER } : {};
  loadCommits({ commits: parityCommits(), worktrees: MENU_WORKTREES });
  vi.clearAllMocks();
  if (placement === "row") expect(counters()).toHaveLength(0);
}

function settleParityLoads(): void {
  for (let round = 0; round < PARITY_SETTLE_ROUNDS; round++) {
    loadBranchesResponse(false);
    loadCommits({ commits: parityCommits(), worktrees: MENU_WORKTREES, hard: false });
  }
  vi.clearAllMocks();
}

// The in-row badge, or its clone from the opened list; the counter and the clone are
// preconditions of the fixture, so their absence is an infrastructure failure.
function parityBadge(placement: Placement, selector: string, rowIndex = PARITY_ROW): ParityBadge {
  const original = requireElement(
    descriptionCell(rowIndex).querySelector<HTMLElement>(`:scope > ${selector}`),
    `badge ${selector}`
  );
  if (placement === "row") {
    expect(original.classList.contains(HIDDEN_CLASS)).toBe(false);
    return { badge: original, list: null };
  }
  expect(original.classList.contains(HIDDEN_CLASS)).toBe(true);
  requireElement(descriptionCell(rowIndex).querySelector(COUNTER_SELECTOR), "counter");
  const list = openList(rowIndex);
  const clone = requireElement(
    list.querySelector<HTMLElement>(selector),
    `listed clone ${selector}`
  );
  expect(clone).not.toBe(original);
  return { badge: clone, list };
}

function remotePart(badge: HTMLElement, remote: string): HTMLElement {
  return requireElement(
    badge.querySelector<HTMLElement>(`.gitRefHeadRemote[data-remote="${remote}"]`),
    `${remote} part`
  );
}

function searchMarkIn(elem: Element): Element {
  return requireElement(elem.querySelector(`.${FIND_MATCH_CLASS}`), "search mark");
}

async function searchFor(term: string): Promise<void> {
  pressShortcut("f");
  const input = document.getElementById("findInput") as HTMLInputElement;
  input.value = term;
  input.dispatchEvent(new KeyboardEvent("keyup", { key: term.slice(-1), bubbles: true }));
  await new Promise((resolveSearch) =>
    setTimeout(resolveSearch, findWidgetModule.SEARCH_DEBOUNCE_MS + 50)
  );
  vi.clearAllMocks();
}

// click(1) → click(2) → dblclick(2) as a real mouse sends them; bubbling listeners on the row
// and the document count what escaped the badge / the list.
function doubleClick(target: Element, rowIndex = PARITY_ROW): Bubbles {
  const row = commitRow(rowIndex);
  const rowListener = vi.fn();
  const documentListener = vi.fn();
  for (const type of ["click", "dblclick"]) {
    row.addEventListener(type, rowListener);
    document.addEventListener(type, documentListener);
  }
  try {
    fire(target, "click", { detail: 1 });
    fire(target, "click", { detail: 2 });
    fire(target, "dblclick", { detail: 2 });
  } finally {
    for (const type of ["click", "dblclick"]) {
      row.removeEventListener(type, rowListener);
      document.removeEventListener(type, documentListener);
    }
  }
  return { row: rowListener.mock.calls.length, document: documentListener.mock.calls.length };
}

function localCheckout(branchName: string): Record<string, unknown> {
  return { command: "checkoutBranch", repo: TEST_REPO, branchName, remoteBranch: null };
}

function remoteCheckout(
  branchName: string,
  remoteName: string,
  remoteBranchName: string
): Record<string, unknown> {
  return {
    command: "checkoutBranch",
    repo: TEST_REPO,
    branchName,
    remoteBranch: { remoteName, branchName: remoteBranchName }
  };
}

function checkoutCalls(): unknown[][] {
  return vi.mocked(refMenu.checkoutBranchAction).mock.calls;
}

function recentActions(): string[] {
  return (
    globalThis as unknown as { viewState: { repos: Record<string, { recentActions: string[] }> } }
  ).viewState.repos[TEST_REPO].recentActions;
}

// Common invariants of the resolved cases: no row selection, details, comparison or recent action.
function expectIsolated(bubbles: Bubbles): void {
  expect(bubbles).toEqual({ row: 0, document: 0 });
  expect(postedMessages("commitDetails")).toHaveLength(0);
  expect(postedMessages("compareCommits")).toHaveLength(0);
  expect(document.getElementById("commitDetails")).toBeNull();
  expect(recentActions()).toEqual(RECENT_ACTIONS);
}

// The real action reaches showFormDialog inside the dialogs module, so the spy on the module
// export never sees it; the dialog's DOM state is the observation instead.
function expectNoCheckoutDialog(): void {
  expect(dialogs.isDialogActive()).toBe(false);
  expect(document.getElementById(DIALOG_INPUT_ID)).toBeNull();
}

function expectCheckoutInputDialog(initialValue: string): void {
  expect(dialogs.isDialogActive()).toBe(true);
  const input = dialogInput();
  expect(input.type).toBe("text");
  expect(input.value).toBe(initialValue);
  expect(vscode.postMessage).not.toHaveBeenCalled();
}

function typeDialogInput(value: string): void {
  const input = dialogInput();
  input.value = value;
  input.dispatchEvent(new Event("input"));
}

function dialogActionButton(): HTMLButtonElement {
  return requireElement(
    document.getElementById(DIALOG_ACTION_ID) as HTMLButtonElement | null,
    DIALOG_ACTION_ID
  );
}

function withPlacements<T extends object>(entries: readonly T[]): (T & { placement: Placement })[] {
  return entries.flatMap((entry) => PLACEMENTS.map((placement) => ({ ...entry, placement })));
}

// @see docs/testing/perspectives/web/main-test/01-rendering-03.md
describe("ref double-click checkout parity (S85)", () => {
  beforeEach(async () => {
    await resetView(null);
    // The real action decides local / remote / none; the spy only records the calls.
    const actual = await vi.importActual<RefMenuModule>("../../web/refMenu");
    vi.mocked(refMenu.checkoutBranchAction).mockImplementation(actual.checkoutBranchAction);
  });

  afterEach(() => {
    if (dialogs.isDialogActive()) dialogs.hideDialog();
    vi.mocked(refMenu.checkoutBranchAction).mockReset();
  });

  it("checks out a listed local branch once (TC-768)", () => {
    // Case: TC-768 (AC-01, AC-04, AC-10)
    // Given: feature/x folded into the list behind the oversized main
    loadParityCommits("list");
    const { badge: clone } = parityBadge("list", LOCAL_FEATURE_SELECTOR);

    // When: the clone receives click(1), click(2) and dblclick(2)
    const listBubbles = doubleClick(clone);

    // Then: exactly one local checkout request with the full payload, through the real action
    expect(postedPayloads()).toEqual([localCheckout(LOCAL_FEATURE)]);
    expect(checkoutCalls()).toHaveLength(1);
    expect(checkoutCalls()[0]).toHaveLength(3);
    expect(checkoutCalls()[0][1]).toBe(clone);
    expect(checkoutCalls()[0][2]).toBe(LOCAL_FEATURE);
    expectNoCheckoutDialog();
    expectIsolated(listBubbles);

    // And: the same badge in a row wide enough to show it sends the identical payload
    loadParityCommits("row");
    const { badge } = parityBadge("row", LOCAL_FEATURE_SELECTOR);
    const rowBubbles = doubleClick(badge);
    expect(postedPayloads()).toEqual([localCheckout(LOCAL_FEATURE)]);
    expect(checkoutCalls()).toHaveLength(1);
    expect(checkoutCalls()[0][1]).toBe(badge);
    expectIsolated(rowBubbles);
  });

  it.each(
    withPlacements([
      { part: "origin part", pick: (badge: HTMLElement) => remotePart(badge, ORIGIN_REMOTE) },
      {
        part: "origin search mark",
        pick: (badge: HTMLElement) => searchMarkIn(remotePart(badge, ORIGIN_REMOTE))
      }
    ])
  )(
    "checks out the origin part of a combined badge under a typed name from the $placement ($part) (TC-769)",
    async (entry) => {
      // Case: TC-769 (AC-02, AC-04, AC-06)
      // Given: feature/x | origin | upstream with "origin" marked by the real find widget
      loadParityCommits(entry.placement);
      await searchFor(ORIGIN_REMOTE);
      const { badge } = parityBadge(entry.placement, LOCAL_FEATURE_SELECTOR);
      const target = entry.pick(badge);

      // When: the origin part (or its mark) is double-clicked
      const bubbles = doubleClick(target);

      // Then: one name dialog starts from feature/x and nothing was requested yet
      expectCheckoutInputDialog(LOCAL_FEATURE);
      expect(checkoutCalls()).toHaveLength(1);
      expect(checkoutCalls()[0]).toHaveLength(4);
      expect(checkoutCalls()[0][1]).toBe(badge);
      expect(checkoutCalls()[0][2]).toBe(COMBINED_ORIGIN_NAME);
      expect(checkoutCalls()[0][3]).toBe(true);

      // When: the name is changed to local/x and confirmed
      typeDialogInput(RENAMED_FEATURE);
      clickDialogButton(DIALOG_ACTION_ID);

      // Then: one remote checkout for origin/feature/x under the typed name, no direct local one
      expect(postedPayloads()).toEqual([
        remoteCheckout(RENAMED_FEATURE, ORIGIN_REMOTE, LOCAL_FEATURE)
      ]);
      expect(dialogs.isDialogActive()).toBe(false);
      expectIsolated(bubbles);
    }
  );

  it.each(
    withPlacements([
      { part: "upstream part", pick: (badge: HTMLElement) => remotePart(badge, UPSTREAM_REMOTE) },
      {
        part: "upstream search mark",
        pick: (badge: HTMLElement) => searchMarkIn(remotePart(badge, UPSTREAM_REMOTE))
      }
    ])
  )(
    "checks out the upstream part of a combined badge from the $placement ($part) (TC-770)",
    async (entry) => {
      // Case: TC-770 (AC-02, AC-04)
      // Given: feature/x | origin | upstream with "upstream" marked by the real find widget
      loadParityCommits(entry.placement);
      await searchFor(UPSTREAM_REMOTE);
      const { badge } = parityBadge(entry.placement, LOCAL_FEATURE_SELECTOR);
      const target = entry.pick(badge);

      // When: the upstream part (or its mark) is double-clicked and the initial name is confirmed
      const bubbles = doubleClick(target);
      expectCheckoutInputDialog(LOCAL_FEATURE);
      expect(checkoutCalls()[0][2]).toBe(COMBINED_UPSTREAM_NAME);
      clickDialogButton(DIALOG_ACTION_ID);

      // Then: the request names the clicked remote, not origin
      expect(postedPayloads()).toEqual([
        remoteCheckout(LOCAL_FEATURE, UPSTREAM_REMOTE, LOCAL_FEATURE)
      ]);
      expectIsolated(bubbles);
    }
  );

  it.each(PLACEMENTS)(
    "checks out a standalone remote under a typed name from the %s (TC-771)",
    (placement) => {
      // Case: TC-771 (AC-02, AC-04)
      // Given: the standalone origin/dev badge
      loadParityCommits(placement);
      const { badge } = parityBadge(placement, STANDALONE_REMOTE_SELECTOR);

      // When: it is double-clicked and dev is renamed to local-dev
      const bubbles = doubleClick(badge);
      expectCheckoutInputDialog(STANDALONE_REMOTE_BRANCH);
      expect(checkoutCalls()).toHaveLength(1);
      expect(checkoutCalls()[0]).toHaveLength(3);
      expect(checkoutCalls()[0][1]).toBe(badge);
      expect(checkoutCalls()[0][2]).toBe(STANDALONE_REMOTE_NAME);
      typeDialogInput(RENAMED_DEV);
      clickDialogButton(DIALOG_ACTION_ID);

      // Then: one remote checkout split at the first slash
      expect(postedPayloads()).toEqual([
        remoteCheckout(RENAMED_DEV, ORIGIN_REMOTE, STANDALONE_REMOTE_BRANCH)
      ]);
      expectIsolated(bubbles);
    }
  );

  it.each(
    withPlacements([
      {
        part: "name",
        marked: false,
        pick: (badge: HTMLElement) => requireElement(badge.querySelector(".gitRefName"), "name")
      },
      {
        part: "icon",
        marked: false,
        pick: (badge: HTMLElement) => requireElement(badge.querySelector(".codicon"), "icon")
      },
      {
        part: "search mark",
        marked: true,
        pick: (badge: HTMLElement) =>
          searchMarkIn(requireElement(badge.querySelector(".gitRefName"), "name"))
      }
    ])
  )("checks out feat&x by its raw name from the $placement ($part) (TC-772)", async (entry) => {
    // Case: TC-772 (AC-03, AC-04)
    // Given: the feat&x badge, marked by the real find widget when the mark is the target
    loadParityCommits(entry.placement);
    if (entry.marked) await searchFor(SPECIAL_NAME);
    const { badge } = parityBadge(entry.placement, SPECIAL_NAME_SELECTOR);
    expect(badge.dataset.name).toBe(SPECIAL_NAME);
    const target = entry.pick(badge);

    // When: the child element is double-clicked
    const bubbles = doubleClick(target);

    // Then: one local checkout with the dataset name, not a re-read of the displayed text
    expect(postedPayloads()).toEqual([localCheckout(SPECIAL_NAME)]);
    expect(checkoutCalls()).toHaveLength(1);
    expect(checkoutCalls()[0][1]).toBe(badge);
    expect(checkoutCalls()[0][2]).toBe(SPECIAL_NAME);
    expectNoCheckoutDialog();
    expectIsolated(bubbles);
  });

  it.each([
    {
      label: "the current branch main in the row",
      placement: "row" as Placement,
      selector: CURRENT_BRANCH_SELECTOR,
      name: CURRENT_BRANCH
    },
    {
      label: "the worktree branch feature/x in the row",
      placement: "row" as Placement,
      selector: LOCAL_FEATURE_SELECTOR,
      name: LOCAL_FEATURE
    },
    {
      label: "the worktree branch feature/x in the list",
      placement: "list" as Placement,
      selector: LOCAL_FEATURE_SELECTOR,
      name: LOCAL_FEATURE
    }
  ])("checks out $label without a UI-side exclusion (TC-773)", (entry) => {
    // Case: TC-773 (AC-04)
    // Given: the badge of the current branch (.active) or of a linked worktree branch
    loadParityCommits(entry.placement);
    const { badge } = parityBadge(entry.placement, entry.selector);
    if (entry.name === CURRENT_BRANCH) expect(badge.classList.contains("active")).toBe(true);
    else expect(badge.dataset.worktreePath).toBe(MENU_WORKTREES.branches[LOCAL_FEATURE].path);

    // When: it is double-clicked
    const bubbles = doubleClick(badge);

    // Then: the existing action ran once and one local request was sent; no confirmation
    expect(checkoutCalls()).toHaveLength(1);
    expect(checkoutCalls()[0]).toHaveLength(3);
    expect(checkoutCalls()[0][0]).toBe(TEST_REPO);
    expect(checkoutCalls()[0][1]).toBe(badge);
    expect(checkoutCalls()[0][2]).toBe(entry.name);
    expect(postedPayloads()).toEqual([localCheckout(entry.name)]);
    expect(dialogs.showConfirmationDialog).not.toHaveBeenCalled();
    expectNoCheckoutDialog();
    expectIsolated(bubbles);
  });

  it.each(PLACEMENTS)(
    "runs the action for a tag without a checkout from the %s (TC-774)",
    (placement) => {
      // Case: TC-774 (AC-05)
      // Given: the v1.0 tag badge
      loadParityCommits(placement);
      const { badge } = parityBadge(placement, TAG_SELECTOR);

      // When: it is double-clicked
      const bubbles = doubleClick(badge);

      // Then: the real action got the badge with three arguments, but requested nothing
      expect(checkoutCalls()).toHaveLength(1);
      expect(checkoutCalls()[0]).toHaveLength(3);
      expect(checkoutCalls()[0][1]).toBe(badge);
      expect(checkoutCalls()[0][2]).toBe(TAG_NAME);
      expect(checkoutCalls()[0][3]).toBeUndefined();
      expect(vscode.postMessage).not.toHaveBeenCalled();
      expectNoCheckoutDialog();
      expect(bubbles).toEqual({ row: 0, document: 0 });
    }
  );

  it.each(PLACEMENTS)(
    "runs the action for a stash without a checkout from the %s (TC-775)",
    (placement) => {
      // Case: TC-775 (AC-05)
      // Given: the stash label of row 2
      loadParityCommits(placement);
      const { badge, list } = parityBadge(placement, STASH_LABEL_SELECTOR, PARITY_STASH_ROW);

      // When: it is double-clicked
      const bubbles = doubleClick(badge, PARITY_STASH_ROW);

      // Then: the real action got the label (the clone in the list) and requested nothing
      expect(checkoutCalls()).toHaveLength(1);
      expect(checkoutCalls()[0]).toHaveLength(3);
      expect(checkoutCalls()[0][1]).toBe(badge);
      expect(checkoutCalls()[0][2]).toBeUndefined();
      expect(vscode.postMessage).not.toHaveBeenCalled();
      expectNoCheckoutDialog();
      expect(bubbles).toEqual({ row: 0, document: 0 });
      if (list !== null) expect(popups()).toEqual([list]);
    }
  );

  it.each(PLACEMENTS)("ignores a detached worktree from the %s (TC-776)", (placement) => {
    // Case: TC-776 (AC-05)
    // Given: the detached worktree badge
    loadParityCommits(placement);
    const { badge } = parityBadge(placement, DETACHED_SELECTOR);

    // When: it is double-clicked
    const bubbles = doubleClick(badge);

    // Then: the action never ran, nothing was requested, no dialog, and the event stayed inside
    expect(refMenu.checkoutBranchAction).not.toHaveBeenCalled();
    expect(vscode.postMessage).not.toHaveBeenCalled();
    expectNoCheckoutDialog();
    expect(bubbles).toEqual({ row: 0, document: 0 });
  });

  it.each(PLACEMENTS)(
    "sends nothing when the remote name dialog is cancelled from the %s (TC-777)",
    (placement) => {
      // Case: TC-777 (AC-06)
      // Given: the name dialog opened from the origin part
      loadParityCommits(placement);
      const { badge } = parityBadge(placement, LOCAL_FEATURE_SELECTOR);
      doubleClick(remotePart(badge, ORIGIN_REMOTE));
      expectCheckoutInputDialog(LOCAL_FEATURE);

      // When: it is cancelled
      clickDialogButton("dialogDismiss");

      // Then: no request and the dialog is closed
      expect(vscode.postMessage).not.toHaveBeenCalled();
      expect(dialogs.isDialogActive()).toBe(false);
    }
  );

  it.each(PLACEMENTS)("cannot confirm an empty remote name from the %s (TC-778)", (placement) => {
    // Case: TC-778 (AC-06)
    // Given: the name dialog opened from the origin part
    loadParityCommits(placement);
    const { badge } = parityBadge(placement, LOCAL_FEATURE_SELECTOR);
    doubleClick(remotePart(badge, ORIGIN_REMOTE));
    expectCheckoutInputDialog(LOCAL_FEATURE);

    // When: the name is cleared and the action is attempted
    typeDialogInput("");
    expect(dialogActionButton().disabled).toBe(true);
    expect(dialogElem().classList.contains(NO_INPUT_CLASS)).toBe(true);
    clickDialogButton(DIALOG_ACTION_ID);

    // Then: no request
    expect(vscode.postMessage).not.toHaveBeenCalled();
  });

  it.each(PLACEMENTS)("cannot confirm an invalid remote name from the %s (TC-779)", (placement) => {
    // Case: TC-779 (AC-06)
    // Given: the name dialog opened from the origin part
    loadParityCommits(placement);
    const { badge } = parityBadge(placement, LOCAL_FEATURE_SELECTOR);
    doubleClick(remotePart(badge, ORIGIN_REMOTE));
    expectCheckoutInputDialog(LOCAL_FEATURE);

    // When: bad..name is typed and the action is attempted
    typeDialogInput(INVALID_REF_NAME);
    expect(dialogActionButton().disabled).toBe(true);
    expect(dialogElem().classList.contains(INPUT_INVALID_CLASS)).toBe(true);
    clickDialogButton(DIALOG_ACTION_ID);

    // Then: no request
    expect(vscode.postMessage).not.toHaveBeenCalled();
  });

  it.each(
    withPlacements([
      { kind: "local" as CheckoutKind, selector: LOCAL_FEATURE_SELECTOR, rowIndex: PARITY_ROW },
      { kind: "remote" as CheckoutKind, selector: LOCAL_FEATURE_SELECTOR, rowIndex: PARITY_ROW },
      { kind: "tag" as CheckoutKind, selector: TAG_SELECTOR, rowIndex: PARITY_ROW },
      { kind: "stash" as CheckoutKind, selector: STASH_LABEL_SELECTOR, rowIndex: PARITY_STASH_ROW },
      { kind: "detached" as CheckoutKind, selector: DETACHED_SELECTOR, rowIndex: PARITY_ROW }
    ])
  )(
    "closes the dialog, then the menu, before resolving a $kind target from the $placement (TC-780)",
    (entry) => {
      // Case: TC-780 (AC-05, AC-06)
      // Given: a menu opened from the target and a confirmation dialog on top of it
      loadParityCommits(entry.placement);
      const { badge } = parityBadge(entry.placement, entry.selector, entry.rowIndex);
      fire(badge, "contextmenu");
      expect(contextMenu.isContextMenuActive()).toBe(true);
      dialogs.showConfirmationDialog(CONFIRMATION_MESSAGE, () => {}, null);
      expect(dialogs.isDialogActive()).toBe(true);
      vi.clearAllMocks();
      const target = entry.kind === "remote" ? remotePart(badge, ORIGIN_REMOTE) : badge;

      // When: the target is double-clicked
      doubleClick(target, entry.rowIndex);

      // Then: the dialog was hidden once, then the menu once, and both are closed
      expect(dialogs.hideDialog).toHaveBeenCalledTimes(1);
      expect(contextMenu.hideContextMenu).toHaveBeenCalledTimes(1);
      expect(vi.mocked(dialogs.hideDialog).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(contextMenu.hideContextMenu).mock.invocationCallOrder[0]
      );
      expect(contextMenu.isContextMenuActive()).toBe(false);

      // And: the target resolved as in the row (§3.4)
      switch (entry.kind) {
        case "local":
          expect(postedPayloads()).toEqual([localCheckout(LOCAL_FEATURE)]);
          expectNoCheckoutDialog();
          break;
        case "remote":
          // The confirmation dialog had no input, so the input proves the new dialog replaced it.
          expectCheckoutInputDialog(LOCAL_FEATURE);
          break;
        case "tag":
        case "stash":
          expect(checkoutCalls()).toHaveLength(1);
          expect(vscode.postMessage).not.toHaveBeenCalled();
          expectNoCheckoutDialog();
          break;
        case "detached":
          expect(refMenu.checkoutBranchAction).not.toHaveBeenCalled();
          expect(vscode.postMessage).not.toHaveBeenCalled();
          expectNoCheckoutDialog();
          break;
      }
    }
  );

  it("keeps the same list right after a listed local checkout request (TC-781)", () => {
    // Case: TC-781 (AC-08)
    // Given: the list with feature/x
    loadParityCommits("list");
    const { badge: clone, list } = parityBadge("list", LOCAL_FEATURE_SELECTOR);
    const counter = requireElement(
      descriptionCell(PARITY_ROW).querySelector(COUNTER_SELECTOR),
      "counter"
    );

    // When: the clone is double-clicked
    doubleClick(clone);

    // Then: the request went out and the very same list element is still open
    expect(postedPayloads()).toEqual([localCheckout(LOCAL_FEATURE)]);
    expect(popups()).toHaveLength(1);
    expect(popups()[0]).toBe(list);
    expect(list!.isConnected).toBe(true);
    expect(clone.isConnected).toBe(true);
    expect(counter.getAttribute("aria-expanded")).toBe("true");
  });

  it("keeps the same list while the remote name dialog is open and after its cancel (TC-782)", () => {
    // Case: TC-782 (AC-08)
    // Given: the list with feature/x | origin | upstream
    loadParityCommits("list");
    const { badge: clone, list } = parityBadge("list", LOCAL_FEATURE_SELECTOR);

    // When: the origin part opens the name dialog
    doubleClick(remotePart(clone, ORIGIN_REMOTE));
    expectCheckoutInputDialog(LOCAL_FEATURE);

    // Then: the same list stays open under the dialog
    expect(popups()).toHaveLength(1);
    expect(popups()[0]).toBe(list);

    // When: the dialog is cancelled with Escape (a click on its Cancel button is an outside
    // click that closes the list by the pre-existing rule, web/refOverflow-test.md S4 TC-073)
    pressEscapeOn(dialogInput());

    // Then: still the same list, nothing requested
    expect(dialogs.isDialogActive()).toBe(false);
    expect(popups()).toHaveLength(1);
    expect(popups()[0]).toBe(list);
    expect(vscode.postMessage).not.toHaveBeenCalled();
  });

  it("closes the list through the forceRender table replacement after a completed checkout (TC-783)", () => {
    // Case: TC-783 (AC-08)
    // Given: a listed local checkout request sent from an idle view
    loadParityCommits("list");
    settleParityLoads();
    const { badge: clone, list } = parityBadge("list", LOCAL_FEATURE_SELECTOR);
    doubleClick(clone);
    expect(postedPayloads()).toEqual([localCheckout(LOCAL_FEATURE)]);
    expect(popups()[0]).toBe(list);
    vi.clearAllMocks();

    // When: the host reports success and the forced branch and commit responses arrive
    dispatchMessage({ command: "checkoutBranch", kind: "completed", status: null });
    expect(postedMessages("loadBranches")).toEqual([expect.objectContaining({ hard: true })]);
    loadBranchesResponse(true);
    expect(postedMessages("loadCommits")).toEqual([expect.objectContaining({ hard: true })]);
    loadCommits({ commits: parityCommits(), worktrees: MENU_WORKTREES, hard: true });

    // Then: the replaced table dropped the list and its clone; no dialog handling was involved
    expect(popups()).toHaveLength(0);
    expect(list!.isConnected).toBe(false);
    expect(clone.isConnected).toBe(false);
    const counter = requireElement(
      descriptionCell(PARITY_ROW).querySelector(COUNTER_SELECTOR),
      "counter"
    );
    expect(counter.getAttribute("aria-expanded")).not.toBe("true");
    expect(dialogs.hideDialog).not.toHaveBeenCalled();
    expect(dialogs.isDialogActive()).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* S101: Push Tag lookup lifecycle, refresh interplay and results     */
/* ------------------------------------------------------------------ */

// @see docs/testing/perspectives/web/main-test/08-request-queue-01.md
describe("Push Tag through the real menu, dialogs and message handler (S101)", () => {
  const RAW_TAG = 'v<foo>&"';
  const LISTED_TAG = "v1.0";
  const PUSH_TAG_ERROR_TITLE = "Unable to Push Tag";
  const INVALID_TARGET = "The tag or selected remote is invalid or no longer available.";
  const LOOKUP_FAILED = "Unable to verify the list of remotes.";
  const STATUS_NOTICE_BEFORE = "notice shown before the push result";
  let actualRefMenu: RefMenuModule;
  let statusNotice: HTMLElement;

  beforeEach(async () => {
    await resetView(null);
    settleLoads();
    // The file-wide refMenu mock would hide the pending lookup: the three exports the tag flow
    // crosses are pointed at one actual module instance, so they share its pending key.
    actualRefMenu = await vi.importActual<RefMenuModule>("../../web/refMenu");
    actualRefMenu.clearPendingPushTagLookup();
    vi.mocked(refMenu.buildRefContextMenuItems).mockImplementation(
      actualRefMenu.buildRefContextMenuItems
    );
    vi.mocked(refMenu.clearPendingPushTagLookup).mockImplementation(
      actualRefMenu.clearPendingPushTagLookup
    );
    vi.mocked(refMenu.receivePushTagRemotes).mockImplementation(
      actualRefMenu.receivePushTagRemotes
    );
    statusNotice = document.createElement("div");
    statusNotice.id = "statusNotice";
    statusNotice.className = "visuallyHidden";
    statusNotice.textContent = STATUS_NOTICE_BEFORE;
    document.body.appendChild(statusNotice);
  });

  afterEach(() => {
    actualRefMenu.clearPendingPushTagLookup();
    vi.mocked(refMenu.buildRefContextMenuItems).mockImplementation(() => MENU_ITEMS as never);
    vi.mocked(refMenu.clearPendingPushTagLookup).mockReset();
    vi.mocked(refMenu.receivePushTagRemotes).mockReset();
    if (dialogs.isDialogActive()) dialogs.hideDialog();
    statusNotice.remove();
    settleLoads();
  });

  const NO_WORKTREES: WorktreeCollection = { branches: {}, detached: [] };

  /** One commit whose only label is the tag, so its badge stays in the row. */
  function visibleTagCommits(): GitCommitNode[] {
    return [commitOf(1, [[RAW_TAG, "tag"]]), commitOf(2, [], { parentHashes: [] })];
  }

  function loadVisibleTag(): void {
    loadCommits({ commits: visibleTagCommits(), worktrees: NO_WORKTREES });
    vi.clearAllMocks();
  }

  /**
   * Like settleLoads(), but answers with the tag commits, so the view is idle and still shows
   * the visible tag badge.
   */
  function loadVisibleTagAndSettle(): void {
    loadVisibleTag();
    for (let round = 0; round < SETTLE_ROUNDS; round++) {
      loadBranchesResponse(false);
      loadCommits({ commits: visibleTagCommits(), worktrees: NO_WORKTREES, hard: false });
    }
    vi.clearAllMocks();
  }

  function choosePushTag(badge: Element): void {
    fire(badge, "contextmenu");
    const item = Array.from(
      document.querySelectorAll<HTMLElement>("#contextMenu li.contextMenuItem")
    ).find((entry) => entry.textContent?.startsWith("Push Tag"));
    fire(requireElement(item ?? null, "Push Tag menu item"), "click");
  }

  function visibleTagBadge(): HTMLElement {
    return requireElement(
      descriptionCell(0).querySelector<HTMLElement>(":scope > .gitRef.tag"),
      "visible tag badge"
    );
  }

  function lookups(): Record<string, unknown>[] {
    return postedMessages("getPushTagRemotes");
  }

  function replyTo(lookup: Record<string, unknown>, remotes: string[] | null): void {
    dispatchMessage({
      command: "getPushTagRemotes",
      repo: lookup.repo,
      tagName: lookup.tagName,
      requestId: lookup.requestId,
      remotes
    });
  }

  function selectRemote(value: string): void {
    const select = requireElement(
      document.getElementById("dialogInput0") as HTMLSelectElement | null,
      "remote selector"
    );
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function actionButton(): HTMLButtonElement {
    return requireElement(
      document.getElementById("dialogAction") as HTMLButtonElement | null,
      "dialog action"
    );
  }

  function softRefreshes(): Record<string, unknown>[] {
    return postedMessages("loadBranches");
  }

  function expectStatusNoticeUnchanged(): void {
    expect(statusNotice.textContent).toBe(STATUS_NOTICE_BEFORE);
    expect(statusNotice.classList.contains("visuallyHidden")).toBe(true);
  }

  // Case: TC-870
  it("looks up, confirms and pushes from a visible tag badge with the raw name (TC-870)", () => {
    // Given: a visible badge for a tag whose name holds HTML metacharacters
    loadVisibleTag();
    const badge = visibleTagBadge();
    expect(badge.dataset.name).toBe(RAW_TAG);

    // When: Push Tag is chosen from its context menu
    choosePushTag(badge);

    // Then: one lookup for the displayed repository and the raw name; nothing is pushed yet
    expect(lookups()).toEqual([
      {
        command: "getPushTagRemotes",
        repo: TEST_REPO,
        tagName: RAW_TAG,
        requestId: expect.any(String)
      }
    ]);
    expect(postedMessages("pushTag")).toHaveLength(0);
    expect(isDialogOpen()).toBe(false);

    // When: the matching reply lists one remote and the user confirms
    replyTo(lookups()[0], ["github"]);
    expect(dialogElem().textContent).toContain(`Push tag ${RAW_TAG} to github?`);
    expect(dialogElem().querySelector("foo")).toBeNull();
    expect(postedMessages("pushTag")).toHaveLength(0);
    fire(actionButton(), "click");

    // Then: one push request with that repository, tag and remote
    expect(postedMessages("pushTag")).toStrictEqual([
      { command: "pushTag", repo: TEST_REPO, tagName: RAW_TAG, selectedRemote: "github" }
    ]);
  });

  // Case: TC-870
  it.each([
    { remotes: ["github"], prompt: "" },
    { remotes: ["github", "origin"], prompt: "" },
    { remotes: ["github"], prompt: "Push tag {0}?" },
    { remotes: ["github", "origin"], prompt: "Select a remote" }
  ])(
    "stops before submission when $remotes cannot be confirmed with '$prompt' (TC-870)",
    ({ remotes, prompt }) => {
      const messages = globalThis.webviewMessages;
      const key = remotes.length === 1 ? "pushTag.confirm" : "pushTag.choose";
      globalThis.webviewMessages = prompt ? { ...messages, [key]: prompt } : {};
      try {
        loadVisibleTag();
        choosePushTag(visibleTagBadge());
        const lookup = lookups()[0];
        replyTo(lookup, remotes);

        expect(dialogElem().textContent).toContain("Nothing was pushed.");
        expect(dialogElem().querySelector("#dialogAction, select")).toBeNull();
        dialogs.hideDialog();
        globalThis.webviewMessages = messages;
        replyTo(lookup, remotes);
        expect(isDialogOpen()).toBe(false);
        expect(postedMessages("pushTag")).toHaveLength(0);
      } finally {
        globalThis.webviewMessages = messages;
      }
    }
  );

  // Case: TC-871
  it("takes the same path from a tag listed behind the overflow counter (TC-871)", () => {
    // Given: a tag that is only reachable through the +N list
    loadMenuCommits();
    expect(inRow(LISTED_TAG).classList.contains("refOverflowHidden")).toBe(true);
    const list = openList(0);
    const clone = requireElement(
      list.querySelector<HTMLElement>(`.gitRef.tag[data-name="${LISTED_TAG}"]`),
      "listed tag"
    );

    // When: Push Tag is chosen from the listed clone
    choosePushTag(clone);

    // Then: the same lookup request is posted
    expect(lookups()).toEqual([
      {
        command: "getPushTagRemotes",
        repo: TEST_REPO,
        tagName: LISTED_TAG,
        requestId: expect.any(String)
      }
    ]);

    // When: the reply lists several remotes
    replyTo(lookups()[0], ["github", "origin"]);

    // Then: the form opens with nothing selected and the action disabled
    const select = document.getElementById("dialogInput0") as HTMLSelectElement;
    expect(select.value).toBe("");
    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      "",
      "github",
      "origin"
    ]);
    expect(actionButton().disabled).toBe(true);
    expect(postedMessages("pushTag")).toHaveLength(0);

    // When: a remote is selected and confirmed
    selectRemote("origin");
    fire(actionButton(), "click");

    // Then: one push request carries the selected name
    expect(postedMessages("pushTag")).toStrictEqual([
      { command: "pushTag", repo: TEST_REPO, tagName: LISTED_TAG, selectedRemote: "origin" }
    ]);
  });

  // Case: TC-872
  it("drops the pending lookup when the repository is left and returned to (TC-872)", () => {
    // Given: a lookup is pending for the displayed repository
    loadVisibleTag();
    choosePushTag(visibleTagBadge());
    const abandoned = lookups()[0];
    vi.mocked(vscode.postMessage).mockClear();

    // When: both navigations finish without clearing the outbound message history
    for (const repo of [OTHER_REPO, TEST_REPO]) {
      dispatchMessage({ command: "selectRepo", repo });
      loadBranchesResponse(true);
      loadCommits({ hard: true });
    }

    // Then: returning alone sent neither a lookup nor a push
    expect(lookups()).toHaveLength(0);
    expect(postedMessages("pushTag")).toHaveLength(0);

    // When: the old reply arrives
    replyTo(abandoned, ["github"]);

    // Then: it opens nothing
    expect(isDialogOpen()).toBe(false);

    // When: Push Tag is chosen again
    loadVisibleTag();
    choosePushTag(visibleTagBadge());

    // Then: a new lookup with a new request id is posted, and its reply opens the dialog
    expect(lookups()).toHaveLength(1);
    expect(lookups()[0].requestId).not.toBe(abandoned.requestId);
    replyTo(lookups()[0], ["github"]);
    expect(isDialogOpen()).toBe(true);
  });

  // Case: TC-874
  it.each([
    { label: "the confirmation", remotes: ["github"], prepare: () => {} },
    {
      label: "the form with a remote selected",
      remotes: ["github", "origin"],
      prepare: () => selectRemote("github")
    }
  ])("closes $label when a soft refresh brings changes (TC-874)", ({ remotes, prepare }) => {
    // Given: the Push Tag dialog is open over an idle view
    loadVisibleTagAndSettle();
    choosePushTag(visibleTagBadge());
    replyTo(lookups()[0], remotes);
    prepare();
    expect(isDialogOpen()).toBe(true);
    const staleAction = actionButton();
    vi.clearAllMocks();

    // When: a soft refresh receives a commit list with changes
    startSoftRefresh();
    answerSoftRefreshWithChanges();

    // Then: the dialog is closed and its button no longer pushes
    expect(isDialogOpen()).toBe(false);
    staleAction.click();
    expect(postedMessages("pushTag")).toHaveLength(0);
  });

  // Case: TC-875
  it.each([
    { label: "the confirmation", remotes: ["github"], prepare: () => {}, selected: "github" },
    {
      label: "the form with a remote selected",
      remotes: ["github", "origin"],
      prepare: () => selectRemote("origin"),
      selected: "origin"
    }
  ])("keeps $label across a soft refresh without changes (TC-875)", (variant) => {
    // Given: the Push Tag dialog is open over the commits the refresh will return again
    loadVisibleTagAndSettle();
    choosePushTag(visibleTagBadge());
    replyTo(lookups()[0], variant.remotes);
    variant.prepare();
    vi.clearAllMocks();

    // When: a soft refresh receives branches and commits identical to the current data
    startSoftRefresh();
    loadBranchesResponse(false);
    loadCommits({ commits: visibleTagCommits(), worktrees: NO_WORKTREES, hard: false });

    // Then: the dialog is still open with its selection
    expect(dialogs.hideDialog).not.toHaveBeenCalled();
    expect(isDialogOpen()).toBe(true);
    if (variant.remotes.length > 1) {
      expect((document.getElementById("dialogInput0") as HTMLSelectElement).value).toBe(
        variant.selected
      );
    }

    // When: the user confirms afterwards
    fire(actionButton(), "click");

    // Then: one push request is posted
    expect(postedMessages("pushTag")).toStrictEqual([
      { command: "pushTag", repo: TEST_REPO, tagName: RAW_TAG, selectedRemote: variant.selected }
    ]);
  });

  // Case: TC-876
  it.each([
    { label: "no dialog is open", openOther: false },
    { label: "another dialog has opened", openOther: true }
  ])("starts one soft refresh on success while $label (TC-876)", ({ openOther }) => {
    // Given: the displayed repository, optionally with an unrelated dialog on screen
    if (openOther) dialogs.showConfirmationDialog(CONFIRMATION_MESSAGE, vi.fn(), null);
    vi.clearAllMocks();

    // When: the push result reports success for the displayed repository
    dispatchMessage({ command: "pushTag", repo: TEST_REPO, tagName: "v177", status: null });

    // Then: exactly one soft refresh starts; the result itself hides and shows nothing
    expect(softRefreshes()).toEqual([expect.objectContaining({ hard: false })]);
    expect(dialogs.hideDialog).not.toHaveBeenCalled();
    expect(dialogs.isErrorDialogActive()).toBe(false);
    expect(isDialogOpen()).toBe(openOther);
    if (openOther) expect(dialogElem().textContent).toContain(CONFIRMATION_MESSAGE);
    expectStatusNoticeUnchanged();
  });

  // Case: TC-879
  it.each([
    { label: "an invalid target", outcome: { reason: "invalidTarget" }, detail: INVALID_TARGET },
    { label: "a failed recheck", outcome: { reason: "lookupFailed" }, detail: LOOKUP_FAILED },
    { label: "a rejection", outcome: { status: "rejected <b>x</b>" }, detail: "rejected <b>x</b>" },
    { label: "an empty failure output", outcome: { status: "" }, detail: PUSH_TAG_ERROR_TITLE }
  ])("reports $label in the status notice while another dialog is open (TC-879)", (variant) => {
    // Given: an unrelated dialog is open for the displayed repository
    dialogs.showConfirmationDialog(CONFIRMATION_MESSAGE, vi.fn(), null);
    vi.clearAllMocks();

    // When: the failure arrives for the displayed repository
    dispatchMessage({ command: "pushTag", repo: TEST_REPO, tagName: RAW_TAG, ...variant.outcome });

    // Then: the notice is visible and names the repository, the tag and the reason as plain text
    expect(statusNotice.classList.contains("visuallyHidden")).toBe(false);
    expect(statusNotice.textContent).toBe(`${TEST_REPO}: tag ${RAW_TAG} — ${variant.detail}`);
    expect(statusNotice.childElementCount).toBe(0);

    // And: the open dialog is untouched, no error dialog replaced it and nothing is refreshed
    expect(dialogs.hideDialog).not.toHaveBeenCalled();
    expect(dialogs.isErrorDialogActive()).toBe(false);
    expect(isDialogOpen()).toBe(true);
    expect(dialogElem().textContent).toContain(CONFIRMATION_MESSAGE);
    expect(softRefreshes()).toHaveLength(0);
  });

  // Case: TC-879
  it.each([
    { label: "an invalid target", outcome: { reason: "invalidTarget" }, detail: INVALID_TARGET },
    { label: "a failed recheck", outcome: { reason: "lookupFailed" }, detail: LOOKUP_FAILED },
    { label: "a rejection", outcome: { status: "rejected <b>x</b>" }, detail: "rejected <b>x</b>" },
    {
      label: "a partial push failure",
      outcome: {
        status:
          "fatal: second unavailable\nTo first\n*\t<oid>^{object}:refs/tags/v178\t[new tag]\nDone"
      },
      detail:
        "fatal: second unavailable\nTo first\n*\t<oid>^{object}:refs/tags/v178\t[new tag]\nDone"
    },
    { label: "an empty failure output", outcome: { status: "" }, detail: PUSH_TAG_ERROR_TITLE }
  ])(
    "reports $label in the status notice for a repository no longer displayed (TC-879)",
    (variant) => {
      // Given: no dialog is open and the result belongs to another repository
      vi.clearAllMocks();

      // When: the failure arrives for that repository
      dispatchMessage({
        command: "pushTag",
        repo: OTHER_REPO,
        tagName: RAW_TAG,
        ...variant.outcome
      });

      // Then: the notice is visible and names that repository, the tag and the reason as plain text
      expect(statusNotice.classList.contains("visuallyHidden")).toBe(false);
      expect(statusNotice.textContent).toBe(`${OTHER_REPO}: tag ${RAW_TAG} — ${variant.detail}`);
      expect(statusNotice.childElementCount).toBe(0);

      // And: no dialog opens and nothing is refreshed
      expect(isDialogOpen()).toBe(false);
      expect(softRefreshes()).toHaveLength(0);
    }
  );

  // Case: TC-879
  it("keeps a displaced failure readable without the result template (TC-879)", () => {
    const messages = globalThis.webviewMessages;
    globalThis.webviewMessages = {};
    try {
      dispatchMessage({
        command: "pushTag",
        repo: OTHER_REPO,
        tagName: RAW_TAG,
        status: "rejected"
      });
      expect(statusNotice.textContent).toBe(`${OTHER_REPO}: tag ${RAW_TAG} — rejected`);
      expect(statusNotice.childElementCount).toBe(0);
      expect(isDialogOpen()).toBe(false);
    } finally {
      globalThis.webviewMessages = messages;
    }
  });

  // Case: TC-879
  it("keeps a displaced failure visible through the new repository's first render (TC-879)", async () => {
    try {
      dispatchMessage({ command: "selectRepo", repo: OTHER_REPO });
      loadBranchesResponse(true);
      vi.clearAllMocks();
      dispatchMessage({ command: "pushTag", repo: TEST_REPO, tagName: "v177", status: "rejected" });
      loadCommits({ hard: true });

      expect(statusNotice.textContent).toBe(`${TEST_REPO}: tag v177 — rejected`);
      expect(statusNotice.classList.contains("visuallyHidden")).toBe(false);
      expect(statusNotice.classList.contains("pushTagFailure")).toBe(true);
      expect(isDialogOpen()).toBe(false);
      expect(softRefreshes()).toHaveLength(0);
    } finally {
      await restoreTestRepo();
      settleLoads();
    }
    expect(statusNotice.textContent).not.toContain("rejected");
    expect(statusNotice.classList.contains("pushTagFailure")).toBe(false);
  });

  // Case: TC-879
  it("clears the visible failure when the same tag succeeds on retry (TC-879)", () => {
    dialogs.showConfirmationDialog(CONFIRMATION_MESSAGE, vi.fn(), null);
    dispatchMessage({ command: "pushTag", repo: TEST_REPO, tagName: "v177", status: "rejected" });
    dialogs.hideDialog();
    dispatchMessage({ command: "pushTag", repo: TEST_REPO, tagName: "v178", status: null });
    expect(statusNotice.textContent).toBe(`${TEST_REPO}: tag v177 — rejected`);

    dispatchMessage({ command: "pushTag", repo: TEST_REPO, tagName: "v177", status: null });
    expect(statusNotice.textContent).toBe("");
    expect(statusNotice.classList.contains("visuallyHidden")).toBe(true);
  });

  // Case: TC-880
  it("never resends after a missing result and handles a late one on arrival (TC-880)", async () => {
    // Given: a confirmed push whose result does not arrive
    loadVisibleTagAndSettle();
    choosePushTag(visibleTagBadge());
    replyTo(lookups()[0], ["github"]);
    vi.useFakeTimers();
    try {
      fire(actionButton(), "click");
      expect(postedMessages("pushTag")).toHaveLength(1);
      vi.mocked(vscode.postMessage).mockClear();

      // When: all timers scheduled on submission run without a result
      await vi.runOnlyPendingTimersAsync();
      flushFrames();

      // Then: nothing is posted while waiting
      expect(vscode.postMessage).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }

    // When: the user retries by hand
    choosePushTag(visibleTagBadge());

    // Then: the retry is one new lookup and no push
    expect(lookups()).toHaveLength(1);
    expect(postedMessages("pushTag")).toHaveLength(0);
    const retry = lookups()[0];

    // When: the late result of the first push arrives while that lookup is pending
    dispatchMessage({ command: "pushTag", repo: TEST_REPO, tagName: RAW_TAG, status: "rejected" });

    // Then: it is shown as a failure result and nothing is pushed again
    expectErrorDialog(PUSH_TAG_ERROR_TITLE, "rejected");
    expect(postedMessages("pushTag")).toHaveLength(0);
    expect(softRefreshes()).toHaveLength(0);

    // When: the error is dismissed and the pending lookup's own reply arrives
    dialogs.hideDialog();
    replyTo(retry, ["github"]);

    // Then: the pending lookup still opens its dialog, and no push was sent on its own
    expect(isDialogOpen()).toBe(true);
    expect(dialogElem().textContent).toContain(`Push tag ${RAW_TAG} to github?`);
    expect(postedMessages("pushTag")).toHaveLength(0);
  });
});
