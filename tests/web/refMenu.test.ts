// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../web/dialogs", () => ({
  isDialogActive: vi.fn(() => false),
  showRefInputDialog: vi.fn(),
  showConfirmationDialog: vi.fn(),
  showCheckboxDialog: vi.fn(),
  showErrorDialog: vi.fn(),
  showFormDialog: vi.fn(),
  showSelectDialog: vi.fn(),
  showActionRunningDialog: vi.fn()
}));

vi.mock("../../web/contextMenu", () => ({
  recordRecentAction: vi.fn()
}));

vi.mock("../../web/utils", () => {
  return {
    escapeHtml: vi.fn((str: string) => str),
    sendMessage: vi.fn(),
    svgIcons: { alert: "<svg>alert</svg>" },
    ELLIPSIS: "&#8230;"
  };
});

import type * as GG from "../../src/types";
import { recordRecentAction } from "../../web/contextMenu";
import {
  isDialogActive,
  showCheckboxDialog,
  showConfirmationDialog,
  showErrorDialog,
  showFormDialog,
  showRefInputDialog,
  showSelectDialog
} from "../../web/dialogs";
import { type BranchPathMode, PathHighlightMode } from "../../web/pathHighlight";
import {
  buildRefContextMenuItems,
  checkoutBranchAction,
  clearPendingPushTagLookup,
  parseRemoteRef,
  receivePushTagRemotes,
  showDeleteBranchDialog,
  showPushRemoteDialog
} from "../../web/refMenu";
import { escapeHtml, sendMessage } from "../../web/utils";

function createMockElement(classes: string[]): HTMLElement {
  const classList = {
    contains: (cls: string) => classes.includes(cls)
  };
  return { classList } as unknown as HTMLElement;
}

const REPO = "/test/repo";

function isContextMenuItem(item: ContextMenuElement): item is ContextMenuItem {
  return item !== null && "onClick" in item;
}

function isContextMenuSubmenu(item: ContextMenuElement): item is ContextMenuSubmenu {
  return item !== null && "submenu" in item;
}

function flattenMenuItems(menu: ContextMenuElement[]): ContextMenuItem[] {
  return menu.flatMap((item) => {
    if (item === null) {
      return [];
    }

    if (isContextMenuSubmenu(item)) {
      return flattenMenuItems(item.submenu);
    }

    return isContextMenuItem(item) ? [item] : [];
  });
}

function getTitles(menu: ContextMenuElement[]): string[] {
  return flattenMenuItems(menu).map((item) => item.title);
}

function findMenuItem(menu: ContextMenuElement[], title: string): ContextMenuItem | undefined {
  return flattenMenuItems(menu).find((item) => item.title === title);
}

function getTopLevelSubmenu(
  menu: ContextMenuElement[],
  title = "More..."
): ContextMenuSubmenu | undefined {
  return menu.find(
    (item): item is ContextMenuSubmenu => isContextMenuSubmenu(item) && item.title === title
  );
}

function hasInvalidDividers(menu: ContextMenuElement[]): boolean {
  if (menu.length === 0) {
    return false;
  }

  if (menu[0] === null || menu[menu.length - 1] === null) {
    return true;
  }

  return menu.some((item, index) => item === null && menu[index + 1] === null);
}

// S20: checkoutBranchAction() remote target・初期値・prompt
// @see docs/testing/perspectives/web/refMenu-test/01-branch-actions-01.md
describe("checkoutBranchAction branch name suggestion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("suggests 'feature/ebook' from 'origin/feature/ebook' (TC-092)", () => {
    // Case: TC-092
    // Given: A remote branch ref "origin/feature/ebook" with isRemoteCombined=true
    const sourceElem = createMockElement(["remote"]);

    // When: checkoutBranchAction is called for a remote combined branch
    checkoutBranchAction(REPO, sourceElem, "origin/feature/ebook", true);

    // Then: showRefInputDialog is called with "feature/ebook" as default branch name
    expect(showRefInputDialog).toHaveBeenCalledTimes(1);
    const defaultBranchName = (showRefInputDialog as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(defaultBranchName).toBe("feature/ebook");
  });

  it("suggests 'main' from 'origin/main' (TC-093)", () => {
    // Case: TC-093
    // Given: A remote branch ref "origin/main"
    const sourceElem = createMockElement(["remote"]);

    // When: checkoutBranchAction is called
    checkoutBranchAction(REPO, sourceElem, "origin/main", true);

    // Then: showRefInputDialog is called with "main" as default branch name
    expect(showRefInputDialog).toHaveBeenCalledTimes(1);
    const defaultBranchName = (showRefInputDialog as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(defaultBranchName).toBe("main");
  });

  it("suggests 'a/b/c' from 'origin/a/b/c' for deep nesting (TC-094)", () => {
    // Case: TC-094
    // Given: A deeply nested remote branch ref "origin/a/b/c"
    const sourceElem = createMockElement(["remote"]);

    // When: checkoutBranchAction is called
    checkoutBranchAction(REPO, sourceElem, "origin/a/b/c", true);

    // Then: showRefInputDialog is called with "a/b/c" preserving full hierarchy
    expect(showRefInputDialog).toHaveBeenCalledTimes(1);
    const defaultBranchName = (showRefInputDialog as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(defaultBranchName).toBe("a/b/c");
  });

  it("suggests 'feature/x' from 'upstream/feature/x' for non-origin remote (TC-095)", () => {
    // Case: TC-095
    // Given: A remote branch ref from "upstream" remote
    const sourceElem = createMockElement(["remote"]);

    // When: checkoutBranchAction is called
    checkoutBranchAction(REPO, sourceElem, "upstream/feature/x", true);

    // Then: showRefInputDialog is called with "feature/x" (upstream prefix removed)
    expect(showRefInputDialog).toHaveBeenCalledTimes(1);
    const defaultBranchName = (showRefInputDialog as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(defaultBranchName).toBe("feature/x");
  });

  it("uses full refName when no slash is present (TC-096)", () => {
    // Case: TC-096
    // Given: A branch ref "origin" with no slash (edge case, should not normally occur)
    const sourceElem = createMockElement(["remote"]);

    // When: checkoutBranchAction is called
    checkoutBranchAction(REPO, sourceElem, "origin", true);

    // Then: showRefInputDialog is called with "origin" as-is (no slash to split on)
    expect(showRefInputDialog).toHaveBeenCalledTimes(1);
    const defaultBranchName = (showRefInputDialog as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(defaultBranchName).toBe("origin");
  });

  it("suggests 'x' from 'o/x' for minimal path (TC-097)", () => {
    // Case: TC-097
    // Given: A minimal remote branch ref "o/x" (1-char remote + 1-char branch)
    const sourceElem = createMockElement(["remote"]);

    // When: checkoutBranchAction is called
    checkoutBranchAction(REPO, sourceElem, "o/x", true);

    // Then: showRefInputDialog is called with "x" as default branch name
    expect(showRefInputDialog).toHaveBeenCalledTimes(1);
    const defaultBranchName = (showRefInputDialog as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(defaultBranchName).toBe("x");
  });
});

describe("checkoutBranchAction remote checkout request", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends a structured remote target from the dialog callback (TC-098)", () => {
    // Case: TC-098
    // Given: the origin/main checkout dialog is open
    const sourceElem = createMockElement(["remote"]);
    checkoutBranchAction(REPO, sourceElem, "origin/main", true);
    const callback = (showRefInputDialog as ReturnType<typeof vi.fn>).mock.calls[0][3] as (
      branchName: string
    ) => void;

    // When: the user confirms main as the local branch name
    callback("main");

    // Then: one request keeps remote and branch names in separate fields
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      command: "checkoutBranch",
      repo: REPO,
      branchName: "main",
      remoteBranch: { remoteName: "origin", branchName: "main" }
    });
  });

  it("explains matching checkout and selected remote pull in the prompt (TC-100)", () => {
    // Case: TC-100
    // Given: an origin/main remote branch
    const sourceElem = createMockElement(["remote"]);

    // When: checkoutBranchAction opens its input dialog
    checkoutBranchAction(REPO, sourceElem, "origin/main", true);

    // Then: the prompt uses the new checkout-and-pull source key with the remote ref
    const prompt = (showRefInputDialog as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(prompt).toBe(
      "Enter the local branch name for checking out <b><i>origin/main</i></b>. If a branch with the same name already exists, the selected remote branch will be pulled after checkout:"
    );
    expect(prompt).not.toContain("create a new branch");
  });

  it("does not send or record an action when the dialog is cancelled (TC-101)", () => {
    // Case: TC-101
    // Given: remote checkout records recent actions only after dialog confirmation
    const sourceElem = createMockElement(["remote"]);

    // When: the dialog is opened and its callback is not invoked
    checkoutBranchAction(REPO, sourceElem, "origin/main", true, true);

    // Then: cancellation produces no message and no recent-action record
    expect(showRefInputDialog).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledTimes(0);
    expect(recordRecentAction).toHaveBeenCalledTimes(0);
  });
});

describe("checkoutBranchAction local branch checkout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends checkoutBranch message directly for local head branch (TC-099)", () => {
    // Case: TC-099
    // Given: A local branch element with "head" class (not remote)
    const sourceElem = createMockElement(["head"]);

    // When: checkoutBranchAction is called without isRemoteCombined
    checkoutBranchAction(REPO, sourceElem, "feature/local");

    // Then: sendMessage is called directly without dialog, with remoteBranch=null
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      command: "checkoutBranch",
      repo: REPO,
      branchName: "feature/local",
      remoteBranch: null
    });
    expect(showRefInputDialog).not.toHaveBeenCalled();
  });
});

describe("buildRefContextMenuItems Pull/Push menu items", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("includes Pull and Push items for current branch (TC-007)", () => {
    // Given: A local branch element that is the current branch (gitBranchHead === refName)
    const sourceElem = createMockElement(["head"]);

    // When: buildRefContextMenuItems is called with gitBranchHead matching refName
    const menu = buildRefContextMenuItems(REPO, "main", sourceElem, false, "main");

    // Then: Menu contains Pull and Push items
    const titles = getTitles(menu);
    expect(titles).toContain("Pull");
    expect(titles).toContain("Push");
  });

  it("Pull and Push items have correct titles (TC-008)", () => {
    // Given: A current branch element
    const sourceElem = createMockElement(["head"]);

    // When: buildRefContextMenuItems is called for the current branch
    const menu = buildRefContextMenuItems(REPO, "main", sourceElem, false, "main");

    // Then: Pull is "Pull" and Push is "Push" (exact titles)
    const pullItem = findMenuItem(menu, "Pull");
    const pushItem = findMenuItem(menu, "Push");
    expect(pullItem).toBeDefined();
    expect(pushItem).toBeDefined();
  });

  it("does not include Pull/Push for non-current branch (TC-009)", () => {
    // Given: A local branch element that is NOT the current branch
    const sourceElem = createMockElement(["head"]);

    // When: buildRefContextMenuItems is called with different gitBranchHead
    const menu = buildRefContextMenuItems(REPO, "feature/x", sourceElem, false, "main");

    // Then: Menu does not contain Pull or Push items
    const titles = getTitles(menu);
    expect(titles).not.toContain("Pull");
    expect(titles).not.toContain("Push");
  });

  it("does not include Pull/Push for remote branch (TC-010)", () => {
    // Given: A remote branch element
    const sourceElem = createMockElement(["remote"]);

    // When: buildRefContextMenuItems is called for a remote branch
    const menu = buildRefContextMenuItems(REPO, "origin/main", sourceElem, false, "main");

    // Then: Menu does not contain Pull or Push items
    const titles = getTitles(menu);
    expect(titles).not.toContain("Pull");
    expect(titles).not.toContain("Push");
  });
});

// --- S3: parseRemoteRef() utility ---

describe("parseRemoteRef remote name separation", () => {
  it("splits 'origin/feature/x' at first slash (TC-011)", () => {
    // Given: A remote ref name with nested branch path
    // When: parseRemoteRef is called
    const result = parseRemoteRef("origin/feature/x");

    // Then: remoteName is "origin", branchName is "feature/x"
    expect(result).toEqual({ remoteName: "origin", branchName: "feature/x" });
  });

  it("splits 'origin/main' into remote and branch (TC-012)", () => {
    // Given: A simple remote ref name
    // When: parseRemoteRef is called
    const result = parseRemoteRef("origin/main");

    // Then: remoteName is "origin", branchName is "main"
    expect(result).toEqual({ remoteName: "origin", branchName: "main" });
  });

  it("preserves deep nesting in branch name for 'upstream/a/b/c' (TC-013)", () => {
    // Given: A deeply nested remote ref name with non-origin remote
    // When: parseRemoteRef is called
    const result = parseRemoteRef("upstream/a/b/c");

    // Then: Only first slash is used as separator
    expect(result).toEqual({ remoteName: "upstream", branchName: "a/b/c" });
  });

  it("handles minimal path 'o/x' (TC-014)", () => {
    // Given: A minimal 1-char remote + 1-char branch ref
    // When: parseRemoteRef is called
    const result = parseRemoteRef("o/x");

    // Then: Correctly splits single characters
    expect(result).toEqual({ remoteName: "o", branchName: "x" });
  });

  it("returns empty remoteName when no slash is present (TC-015)", () => {
    // Given: A ref name without a slash separator (edge case)
    // When: parseRemoteRef is called
    const result = parseRemoteRef("origin");

    // Then: remoteName is empty, branchName contains original value
    expect(result).toEqual({ remoteName: "", branchName: "origin" });
  });
});

// --- S4: Remote branch menu items ---

describe("buildRefContextMenuItems remote branch menu items", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      }
    };
  });

  it("includes 'Delete Remote Branch...' for remote branch (TC-016)", () => {
    // Given: A remote branch element
    const sourceElem = createMockElement(["remote"]);

    // When: buildRefContextMenuItems is called for a remote branch
    const menu = buildRefContextMenuItems(REPO, "origin/feature", sourceElem, false, "main");

    // Then: Menu contains "Delete Remote Branch..." item
    const titles = getTitles(menu);
    expect(titles).toContain("Delete Remote Branch&#8230;");
  });

  it("includes 'Merge into current branch...' for remote branch (TC-017)", () => {
    // Given: A remote branch element
    const sourceElem = createMockElement(["remote"]);

    // When: buildRefContextMenuItems is called for a remote branch
    const menu = buildRefContextMenuItems(REPO, "origin/feature", sourceElem, false, "main");

    // Then: Menu contains "Merge into current branch..." item
    const titles = getTitles(menu);
    expect(titles).toContain("Merge into current branch&#8230;");
  });

  it("does not include 'Delete Remote Branch...' for local branch (TC-018)", () => {
    // Given: A local branch element (non-HEAD)
    const sourceElem = createMockElement(["head"]);

    // When: buildRefContextMenuItems is called for a local branch
    const menu = buildRefContextMenuItems(REPO, "feature/x", sourceElem, false, "main");

    // Then: Menu does not contain "Delete Remote Branch..." item
    const titles = getTitles(menu);
    expect(titles).not.toContain("Delete Remote Branch&#8230;");
  });

  it("shows confirmation dialog when Delete Remote Branch is selected (TC-019)", () => {
    // Given: A remote branch element
    const sourceElem = createMockElement(["remote"]);
    const menu = buildRefContextMenuItems(REPO, "origin/feature", sourceElem, false, "main");

    // When: Delete Remote Branch item is clicked
    const deleteItem = findMenuItem(menu, "Delete Remote Branch&#8230;");
    deleteItem!.onClick();

    // Then: showConfirmationDialog is called
    expect(showConfirmationDialog).toHaveBeenCalledTimes(1);
    const dialogMessage = (showConfirmationDialog as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(dialogMessage).toContain("origin/feature");
  });

  it("shows form dialog with 3 checkboxes when Merge (remote) is selected (TC-020)", () => {
    // Given: A remote branch element
    const sourceElem = createMockElement(["remote"]);
    const menu = buildRefContextMenuItems(REPO, "origin/feature", sourceElem, false, "main");

    // When: Merge into current branch item is clicked
    const mergeItem = findMenuItem(menu, "Merge into current branch&#8230;");
    mergeItem!.onClick();

    // Then: showFormDialog is called with 3 checkboxes (No FF, Squash, No Commit)
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    const inputs = (showFormDialog as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(inputs).toHaveLength(3);
    expect(inputs[0].name).toBe("Create a new commit even if fast-forward is possible");
    expect(inputs[1].name).toBe("Squash Commits");
    expect(inputs[2].name).toBe("No Commit");
  });
});

// --- S5: Rebase menu items ---

describe("buildRefContextMenuItems Rebase menu items", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("includes 'Rebase current branch on Branch...' for non-HEAD local branch (TC-021)", () => {
    // Given: A local branch element that is NOT the current branch
    const sourceElem = createMockElement(["head"]);

    // When: buildRefContextMenuItems is called with different gitBranchHead
    const menu = buildRefContextMenuItems(REPO, "feature/x", sourceElem, false, "main");

    // Then: Menu contains "Rebase current branch on Branch..." item
    const titles = getTitles(menu);
    expect(titles).toContain("Rebase current branch on Branch&#8230;");
  });

  it("does not include Rebase for HEAD branch (TC-022)", () => {
    // Given: A local branch element that IS the current branch
    const sourceElem = createMockElement(["head"]);

    // When: buildRefContextMenuItems is called for current branch
    const menu = buildRefContextMenuItems(REPO, "main", sourceElem, false, "main");

    // Then: Menu does not contain "Rebase..." item (cannot rebase onto self)
    const titles = getTitles(menu);
    expect(titles).not.toContain("Rebase current branch on Branch&#8230;");
  });

  it("does not include Rebase for remote branch (TC-023)", () => {
    // Given: A remote branch element
    const sourceElem = createMockElement(["remote"]);

    // When: buildRefContextMenuItems is called for a remote branch
    const menu = buildRefContextMenuItems(REPO, "origin/main", sourceElem, false, "main");

    // Then: Menu does not contain "Rebase..." item (only for local branches)
    const titles = getTitles(menu);
    expect(titles).not.toContain("Rebase current branch on Branch&#8230;");
  });

  it("shows confirmation dialog when Rebase is selected (TC-024)", () => {
    // Given: A non-HEAD local branch element
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(REPO, "feature/x", sourceElem, false, "main");

    // When: Rebase item is clicked
    const rebaseItem = findMenuItem(menu, "Rebase current branch on Branch&#8230;");
    rebaseItem!.onClick();

    // Then: showConfirmationDialog is called
    expect(showConfirmationDialog).toHaveBeenCalledTimes(1);
    const dialogMessage = (showConfirmationDialog as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(dialogMessage).toContain("feature/x");
  });
});

// --- S6: Delete Branch dialog extension ---

describe("buildRefContextMenuItems Delete Branch dialog extension", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses showFormDialog with two checkboxes when remotes are provided (TC-025)", () => {
    // Given: A non-HEAD local branch with remotes
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(REPO, "feature/x", sourceElem, false, "main", ["origin"]);

    // When: Delete Branch item is clicked
    const deleteItem = findMenuItem(menu, "Delete Branch&#8230;");
    deleteItem!.onClick();

    // Then: showFormDialog is called with 2 checkbox inputs
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    const inputs = (showFormDialog as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(inputs).toHaveLength(2);
    expect(inputs[0]).toEqual({ type: "checkbox", name: "Force Delete", value: false });
    expect(inputs[1]).toEqual({
      type: "checkbox",
      name: "Delete this branch on the remote",
      value: false
    });
  });

  it("uses showCheckboxDialog when remotes is empty (TC-026)", () => {
    // Given: A non-HEAD local branch without remotes
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(REPO, "feature/x", sourceElem, false, "main", []);

    // When: Delete Branch item is clicked
    const deleteItem = findMenuItem(menu, "Delete Branch&#8230;");
    deleteItem!.onClick();

    // Then: showCheckboxDialog is used (backward compatible)
    expect(showCheckboxDialog).toHaveBeenCalledTimes(1);
    expect(showFormDialog).not.toHaveBeenCalled();
  });

  it("sends deleteOnRemotes with remotes when remote checkbox is checked (TC-027)", () => {
    // Given: A non-HEAD local branch with remotes
    const sourceElem = createMockElement(["head"]);
    const remotes = ["origin"];
    const menu = buildRefContextMenuItems(REPO, "feature/x", sourceElem, false, "main", remotes);

    // When: Delete Branch is clicked and form is submitted with remote delete checked
    const deleteItem = findMenuItem(menu, "Delete Branch&#8230;");
    deleteItem!.onClick();
    const callback = (showFormDialog as ReturnType<typeof vi.fn>).mock.calls[0][3];
    callback(["checked", "checked"]);

    // Then: sendMessage includes deleteOnRemotes with the remotes array
    expect(sendMessage).toHaveBeenCalledWith({
      command: "deleteBranch",
      repo: REPO,
      branchName: "feature/x",
      forceDelete: true,
      deleteOnRemotes: ["origin"]
    });
  });

  it("sends deleteOnRemotes as empty array when remote checkbox is unchecked (TC-028)", () => {
    // Given: A non-HEAD local branch with remotes
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(REPO, "feature/x", sourceElem, false, "main", ["origin"]);

    // When: Delete Branch is clicked and form is submitted with remote delete unchecked
    const deleteItem = findMenuItem(menu, "Delete Branch&#8230;");
    deleteItem!.onClick();
    const callback = (showFormDialog as ReturnType<typeof vi.fn>).mock.calls[0][3];
    callback(["unchecked", "unchecked"]);

    // Then: sendMessage includes deleteOnRemotes as empty array
    expect(sendMessage).toHaveBeenCalledWith({
      command: "deleteBranch",
      repo: REPO,
      branchName: "feature/x",
      forceDelete: false,
      deleteOnRemotes: []
    });
  });
});

// --- S7: Merge ダイアログ拡張（3 checkbox フォーム） ---

describe("buildMergeBranchMenuItem Merge dialog (S7)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      }
    };
  });

  function getMergeItem(refName = "feature/x"): ContextMenuItem {
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(REPO, refName, sourceElem, false, "main");
    return findMenuItem(menu, "Merge into current branch&#8230;")!;
  }

  it("calls showFormDialog with 3 checkboxes (No FF / Squash / No Commit) (TC-029)", () => {
    // Given: A non-HEAD local branch
    const item = getMergeItem();

    // When: Merge into current branch is clicked
    item.onClick();

    // Then: showFormDialog is called with 3 checkbox inputs
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    expect(inputs).toHaveLength(3);
    expect(inputs[0].type).toBe("checkbox");
    expect(inputs[0].name).toBe("Create a new commit even if fast-forward is possible");
    expect(inputs[1].type).toBe("checkbox");
    expect(inputs[1].name).toBe("Squash Commits");
    expect(inputs[2].type).toBe("checkbox");
    expect(inputs[2].name).toBe("No Commit");
  });

  it("3 checkboxes reflect viewState.dialogDefaults.merge values (TC-030)", () => {
    // Given: Custom dialog defaults
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: false, squashCommits: true, noCommit: true },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      }
    };
    const item = getMergeItem();

    // When: Merge into current branch is clicked
    item.onClick();

    // Then: checkbox defaults reflect the custom settings
    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    expect((inputs[0] as DialogCheckboxInput).value).toBe(false);
    expect((inputs[1] as DialogCheckboxInput).value).toBe(true);
    expect((inputs[2] as DialogCheckboxInput).value).toBe(true);
  });

  it("callback sends RequestMergeBranch with createNewCommit, squash, noCommit (TC-031)", () => {
    // Given: Merge dialog is shown
    const item = getMergeItem("feature/x");
    item.onClick();

    // When: form is submitted with createNewCommit=true, squash=false, noCommit=true
    const actioned = vi.mocked(showFormDialog).mock.calls[0][3];
    actioned(["checked", "unchecked", "checked"]);

    // Then: sendMessage includes all merge flags
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      command: "mergeBranch",
      repo: REPO,
      branchName: "feature/x",
      createNewCommit: true,
      squash: false,
      noCommit: true
    });
  });

  it("Squash and No Commit checkboxes have info tooltip text (TC-032)", () => {
    // Given: Merge menu item
    const item = getMergeItem();

    // When: Merge into current branch is clicked
    item.onClick();

    // Then: Squash and No Commit checkboxes have info properties
    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    const squashInput = inputs[1] as DialogCheckboxInput;
    const noCommitInput = inputs[2] as DialogCheckboxInput;
    expect(squashInput.info).toBeDefined();
    expect(squashInput.info).toContain("single commit");
    expect(noCommitInput.info).toBeDefined();
    expect(noCommitInput.info).toContain("staged but not committed");
  });
});

// S23: buildRefContextMenuItems() worktree menu items
// @see docs/testing/perspectives/web/refMenu-test/02-worktree-actions-01.md
describe("buildRefContextMenuItems worktree menu items (S23)", () => {
  const WORKTREE_PATH = "/home/user/project-feature";

  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      }
    };
  });

  it("includes 'Create Worktree...' for local branch with worktreeInfo=null (TC-108)", () => {
    // Case: TC-108
    // Given: A local branch element with no worktree (worktreeInfo is null)
    const sourceElem = createMockElement(["head"]);

    // When: buildRefContextMenuItems is called with worktreeInfo=null
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      undefined,
      null
    );

    // Then: Menu contains "Create Worktree..." item
    const titles = getTitles(menu);
    expect(titles).toContain("Create Worktree&#8230;");
  });

  it("includes 3 worktree items for local branch with worktreeInfo (non-main) (TC-109)", () => {
    // Case: TC-109
    // Given: A local branch with worktree info (non-main worktree)
    const sourceElem = createMockElement(["head"]);
    const worktreeInfo = { path: WORKTREE_PATH, isMainWorktree: false };

    // When: buildRefContextMenuItems is called with worktreeInfo
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      undefined,
      worktreeInfo
    );

    // Then: Menu contains Open Terminal Here, Copy Worktree Path, and Remove Worktree
    const titles = getTitles(menu);
    expect(titles).toContain("Open Terminal Here");
    expect(titles).toContain("Copy Worktree Path");
    expect(titles).toContain("Remove Worktree&#8230;");
  });

  it("excludes Remove Worktree for main worktree (TC-110)", () => {
    // Case: TC-110
    // Given: A local branch with worktree info (main worktree)
    const sourceElem = createMockElement(["head"]);
    const worktreeInfo = { path: WORKTREE_PATH, isMainWorktree: true };

    // When: buildRefContextMenuItems is called with main worktree info
    const menu = buildRefContextMenuItems(
      REPO,
      "main",
      sourceElem,
      false,
      "main",
      undefined,
      worktreeInfo
    );

    // Then: Menu contains Open Terminal Here and Copy Worktree Path, but NOT Remove Worktree
    const titles = getTitles(menu);
    expect(titles).toContain("Open Terminal Here");
    expect(titles).toContain("Copy Worktree Path");
    expect(titles).not.toContain("Remove Worktree&#8230;");
  });

  it("does not include worktree items for remote branch (TC-111)", () => {
    // Case: TC-111
    // Given: A remote branch element
    const sourceElem = createMockElement(["remote"]);

    // When: buildRefContextMenuItems is called for a remote branch
    const menu = buildRefContextMenuItems(
      REPO,
      "origin/feature",
      sourceElem,
      false,
      "main",
      undefined,
      null
    );

    // Then: Menu does not contain any worktree-related items
    const titles = getTitles(menu);
    expect(titles).not.toContain("Create Worktree&#8230;");
    expect(titles).not.toContain("Open Terminal Here");
    expect(titles).not.toContain("Copy Worktree Path");
    expect(titles).not.toContain("Remove Worktree&#8230;");
  });

  it("showFormDialog is called with 2 fields when Create Worktree is selected (TC-112)", () => {
    // Case: TC-112
    // Given: A local branch with no worktree
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      undefined,
      null
    );

    // When: Create Worktree item is clicked
    const createItem = findMenuItem(menu, "Create Worktree&#8230;");
    createItem!.onClick();

    // Then: showFormDialog is called with Path (text) and Open Terminal (checkbox) fields
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    expect(inputs).toHaveLength(2);
    expect(inputs[0].type).toBe("text");
    expect(inputs[0].name).toBe("Path: ");
    expect(inputs[1].type).toBe("checkbox");
    expect(inputs[1].name).toBe("Open Terminal");
    expect((inputs[1] as DialogCheckboxInput).value).toBe(true);
  });

  it("Path default value uses the normalized branch name (TC-113)", () => {
    // Case: TC-113
    // Given: A local branch with no worktree
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      undefined,
      null
    );

    // When: Create Worktree item is clicked
    const createItem = findMenuItem(menu, "Create Worktree&#8230;");
    createItem!.onClick();

    // Then: Path default is the default template resolved beside the repository
    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    const pathInput = inputs[0] as DialogTextInput;
    expect(pathInput.default).toBe("/test/repo-feature-x");
  });

  // S27: Create Worktree suggested path from worktreePathTemplate and the main worktree
  // @see docs/testing/perspectives/web/refMenu-test/02-worktree-actions-01.md
  it("uses worktreePathTemplate from viewState for the suggested path (TC-133)", () => {
    // Case: TC-133
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      },
      worktreePath: {
        template: `~/.worktrees/${"$"}{repoName}/${"$"}{branch}`,
        homeDir: "/home/dev",
        platform: "posix"
      }
    };
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      undefined,
      null
    );

    const createItem = findMenuItem(menu, "Create Worktree&#8230;");
    createItem!.onClick();

    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    const pathInput = inputs[0] as DialogTextInput;
    expect(pathInput.default).toBe("/home/dev/.worktrees/repo/feature-x");
  });

  it("uses the main worktree as repoPath when the graph is a linked worktree (TC-134)", () => {
    // Case: TC-134
    const linked = "/test/repo/.worktrees/feat-slot-candidate-band";
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      },
      worktreePath: {
        template: `${"$"}{repoPath}/.worktrees/${"$"}{branch}`,
        homeDir: "/home/dev",
        platform: "posix"
      },
      mainWorktreePaths: {
        [linked]: "/test/repo"
      }
    };
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(
      linked,
      "main",
      sourceElem,
      false,
      "feat/slot-candidate-band",
      undefined,
      null
    );

    const createItem = findMenuItem(menu, "Create Worktree&#8230;");
    createItem!.onClick();

    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    const pathInput = inputs[0] as DialogTextInput;
    expect(pathInput.default).toBe("/test/repo/.worktrees/main");
  });

  it("falls back to the open repository when its recorded main worktree is empty (TC-135)", () => {
    // Case: TC-135
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      },
      worktreePath: {
        template: `${"$"}{repoPath}/.worktrees/${"$"}{branch}`,
        homeDir: "/home/dev",
        platform: "posix"
      },
      mainWorktreePaths: {
        [REPO]: ""
      }
    };
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      undefined,
      null
    );

    const createItem = findMenuItem(menu, "Create Worktree&#8230;");
    createItem!.onClick();

    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    const pathInput = inputs[0] as DialogTextInput;
    expect(pathInput.default).toBe("/test/repo/.worktrees/feature-x");
  });

  it("Open Terminal Here sends openTerminal message (TC-114)", () => {
    // Case: TC-114
    // Given: A local branch with worktree info
    const sourceElem = createMockElement(["head"]);
    const worktreeInfo = { path: WORKTREE_PATH, isMainWorktree: false };
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      undefined,
      worktreeInfo
    );

    // When: Open Terminal Here item is clicked
    const openItem = findMenuItem(menu, "Open Terminal Here");
    openItem!.onClick();

    // Then: sendMessage is called with openTerminal command including path and name
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      command: "openTerminal",
      repo: REPO,
      path: WORKTREE_PATH,
      name: "Worktree: feature/x"
    });
  });

  it("Copy Worktree Path sends copyToClipboard message (TC-115)", () => {
    // Case: TC-115
    // Given: A local branch with worktree info
    const sourceElem = createMockElement(["head"]);
    const worktreeInfo = { path: WORKTREE_PATH, isMainWorktree: false };
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      undefined,
      worktreeInfo
    );

    // When: Copy Worktree Path item is clicked
    const copyItem = findMenuItem(menu, "Copy Worktree Path");
    copyItem!.onClick();

    // Then: sendMessage is called with copyToClipboard command, type worktreePath
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      command: "copyToClipboard",
      type: "worktreePath",
      data: WORKTREE_PATH
    });
  });

  it("Remove Worktree shows form dialog with branch name and path (TC-116)", () => {
    // Case: TC-116
    // Given: A local branch with non-main worktree info
    const sourceElem = createMockElement(["head"]);
    const worktreeInfo = { path: WORKTREE_PATH, isMainWorktree: false };
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      undefined,
      worktreeInfo
    );

    // When: Remove Worktree item is clicked
    const removeItem = findMenuItem(menu, "Remove Worktree&#8230;");
    removeItem!.onClick();

    // Then: showFormDialog is called with message containing branch name and path
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    const dialogMessage = vi.mocked(showFormDialog).mock.calls[0][0];
    expect(dialogMessage).toContain("feature/x");
    expect(dialogMessage).toContain(WORKTREE_PATH);
  });
});

// --- S9: Delete Branch dialog worktree warning ---

describe("showDeleteBranchDialog worktree warning (S9)", () => {
  const WORKTREE_PATH = "/home/user/project-feature";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows worktree warning in Delete Branch dialog when branch has worktree (with remotes) (TC-042)", () => {
    // Given: A non-HEAD local branch with worktree AND remotes
    const sourceElem = createMockElement(["head"]);
    const worktreeInfo = { path: WORKTREE_PATH, isMainWorktree: false };
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      ["origin"],
      worktreeInfo
    );

    // When: Delete Branch item is clicked
    const deleteItem = findMenuItem(menu, "Delete Branch&#8230;");
    deleteItem!.onClick();

    // Then: showFormDialog message contains worktree warning with path
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    const dialogMessage = vi.mocked(showFormDialog).mock.calls[0][0];
    expect(dialogMessage).toContain(WORKTREE_PATH);
    expect(dialogMessage).toContain("active worktree");
    expect(dialogMessage).toContain("orphan");
  });

  it("shows worktree warning in Delete Branch dialog when branch has worktree (no remotes) (TC-043)", () => {
    // Given: A non-HEAD local branch with worktree but NO remotes
    const sourceElem = createMockElement(["head"]);
    const worktreeInfo = { path: WORKTREE_PATH, isMainWorktree: false };
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      [],
      worktreeInfo
    );

    // When: Delete Branch item is clicked
    const deleteItem = findMenuItem(menu, "Delete Branch&#8230;");
    deleteItem!.onClick();

    // Then: showCheckboxDialog message contains worktree warning with path
    expect(showCheckboxDialog).toHaveBeenCalledTimes(1);
    const dialogMessage = vi.mocked(showCheckboxDialog).mock.calls[0][0];
    expect(dialogMessage).toContain(WORKTREE_PATH);
    expect(dialogMessage).toContain("active worktree");
    expect(dialogMessage).toContain("orphan");
  });

  it("does not show worktree warning when branch has no worktree (TC-044)", () => {
    // Given: A non-HEAD local branch WITHOUT worktree
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      ["origin"],
      null
    );

    // When: Delete Branch item is clicked
    const deleteItem = findMenuItem(menu, "Delete Branch&#8230;");
    deleteItem!.onClick();

    // Then: showFormDialog message does NOT contain worktree warning
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    const dialogMessage = vi.mocked(showFormDialog).mock.calls[0][0];
    expect(dialogMessage).not.toContain("active worktree");
    expect(dialogMessage).not.toContain("orphan");
  });

  it("does not show worktree warning when worktreeInfo is undefined (TC-045)", () => {
    // Given: A non-HEAD local branch where worktreeInfo is not passed (undefined)
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(REPO, "feature/x", sourceElem, false, "main", []);

    // When: Delete Branch item is clicked
    const deleteItem = findMenuItem(menu, "Delete Branch&#8230;");
    deleteItem!.onClick();

    // Then: showCheckboxDialog message does NOT contain worktree warning
    expect(showCheckboxDialog).toHaveBeenCalledTimes(1);
    const dialogMessage = vi.mocked(showCheckboxDialog).mock.calls[0][0];
    expect(dialogMessage).not.toContain("active worktree");
  });
});

// --- S10: Rename Branch dialog worktree warning ---

describe("Rename Branch dialog worktree warning (S10)", () => {
  const WORKTREE_PATH = "/home/user/project-feature";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows worktree warning in Rename Branch dialog when branch has worktree (TC-046)", () => {
    // Given: A local branch with an active worktree
    const sourceElem = createMockElement(["head"]);
    const worktreeInfo = { path: WORKTREE_PATH, isMainWorktree: false };
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      undefined,
      worktreeInfo
    );

    // When: Rename Branch item is clicked
    const renameItem = findMenuItem(menu, "Rename Branch&#8230;");
    renameItem!.onClick();

    // Then: showFormDialog message contains worktree warning with path
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    const dialogMessage = vi.mocked(showFormDialog).mock.calls[0][0];
    expect(dialogMessage).toContain(WORKTREE_PATH);
    expect(dialogMessage).toContain("active worktree");
    expect(dialogMessage).toContain("directory name");
  });

  it("does not show worktree warning in Rename Branch dialog when branch has no worktree (TC-047)", () => {
    // Given: A local branch WITHOUT worktree
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      undefined,
      null
    );

    // When: Rename Branch item is clicked
    const renameItem = findMenuItem(menu, "Rename Branch&#8230;");
    renameItem!.onClick();

    // Then: showFormDialog message does NOT contain worktree warning
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    const dialogMessage = vi.mocked(showFormDialog).mock.calls[0][0];
    expect(dialogMessage).not.toContain("active worktree");
  });
});

// --- S11: Create Worktree ダイアログ Open Terminal 設定反映 ---

describe("Create Worktree dialog Open Terminal setting (S11)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("Open Terminal checkbox is checked when dialogDefaults.createWorktree.openTerminal=true (TC-048)", () => {
    // Given: viewState.dialogDefaults.createWorktree.openTerminal = true
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      }
    };
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      undefined,
      null
    );

    // When: Create Worktree item is clicked
    const createItem = findMenuItem(menu, "Create Worktree&#8230;");
    createItem!.onClick();

    // Then: Open Terminal checkbox value is true (checked)
    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    const openTerminalInput = inputs[1] as DialogCheckboxInput;
    expect(openTerminalInput.value).toBe(true);
  });

  it("Open Terminal checkbox is unchecked when dialogDefaults.createWorktree.openTerminal=false (TC-049)", () => {
    // Given: viewState.dialogDefaults.createWorktree.openTerminal = false
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: false },
        removeWorktree: { deleteBranch: true }
      }
    };
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      undefined,
      null
    );

    // When: Create Worktree item is clicked
    const createItem = findMenuItem(menu, "Create Worktree&#8230;");
    createItem!.onClick();

    // Then: Open Terminal checkbox value is false (unchecked)
    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    const openTerminalInput = inputs[1] as DialogCheckboxInput;
    expect(openTerminalInput.value).toBe(false);
  });
});

// S24: Remove Worktree dialog with branch deletion, recorded in Recent actions on confirmation
// @see docs/testing/perspectives/web/refMenu-test/02-worktree-actions-01.md
describe("Remove Worktree branch deletion dialog (S24)", () => {
  const WORKTREE_PATH = "/home/user/project-feature";

  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      }
    };
  });

  function clickRemoveWorktree(
    deleteBranchDefault: boolean
  ): ReturnType<typeof buildRefContextMenuItems> {
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: deleteBranchDefault }
      }
    };
    const sourceElem = createMockElement(["head"]);
    const worktreeInfo = { path: WORKTREE_PATH, isMainWorktree: false };
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      sourceElem,
      false,
      "main",
      undefined,
      worktreeInfo
    );
    const removeItem = findMenuItem(menu, "Remove Worktree&#8230;");
    removeItem!.onClick();
    return menu;
  }

  it("showFormDialog is called with checkbox input for Remove Worktree (TC-117)", () => {
    // Case: TC-117
    // Given: A non-main worktree with deleteBranch default = true
    // When: Remove Worktree item is clicked
    clickRemoveWorktree(true);

    // Then: showFormDialog is called with one checkbox input
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    expect(inputs).toHaveLength(1);
    expect(inputs[0].type).toBe("checkbox");
  });

  it("checkbox default is checked when deleteBranch=true (TC-118)", () => {
    // Case: TC-118
    // Given: viewState.dialogDefaults.removeWorktree.deleteBranch = true
    // When: Remove Worktree item is clicked
    clickRemoveWorktree(true);

    // Then: Checkbox value is true (checked)
    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    const checkbox = inputs[0] as DialogCheckboxInput;
    expect(checkbox.value).toBe(true);
  });

  it("checkbox default is unchecked when deleteBranch=false (TC-119)", () => {
    // Case: TC-119
    // Given: viewState.dialogDefaults.removeWorktree.deleteBranch = false
    // When: Remove Worktree item is clicked
    clickRemoveWorktree(false);

    // Then: Checkbox value is false (unchecked)
    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    const checkbox = inputs[0] as DialogCheckboxInput;
    expect(checkbox.value).toBe(false);
  });

  it("checkbox has info property with safe delete explanation (TC-120)", () => {
    // Case: TC-120
    // Given: Remove Worktree dialog is displayed
    // When: Remove Worktree item is clicked
    clickRemoveWorktree(true);

    // Then: Checkbox info contains safe delete explanation
    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    const checkbox = inputs[0] as DialogCheckboxInput;
    expect(checkbox.info).toBeDefined();
    expect(checkbox.info).toContain("unmerged");
  });

  function expectRemovalRecordedOnceBeforeRequest(deleteBranch: boolean): void {
    expect(recordRecentAction).toHaveBeenCalledTimes(1);
    expect(recordRecentAction).toHaveBeenCalledWith(REPO, "ref.removeWorktree");
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sendMessage).mock.calls[0][0]).toStrictEqual({
      command: "removeWorktree",
      repo: REPO,
      worktreePath: WORKTREE_PATH,
      branchName: "feature/x",
      deleteBranch
    });
    expect(vi.mocked(recordRecentAction).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(sendMessage).mock.invocationCallOrder[0]
    );
  }

  it("records only Remove Worktree before sending the request with deleteBranch=true when checkbox is checked (TC-121)", () => {
    // Case: TC-121
    // Given: Remove Worktree dialog with checkbox checked
    // When: Form dialog callback is invoked with "checked"
    clickRemoveWorktree(true);
    const callback = vi.mocked(showFormDialog).mock.calls[0][3];
    callback(["checked"]);

    // Then: ref.removeWorktree alone is recorded once, before the whole request with deleteBranch: true
    expectRemovalRecordedOnceBeforeRequest(true);
  });

  it("records Remove Worktree before sending the request with deleteBranch=false when checkbox is unchecked (TC-122)", () => {
    // Case: TC-122
    // Given: Remove Worktree dialog with checkbox unchecked
    // When: Form dialog callback is invoked with unchecked value
    clickRemoveWorktree(true);
    const callback = vi.mocked(showFormDialog).mock.calls[0][3];
    callback(["unchecked"]);

    // Then: ref.removeWorktree is recorded once, before the whole request with deleteBranch: false
    expectRemovalRecordedOnceBeforeRequest(false);
  });

  it("action button name is 'Remove' (TC-123)", () => {
    // Case: TC-123
    // Given: Remove Worktree dialog is displayed
    // When: Remove Worktree item is clicked
    clickRemoveWorktree(true);

    // Then: Action button text is "Remove"
    const actionButton = vi.mocked(showFormDialog).mock.calls[0][2];
    expect(actionButton).toBe("Remove");
  });

  it("dialog message contains branch name and worktree path (TC-124)", () => {
    // Case: TC-124
    // Given: Branch "feature/x" with worktree at WORKTREE_PATH
    // When: Remove Worktree item is clicked
    clickRemoveWorktree(true);

    // Then: Dialog message contains both branch name and path
    const dialogMessage = vi.mocked(showFormDialog).mock.calls[0][0];
    expect(dialogMessage).toContain("feature/x");
    expect(dialogMessage).toContain(WORKTREE_PATH);
  });
});

describe("Ref context menu structure (S13)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      }
    };
  });

  it("TC-058: keeps the tag menu unchanged", () => {
    // Case: TC-058
    // Given: a tag context source
    const menu = buildRefContextMenuItems(
      REPO,
      "v1.0.0",
      createMockElement(["tag"]),
      false,
      "main"
    );

    // When: the tag menu is built

    // Then: it keeps the original four-element layout
    expect(menu.map((item) => item?.title ?? null)).toEqual([
      "Delete Tag&#8230;",
      "Push Tag&#8230;",
      null,
      "Copy Tag Name to Clipboard"
    ]);
  });

  it("TC-059: places Delete Remote Branch inside the remote More submenu", () => {
    // Case: TC-059
    // Given: a remote branch context source
    const menu = buildRefContextMenuItems(
      REPO,
      "origin/feature",
      createMockElement(["remote"]),
      false,
      "main"
    );

    // When: the top-level remote menu is inspected
    const moreItem = getTopLevelSubmenu(menu);

    // Then: top-level items and submenu contents match the new layout
    expect(menu.map((item) => item?.title ?? null)).toEqual([
      "Checkout Branch&#8230;",
      "Merge into current branch&#8230;",
      null,
      "More...",
      null,
      "Copy Branch Name to Clipboard"
    ]);
    expect(moreItem?.submenu.map((item) => item?.title ?? null)).toEqual([
      "Delete Remote Branch&#8230;"
    ]);
  });

  it("TC-060: moves Rename Branch for HEAD branches into More when no worktree exists", () => {
    // Case: TC-060
    // Given: the current branch without worktree info
    const menu = buildRefContextMenuItems(
      REPO,
      "main",
      createMockElement(["head"]),
      false,
      "main",
      undefined,
      null
    );

    // When: the HEAD branch menu is built
    const moreItem = getTopLevelSubmenu(menu);

    // Then: Pull/Push stay top-level and Rename is only in More
    expect(menu.map((item) => item?.title ?? null)).toEqual([
      "Pull",
      "Push",
      null,
      "More...",
      null,
      "Copy Branch Name to Clipboard"
    ]);
    expect(moreItem?.submenu.map((item) => item?.title ?? null)).toEqual(["Rename Branch&#8230;"]);
  });

  it("TC-061: omits Remove Worktree from HEAD branch worktree menus", () => {
    // Case: TC-061
    // Given: the current branch with main worktree info
    const menu = buildRefContextMenuItems(
      REPO,
      "main",
      createMockElement(["head"]),
      false,
      "main",
      undefined,
      { path: "/tmp/main-worktree", isMainWorktree: true }
    );

    // When: titles are flattened
    const titles = getTitles(menu);

    // Then: worktree actions are present but Remove Worktree is absent
    expect(titles).toContain("Open in New Window");
    expect(titles).toContain("Reveal in File Manager");
    expect(titles).toContain("Open Terminal Here");
    expect(titles).toContain("Copy Worktree Path");
    expect(titles).not.toContain("Remove Worktree&#8230;");
  });

  it("TC-062: uses Create Worktree before More for non-HEAD local branches without worktrees", () => {
    // Case: TC-062
    // Given: a non-HEAD local branch without worktree info
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      createMockElement(["head"]),
      false,
      "main",
      [],
      null
    );

    // When: the top-level layout is inspected

    // Then: Create Worktree appears before More and Delete Branch is no longer top-level
    expect(menu.map((item) => item?.title ?? null)).toEqual([
      "Checkout Branch",
      "Merge into current branch&#8230;",
      "Rebase current branch on Branch&#8230;",
      null,
      "Create Worktree&#8230;",
      null,
      "More...",
      null,
      "Copy Branch Name to Clipboard"
    ]);
    expect(findMenuItem(menu, "Delete Branch&#8230;")).toBeDefined();
  });

  it("TC-063: includes Rename, Delete, and Remove Worktree in More for non-main worktrees", () => {
    // Case: TC-063
    // Given: a non-HEAD local branch with a non-main worktree
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      createMockElement(["head"]),
      false,
      "main",
      ["origin"],
      { path: "/tmp/feature-worktree", isMainWorktree: false }
    );

    // When: the More submenu is inspected
    const moreItem = getTopLevelSubmenu(menu);

    // Then: all destructive/secondary actions are grouped inside More
    expect(moreItem?.submenu.map((item) => item?.title ?? null)).toEqual([
      "Rename Branch&#8230;",
      "Delete Branch&#8230;",
      "Remove Worktree&#8230;"
    ]);
  });

  it("TC-064: avoids invalid divider placement across reorganized menu variants", () => {
    // Case: TC-064
    // Given: representative remote, HEAD, and non-HEAD menus
    const remoteMenu = buildRefContextMenuItems(
      REPO,
      "origin/feature",
      createMockElement(["remote"]),
      false,
      "main"
    );
    const headMenu = buildRefContextMenuItems(
      REPO,
      "main",
      createMockElement(["head"]),
      false,
      "main",
      undefined,
      { path: "/tmp/main-worktree", isMainWorktree: true }
    );
    const localMenu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      createMockElement(["head"]),
      false,
      "main",
      ["origin"],
      { path: "/tmp/feature-worktree", isMainWorktree: false }
    );

    // When: divider rules are validated

    // Then: none of the menus contain leading, trailing, or consecutive dividers
    expect(hasInvalidDividers(remoteMenu)).toBe(false);
    expect(hasInvalidDividers(headMenu)).toBe(false);
    expect(hasInvalidDividers(localMenu)).toBe(false);
  });
});

describe("Ref recent action metadata (S14)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      }
    };
  });

  it("assigns recentActionId to supported remote and HEAD actions only (TC-065)", () => {
    // Case: TC-065
    // Given: representative remote and HEAD branch menus
    const remoteMenu = buildRefContextMenuItems(
      REPO,
      "origin/feature",
      createMockElement(["remote"]),
      false,
      "main"
    );
    const headMenu = buildRefContextMenuItems(
      REPO,
      "main",
      createMockElement(["head"]),
      false,
      "main",
      undefined,
      { path: "/tmp/main-worktree", isMainWorktree: true }
    );

    // When: supported items are inspected
    const remoteCheckout = findMenuItem(remoteMenu, "Checkout Branch&#8230;");
    const remoteMerge = findMenuItem(remoteMenu, "Merge into current branch&#8230;");
    const deleteRemote = findMenuItem(remoteMenu, "Delete Remote Branch&#8230;");
    const pullItem = findMenuItem(headMenu, "Pull");
    const pushItem = findMenuItem(headMenu, "Push");
    const openWindow = findMenuItem(headMenu, "Open in New Window");
    const revealItem = findMenuItem(headMenu, "Reveal in File Manager");
    const openTerminal = findMenuItem(headMenu, "Open Terminal Here");

    // Then: supported actions expose ids and non-target actions stay undefined
    expect(remoteCheckout?.recentActionId).toBe("ref.checkoutBranch");
    expect(remoteMerge?.recentActionId).toBe("ref.mergeBranch");
    expect(deleteRemote?.recentActionId).toBe("ref.deleteRemoteBranch");
    expect(pullItem?.recentActionId).toBe("ref.pull");
    expect(pushItem?.recentActionId).toBe("ref.push");
    expect(openWindow?.recentActionId).toBe("ref.openWorktreeInNewWindow");
    expect(revealItem?.recentActionId).toBe("ref.revealWorktreeInOS");
    expect(openTerminal?.recentActionId).toBe("ref.openTerminal");
  });

  it("does not assign recentActionId to tag-only actions (TC-066)", () => {
    // Case: TC-066
    // Given: a tag menu
    const menu = buildRefContextMenuItems(
      REPO,
      "v1.0.0",
      createMockElement(["tag"]),
      false,
      "main"
    );

    // When: tag items are inspected
    const deleteTag = findMenuItem(menu, "Delete Tag&#8230;");
    const pushTag = findMenuItem(menu, "Push Tag&#8230;");

    // Then: tag-only actions are not recent-enabled
    expect(deleteTag?.recentActionId).toBeUndefined();
    expect(pushTag?.recentActionId).toBeUndefined();
  });

  it("records Checkout Branch only when the context-menu path opts in (TC-067)", () => {
    // Case: TC-067
    // Given: a local HEAD branch element
    const sourceElem = createMockElement(["head"]);

    // When: checkoutBranchAction is called directly without record opt-in
    checkoutBranchAction(REPO, sourceElem, "feature/local");

    // Then: sendMessage runs but no recent action is recorded
    expect(recordRecentAction).not.toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalledWith({
      command: "checkoutBranch",
      repo: REPO,
      branchName: "feature/local",
      remoteBranch: null
    });
  });

  it("records Pull before sending the pull request on confirmation (TC-068)", () => {
    // Case: TC-068
    // Given: the current branch menu is built
    const menu = buildRefContextMenuItems(REPO, "main", createMockElement(["head"]), false, "main");
    const pullItem = findMenuItem(menu, "Pull");
    expect(pullItem).toBeDefined();
    pullItem!.onClick();

    // When: the confirmation callback is accepted
    const confirmed = vi.mocked(showConfirmationDialog).mock.calls[0][1];
    confirmed();

    // Then: recordRecentAction is called before sendMessage with ref.pull
    expect(recordRecentAction).toHaveBeenCalledWith(REPO, "ref.pull");
    expect(sendMessage).toHaveBeenCalledWith({ command: "pull", repo: REPO });
    expect(vi.mocked(recordRecentAction).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(sendMessage).mock.invocationCallOrder[0]
    );
  });

  it("records worktree actions before sending Open Terminal Here (TC-069)", () => {
    // Case: TC-069
    // Given: a branch menu with worktree actions
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      createMockElement(["head"]),
      false,
      "main",
      undefined,
      { path: "/tmp/feature-worktree", isMainWorktree: true }
    );
    const openTerminal = findMenuItem(menu, "Open Terminal Here");
    expect(openTerminal).toBeDefined();

    // When: Open Terminal Here is clicked
    openTerminal!.onClick();

    // Then: recordRecentAction is called before sending openTerminal
    expect(recordRecentAction).toHaveBeenCalledWith(REPO, "ref.openTerminal");
    expect(sendMessage).toHaveBeenCalledWith({
      command: "openTerminal",
      repo: REPO,
      path: "/tmp/feature-worktree",
      name: "Worktree: feature/x"
    });
    expect(vi.mocked(recordRecentAction).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(sendMessage).mock.invocationCallOrder[0]
    );
  });
});

// --- S15: Delete Branch / Delete Remote Branch の Recent actions 連携 ---

describe("buildRefContextMenuItems Delete Branch recent actions (S15)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      }
    };
  });

  it("assigns recentActionId 'ref.deleteBranch' to the Delete Branch item (TC-070)", () => {
    // Case: TC-070
    // Given: a non-HEAD local branch menu (Delete Branch lives in More submenu)
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(REPO, "feature/x", sourceElem, false, "main", ["origin"]);

    // When: the Delete Branch... submenu item is located
    const deleteItem = findMenuItem(menu, "Delete Branch&#8230;");

    // Then: recentActionId is "ref.deleteBranch"
    expect(deleteItem).toBeDefined();
    expect(deleteItem?.recentActionId).toBe("ref.deleteBranch");
  });

  it("records ref.deleteBranch before sendMessage in remotes-present branch (TC-072)", () => {
    // Case: TC-072
    // Given: a non-HEAD local branch with remotes; Delete Branch dialog displayed
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(REPO, "feature/x", sourceElem, false, "main", ["origin"]);
    const deleteItem = findMenuItem(menu, "Delete Branch&#8230;");
    deleteItem!.onClick();

    // When: form dialog callback is invoked (form confirmed)
    const callback = vi.mocked(showFormDialog).mock.calls[0][3];
    callback(["checked", "checked"]);

    // Then: recordRecentAction("ref.deleteBranch") fires before sendMessage(deleteBranch)
    expect(recordRecentAction).toHaveBeenCalledWith(REPO, "ref.deleteBranch");
    expect(sendMessage).toHaveBeenCalledWith({
      command: "deleteBranch",
      repo: REPO,
      branchName: "feature/x",
      forceDelete: true,
      deleteOnRemotes: ["origin"]
    });
    expect(vi.mocked(recordRecentAction).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(sendMessage).mock.invocationCallOrder[0]
    );
  });

  it("records ref.deleteBranch before sendMessage in remotes-empty branch (TC-073)", () => {
    // Case: TC-073
    // Given: a non-HEAD local branch without remotes; Delete Branch dialog displayed
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(REPO, "feature/x", sourceElem, false, "main", []);
    const deleteItem = findMenuItem(menu, "Delete Branch&#8230;");
    deleteItem!.onClick();

    // When: checkbox dialog callback is invoked (force delete confirmed)
    const callback = vi.mocked(showCheckboxDialog).mock.calls[0][4];
    callback(true);

    // Then: recordRecentAction("ref.deleteBranch") fires before sendMessage(deleteBranch)
    expect(recordRecentAction).toHaveBeenCalledWith(REPO, "ref.deleteBranch");
    expect(sendMessage).toHaveBeenCalledWith({
      command: "deleteBranch",
      repo: REPO,
      branchName: "feature/x",
      forceDelete: true,
      deleteOnRemotes: []
    });
    expect(vi.mocked(recordRecentAction).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(sendMessage).mock.invocationCallOrder[0]
    );
  });

  it("does not record or send when Delete Branch dialog is cancelled (TC-075)", () => {
    // Case: TC-075
    // Given: Delete Branch dialog is shown (no callback invocation simulates cancel)
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(REPO, "feature/x", sourceElem, false, "main", ["origin"]);
    const deleteItem = findMenuItem(menu, "Delete Branch&#8230;");

    // When: the user cancels (form dialog callback is never invoked)
    deleteItem!.onClick();

    // Then: neither recordRecentAction nor sendMessage is called
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    expect(recordRecentAction).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
  });
});

describe("buildRefContextMenuItems Delete Remote Branch recent actions (S15)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      }
    };
  });

  it("assigns recentActionId 'ref.deleteRemoteBranch' to the Delete Remote Branch item (TC-071)", () => {
    // Case: TC-071
    // Given: a remote branch menu (Delete Remote Branch lives in More submenu)
    const sourceElem = createMockElement(["remote"]);
    const menu = buildRefContextMenuItems(REPO, "origin/feature", sourceElem, false, "main");

    // When: the Delete Remote Branch... submenu item is located
    const deleteRemote = findMenuItem(menu, "Delete Remote Branch&#8230;");

    // Then: recentActionId is "ref.deleteRemoteBranch"
    expect(deleteRemote).toBeDefined();
    expect(deleteRemote?.recentActionId).toBe("ref.deleteRemoteBranch");
  });

  it("records ref.deleteRemoteBranch before sendMessage on confirm (TC-074)", () => {
    // Case: TC-074
    // Given: a remote branch menu; Delete Remote Branch confirm dialog is displayed
    const sourceElem = createMockElement(["remote"]);
    const menu = buildRefContextMenuItems(REPO, "origin/feature", sourceElem, false, "main");
    const deleteRemote = findMenuItem(menu, "Delete Remote Branch&#8230;");
    deleteRemote!.onClick();

    // When: confirmation dialog is accepted
    const confirmed = vi.mocked(showConfirmationDialog).mock.calls[0][1];
    confirmed();

    // Then: recordRecentAction("ref.deleteRemoteBranch") fires before sendMessage(deleteRemoteBranch)
    expect(recordRecentAction).toHaveBeenCalledWith(REPO, "ref.deleteRemoteBranch");
    expect(sendMessage).toHaveBeenCalledWith({
      command: "deleteRemoteBranch",
      repo: REPO,
      remoteName: "origin",
      branchName: "feature"
    });
    expect(vi.mocked(recordRecentAction).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(sendMessage).mock.invocationCallOrder[0]
    );
  });

  it("does not record or send when Delete Remote Branch confirm is cancelled (TC-076)", () => {
    // Case: TC-076
    // Given: Delete Remote Branch confirm dialog is shown (no callback invocation simulates cancel)
    const sourceElem = createMockElement(["remote"]);
    const menu = buildRefContextMenuItems(REPO, "origin/feature", sourceElem, false, "main");
    const deleteRemote = findMenuItem(menu, "Delete Remote Branch&#8230;");

    // When: the user cancels (confirm callback is never invoked)
    deleteRemote!.onClick();

    // Then: neither recordRecentAction nor sendMessage is called
    expect(showConfirmationDialog).toHaveBeenCalledTimes(1);
    expect(recordRecentAction).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
  });
});

describe("buildRefContextMenuItems tag menu recent actions exclusion (S15)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not assign recentActionId to Delete Tag / Push Tag items (TC-077)", () => {
    // Case: TC-077
    // Given: a tag context menu
    const menu = buildRefContextMenuItems(
      REPO,
      "v1.0.0",
      createMockElement(["tag"]),
      false,
      "main"
    );

    // When: tag-only items are inspected
    const deleteTag = findMenuItem(menu, "Delete Tag&#8230;");
    const pushTag = findMenuItem(menu, "Push Tag&#8230;");

    // Then: tag-only actions remain unassigned (TC-066 と整合)
    expect(deleteTag?.recentActionId).toBeUndefined();
    expect(pushTag?.recentActionId).toBeUndefined();
  });

  // TC-078 (Type - union extension): "ref.deleteBranch" / "ref.deleteRemoteBranch" を
  // GG.RecentActionId として渡せることは、本ファイル内の recordRecentAction 呼び出し箇所
  // (TC-072 / TC-073 / TC-074) が `pnpm run typecheck` を通過することで担保される。
});

// S25: Remove Worktree recent action ID and no effect before confirmation
// @see docs/testing/perspectives/web/refMenu-test/03-context-menu-recent-actions-01.md
describe("Remove Worktree recent action", () => {
  const WORKTREE_PATH = "/home/user/project-feature";
  const REMOVE_WORKTREE_TITLE = "Remove Worktree&#8230;";

  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      }
    };
  });

  function getRemoveWorktreeItemFromMore(): ContextMenuItem {
    const menu = buildRefContextMenuItems(
      REPO,
      "feature/x",
      createMockElement(["head"]),
      false,
      "main",
      undefined,
      { path: WORKTREE_PATH, isMainWorktree: false }
    );
    const removeItem = getTopLevelSubmenu(menu)?.submenu.find(
      (item): item is ContextMenuItem =>
        isContextMenuItem(item) && item.title === REMOVE_WORKTREE_TITLE
    );
    if (removeItem === undefined) {
      throw new Error(`${REMOVE_WORKTREE_TITLE} not found in More...`);
    }
    return removeItem;
  }

  function openRemoveWorktreeForm(): (values: string[]) => void {
    getRemoveWorktreeItemFromMore().onClick();
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    return vi.mocked(showFormDialog).mock.calls[0][3];
  }

  it("assigns ref.removeWorktree to Remove Worktree in the More submenu (TC-125)", () => {
    // Case: TC-125
    // Given: a non-HEAD local branch with a non-main worktree
    // When: Remove Worktree is taken from the More submenu of the real menu
    const removeItem = getRemoveWorktreeItemFromMore();

    // Then: it carries the same history ID as the detached worktree removal
    expect(removeItem.recentActionId).toBe("ref.removeWorktree");
  });

  it("records and sends nothing when Remove Worktree only opens the form (TC-126)", () => {
    // Case: TC-126
    // When: the removal item is selected and the form is shown
    getRemoveWorktreeItemFromMore().onClick();

    // Then: only the form is opened
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    expect(recordRecentAction).toHaveBeenCalledTimes(0);
    expect(sendMessage).toHaveBeenCalledTimes(0);
  });

  it("records and sends nothing when the form is cancelled (TC-127)", () => {
    // Case: TC-127
    // Given: the form is open and its action callback is captured
    const confirm = openRemoveWorktreeForm();

    // When: the form is cancelled, so the action callback is never invoked
    // Then: nothing is recorded or sent
    expect(confirm).toBeTypeOf("function");
    expect(recordRecentAction).toHaveBeenCalledTimes(0);
    expect(sendMessage).toHaveBeenCalledTimes(0);
  });

  it("records and sends nothing when the form is closed without confirming (TC-128)", () => {
    // Case: TC-128
    // Given: the form is open and its action callback is captured
    const confirm = openRemoveWorktreeForm();

    // When: the form is closed without an answer, so the action callback is never invoked
    // Then: nothing is recorded or sent
    expect(confirm).toBeTypeOf("function");
    expect(recordRecentAction).toHaveBeenCalledTimes(0);
    expect(sendMessage).toHaveBeenCalledTimes(0);
  });
});

// --- S16: Remove Worktree チェックボックス名の raw 引き渡し（単一エスケープ境界） ---
// @see docs/testing/perspectives/web/refMenu-test.md
describe("removeWorktree checkbox raw name (S16)", () => {
  const AMPERSAND_BRANCH = "feature/a&b";
  const AMPERSAND_WORKTREE_PATH = "/home/user/project-a-b";
  const EXPECTED_CHECKBOX_NAME = "Also delete branch 'feature/a&b' (git branch -d)";

  const productionHtmlEscapes: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#x27;",
    "/": "&#x2F;"
  };

  function escapeHtmlLikeProduction(str: string): string {
    return str.replace(/[&<>"'/]/g, (match) => productionHtmlEscapes[match]);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      }
    };
    vi.mocked(escapeHtml).mockImplementation(escapeHtmlLikeProduction);
  });

  afterEach(() => {
    vi.mocked(escapeHtml).mockImplementation((str: string) => str);
  });

  function openRemoveWorktreeDialog(): void {
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(
      REPO,
      AMPERSAND_BRANCH,
      sourceElem,
      false,
      "main",
      undefined,
      { path: AMPERSAND_WORKTREE_PATH, isMainWorktree: false }
    );
    const removeItem = findMenuItem(menu, "Remove Worktree&#8230;");
    expect(removeItem).toBeDefined();
    removeItem!.onClick();
  }

  it("passes the raw branch name to the showFormDialog checkbox (TC-079)", () => {
    // Case: TC-079
    // Given: a worktree branch whose name contains & and / with production-like escaping active
    // When: the Remove Worktree menu action is clicked
    openRemoveWorktreeDialog();

    // Then: the checkbox name argument carries the raw name without &amp; / &#x2F; entities
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    expect(inputs).toHaveLength(1);
    const checkboxName = (inputs[0] as DialogCheckboxInput).name;
    expect(checkboxName).toBe(EXPECTED_CHECKBOX_NAME);
    expect(checkboxName).not.toContain("&amp;");
    expect(checkboxName).not.toContain("&#x2F;");
  });

  it("renders the checkbox label through the single dialogs escape boundary (TC-080)", async () => {
    // Case: TC-080
    // Given: the captured showFormDialog arguments from the Remove Worktree click
    openRemoveWorktreeDialog();
    const dialogCall = vi.mocked(showFormDialog).mock.calls[0];
    if (document.getElementById("dialog") === null) {
      const dialogElem = document.createElement("div");
      dialogElem.id = "dialog";
      document.body.appendChild(dialogElem);
      const dialogBackingElem = document.createElement("div");
      dialogBackingElem.id = "dialogBacking";
      document.body.appendChild(dialogBackingElem);
    }
    const actualDialogs =
      await vi.importActual<typeof import("../../web/dialogs")>("../../web/dialogs");

    // When: the real showFormDialog renders those arguments into the DOM
    actualDialogs.showFormDialog(dialogCall[0], dialogCall[1], dialogCall[2], vi.fn(), null);

    // Then: the checkbox label shows feature/a&b as-is with no literal double-escape artifacts
    const label = document.querySelector("#dialog label");
    expect(label).not.toBeNull();
    expect(label!.textContent).toContain(AMPERSAND_BRANCH);
    expect(label!.textContent).not.toContain("&amp;");
    expect(label!.textContent).not.toContain("&#x2F;");
    actualDialogs.hideDialog();
  });
});

// S17: Push の operationId 生成と remote 選択ダイアログ
// @see docs/testing/perspectives/web/refMenu-test/01-branch-actions-01.md
describe("Push operation id and remote selection dialog", () => {
  // crypto.randomUUID() is typed as a dashed template literal, so the stub value is widened once here.
  const OPERATION_ID = "op-1" as ReturnType<typeof crypto.randomUUID>;
  const SECOND_OPERATION_ID = "op-2" as ReturnType<typeof crypto.randomUUID>;
  const SELECT_REMOTE_MESSAGE = "Select the remote to push to:";
  const SELECT_REMOTE_ACTION = "Push";

  let randomUUIDSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    randomUUIDSpy = vi.spyOn(crypto, "randomUUID").mockReturnValue(OPERATION_ID);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function clickPushItem(): void {
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems(REPO, "main", sourceElem, false, "main");
    const pushItem = findMenuItem(menu, "Push");
    expect(pushItem).toBeDefined();
    pushItem!.onClick();
  }

  function confirmPush(): void {
    clickPushItem();
    const confirmCallback = vi.mocked(showConfirmationDialog).mock.calls[0][1];
    confirmCallback();
  }

  function selectRemote(value: string, callIndex = 0): void {
    const actioned = vi.mocked(showSelectDialog).mock.calls[callIndex][4];
    actioned(value);
  }

  it("sends the initial request with a generated operation id (TC-081)", () => {
    // Case: TC-081
    // Given: the Push confirmation dialog is approved
    // When: the confirmation callback runs
    confirmPush();

    // Then: one operation id is generated and one request without a selection is sent
    expect(randomUUIDSpy).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      command: "push",
      repo: REPO,
      operationId: "op-1",
      selectedRemote: null
    });
  });

  it("records the recent action before sending the request (TC-082)", () => {
    // Case: TC-082
    // Given: the Push confirmation dialog is approved
    // When: the confirmation callback runs
    confirmPush();

    // Then: the recent action is recorded once and ahead of the request
    expect(recordRecentAction).toHaveBeenCalledTimes(1);
    expect(recordRecentAction).toHaveBeenCalledWith(REPO, "ref.push");
    expect(vi.mocked(recordRecentAction).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(sendMessage).mock.invocationCallOrder[0]
    );
  });

  it("sends nothing when the Push confirmation is cancelled (TC-083)", () => {
    // Case: TC-083
    // Given: the Push menu item opens the confirmation dialog
    // When: the confirmation callback is never invoked
    clickPushItem();

    // Then: no id is generated, nothing is recorded and nothing is sent
    expect(randomUUIDSpy).toHaveBeenCalledTimes(0);
    expect(recordRecentAction).toHaveBeenCalledTimes(0);
    expect(sendMessage).toHaveBeenCalledTimes(0);
  });

  it("builds the selection dialog from the host response (TC-084)", () => {
    // Case: TC-084
    // Given: the host offered two remotes with upstream as the default
    // When: showPushRemoteDialog is called
    showPushRemoteDialog(REPO, "op-1", ["origin", "upstream"], "upstream");

    // Then: the existing select dialog receives the options and default unchanged
    expect(showSelectDialog).toHaveBeenCalledTimes(1);
    expect(showSelectDialog).toHaveBeenCalledWith(
      SELECT_REMOTE_MESSAGE,
      "upstream",
      [
        { name: "origin", value: "origin" },
        { name: "upstream", value: "upstream" }
      ],
      SELECT_REMOTE_ACTION,
      expect.any(Function),
      null
    );
  });

  it("sends the follow-up request with the selected remote (TC-085)", () => {
    // Case: TC-085
    // Given: the remote selection dialog is open
    showPushRemoteDialog(REPO, "op-1", ["origin", "upstream"], "upstream");

    // When: the user confirms upstream
    selectRemote("upstream");

    // Then: one request is sent with the same operation id and the selected remote
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      command: "push",
      repo: REPO,
      operationId: "op-1",
      selectedRemote: "upstream"
    });
  });

  it("sends nothing when the remote selection is cancelled (TC-086)", () => {
    // Case: TC-086
    // Given: the remote selection dialog is open
    showPushRemoteDialog(REPO, "op-1", ["origin", "upstream"], "upstream");

    // When: the selection callback is never invoked
    // Then: no follow-up request is sent
    expect(sendMessage).toHaveBeenCalledTimes(0);
  });

  it("does not auto-confirm a single option (TC-087)", () => {
    // Case: TC-087
    // Given: only one remote is offered
    // When: showPushRemoteDialog is called without firing the callback
    showPushRemoteDialog(REPO, "op-1", ["origin"], "origin");

    // Then: showing the default alone sends nothing
    expect(showSelectDialog).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledTimes(0);
  });

  it("carries the operation id of the dialog that was confirmed (TC-088)", () => {
    // Case: TC-088
    // Given: two selection dialogs were opened for consecutive operations
    randomUUIDSpy.mockReturnValue(SECOND_OPERATION_ID);
    showPushRemoteDialog(REPO, "op-1", ["origin"], "origin");
    showPushRemoteDialog(REPO, "op-2", ["origin"], "origin");

    // When: the second dialog is confirmed
    selectRemote("origin", 1);

    // Then: the request carries the second operation id, not the first
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      command: "push",
      repo: REPO,
      operationId: "op-2",
      selectedRemote: "origin"
    });
  });

  it("does not record the recent action again on selection (TC-089)", () => {
    // Case: TC-089
    // Given: the remote selection dialog is open
    showPushRemoteDialog(REPO, "op-1", ["origin"], "origin");

    // When: the user confirms the selection
    selectRemote("origin");

    // Then: the recent action stays recorded only at confirmation time
    expect(recordRecentAction).toHaveBeenCalledTimes(0);
  });
});

// S19: showPushRemoteDialog() の repository 引数を 2 通目 Request へ引き継ぐ
// @see docs/testing/perspectives/web/refMenu-test/01-branch-actions-01.md
describe("push remote dialog repository handover", () => {
  const OTHER_REPO = "/test/other-repo";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends each dialog's own repository on confirmation (TC-091)", () => {
    // Case: TC-091
    // Given: two selection dialogs opened for different repositories
    showPushRemoteDialog(REPO, "op-1", ["origin"], "origin");
    showPushRemoteDialog(OTHER_REPO, "op-2", ["origin"], "origin");

    // When: both callbacks are confirmed in order
    vi.mocked(showSelectDialog).mock.calls[0][4]("origin");
    vi.mocked(showSelectDialog).mock.calls[1][4]("origin");

    // Then: neither request adopts the repository or operation id of the other dialog
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(sendMessage).toHaveBeenNthCalledWith(1, {
      command: "push",
      repo: REPO,
      operationId: "op-1",
      selectedRemote: "origin"
    });
    expect(sendMessage).toHaveBeenNthCalledWith(2, {
      command: "push",
      repo: OTHER_REPO,
      operationId: "op-2",
      selectedRemote: "origin"
    });
  });
});

// S21: showDeleteBranchDialog() export 後の既存 dialog 契約維持
// @see docs/testing/perspectives/web/refMenu-test/01-branch-actions-01.md
describe("showDeleteBranchDialog exported contract (S21)", () => {
  const DELETE_MESSAGE = "Are you sure you want to delete the branch <b><i>feature/x</i></b>?";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps the two unchecked checkboxes and wording when called directly (TC-102)", () => {
    // Case: TC-102
    // Given: the exported function and a branch that exists on one remote
    // When: it is called directly (the branch cleanup panel path)
    showDeleteBranchDialog("/repo", "feature/x", ["origin"]);

    // Then: showFormDialog runs once with the existing message, both checkboxes
    // defaulting to false, and the existing action name
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    const call = vi.mocked(showFormDialog).mock.calls[0];
    expect(call[0]).toBe(DELETE_MESSAGE);
    expect(call[1]).toEqual([
      { type: "checkbox", name: "Force Delete", value: false },
      { type: "checkbox", name: "Delete this branch on the remote", value: false }
    ]);
    expect(call[2]).toBe("Delete Branch");
  });

  it("keeps the checkbox dialog for zero remotes when called directly (TC-103)", () => {
    // Case: TC-103
    // Given: the exported function and a branch on no remote
    // When: it is called directly
    showDeleteBranchDialog("/repo", "feature/x", []);

    // Then: showCheckboxDialog runs once with Force Delete defaulting to false
    expect(showCheckboxDialog).toHaveBeenCalledTimes(1);
    expect(showFormDialog).not.toHaveBeenCalled();
    const call = vi.mocked(showCheckboxDialog).mock.calls[0];
    expect(call[0]).toBe(DELETE_MESSAGE);
    expect(call[1]).toBe("Force Delete");
    expect(call[2]).toBe(false);
    expect(call[3]).toBe("Delete Branch");
  });

  it("keeps the deleteBranch payload and recent action on default confirm (TC-104)", () => {
    // Case: TC-104
    // Given: the direct dialog from TC-102
    showDeleteBranchDialog("/repo", "feature/x", ["origin"]);
    const callback = vi.mocked(showFormDialog).mock.calls[0][3] as (values: string[]) => void;

    // When: the dialog is confirmed with the default (unchecked) values
    callback(["unchecked", "unchecked"]);

    // Then: the existing payload is sent once and the recent action is recorded
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      command: "deleteBranch",
      repo: "/repo",
      branchName: "feature/x",
      forceDelete: false,
      deleteOnRemotes: []
    });
    expect(recordRecentAction).toHaveBeenCalledWith("/repo", "ref.deleteBranch");
  });

  it("keeps the context menu path identical to the direct call (TC-105)", () => {
    // Case: TC-105
    // Given: the argument snapshot of a direct call
    showDeleteBranchDialog("/repo", "feature/x", ["origin"]);
    const directCall = vi.mocked(showFormDialog).mock.calls[0];
    vi.clearAllMocks();

    // When: the same dialog is opened through the Delete Branch context menu item
    const sourceElem = createMockElement(["head"]);
    const menu = buildRefContextMenuItems("/repo", "feature/x", sourceElem, false, "main", [
      "origin"
    ]);
    const deleteItem = findMenuItem(menu, "Delete Branch&#8230;");
    deleteItem!.onClick();

    // Then: showFormDialog runs once with the same message, inputs, and action name
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    const menuCall = vi.mocked(showFormDialog).mock.calls[0];
    expect(menuCall[0]).toEqual(directCall[0]);
    expect(menuCall[1]).toEqual(directCall[1]);
    expect(menuCall[2]).toEqual(directCall[2]);
  });
});

// S22: 共通 builder 抽出後のブランチ付き worktree menu 契約の維持
// @see docs/testing/perspectives/web/refMenu-test/02-worktree-actions-01.md
describe("buildRefContextMenuItems worktree menu order after builder extraction (S22)", () => {
  const WORKTREE_PATH = "/home/user/project-feature";
  const REF_NAME = "feature/x";
  const WORKTREE_ACTION_TITLES = [
    "Open in New Window",
    "Reveal in File Manager",
    "Open Terminal Here",
    "Copy Worktree Path"
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      }
    };
  });

  function buildWorktreeBranchMenu(gitBranchHead: string): ContextMenuElement[] {
    return buildRefContextMenuItems(
      REPO,
      REF_NAME,
      createMockElement(["head"]),
      false,
      gitBranchHead,
      undefined,
      { path: WORKTREE_PATH, isMainWorktree: false }
    );
  }

  it("keeps the HEAD branch menu order and names the terminal after the branch (TC-106)", () => {
    // Case: TC-106
    // When: The menu is built for the checked-out branch that has a linked worktree
    const menu = buildWorktreeBranchMenu(REF_NAME);

    // Then: The four worktree actions sit between Pull / Push and More...
    expect(menu.map((item) => (item === null ? null : item.title))).toEqual([
      "Pull",
      "Push",
      null,
      ...WORKTREE_ACTION_TITLES,
      null,
      "More...",
      null,
      "Copy Branch Name to Clipboard"
    ]);
    expect(
      menu.slice(3, 6).map((item) => (isContextMenuItem(item) ? item.recentActionId : undefined))
    ).toEqual(["ref.openWorktreeInNewWindow", "ref.revealWorktreeInOS", "ref.openTerminal"]);

    // When: Open Terminal Here is clicked
    const terminalItem = menu[5];
    expect(isContextMenuItem(terminalItem)).toBe(true);
    (terminalItem as ContextMenuItem).onClick();

    // Then: The terminal is named after the branch, not the final path component
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      command: "openTerminal",
      repo: REPO,
      path: WORKTREE_PATH,
      name: "Worktree: feature/x"
    });
  });

  it("keeps the non-HEAD branch menu order and the checkbox Remove Worktree dialog (TC-107)", () => {
    // Case: TC-107
    // When: The menu is built for a branch other than the checked-out one
    const menu = buildWorktreeBranchMenu("main");

    // Then: The four worktree actions sit between the branch actions and More...
    expect(menu.map((item) => (item === null ? null : item.title))).toEqual([
      "Checkout Branch",
      "Merge into current branch&#8230;",
      "Rebase current branch on Branch&#8230;",
      null,
      ...WORKTREE_ACTION_TITLES,
      null,
      "More...",
      null,
      "Copy Branch Name to Clipboard"
    ]);
    const moreSubmenu = getTopLevelSubmenu(menu);
    expect(moreSubmenu).toBeDefined();
    expect(moreSubmenu!.submenu.map((item) => (item === null ? null : item.title))).toEqual([
      "Rename Branch&#8230;",
      "Delete Branch&#8230;",
      "Remove Worktree&#8230;"
    ]);

    // When: Remove Worktree is clicked
    const removeItem = moreSubmenu!.submenu[2];
    expect(isContextMenuItem(removeItem)).toBe(true);
    (removeItem as ContextMenuItem).onClick();

    // Then: The branch-deletion checkbox dialog is used, not the plain confirmation
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    expect(inputs).toHaveLength(1);
    expect(inputs[0].type).toBe("checkbox");
    expect(showConfirmationDialog).toHaveBeenCalledTimes(0);
  });
});

/* ------------------------------------------------------------------ */
/* S26: Highlight path submenu (two branch modes), tag exclusion, optional callback */
/* ------------------------------------------------------------------ */

// @see docs/testing/perspectives/web/refMenu-test/03-context-menu-recent-actions-01.md
describe("Highlight path submenu for branches (S26)", () => {
  const HIGHLIGHT_TITLE = "Highlight path";
  const COPY_BRANCH_TITLE = "Copy Branch Name to Clipboard";
  const BRANCH_MODE_TITLES = ["All ancestors", "First-parent ancestors"];
  const WORKTREE_INFO = { path: "/tmp/feature-worktree", isMainWorktree: false };
  // S13 TC-058: the tag menu layout.
  const TAG_LAYOUT = ["Delete Tag&#8230;", "Push Tag&#8230;", null, "Copy Tag Name to Clipboard"];
  // S13 TC-059 / TC-060 / TC-063 (with S22 TC-107): layouts without the callback.
  const REMOTE_LAYOUT = [
    "Checkout Branch&#8230;",
    "Merge into current branch&#8230;",
    null,
    "More...",
    null,
    COPY_BRANCH_TITLE
  ];
  const HEAD_LAYOUT = ["Pull", "Push", null, "More...", null, COPY_BRANCH_TITLE];
  const WORKTREE_LAYOUT = [
    "Checkout Branch",
    "Merge into current branch&#8230;",
    "Rebase current branch on Branch&#8230;",
    null,
    "Open in New Window",
    "Reveal in File Manager",
    "Open Terminal Here",
    "Copy Worktree Path",
    null,
    "More...",
    null,
    COPY_BRANCH_TITLE
  ];
  // S14 TC-065 / S25 TC-125: recent action ids per variant.
  const REMOTE_RECENT_IDS = ["ref.checkoutBranch", "ref.mergeBranch", "ref.deleteRemoteBranch"];
  const HEAD_RECENT_IDS = ["ref.pull", "ref.push"];
  const WORKTREE_RECENT_IDS = [
    "ref.checkoutBranch",
    "ref.mergeBranch",
    "ref.openWorktreeInNewWindow",
    "ref.revealWorktreeInOS",
    "ref.openTerminal",
    "ref.deleteBranch",
    "ref.removeWorktree"
  ];

  interface BranchVariant {
    readonly name: string;
    readonly refName: string;
    readonly classes: string[];
    readonly isRemoteCombined: boolean;
    readonly worktreeInfo: { path: string; isMainWorktree: boolean } | null;
    readonly layout: (string | null)[];
    readonly recentIds: string[];
  }

  const REMOTE: BranchVariant = {
    name: "remote",
    refName: "origin/feature",
    classes: ["remote"],
    isRemoteCombined: false,
    worktreeInfo: null,
    layout: REMOTE_LAYOUT,
    recentIds: REMOTE_RECENT_IDS
  };
  const LOCAL_HEAD: BranchVariant = {
    name: "local HEAD",
    refName: "main",
    classes: ["head"],
    isRemoteCombined: false,
    worktreeInfo: null,
    layout: HEAD_LAYOUT,
    recentIds: HEAD_RECENT_IDS
  };
  const LOCAL_WORKTREE: BranchVariant = {
    name: "local non-HEAD with worktree",
    refName: "feature/x",
    classes: ["head"],
    isRemoteCombined: false,
    worktreeInfo: WORKTREE_INFO,
    layout: WORKTREE_LAYOUT,
    recentIds: WORKTREE_RECENT_IDS
  };

  function build(
    variant: BranchVariant,
    onHighlight?: (mode: BranchPathMode) => void
  ): ContextMenuElement[] {
    return buildRefContextMenuItems(
      REPO,
      variant.refName,
      createMockElement(variant.classes),
      variant.isRemoteCombined,
      "main",
      undefined,
      variant.worktreeInfo,
      onHighlight
    );
  }

  function titlesOf(menu: ContextMenuElement[]): (string | null)[] {
    return menu.map((item) => (item === null ? null : item.title));
  }

  function highlightSubmenus(menu: ContextMenuElement[]): ContextMenuSubmenu[] {
    return menu.filter(
      (item): item is ContextMenuSubmenu =>
        isContextMenuSubmenu(item) && item.title === HIGHLIGHT_TITLE
    );
  }

  function recentIdsOf(menu: ContextMenuElement[]): string[] {
    return flattenMenuItems(menu)
      .map((item) => item.recentActionId)
      .filter((id): id is GG.RecentActionId => id !== undefined);
  }

  /** Common assertions of TC-129 / TC-130 for one head or remote variant. */
  function expectBranchSubmenu(variant: BranchVariant): void {
    const onHighlight = vi.fn();
    const menu = build(variant, onHighlight);
    const submenus = highlightSubmenus(menu);
    const titles = titlesOf(menu);

    expect(submenus).toHaveLength(1);
    expect(submenus[0].submenu.map((item) => (item === null ? null : item.title))).toEqual(
      BRANCH_MODE_TITLES
    );
    for (const item of submenus[0].submenu) {
      expect(isContextMenuItem(item)).toBe(true);
      expect((item as ContextMenuItem).recentActionId).toBeUndefined();
    }
    expect(titles.indexOf(HIGHLIGHT_TITLE)).toBeLessThan(titles.indexOf(COPY_BRANCH_TITLE));
    expect(titles[titles.length - 1]).toBe(COPY_BRANCH_TITLE);
    expect(titles.filter((title) => title !== HIGHLIGHT_TITLE)).toEqual(variant.layout);
    expect(hasInvalidDividers(menu)).toBe(false);

    for (const item of submenus[0].submenu) {
      (item as ContextMenuItem).onClick();
    }
    expect(onHighlight.mock.calls).toEqual([
      [PathHighlightMode.AllAncestors],
      [PathHighlightMode.FirstParent]
    ]);
    expect(sendMessage).toHaveBeenCalledTimes(0);
    expect(recordRecentAction).toHaveBeenCalledTimes(0);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as Record<string, unknown>).viewState = {
      dialogDefaults: {
        merge: { noFastForward: true, squashCommits: false, noCommit: false },
        cherryPick: { recordOrigin: false, noCommit: false },
        stashUncommittedChanges: { includeUntracked: false },
        createWorktree: { openTerminal: true },
        removeWorktree: { deleteBranch: true }
      }
    };
  });

  it.each([LOCAL_HEAD, LOCAL_WORKTREE])(
    "offers the two branch modes for a $name branch and keeps the existing order (TC-129)",
    (variant) => {
      // Case: TC-129
      // Given / When / Then: see expectBranchSubmenu
      expectBranchSubmenu(variant);
    }
  );

  it.each([false, true])(
    "offers the two branch modes for a remote branch with isRemoteCombined=%s (TC-130)",
    (isRemoteCombined) => {
      // Case: TC-130
      // Given: the remote variant, plain or as the remote part of a combined label
      expectBranchSubmenu({ ...REMOTE, isRemoteCombined });
    }
  );

  it("adds nothing to the tag menu even when the callback is given (TC-131)", () => {
    // Case: TC-131
    // Given: a tag source with the callback
    const onHighlight = vi.fn();

    // When: the menu is built
    const menu = buildRefContextMenuItems(
      REPO,
      "v1.0.0",
      createMockElement(["tag"]),
      false,
      "main",
      undefined,
      null,
      onHighlight
    );

    // Then: the S13 TC-058 layout, no highlight item, no callback call
    expect(titlesOf(menu)).toEqual(TAG_LAYOUT);
    expect(highlightSubmenus(menu)).toHaveLength(0);
    expect(onHighlight).toHaveBeenCalledTimes(0);
  });

  it.each([REMOTE, LOCAL_HEAD, LOCAL_WORKTREE])(
    "keeps the $name layout and recent action ids when the callback is omitted (TC-132)",
    (variant) => {
      // Case: TC-132
      // When: the menu is built without the callback
      const menu = build(variant);

      // Then: titles, dividers and recent action ids are the pre-existing ones
      expect(titlesOf(menu)).toEqual(variant.layout);
      expect(highlightSubmenus(menu)).toHaveLength(0);
      expect(recentIdsOf(menu)).toEqual(variant.recentIds);
    }
  );
});

// S28: Push Tag remote lookup, choose-and-confirm dialog and exact submission
// @see docs/testing/perspectives/web/refMenu-test/03-context-menu-recent-actions-01.md
describe("Push Tag remote lookup and choose-and-confirm dialog (S28)", () => {
  // crypto.randomUUID() is typed as a dashed template literal, so the stub values are widened here.
  type RequestId = ReturnType<typeof crypto.randomUUID>;
  const REQUEST_A = "lookup-a" as RequestId;
  const REQUEST_B = "lookup-b" as RequestId;
  const REQUEST_C = "lookup-c" as RequestId;
  const PRIOR_DOCUMENT_REQUEST = "lookup-from-a-prior-document";
  const ERROR_TITLE = "Unable to Push Tag";
  const LOOKUP_FAILED = "Unable to verify the list of remotes.";
  const NO_REMOTES = "This repository has no remotes configured.";
  const PLACEHOLDER = "Select a remote";
  const PUSH_ACTION = "Push";

  let randomUUIDSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    clearPendingPushTagLookup();
    vi.mocked(isDialogActive).mockReturnValue(false);
    randomUUIDSpy = vi
      .spyOn(crypto, "randomUUID")
      .mockReturnValueOnce(REQUEST_A)
      .mockReturnValueOnce(REQUEST_B)
      .mockReturnValueOnce(REQUEST_C);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(escapeHtml).mockImplementation((str: string) => str);
    clearPendingPushTagLookup();
  });

  function clickPushTag(tagName = "v177"): void {
    const menu = buildRefContextMenuItems(REPO, tagName, createMockElement(["tag"]), false, "main");
    const pushTagItem = findMenuItem(menu, "Push Tag&#8230;");
    expect(pushTagItem).toBeDefined();
    pushTagItem!.onClick();
  }

  function reply(
    remotes: string[] | null,
    requestId: string = REQUEST_A,
    overrides: Partial<GG.ResponseGetPushTagRemotes> = {}
  ): GG.ResponseGetPushTagRemotes {
    return {
      command: "getPushTagRemotes",
      repo: REPO,
      tagName: "v177",
      requestId,
      remotes,
      ...overrides
    };
  }

  function openedDialogs(): number {
    return (
      vi.mocked(showConfirmationDialog).mock.calls.length +
      vi.mocked(showFormDialog).mock.calls.length +
      vi.mocked(showErrorDialog).mock.calls.length
    );
  }

  function sentCommands(): string[] {
    return vi.mocked(sendMessage).mock.calls.map((call) => call[0].command);
  }

  function confirmSingleRemote(): void {
    vi.mocked(showConfirmationDialog).mock.calls[0][1]();
  }

  function submitForm(value: string): void {
    vi.mocked(showFormDialog).mock.calls[0][3]([value]);
  }

  /** A stand-in for the rendered form: the select with its options and the action button. */
  function renderFormElements(extraValues: string[] = []) {
    const inputs = vi.mocked(showFormDialog).mock.calls[0][1];
    const input = inputs[0];
    if (input.type !== "select") {
      throw new Error("Expected the Push Tag form to hold one select.");
    }
    const dialogElement = document.createElement("div");
    const select = document.createElement("select");
    select.id = "dialogInput0";
    for (const value of [...input.options.map((option) => option.value), ...extraValues]) {
      const option = document.createElement("option");
      option.value = value;
      select.append(option);
    }
    select.value = input.default;
    const action = document.createElement("button");
    action.id = "dialogAction";
    dialogElement.append(select, action);
    const afterCreate = vi.mocked(showFormDialog).mock.calls[0][5];
    expect(afterCreate).toBeTypeOf("function");
    afterCreate!(dialogElement);
    const choose = (value: string, eventName: "input" | "change") => {
      select.value = value;
      select.dispatchEvent(new Event(eventName));
    };
    return { select, action, choose };
  }

  it("sends a fresh lookup on every invocation and nothing else (TC-136)", () => {
    // Case: TC-136
    // When: Push Tag is chosen for v177
    clickPushTag();

    // Then: exactly the lookup is sent; no dialog, no push, no recent action
    expect(randomUUIDSpy).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sendMessage).mock.calls).toEqual([
      [{ command: "getPushTagRemotes", repo: REPO, tagName: "v177", requestId: REQUEST_A }]
    ]);
    expect(openedDialogs()).toBe(0);
    expect(recordRecentAction).toHaveBeenCalledTimes(0);

    // When: it is chosen again
    clickPushTag();

    // Then: another lookup carries a new request id
    expect(vi.mocked(sendMessage).mock.calls).toEqual([
      [{ command: "getPushTagRemotes", repo: REPO, tagName: "v177", requestId: REQUEST_A }],
      [{ command: "getPushTagRemotes", repo: REPO, tagName: "v177", requestId: REQUEST_B }]
    ]);
    expect(openedDialogs()).toBe(0);
    expect(recordRecentAction).toHaveBeenCalledTimes(0);
  });

  it("ignores replies for a prior document and for a replaced attempt (TC-137)", () => {
    // Case: TC-137
    // Given: two invocations for the same repo and tag, so only B is pending
    clickPushTag();
    clickPushTag();

    // When: a reply from a prior webview document and the reply for A arrive
    receivePushTagRemotes(reply(["github"], PRIOR_DOCUMENT_REQUEST));
    receivePushTagRemotes(reply(["github"], REQUEST_A));

    // Then: neither opens a dialog
    expect(openedDialogs()).toBe(0);

    // When: the reply for B arrives
    receivePushTagRemotes(reply(["github"], REQUEST_B));

    // Then: the pending key was still in place and the dialog opens once
    expect(showConfirmationDialog).toHaveBeenCalledTimes(1);
    expect(openedDialogs()).toBe(1);
  });

  it.each([
    { label: "another repo", message: () => reply(["github"], REQUEST_A, { repo: "/other/repo" }) },
    { label: "another tag", message: () => reply(["github"], REQUEST_A, { tagName: "v178" }) },
    { label: "another request id", message: () => reply(["github"], REQUEST_B) }
  ])("keeps the pending lookup when a reply differs in $label (TC-138)", ({ message }) => {
    // Case: TC-138
    // Given: one pending lookup
    clickPushTag();

    // When: a reply that does not match the full key arrives
    receivePushTagRemotes(message());

    // Then: no dialog opens
    expect(openedDialogs()).toBe(0);

    // When: the exact reply arrives afterwards
    receivePushTagRemotes(reply(["github"]));

    // Then: it still opens the dialog once
    expect(showConfirmationDialog).toHaveBeenCalledTimes(1);
    expect(openedDialogs()).toBe(1);
  });

  it.each([
    { label: "a list", remotes: ["github", "origin"] },
    { label: "an empty list", remotes: [] },
    { label: "a failed lookup", remotes: null }
  ])(
    "discards a matching reply with $label while another dialog is open (TC-139)",
    ({ remotes }) => {
      // Case: TC-139
      // Given: a pending lookup and another dialog on screen
      clickPushTag();
      vi.mocked(isDialogActive).mockReturnValue(true);

      // When: the matching reply arrives
      receivePushTagRemotes(reply(remotes));

      // Then: nothing replaces the open dialog
      expect(openedDialogs()).toBe(0);

      // When: the other dialog closes and the same reply is delivered again
      vi.mocked(isDialogActive).mockReturnValue(false);
      receivePushTagRemotes(reply(remotes));

      // Then: the key stayed consumed, so nothing opens and nothing more was sent
      expect(openedDialogs()).toBe(0);
      expect(sentCommands()).toEqual(["getPushTagRemotes"]);
    }
  );

  it("shows the lookup-failed error for a null list (TC-140)", () => {
    // Case: TC-140
    // Given: a pending lookup
    clickPushTag();

    // When: the host reports that the list could not be verified
    receivePushTagRemotes(reply(null));

    // Then: one error naming the failed lookup; no choice is offered and nothing is sent
    expect(vi.mocked(showErrorDialog).mock.calls).toEqual([[ERROR_TITLE, LOOKUP_FAILED, null]]);
    expect(openedDialogs()).toBe(1);
    expect(sentCommands()).toEqual(["getPushTagRemotes"]);
  });

  it("shows the no-remotes error for an empty list (TC-141)", () => {
    // Case: TC-141
    // Given: a pending lookup
    clickPushTag();

    // When: the host reports a successful lookup without any remote
    receivePushTagRemotes(reply([]));

    // Then: one error naming the missing remotes; no choice is offered and nothing is sent
    expect(vi.mocked(showErrorDialog).mock.calls).toEqual([[ERROR_TITLE, NO_REMOTES, null]]);
    expect(openedDialogs()).toBe(1);
    expect(sentCommands()).toEqual(["getPushTagRemotes"]);
  });

  it.each([{ remote: "github" }, { remote: "origin" }])(
    "asks to confirm the tag together with the sole remote $remote (TC-142)",
    ({ remote }) => {
      // Case: TC-142
      // Given: a pending lookup, with escaping made visible
      vi.mocked(escapeHtml).mockImplementation((str: string) => `[escaped ${str}]`);
      clickPushTag();

      // When: the reply lists exactly one remote
      receivePushTagRemotes(reply([remote]));

      // Then: one confirmation names both, each escaped once, without a selector
      expect(showConfirmationDialog).toHaveBeenCalledTimes(1);
      expect(vi.mocked(showConfirmationDialog).mock.calls[0]).toEqual([
        `Push tag <b><i>[escaped v177]</i></b> to <b><i>[escaped ${remote}]</i></b>?`,
        expect.any(Function),
        null
      ]);
      expect(vi.mocked(escapeHtml).mock.calls).toEqual([["v177"], [remote]]);
      expect(showFormDialog).toHaveBeenCalledTimes(0);
      expect(showErrorDialog).toHaveBeenCalledTimes(0);

      // And: nothing is pushed until the confirmation callback runs
      expect(sentCommands()).toEqual(["getPushTagRemotes"]);
    }
  );

  it("offers several remotes behind an unselected placeholder (TC-143)", () => {
    // Case: TC-143
    // Given: a pending lookup, with escaping made visible
    vi.mocked(escapeHtml).mockImplementation((str: string) => `[escaped ${str}]`);
    clickPushTag();

    // When: the reply lists three remotes
    receivePushTagRemotes(reply(["Alpha", "origin", "zeta"]));

    // Then: one form with the placeholder first and the raw names in the received order
    expect(showFormDialog).toHaveBeenCalledTimes(1);
    expect(vi.mocked(showFormDialog).mock.calls[0]).toEqual([
      "Select a remote for tag <b><i>[escaped v177]</i></b>:",
      [
        {
          type: "select",
          name: "",
          options: [
            { name: PLACEHOLDER, value: "" },
            { name: "Alpha", value: "Alpha" },
            { name: "origin", value: "origin" },
            { name: "zeta", value: "zeta" }
          ],
          default: ""
        }
      ],
      PUSH_ACTION,
      expect.any(Function),
      null,
      expect.any(Function)
    ]);
    expect(vi.mocked(escapeHtml).mock.calls).toEqual([["v177"]]);
    expect(showConfirmationDialog).toHaveBeenCalledTimes(0);

    // When: the hook runs on the rendered elements
    const { select, action, choose } = renderFormElements();

    // Then: nothing is preselected and the action starts disabled
    expect(select.value).toBe("");
    expect(action.disabled).toBe(true);

    // When: origin is selected, reported by either event
    choose("origin", "input");
    const enabledAfterInput = !action.disabled;
    choose("", "input");
    choose("origin", "change");

    // Then: the action is enabled in both cases
    expect(enabledAfterInput).toBe(true);
    expect(action.disabled).toBe(false);
    expect(sentCommands()).toEqual(["getPushTagRemotes"]);
  });

  it("blocks the placeholder and a value outside the offered list (TC-144)", () => {
    // Case: TC-144
    // Given: the form for three remotes, rendered with one option that was never offered
    clickPushTag();
    receivePushTagRemotes(reply(["Alpha", "origin", "zeta"]));
    const { select, action, choose } = renderFormElements(["other"]);

    // When: a name is selected and the placeholder is restored, reported by input
    choose("zeta", "input");
    expect(action.disabled).toBe(false);
    choose("", "input");

    // Then: the action is disabled again
    expect(action.disabled).toBe(true);

    // When: the same reset is reported by change
    choose("zeta", "change");
    expect(action.disabled).toBe(false);
    choose("", "change");

    // Then: the action is disabled again
    expect(action.disabled).toBe(true);

    // When: the select holds a value outside the offered list
    choose("other", "change");

    // Then: the action stays disabled
    expect(select.value).toBe("other");
    expect(action.disabled).toBe(true);

    // When: the submit callback runs with the placeholder and with the unknown value
    submitForm("");
    submitForm("other");

    // Then: nothing is sent
    expect(sentCommands()).toEqual(["getPushTagRemotes"]);
  });

  it("sends the confirmed sole remote with the captured repository and tag (TC-145)", () => {
    // Case: TC-145
    // Given: the single-remote confirmation for v177 and github
    clickPushTag();
    receivePushTagRemotes(reply(["github"]));

    // When: the user confirms
    confirmSingleRemote();

    // Then: exactly one push request with the four named fields
    expect(vi.mocked(sendMessage).mock.calls.slice(1)).toStrictEqual([
      [{ command: "pushTag", repo: REPO, tagName: "v177", selectedRemote: "github" }]
    ]);
    expect(recordRecentAction).toHaveBeenCalledTimes(0);
  });

  it.each([
    { tagName: "v177", remotes: ["alpha", "zeta"], selected: "zeta" },
    { tagName: "v177", remotes: ["github", "\u3000github"], selected: "\u3000github" },
    { tagName: 'v<foo>&"', remotes: ["a&b", "origin"], selected: "a&b" }
  ])("sends the raw selected name $selected for tag $tagName (TC-145)", (variant) => {
    // Case: TC-145
    // Given: the form for several remotes, with escaping made visible
    vi.mocked(escapeHtml).mockImplementation((str: string) => `[escaped ${str}]`);
    clickPushTag(variant.tagName);
    receivePushTagRemotes(reply(variant.remotes, REQUEST_A, { tagName: variant.tagName }));

    // When: the user submits the selected name
    submitForm(variant.selected);

    // Then: exactly one push request carries the unescaped names
    expect(vi.mocked(sendMessage).mock.calls.slice(1)).toStrictEqual([
      [
        {
          command: "pushTag",
          repo: REPO,
          tagName: variant.tagName,
          selectedRemote: variant.selected
        }
      ]
    ]);
    expect(recordRecentAction).toHaveBeenCalledTimes(0);
  });

  it("starts from a new lookup after a dismissed dialog (TC-146)", () => {
    // Case: TC-146
    // Given: a confirmation that is dismissed, so its callback never runs
    clickPushTag();
    receivePushTagRemotes(reply(["github"]));
    expect(showConfirmationDialog).toHaveBeenCalledTimes(1);

    // Then: dismissal sent nothing
    expect(sentCommands()).toEqual(["getPushTagRemotes"]);

    // When: Push Tag is chosen again and its reply arrives
    clickPushTag();
    receivePushTagRemotes(reply(["github"], REQUEST_B));

    // Then: the retry is a lookup with a new id, never a push, and the dialog opens again
    expect(vi.mocked(sendMessage).mock.calls).toEqual([
      [{ command: "getPushTagRemotes", repo: REPO, tagName: "v177", requestId: REQUEST_A }],
      [{ command: "getPushTagRemotes", repo: REPO, tagName: "v177", requestId: REQUEST_B }]
    ]);
    expect(showConfirmationDialog).toHaveBeenCalledTimes(2);
  });

  it("starts from a new lookup after the pending attempt was abandoned (TC-146)", () => {
    // Case: TC-146
    // Given: a pending lookup that is cleared before its reply arrives
    clickPushTag();
    clearPendingPushTagLookup();

    // When: the reply for the cleared key arrives
    receivePushTagRemotes(reply(["github"]));

    // Then: nothing opens
    expect(openedDialogs()).toBe(0);

    // When: Push Tag is chosen again and its reply arrives
    clickPushTag();
    receivePushTagRemotes(reply(["github"], REQUEST_B));

    // Then: the retry is a lookup with a new id, never a push, and its reply opens the dialog
    expect(vi.mocked(sendMessage).mock.calls).toEqual([
      [{ command: "getPushTagRemotes", repo: REPO, tagName: "v177", requestId: REQUEST_A }],
      [{ command: "getPushTagRemotes", repo: REPO, tagName: "v177", requestId: REQUEST_B }]
    ]);
    expect(showConfirmationDialog).toHaveBeenCalledTimes(1);
    expect(openedDialogs()).toBe(1);
  });
});
