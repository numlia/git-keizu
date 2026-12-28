import type { RequestGetPushTagRemotes, ResponseGetPushTagRemotes } from "../src/types";
import { recordRecentAction } from "./contextMenu";
import {
  isDialogActive,
  showCheckboxDialog,
  showConfirmationDialog,
  showErrorDialog,
  showFormDialog,
  showRefInputDialog,
  showSelectDialog
} from "./dialogs";
import { hasMessage, t } from "./i18n";
import { buildMergeMenuItem } from "./mergeDialog";
import { type BranchPathMode, PathHighlightMode } from "./pathHighlight";
import { ELLIPSIS, escapeHtml, sendMessage, svgIcons } from "./utils";
import { buildWorktreeActionItems } from "./worktreeMenu";
import { suggestedWorktreePath } from "./worktreeSuggestion";

export interface ParsedRemoteRef {
  remoteName: string;
  branchName: string;
}

/**
 * Split a remote-tracking ref name (e.g. "origin/feature/x") into remote name
 * and branch name at the first "/" boundary.
 */
export function parseRemoteRef(refName: string): ParsedRemoteRef {
  const slashIndex = refName.indexOf("/");
  if (slashIndex <= 0) {
    return { remoteName: "", branchName: refName };
  }
  return {
    remoteName: refName.substring(0, slashIndex),
    branchName: refName.substring(slashIndex + 1)
  };
}

export function showPushRemoteDialog(
  repo: string,
  operationId: string,
  remotes: string[],
  defaultRemote: string
): void {
  showSelectDialog(
    t("push.selectRemote"),
    defaultRemote,
    remotes.map((remoteName) => ({ name: remoteName, value: remoteName })),
    t("push.selectRemoteAction"),
    (selectedRemote) => {
      sendMessage({
        command: "push",
        repo: repo,
        operationId: operationId,
        selectedRemote: selectedRemote
      });
    },
    null
  );
}

// Only the latest Push Tag lookup may open a dialog; a reply is matched against this key.
let pendingPushTagLookup: RequestGetPushTagRemotes | null = null;

function requestPushTagRemotes(repo: string, tagName: string): void {
  pendingPushTagLookup = {
    command: "getPushTagRemotes",
    repo: repo,
    tagName: tagName,
    requestId: crypto.randomUUID()
  };
  sendMessage(pendingPushTagLookup);
}

export function clearPendingPushTagLookup(): void {
  pendingPushTagLookup = null;
}

export function receivePushTagRemotes(msg: ResponseGetPushTagRemotes): void {
  const pending = pendingPushTagLookup;
  if (
    pending === null ||
    msg.requestId !== pending.requestId ||
    msg.repo !== pending.repo ||
    msg.tagName !== pending.tagName
  ) {
    return;
  }
  pendingPushTagLookup = null;
  // Another dialog is open, so this attempt ends without replacing it.
  if (isDialogActive()) return;
  const { repo, tagName } = pending;
  if (msg.remotes === null) {
    showErrorDialog(t("error.pushTag"), t("pushTag.lookupFailed"), null);
  } else if (msg.remotes.length === 0) {
    showErrorDialog(t("error.pushTag"), t("error.pushNoRemotes"), null);
  } else if (msg.remotes.length === 1) {
    showPushTagConfirmationDialog(repo, tagName, msg.remotes[0]);
  } else {
    showPushTagRemoteDialog(repo, tagName, msg.remotes);
  }
}

function showPushTagPromptError(): void {
  showErrorDialog(
    t("Push Tag"),
    t("Cannot display the tag and destination. Nothing was pushed."),
    null
  );
}

function showPushTagConfirmationDialog(repo: string, tagName: string, remote: string): void {
  if (!hasMessage("pushTag.confirm", "{0}", "{1}")) return showPushTagPromptError();
  showConfirmationDialog(
    t(
      "pushTag.confirm",
      `<b><i>${escapeHtml(tagName)}</i></b>`,
      `<b><i>${escapeHtml(remote)}</i></b>`
    ),
    () => {
      sendMessage({ command: "pushTag", repo: repo, tagName: tagName, selectedRemote: remote });
    },
    null
  );
}

// No remote is preselected: the action stays disabled until the user picks one of the
// offered names, and the placeholder disables it again.
function showPushTagRemoteDialog(repo: string, tagName: string, remotes: string[]): void {
  if (!hasMessage("pushTag.choose", "{0}")) return showPushTagPromptError();
  const isOffered = (value: string) => value !== "" && remotes.includes(value);
  showFormDialog(
    t("pushTag.choose", `<b><i>${escapeHtml(tagName)}</i></b>`),
    [
      {
        type: "select",
        name: "",
        options: [
          { name: t("pushTag.placeholder"), value: "" },
          ...remotes.map((remote) => ({ name: remote, value: remote }))
        ],
        default: ""
      }
    ],
    t("push.selectRemoteAction"),
    (values) => {
      const selectedRemote = values[0];
      if (!isOffered(selectedRemote)) return;
      sendMessage({
        command: "pushTag",
        repo: repo,
        tagName: tagName,
        selectedRemote: selectedRemote
      });
    },
    null,
    (dialogEl) => {
      const select = dialogEl.querySelector<HTMLSelectElement>("#dialogInput0");
      const action = dialogEl.querySelector<HTMLButtonElement>("#dialogAction");
      if (select === null || action === null) return;
      const syncAction = () => {
        action.disabled = !isOffered(select.value);
      };
      syncAction();
      select.addEventListener("input", syncAction);
      select.addEventListener("change", syncAction);
    }
  );
}

/** Submenu order for a branch target. */
const BRANCH_PATH_MODES: readonly BranchPathMode[] = [
  PathHighlightMode.AllAncestors,
  PathHighlightMode.FirstParent
];

function buildHighlightPathSubmenu(
  onHighlight: (mode: BranchPathMode) => void
): ContextMenuSubmenu {
  return {
    title: t("pathHighlight.menu"),
    submenu: BRANCH_PATH_MODES.map((mode) => ({ title: t(mode), onClick: () => onHighlight(mode) }))
  };
}

function buildMergeBranchMenuItem(
  repo: string,
  refName: string,
  sourceElem: HTMLElement
): ContextMenuItem {
  return buildMergeMenuItem(
    repo,
    "ref.mergeBranch",
    () =>
      t(
        "Are you sure you want to merge branch {0} into the current branch?",
        `<b><i>${escapeHtml(refName)}</i></b>`
      ),
    (options) => ({ command: "mergeBranch", repo: repo, branchName: refName, ...options }),
    sourceElem
  );
}

function buildWorktreeWarning(
  worktreeInfo: { path: string; isMainWorktree: boolean } | null | undefined
): string {
  if (worktreeInfo === null || worktreeInfo === undefined) return "";
  return `<br><span class="dialogWarning">${svgIcons.alert} ${t("This branch has an active worktree at {0}. Force deleting will orphan the worktree directory (detached HEAD).", `<b>${escapeHtml(worktreeInfo.path)}</b>`)}</span>`;
}

export function showCreateWorktreeDialog(
  repo: string,
  branchName: string,
  sourceElem: HTMLElement | null = null
): void {
  showFormDialog(
    t("Create worktree for branch {0}:", `<b><i>${escapeHtml(branchName)}</i></b>`),
    [
      {
        type: "text",
        name: t("Path: "),
        default: suggestedWorktreePath(repo, branchName),
        placeholder: null
      },
      {
        type: "checkbox",
        name: t("Open Terminal"),
        value: viewState.dialogDefaults.createWorktree.openTerminal
      }
    ],
    t("Create Worktree"),
    (values) => {
      recordRecentAction(repo, "ref.createWorktree");
      sendMessage({
        command: "createWorktree",
        repo: repo,
        path: values[0],
        branchName: branchName,
        openTerminal: values[1] === "checked"
      });
    },
    sourceElem
  );
}

export function showDeleteBranchDialog(
  repo: string,
  refName: string,
  remotes: string[],
  worktreeInfo?: { path: string; isMainWorktree: boolean } | null
): void {
  const worktreeWarning = buildWorktreeWarning(worktreeInfo);
  const message = t(
    "Are you sure you want to delete the branch {0}?{1}",
    `<b><i>${escapeHtml(refName)}</i></b>`,
    worktreeWarning
  );
  const hasRemotes = remotes.length > 0;
  if (hasRemotes) {
    showFormDialog(
      message,
      [
        { type: "checkbox", name: t("Force Delete"), value: false },
        {
          type: "checkbox",
          name: t("Delete this branch on the remote"),
          value: false
        }
      ],
      t("Delete Branch"),
      (values) => {
        recordRecentAction(repo, "ref.deleteBranch");
        sendMessage({
          command: "deleteBranch",
          repo: repo,
          branchName: refName,
          forceDelete: values[0] === "checked",
          deleteOnRemotes: values[1] === "checked" ? remotes : []
        });
      },
      null
    );
  } else {
    showCheckboxDialog(
      message,
      t("Force Delete"),
      false,
      t("Delete Branch"),
      (forceDelete) => {
        recordRecentAction(repo, "ref.deleteBranch");
        sendMessage({
          command: "deleteBranch",
          repo: repo,
          branchName: refName,
          forceDelete: forceDelete,
          deleteOnRemotes: []
        });
      },
      null
    );
  }
}

export function buildRefContextMenuItems(
  repo: string,
  refName: string,
  sourceElem: HTMLElement,
  isRemoteCombined: boolean,
  gitBranchHead: string | null,
  remotes?: string[],
  worktreeInfo?: { path: string; isMainWorktree: boolean } | null,
  onHighlight?: (mode: BranchPathMode) => void
): ContextMenuElement[] {
  let menu: ContextMenuElement[];
  let copyType: string;
  const isTag = sourceElem.classList.contains("tag");
  if (isTag) {
    menu = [
      {
        title: `${t("Delete Tag")}${ELLIPSIS}`,
        onClick: () => {
          showConfirmationDialog(
            t(
              "Are you sure you want to delete the tag {0}?",
              `<b><i>${escapeHtml(refName)}</i></b>`
            ),
            () => {
              sendMessage({ command: "deleteTag", repo: repo, tagName: refName });
            },
            null
          );
        }
      },
      {
        title: `${t("Push Tag")}${ELLIPSIS}`,
        onClick: () => requestPushTagRemotes(repo, refName)
      }
    ];
    copyType = "Tag Name";
  } else if (isRemoteCombined || sourceElem.classList.contains("remote")) {
    const parsed = parseRemoteRef(refName);
    const deleteRemoteBranchItem: ContextMenuItem = {
      title: `${t("Delete Remote Branch")}${ELLIPSIS}`,
      recentActionId: "ref.deleteRemoteBranch",
      onClick: () => {
        showConfirmationDialog(
          t(
            "Are you sure you want to delete the remote branch {0}?",
            `<b><i>${escapeHtml(refName)}</i></b>`
          ),
          () => {
            recordRecentAction(repo, "ref.deleteRemoteBranch");
            sendMessage({
              command: "deleteRemoteBranch",
              repo: repo,
              remoteName: parsed.remoteName,
              branchName: parsed.branchName
            });
          },
          null
        );
      }
    };
    menu = [
      {
        title: `${t("Checkout Branch")}${ELLIPSIS}`,
        recentActionId: "ref.checkoutBranch",
        onClick: () => checkoutBranchAction(repo, sourceElem, refName, isRemoteCombined, true)
      },
      buildMergeBranchMenuItem(repo, refName, sourceElem),
      null,
      {
        title: t("context.more"),
        submenu: [deleteRemoteBranchItem]
      }
    ];
    copyType = "Branch Name";
  } else {
    const renameBranchItem: ContextMenuItem = {
      title: `${t("Rename Branch")}${ELLIPSIS}`,
      onClick: () => {
        const renameWorktreeWarning =
          worktreeInfo !== null && worktreeInfo !== undefined
            ? `<br><span class="dialogWarning">${svgIcons.alert} ${t("This branch has an active worktree at {0}. Renaming will not update the worktree directory name.", `<b>${escapeHtml(worktreeInfo.path)}</b>`)}</span>`
            : "";
        showFormDialog(
          t(
            "Enter the new name for branch {0}:{1}",
            `<b><i>${escapeHtml(refName)}</i></b>`,
            renameWorktreeWarning
          ),
          [
            { type: "text-ref", name: "", default: refName },
            { type: "checkbox", name: t("Update upstream tracking"), value: true }
          ],
          t("Rename Branch"),
          (values) => {
            sendMessage({
              command: "renameBranch",
              repo: repo,
              oldName: refName,
              newName: values[0],
              updateUpstream: values[1] === "checked"
            });
          },
          null
        );
      }
    };
    const worktreeItems: ContextMenuItem[] =
      worktreeInfo === null || worktreeInfo === undefined
        ? []
        : buildWorktreeActionItems(repo, worktreeInfo.path, refName);

    const createWorktreeItem: ContextMenuItem | null =
      worktreeInfo === null || worktreeInfo === undefined
        ? {
            title: `${t("Create Worktree")}${ELLIPSIS}`,
            recentActionId: "ref.createWorktree",
            onClick: () => showCreateWorktreeDialog(repo, refName, sourceElem)
          }
        : null;

    const resolvedRemotes = Array.isArray(remotes) && remotes.length > 0 ? remotes : [];
    const deleteBranchItem: ContextMenuItem = {
      title: `${t("Delete Branch")}${ELLIPSIS}`,
      recentActionId: "ref.deleteBranch",
      onClick: () => showDeleteBranchDialog(repo, refName, resolvedRemotes, worktreeInfo)
    };
    const rebaseBranchItem: ContextMenuItem = {
      title: `${t("Rebase current branch on Branch")}${ELLIPSIS}`,
      onClick: () => {
        showConfirmationDialog(
          t(
            "Are you sure you want to rebase the current branch on {0}?",
            `<b><i>${escapeHtml(refName)}</i></b>`
          ),
          () => {
            sendMessage({
              command: "rebaseBranch",
              repo: repo,
              branchName: refName
            });
          },
          null
        );
      }
    };
    const removeWorktreeItem: ContextMenuItem | null =
      worktreeInfo !== null && worktreeInfo !== undefined && !worktreeInfo.isMainWorktree
        ? {
            title: `${t("Remove Worktree")}${ELLIPSIS}`,
            recentActionId: "ref.removeWorktree",
            onClick: () => {
              showFormDialog(
                t(
                  "Are you sure you want to remove the worktree for branch {0} at {1}?",
                  `'${escapeHtml(refName)}'`,
                  `'${escapeHtml(worktreeInfo.path)}'`
                ),
                [
                  {
                    type: "checkbox",
                    name: t("Also delete branch {0} (git branch -d)", `'${refName}'`),
                    value: viewState.dialogDefaults.removeWorktree.deleteBranch,
                    info: t("Uses safe delete — unmerged branches will not be deleted.")
                  }
                ],
                t("Remove"),
                (values) => {
                  recordRecentAction(repo, "ref.removeWorktree");
                  sendMessage({
                    command: "removeWorktree",
                    repo: repo,
                    worktreePath: worktreeInfo.path,
                    branchName: refName,
                    deleteBranch: values[0] === "checked"
                  });
                },
                sourceElem
              );
            }
          }
        : null;

    if (gitBranchHead === refName) {
      const baseMenu: ContextMenuElement[] = [
        {
          title: t("Pull"),
          recentActionId: "ref.pull",
          onClick: () => {
            showConfirmationDialog(
              t("Are you sure you want to pull into {0}?", `<b><i>${escapeHtml(refName)}</i></b>`),
              () => {
                recordRecentAction(repo, "ref.pull");
                sendMessage({ command: "pull", repo: repo });
              },
              null
            );
          }
        },
        {
          title: t("Push"),
          recentActionId: "ref.push",
          onClick: () => {
            showConfirmationDialog(
              t("Are you sure you want to push {0}?", `<b><i>${escapeHtml(refName)}</i></b>`),
              () => {
                recordRecentAction(repo, "ref.push");
                sendMessage({
                  command: "push",
                  repo: repo,
                  operationId: crypto.randomUUID(),
                  selectedRemote: null
                });
              },
              null
            );
          }
        }
      ];

      menu =
        worktreeItems.length === 0
          ? [...baseMenu, null, { title: t("context.more"), submenu: [renameBranchItem] }]
          : [
              ...baseMenu,
              null,
              ...worktreeItems,
              null,
              { title: t("context.more"), submenu: [renameBranchItem] }
            ];
    } else {
      const localBaseMenu: ContextMenuElement[] = [
        {
          title: t("Checkout Branch"),
          recentActionId: "ref.checkoutBranch",
          onClick: () => checkoutBranchAction(repo, sourceElem, refName, undefined, true)
        },
        buildMergeBranchMenuItem(repo, refName, sourceElem),
        rebaseBranchItem
      ];
      const moreSubmenuItems: ContextMenuElement[] = [
        renameBranchItem,
        deleteBranchItem,
        ...(removeWorktreeItem === null ? [] : [removeWorktreeItem])
      ];

      if (createWorktreeItem !== null) {
        menu = [
          ...localBaseMenu,
          null,
          createWorktreeItem,
          null,
          { title: t("context.more"), submenu: moreSubmenuItems }
        ];
      } else {
        menu = [
          ...localBaseMenu,
          null,
          ...worktreeItems,
          null,
          { title: t("context.more"), submenu: moreSubmenuItems }
        ];
      }
    }

    copyType = "Branch Name";
  }
  if (onHighlight !== undefined && !isTag) {
    menu.push(buildHighlightPathSubmenu(onHighlight));
  }
  menu.push(null, {
    title: t("context.copyToClipboard", t(copyType)),
    onClick: () => {
      sendMessage({ command: "copyToClipboard", type: copyType, data: refName });
    }
  });
  return menu;
}

export function checkoutBranchAction(
  repo: string,
  sourceElem: HTMLElement,
  refName: string,
  isRemoteCombined?: boolean,
  recordAction = false
) {
  if (!isRemoteCombined && sourceElem.classList.contains("head")) {
    if (recordAction) {
      recordRecentAction(repo, "ref.checkoutBranch");
    }
    sendMessage({
      command: "checkoutBranch",
      repo: repo,
      branchName: refName,
      remoteBranch: null
    });
  } else if (isRemoteCombined || sourceElem.classList.contains("remote")) {
    const parsed = parseRemoteRef(refName);
    const defaultBranchName = parsed.branchName || refName;
    showRefInputDialog(
      t(
        "Enter the local branch name for checking out {0}. If a branch with the same name already exists, the selected remote branch will be pulled after checkout:",
        `<b><i>${escapeHtml(refName)}</i></b>`
      ),
      defaultBranchName,
      t("Checkout Branch"),
      (newBranch) => {
        if (recordAction) {
          recordRecentAction(repo, "ref.checkoutBranch");
        }
        sendMessage({
          command: "checkoutBranch",
          repo: repo,
          branchName: newBranch,
          remoteBranch: parsed
        });
      },
      null
    );
  }
}
