// @vitest-environment jsdom
// @see docs/testing/perspectives/web/main-test/10-file-history-02.md
import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EntryKey, GitCommitNode, ProbeResult, RequestMessage } from "../../src/types";
import { vscode } from "../../web/utils";
import { dispatchHostMessage as dispatch, mountTestGraphDocument } from "./setup";

const repo = "/repo",
  other = "/other",
  filename = "src/format.ts";
const messages = JSON.parse(readFileSync("l10n/web/web.l10n.en.json", "utf8"));
const row = (hash: string, extra: Partial<GitCommitNode> = {}): GitCommitNode => ({
  hash,
  parentHashes: [],
  author: "Bob",
  email: "b@e",
  message: hash,
  date: 1,
  refs: [],
  stash: null,
  ...extra
});
const entries = (...hashes: string[]) =>
  hashes.map((hash) => ({
    hash,
    parentHashes: [],
    type: "M" as const,
    historicalPath: hash === "old" ? "before.ts" : filename,
    oldFilePath: filename,
    newFilePath: filename,
    isMerge: false
  }));
const baseRows = [row("readme"), row("base"), row("old")],
  newRows = [row("pin"), row("readme"), row("winner"), row("base"), row("old")];
const ids = (rows: GitCommitNode[]) => rows.map((row) => row.hash);
const elem = (id: string) => document.getElementById(id) as HTMLElement;
const mounted = (hash: string) =>
  document.querySelector<HTMLElement>(`tr.commit[data-hash="${hash}"]`);
const mountedHashes = () =>
  Array.from(document.querySelectorAll<HTMLElement>("tr.commit"), (e) => e.dataset.hash);
const cursor = () => document.querySelector<HTMLElement>("tr.fileHistoryCurrent")?.dataset.hash;
const state = () => vi.mocked(vscode.setState).mock.lastCall![0] as WebViewState;
const posts = <T extends RequestMessage["command"]>(command: T) =>
  vi
    .mocked(vscode.postMessage)
    .mock.calls.map(([msg]) => msg as RequestMessage)
    .filter((m): m is Extract<RequestMessage, { command: T }> => m.command === command);
function last<T extends RequestMessage["command"]>(cmd: T) {
  const msg = posts(cmd).at(-1);
  if (!msg) throw new Error(`Expected posted ${cmd}`);
  return msg;
}
let documentCount = 0,
  attempt = 0,
  viewId = "";
const layoutHeight = Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight")!.get!;
async function boot(saved: WebViewState | null = null, autoLoad = false) {
  vi.resetModules();
  vi.mocked(acquireVsCodeApi).mockReturnValue(vscode);
  vi.mocked(vscode.getState).mockReturnValueOnce(saved);
  viewId = `view-${++documentCount}`;
  mountTestGraphDocument(viewId, repo, other, { loadMoreCommitsAutomatically: autoLoad });
  globalThis.webviewMessages = messages;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
  await import("../../web/main");
  expect(last("fileHistoryViewReady").viewId).toBe(viewId);
}
function branches() {
  const req = last("loadBranches");
  dispatch({
    command: "loadBranches",
    requestId: req.requestId,
    branches: ["main", "side"],
    head: "main",
    isRepo: true,
    hard: req.hard
  });
}
function graph(rows = baseRows, extra: Record<string, unknown> = {}) {
  const req = last("loadCommits");
  dispatch({
    command: "loadCommits",
    requestId: req.requestId,
    hard: req.hard,
    commits: rows,
    authors: ["Alice", "Bob"],
    head: rows[0]?.hash ?? null,
    moreCommitsAvailable: true,
    history: {
      kind: "verified",
      snapshot: "refs",
      hashes: ids(rows),
      requestedCount: req.maxCommits
    },
    fileRowEvidence: { kind: "verified", snapshot: "row-evidence" },
    ...extra
  });
}
function refresh(rows = baseRows, extra: Record<string, unknown> = {}) {
  dispatch({ command: "refresh" });
  branches();
  graph(rows, extra);
}
function begin(
  options: {
    filePath?: string;
    branchRef?: string | null;
    refresh?: true;
    target?: string;
    focusGraph?: boolean;
  } = {}
) {
  const key: EntryKey = {
    repo: options.target ?? repo,
    viewId,
    originHash: "tip",
    invocationId: `launch-${++attempt}`
  };
  dispatch({ command: "armWorktreeHistory", viewId, invocationId: key.invocationId });
  dispatch({
    command: "beginWorktreeHistory",
    ...key,
    file: {
      repo: key.repo,
      originHash: key.originHash,
      filePath: options.filePath ?? filename,
      branchRef: options.branchRef === undefined ? "refs/heads/main" : options.branchRef
    },
    refresh: options.refresh,
    focusGraph: options.focusGraph
  });
  return key;
}
function walk(key: EntryKey, values: ReturnType<typeof entries> | null) {
  dispatch({ command: "worktreeHistoryEntries", ...key, entries: values });
}
function probeReply(key: EntryKey, result: ProbeResult) {
  const probe = last("probeWorktreeHistory");
  dispatch({ command: "worktreeHistoryProbe", ...key, serial: probe.serial, result });
}
function found(key: EntryKey, position: number | null, hash = "winner") {
  const query = last("probeWorktreeHistory").input.query;
  probeReply(key, { kind: "found", hash, query, proofId: "proof", position });
}
function stage(key: EntryKey, rows = newRows, kind = "ready") {
  const req = last("applyWorktreeHistory");
  const result =
    kind === "ready"
      ? {
          kind,
          load: {
            command: "loadCommits",
            hard: true,
            commits: rows,
            authors: ["Bob", "Alice"],
            head: rows[0]?.hash,
            moreCommitsAvailable: true,
            history: {
              kind: "verified",
              hashes: ids(rows),
              snapshot: "staged",
              requestedCount: req.depth
            },
            fileRowEvidence: { kind: "verified", snapshot: "staged-rows" }
          },
          branches: { branches: ["main", "side"], head: "main" }
        }
      : { kind };
  dispatch({
    command: "worktreeHistoryGraph",
    ...key,
    proofId: req.proofId,
    serial: req.serial,
    result
  });
}
function finish(key: EntryKey) {
  return posts("finishWorktreeHistory")
    .filter((m) => m.invocationId === key.invocationId)
    .map((m) => m.outcome);
}
function typeInFind(text: string): void {
  const input = elem("findInput") as HTMLInputElement;
  vi.useFakeTimers();
  try {
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    vi.runOnlyPendingTimers();
  } finally {
    vi.useRealTimers();
  }
}
function transfer(depth = 925, options: { branchRef?: string | null; filePath?: string } = {}) {
  const key = begin(options);
  walk(key, entries("winner", "pin", "old-name"));
  found(key, depth);
  return key;
}
function setFilter(id: "branchSelect" | "authorSelect", value: string, apply = true) {
  elem(id).querySelector<HTMLElement>(".dropdownCurrentValue")!.click();
  elem(id).querySelector<HTMLElement>(`[role=option][title="${value}"]`)!.click();
  if (apply) elem(id).querySelector<HTMLElement>(".dropdownHint button")!.click();
  else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
}
function remote() {
  (elem("showRemoteBranchesCheckbox") as HTMLInputElement).click();
}
function filtered() {
  remote();
  branches();
  graph();
  setFilter("branchSelect", "main");
  graph();
  setFilter("authorSelect", "Bob");
  graph();
}
function detail(hash: string) {
  return {
    hash,
    parents: [],
    author: "Bob",
    email: "b@e",
    date: 1,
    committer: "Bob",
    committerEmail: "b@e",
    body: `details of ${hash}`,
    fileChanges: [
      { type: "M", newFilePath: "b.txt", oldFilePath: "b.txt", additions: 1, deletions: 0 }
    ]
  };
}
function open(hash: string, pending = false) {
  mounted(hash)!.click();
  if (!pending) dispatch({ command: "commitDetails", commitDetails: detail(hash) });
}
function compare(pending = false) {
  open("base");
  mounted("old")!.dispatchEvent(new MouseEvent("click", { ctrlKey: true, bubbles: true }));
  if (!pending)
    dispatch({
      command: "compareCommits",
      fromHash: "old",
      toHash: "base",
      fileChanges: detail("base").fileChanges
    });
}
function exit() {
  elem("fileHistoryExit").click();
}
const restore = (rows = baseRows) => {
  branches();
  graph(rows);
};
function fullTemp() {
  const key = begin({ branchRef: null });
  walk(key, entries("winner", "pin"));
  probeReply(key, { kind: "end" });
  found(key, null);
  elem("dialogAction").click();
  stage(key);
  expect(finish(key)).toEqual(["selected"]);
  return key;
}

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.mocked(vscode.postMessage).mockClear();
  vi.mocked(vscode.setState).mockClear();
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
    this: HTMLElement
  ) {
    if (this.id === "scrollContainer") return 144;
    if (this.id === "tableColHeaders") return 11;
    if (this.tagName === "TABLE") return 12 + 24 * this.querySelectorAll("tr.commit").length;
    return layoutHeight.call(this);
  });
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
    this: HTMLElement
  ) {
    return this.matches("tr.commit") ? 12 + Number(this.dataset.id) * 24 : 0;
  });
  await boot();
  branches();
  graph();
});
describe("file menu entry on the displayed graph", () => {
  // Case: TC-813
  it("does not restore rows from a different branch filter after a failed log", () => {
    setFilter("branchSelect", "side");
    graph([], {
      logIncomplete: true,
      history: { kind: "unavailable" },
      fileRowEvidence: { kind: "unavailable" }
    });
    expect(mountedHashes()).toEqual([]);
    expect(elem("statusNotice").textContent).toBe(messages["fileHistory.restoreFailed"]);
    refresh([row("side-only")]);
    expect(mountedHashes()).toEqual(["side-only"]);
    expect(elem("statusNotice").textContent).not.toBe(messages["fileHistory.restoreFailed"]);
  });

  // Case: TC-851
  it("ends a cold repository load with a retryable error when Git cannot confirm the checkout", async () => {
    await boot();
    const request = last("loadBranches");
    const reads = posts("loadCommits").length;
    expect(elem("loadingHeader")).not.toBeNull();
    dispatch({ ...request, branches: [], head: null, error: true, isRepo: false });
    expect(last("loadRepos")).toMatchObject({ check: true });
    dispatch({ command: "loadRepos", repos: state().gitRepos, lastActiveRepo: repo });
    expect(elem("loadingHeader")).toBeNull();
    expect(elem("statusNotice").textContent).toBe(messages["error.loadRepository"]);
    expect(state().currentRepo).toBe(repo);
    expect(posts("loadCommits")).toHaveLength(reads);
    elem("refreshBtn").click();
    restore();
    expect(mountedHashes()).toEqual(ids(baseRows));
    expect(elem("statusNotice").textContent).not.toBe(messages["error.loadRepository"]);
  });

  // Case: TC-851
  it("applies fresh ordinary commits when only the working-tree status is unavailable", () => {
    open("old");
    const rows = [row("new-tip"), ...baseRows];
    refresh(rows, { workingTreeStatusUnavailable: true });
    expect(mountedHashes()).toEqual(ids(rows));
    expect(state().expandedCommit?.hash).toBe("old");
    expect(elem("statusNotice").textContent).toBe(messages["fileHistory.restoreStatusFailed"]);
    refresh(rows);
    expect(mounted("new-tip")).not.toBeNull();
    expect(elem("statusNotice").textContent).not.toBe(messages["fileHistory.restoreStatusFailed"]);
  });

  // Case: TC-857
  it.each(["direct", "retry"])(
    "opens Find on readable commits with unavailable status after a %s Exit",
    (mode) => {
      const key = begin();
      walk(key, entries("base"));
      if (mode === "retry") {
        exit();
        branches();
        graph(baseRows, { workingTreeStatusUnavailable: true });
      }
      elem("searchBtn").click();
      branches();
      graph(baseRows, { workingTreeStatusUnavailable: true });
      expect(document.activeElement).toBe(elem("findInput"));
      typeInFind("old");
      expect(elem("findPosition").textContent).toBe("1 of 1");
    }
  );

  // Case: TC-858
  it.each(["historical", "worktree"])(
    "refreshes committed rows in %s history when only status fails",
    (mode) => {
      if (mode === "historical") {
        open("old");
        elem("commitDetails").querySelector<HTMLElement>(".highlightFileHistory")!.click();
        dispatch({ ...last("fileHistory"), entries: entries("old") });
      } else {
        const key = begin();
        walk(key, entries("old"));
      }
      const rows = [row("tip"), ...baseRows];
      refresh(rows, { workingTreeStatusUnavailable: true });
      expect(mountedHashes()).toEqual(ids(rows));
      expect(cursor()).toBe("old");
      expect(elem("statusNotice").textContent).toBe(messages["fileHistory.restoreStatusFailed"]);
      refresh(rows);
      expect(cursor()).toBe("old");
    }
  );

  // Case: TC-858
  it("keeps watcher and manual refresh working after commit-anchored history takes over a partial return", () => {
    compare();
    stage(transfer());
    exit();
    branches();
    graph(baseRows, { workingTreeStatusUnavailable: true });
    open("old");
    elem("commitDetails").querySelector<HTMLElement>(".highlightFileHistory")!.click();
    dispatch({ ...last("fileHistory"), entries: entries("old") });
    expect(elem("fileHistoryPath").textContent).toContain("b.txt");
    let reads = posts("loadCommits").length;
    refresh([row("watcher-tip"), ...baseRows]);
    expect(posts("loadCommits")).toHaveLength(reads + 1);
    expect(mounted("watcher-tip")).not.toBeNull();
    exit();
    reads = posts("loadCommits").length;
    elem("refreshBtn").click();
    branches();
    expect(posts("loadCommits")).toHaveLength(reads + 1);
    const latest = [row("manual-tip"), ...baseRows];
    graph(latest);
    expect(mountedHashes()).toEqual(ids(latest));
  });

  // Case: TC-858
  it.each([false, true])(
    "keeps the latest selection across a second file command during recovery, edited %s",
    (edited) => {
      compare();
      stage(transfer());
      exit();
      branches();
      graph(baseRows, { workingTreeStatusUnavailable: true });
      if (edited) open("old");
      const second = begin({ filePath: "second.txt" });
      branches();
      graph();
      walk(second, entries("old"));
      expect(finish(second)).toEqual(["selected"]);
      exit();
      restore();
      expect(state().expandedCommit).toMatchObject(
        edited ? { hash: "old", compareWithHash: null } : { hash: "base", compareWithHash: "old" }
      );
      expect(elem("commitDetails")).not.toBeNull();
    }
  );

  // Case: TC-851
  it("preserves detached details during the first retained-panel entry when the worktree list fails", () => {
    const rows = [row("detached"), ...baseRows];
    const metadata = {
      head: "readme",
      history: { kind: "verified", snapshot: "refs", hashes: ids(baseRows), requestedCount: 300 }
    };
    refresh(rows, metadata);
    open("detached");
    const key = begin({ refresh: true });
    branches();
    graph(baseRows, {
      ...metadata,
      fileRowEvidence: { kind: "unavailable" },
      supplementalRowsComplete: false
    });
    walk(key, entries("unloaded"));
    expect(finish(key)).toEqual(["cancelled"]);
    expect(mounted("detached")).not.toBeNull();
    refresh(rows, metadata);
    expect(elem("commitDetails").textContent).toContain("details of detached");
    expect(state().expandedCommit?.hash).toBe("detached");
  });

  // Case: TC-858
  it.each(["button", "Escape"])(
    "preserves an explicit close via %s after repeated status failures",
    (method) => {
      open("base");
      stage(transfer());
      exit();
      branches();
      graph(baseRows, { workingTreeStatusUnavailable: true });
      open("old");
      refresh(baseRows, { workingTreeStatusUnavailable: true });
      if (method === "button") elem("commitDetailsClose").click();
      else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(state().expandedCommit).toBeNull();
      refresh();
      expect(state().expandedCommit).toBeNull();
      expect(elem("commitDetails")).toBeNull();
    }
  );

  // Case: TC-858
  it("retains both comparison endpoints while repository existence is unknown", () => {
    compare();
    stage(transfer());
    exit();
    dispatch({ ...last("loadBranches"), branches: [], head: null, error: true, isRepo: false });
    expect(last("loadRepos")).toMatchObject({ check: true });
    expect(state().expandedCommit).toMatchObject({ hash: "base", compareWithHash: "old" });
    dispatch({ command: "loadRepos", repos: state().gitRepos, lastActiveRepo: repo });
    refresh();
    expect(state().expandedCommit).toMatchObject({ hash: "base", compareWithHash: "old" });
    expect(elem("commitDetails")).not.toBeNull();
  });

  // Case: TC-853
  it.each(["select", "fail", "revoke"])(
    "lets a newer walk %s when the older file loses its cursor",
    async (outcome) => {
      const a = begin();
      walk(a, entries("base"));
      const b = begin({ filePath: "b.txt", refresh: true });
      branches();
      graph([row("new"), row("old")]);
      expect(last("worktreeHistoryApplied")).toMatchObject(b);
      await Promise.resolve();
      expect(posts("worktreeHistoryViewAction")).not.toContainEqual(
        expect.objectContaining({ action: "interrupt", invocationId: b.invocationId })
      );
      if (outcome === "revoke") dispatch({ command: "revokeWorktreeHistory", ...b });
      else walk(b, outcome === "select" ? entries("old") : null);
      await Promise.resolve();
      if (outcome === "select") {
        expect(finish(b)).toEqual(["selected"]);
        expect(cursor()).toBe("old");
      } else {
        expect(posts("worktreeHistoryViewAction")).toContainEqual(
          expect.objectContaining({ action: "leave", invocationId: a.invocationId })
        );
        restore();
        expect(mountedHashes()).toEqual(ids(baseRows));
      }
    }
  );

  // Case: TC-857
  it("opens Find after Exit when the base graph is readable but snapshots remain unavailable", () => {
    const metadata = {
      history: { kind: "unavailable" },
      fileRowEvidence: { kind: "unavailable" },
      supplementalRowsComplete: true
    };
    refresh(baseRows, metadata);
    const a = begin();
    walk(a, entries("base"));
    expect(finish(a)).toEqual(["selected"]);
    elem("searchBtn").click();
    branches();
    graph(baseRows, metadata);
    expect(document.activeElement).toBe(elem("findInput"));
    expect(mounted("base")).not.toBeNull();
  });

  // Case: TC-851
  it("skips an undecorated stash alias and selects the first positively eligible row", () => {
    refresh([row("stash-alias", { fileHistoryIneligible: true }), ...baseRows], {
      fileRowEvidence: { kind: "unavailable" }
    });
    const key = begin();
    walk(key, entries("stash-alias", "base"));
    expect(finish(key)).toEqual(["selected"]);
    expect(cursor()).toBe("base");
  });

  // Case: TC-851
  it("keeps newer details after the interrupted entry receives an incomplete log", () => {
    open("base");
    const key = begin({ refresh: true });
    branches();
    open("old");
    expect(last("worktreeHistoryViewAction")).toMatchObject({
      invocationId: key.invocationId,
      action: "interrupt"
    });
    graph([], {
      logIncomplete: true,
      history: { kind: "unavailable" },
      moreCommitsAvailable: false
    });
    expect(mountedHashes()).toEqual(ids(baseRows));
    expect(state().expandedCommit?.hash).toBe("old");
    refresh();
    expect(elem("commitDetails").textContent).toContain("details of old");
  });

  // Case: TC-858
  it.each([true, false])(
    "rechecks a missing detached row before resolving its details, present %s",
    (present) => {
      const pin = row("detached"),
        full = [pin, ...baseRows];
      const metadata = {
        head: "readme",
        history: { kind: "verified", snapshot: "refs", hashes: ids(baseRows), requestedCount: 300 }
      };
      refresh(full, metadata);
      open(pin.hash);
      stage(transfer(), [pin, ...newRows]);
      exit();
      branches();
      graph(baseRows, { ...metadata, fileRowEvidence: { kind: "unavailable" } });
      expect(state().expandedCommit?.hash).toBe(pin.hash);
      expect(elem("statusNotice").textContent).toBe(messages["fileHistory.restoreFailed"]);
      refresh(present ? full : baseRows, metadata);
      expect(state().expandedCommit?.hash ?? null).toBe(present ? pin.hash : null);
      expect(elem("commitDetails") !== null).toBe(present);
    }
  );

  // Case: TC-857
  it("opens Find by retrying an idle Exit without waiting for a watcher", () => {
    stage(transfer());
    exit();
    branches();
    graph(baseRows, { workingTreeStatusUnavailable: true });
    const previous = posts("loadBranches").length;
    elem("searchBtn").click();
    elem("searchBtn").click();
    expect(posts("loadBranches")).toHaveLength(previous + 1);
    branches();
    graph();
    expect(document.activeElement).toBe(elem("findInput"));
  });

  // Case: TC-858
  it("keeps a newer scroll position without discarding the original comparison on retry", () => {
    const rows = [...baseRows, ...Array.from({ length: 40 }, (_, i) => row(`older-${i}`))];
    refresh(rows);
    compare();
    const scroll = elem("scrollContainer");
    scroll.scrollTop = 210;
    stage(transfer());
    exit();
    branches();
    graph(rows, { workingTreeStatusUnavailable: true });
    scroll.scrollTop = 450;
    scroll.dispatchEvent(new Event("scroll"));
    refresh(rows);
    expect(scroll.scrollTop).toBe(450);
    expect(state().expandedCommit).toMatchObject({ hash: "base", compareWithHash: "old" });
  });

  // Case: TC-839
  it.each(["loaded", "staged"])(
    "keeps the focused details button when a %s result arrives",
    (mode) => {
      open("base");
      mounted("base")!.focus();
      const key = begin({ focusGraph: true });
      if (mode === "staged") {
        walk(key, entries("winner"));
        found(key, 925);
      }
      const button = elem("commitDetailsClose");
      button.focus();
      if (mode === "loaded") walk(key, entries("old"));
      else stage(key);
      expect(last("worktreeHistoryViewAction")).toMatchObject({
        invocationId: key.invocationId,
        viewId,
        action: "interrupt"
      });
      expect(button.isConnected).toBe(true);
      expect(document.activeElement).toBe(button);
      expect(state().expandedCommit?.hash).toBe("base");
      expect(cursor()).toBeUndefined();
    }
  );

  // Case: TC-858
  it("re-reads details when a branch keeps a former stash reachable", () => {
    const metadata = {
      history: { kind: "verified", snapshot: "refs", hashes: ids(baseRows), requestedCount: 300 }
    };
    refresh(
      [
        baseRows[0],
        row("base", {
          stash: { selector: "refs/stash@{0}", baseHash: "old", untrackedFilesHash: "third" }
        }),
        baseRows[2]
      ],
      metadata
    );
    mounted("base")!.click();
    expect(last("commitDetails").isStash).toBe(true);
    const cached = detail("base");
    cached.fileChanges[0].newFilePath = "stash-only.txt";
    dispatch({ command: "commitDetails", commitDetails: cached });
    const key = begin();
    walk(key, entries("readme"));
    exit();
    branches();
    graph(baseRows, metadata);
    const current = last("commitDetails");
    expect(current).toMatchObject({
      commitHash: "base",
      isStash: false,
      searchKey: { viewId, repo }
    });
    dispatch({
      command: "commitDetails",
      searchKey: current.searchKey,
      commitDetails: detail("base")
    });
    expect(
      state().expandedCommit?.commitDetails?.fileChanges.map((file) => file.newFilePath)
    ).toEqual(["b.txt"]);
  });

  // Case: TC-858
  it.each([true, false])(
    "retries a failed Exit log before deciding whether both comparison endpoints survive (%s)",
    (survives) => {
      compare();
      elem("scrollContainer").scrollTop = 73;
      const target = state().rowTarget;
      stage(transfer());
      exit();
      branches();
      graph([], {
        logIncomplete: true,
        history: { kind: "unavailable" },
        moreCommitsAvailable: false
      });
      expect(elem("statusNotice").textContent).toBe(messages["fileHistory.restoreFailed"]);
      expect(state().expandedCommit).toMatchObject({ hash: "base", compareWithHash: "old" });
      expect(state().scrollTop).toBe(73);
      refresh(survives ? baseRows : [row("readme"), row("base")]);
      if (survives) {
        expect(state().expandedCommit).toMatchObject({ hash: "base", compareWithHash: "old" });
        expect(elem("commitDetails")).not.toBeNull();
        expect(state().rowTarget).toEqual(target);
        expect(elem("scrollContainer").scrollTop).toBe(73);
      } else expect(state().expandedCommit).toBeNull();
    }
  );

  // Case: TC-858
  it.each(["manual", "watcher"])(
    "keeps a newer details choice through a %s retry after a status failure",
    (refreshSource) => {
      open("base");
      stage(transfer());
      exit();
      branches();
      graph(baseRows, { workingTreeStatusUnavailable: true });
      if (refreshSource === "manual") elem("refreshBtn").click();
      open("old");
      expect(state().expandedCommit?.hash).toBe("old");
      if (refreshSource === "watcher") dispatch({ command: "refresh" });
      branches();
      graph();
      const current = last("commitDetails");
      expect(current).toMatchObject({ commitHash: "old", searchKey: { viewId, repo } });
      dispatch({
        command: "commitDetails",
        searchKey: current.searchKey,
        commitDetails: detail("old")
      });
      expect(elem("commitDetails").textContent).toContain("details of old");
      expect(state().rowTarget?.hash).toBe("old");
    }
  );

  // Case: TC-851
  it.each([false, true])(
    "preserves dirty details after a partial retained entry read, already revoked %s",
    (revoked) => {
      const dirty = [row("*", { parentHashes: ["readme"] }), ...baseRows];
      const metadata = {
        head: "readme",
        history: { kind: "verified", snapshot: "refs", hashes: ids(baseRows), requestedCount: 300 }
      };
      refresh(dirty, metadata);
      document.querySelector<HTMLElement>("tr.unsavedChanges")!.click();
      dispatch({ command: "commitDetails", commitDetails: detail("*") });
      const key = begin({ refresh: true });
      branches();
      if (revoked) dispatch({ command: "revokeWorktreeHistory", ...key });
      graph(baseRows, { ...metadata, workingTreeStatusUnavailable: true });
      walk(key, null);
      expect(
        posts("worktreeHistoryApplied").some((reply) => reply.invocationId === key.invocationId)
      ).toBe(false);
      expect(document.querySelector("tr.unsavedChanges")).not.toBeNull();
      expect(elem("commitDetails").textContent).toContain("b.txt");
      expect(state().expandedCommit?.commitDetails?.hash).toBe("*");
      refresh(dirty, metadata);
      expect(state().expandedCommit?.hash).toBe("*");
    }
  );

  // Case: TC-858
  it("retains the dirty base for a retry when Exit cannot read working-tree status", () => {
    const dirty = [
      row("*", { parentHashes: ["readme"], message: "Uncommitted Changes (1)" }),
      ...baseRows
    ];
    const metadata = {
      head: "readme",
      history: { kind: "verified", snapshot: "refs", hashes: ids(baseRows), requestedCount: 300 }
    };
    refresh(dirty, metadata);
    document.querySelector<HTMLElement>("tr.unsavedChanges")!.click();
    dispatch({ command: "commitDetails", commitDetails: detail("*") });
    const key = transfer();
    stage(key);
    exit();
    branches();
    graph(baseRows, { workingTreeStatusUnavailable: true });
    expect(elem("statusNotice").textContent).toMatch(/working-tree status/i);
    expect(state().commits).toEqual(dirty);
    expect(state().expandedCommit?.hash).toBe("*");
    expect(mountedHashes()).toEqual(ids(baseRows));
    refresh(dirty, metadata);
    expect(mountedHashes()).toEqual(ids(baseRows));
    expect(document.querySelector("tr.unsavedChanges")).not.toBeNull();
    expect(last("commitDetails")).toMatchObject({ commitHash: "*", searchKey: { viewId, repo } });
    expect(state().expandedCommit?.hash).toBe("*");
  });
  // Case: TC-862
  it.each(["loaded", "staged", "filters and depth"])(
    "hands an open Find to %s file history after selection",
    (mode) => {
      if (mode === "filters and depth") filtered();
      elem("searchBtn").click();
      typeInFind("readme");
      const key = begin({ refresh: true });
      branches();
      graph();
      expect(document.activeElement).toBe(elem("findInput"));
      if (mode === "loaded") walk(key, entries("base", "old"));
      else {
        walk(key, entries("pin", "winner"));
        if (mode === "filters and depth") {
          probeReply(key, { kind: "end" });
          found(key, 20001);
          expect(elem("dialog").textContent).toContain("filters");
          elem("dialogAction").click();
          expect(elem("dialog").textContent).toContain((20101).toLocaleString());
          elem("dialogAction").click();
          expect(document.activeElement).toBe(elem("findInput"));
        } else found(key, 925);
        expect(document.querySelector(".findWidget.active")).not.toBeNull();
        stage(key);
      }
      expect(finish(key)).toEqual(["selected"]);
      expect(document.querySelector(".findWidget.active")).toBeNull();
      expect(state().findWidgetState?.visible).toBe(false);
      expect(document.activeElement).toBe(mounted(mode === "loaded" ? "base" : "pin"));

      const press = (key: string) => {
        for (const type of ["keydown", "keyup"])
          document.activeElement!.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true }));
      };
      press("ArrowDown");
      const next = mode === "loaded" ? "old" : "winner";
      expect(cursor()).toBe(next);
      expect(last("commitDetails").commitHash).toBe(next);
      if (mode === "loaded") {
        const details = detail(next);
        details.fileChanges[0] = {
          ...details.fileChanges[0],
          oldFilePath: "before.ts",
          newFilePath: "before.ts"
        };
        dispatch({
          command: "commitDetails",
          searchKey: last("commitDetails").searchKey,
          commitDetails: details
        });
        expect(
          elem("commitDetails").querySelector<HTMLElement>(".gitFile.fileHistoryCurrent")?.dataset
            .newfilepath
        ).toBe("before.ts");
        press("ArrowUp");
        expect(last("commitDetails").commitHash).toBe("base");
      }
      press("Escape");
      expect(elem("commitDetails")).toBeNull();
      expect(cursor()).toBe(mode === "loaded" ? "base" : next);
      press("Escape");
      expect(cursor()).toBeUndefined();
    }
  );

  // Case: TC-863
  it.each([
    "lookup error",
    "dismiss depth",
    "dismiss filters",
    "focus Find",
    "edit Find",
    "edit after consent",
    "another input"
  ])("preserves the newer action or the existing Find on %s", (action) => {
    if (action === "dismiss filters") filtered();
    elem("searchBtn").click();
    const input = elem("findInput") as HTMLInputElement;
    typeInFind("readme");
    if (action === "focus Find") mounted("base")!.focus();
    const key = begin();
    if (action === "another input") {
      const otherInput = document.createElement("input");
      document.body.append(otherInput);
      otherInput.focus();
      walk(key, entries("old"));
      expect(finish(key)).toEqual(["selected"]);
      expect(document.activeElement).toBe(otherInput);
      expect(document.querySelector(".findWidget.active")).toBeNull();
      return;
    }
    if (action === "focus Find") input.focus();
    if (action === "edit Find" || action === "edit after consent") {
      walk(key, entries("winner"));
      if (action === "edit after consent") {
        found(key, 20001);
        elem("dialogAction").click();
      }
      typeInFind("unrelated");
      if (action === "edit Find") found(key, 20001);
      else stage(key);
      expect(elem("dialogAction")).toBeNull();
    } else if (action === "dismiss depth" || action === "dismiss filters") {
      walk(key, entries("winner"));
      if (action === "dismiss filters") probeReply(key, { kind: "end" });
      found(key, 20001);
      expect(elem("dialog").textContent).toContain(
        action === "dismiss depth" ? (20101).toLocaleString() : "filters"
      );
      elem("dialogDismiss").click();
    } else walk(key, action === "lookup error" ? null : entries("old"));
    expect(finish(key)).not.toContain("selected");
    expect(cursor()).toBeUndefined();
    expect(document.querySelector(".findWidget.active")).not.toBeNull();
    expect(input.value).toBe(action.startsWith("edit") ? "unrelated" : "readme");
    expect(document.activeElement).toBe(input);
  });

  // Case: TC-839
  it("selects and focuses the first offscreen file match through the menu", () => {
    const rows = Array.from({ length: 600 }, (_, i) => row(`c${i}`));
    refresh(rows);
    const first = rows[510].hash;
    expect(mounted(first)).toBeNull();
    const key = begin();
    walk(key, entries(rows[520].hash, first));
    expect(finish(key)).toEqual(["selected"]);
    expect(document.activeElement).toBe(mounted(first));
    expect(mounted(first)?.tabIndex).toBe(0);
    expect(elem("scrollContainer").scrollTop).toBeGreaterThan(0);
    expect(elem("commitDetails")).toBeNull();
    const index = mountedHashes().indexOf(first);
    expect(mountedHashes().slice(index - 1, index + 2)).toEqual(ids(rows.slice(509, 512)));
  });
  // Case: TC-841
  it("uses eligible rows already shown by the target graph", () => {
    setFilter("authorSelect", "Bob");
    graph([row("pin"), ...baseRows], { fileRowEvidence: { kind: "unavailable" } });
    const key = begin();
    walk(key, entries("filtered-out", "old", "pin"));
    expect(finish(key)).toEqual(["selected"]);
    expect(cursor()).toBe("pin");
    expect(posts("probeWorktreeHistory")).toEqual([]);
  });
  // Case: TC-842
  it("waits for the target graph without discarding its base", () => {
    dispatch({ command: "selectRepo", repo: other });
    branches();
    graph([row("other")]);
    const target = begin();
    expect(posts("worktreeHistoryApplied")).toEqual([]);
    branches();
    graph();
    expect(last("worktreeHistoryApplied")).toMatchObject(target);
    walk(target, entries("base"));
    expect(cursor()).toBe("base");
    const reused = begin({ refresh: true });
    expect(posts("worktreeHistoryApplied")).toHaveLength(1);
    branches();
    graph();
    expect(last("worktreeHistoryApplied")).toMatchObject(reused);
    walk(reused, entries("old"));
    expect(finish(reused)).toEqual(["selected"]);
  });
  // Case: TC-843
  it("respects newer input editor and dialog focus", () => {
    const input = document.createElement("input");
    document.body.append(input);
    const local = begin();
    input.focus();
    walk(local, entries("old"));
    expect(document.activeElement).toBe(input);
    expect(finish(local)).toEqual(["selected"]);
    mounted("old")!.focus();
    const delayed = begin();
    walk(delayed, entries("winner"));
    dispatch({ command: "worktreeHistoryFocusLost", ...delayed });
    found(delayed, 19901);
    expect(elem("dialogAction")).toBeNull();
    expect(finish(delayed)).toEqual(["cancelled"]);
    expect(cursor()).toBe("old");
  });
  // Case: TC-844
  it("invalidates pending entry on manual navigation or a new lookup", () => {
    const first = begin();
    const second = begin();
    walk(first, null);
    walk(second, entries("old"));
    expect(cursor()).toBe("old");
    for (const action of ["row", "find", "revoke"]) {
      const key = begin();
      if (action === "row") mounted("base")!.click();
      else if (action === "find") elem("searchBtn").click();
      else dispatch({ command: "revokeWorktreeHistory", ...key });
      walk(key, null);
      expect(finish(key)).toEqual([]);
      expect(elem("statusNotice").textContent).not.toContain("Could not load");
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
  });
  // Case: TC-845
  it("extends the current query through ordinary position 925", () => {
    const rows = Array.from({ length: 300 }, (_, i) => row(`r${i}`));
    refresh(rows);
    const key = transfer();
    expect(last("applyWorktreeHistory").depth).toBe(1025);
    expect(elem("dialogAction")).toBeNull();
    stage(key, [...rows, row("winner")]);
    expect(finish(key)).toEqual(["selected"]);
    expect(cursor()).toBe("winner");
    expect(state().maxCommits).toBe(300);
  });
  // Case: TC-846
  it.each(["filters", "detached", "both"])(
    "discloses the exact temporary query for each reveal",
    (offer) => {
      if (offer !== "detached") {
        remote();
        branches();
        graph();
      }
      const key = begin({ branchRef: offer === "filters" ? "refs/heads/main" : null });
      walk(key, entries("winner"));
      const exhausted = offer === "both" ? 3 : 1;
      for (let i = 0; i < exhausted; i++) probeReply(key, { kind: "end" });
      found(key, null);
      expect(elem("dialog").textContent).toContain(
        messages[`fileHistory.reveal.${offer}`].replace("{0}", filename)
      );
      const q = last("probeWorktreeHistory").input.query;
      expect(q.extraStarts).toEqual(offer === "filters" ? [] : ["tip"]);
      elem("dialogAction").click();
      stage(key);
      expect(finish(key)).toEqual(["selected"]);
      expect(cursor()).toBe("winner");
      expect(mountedHashes()).toEqual(ids(newRows));
    }
  );
  // Case: TC-847
  it.each([
    [19900, false],
    [19901, true],
    [19901, false]
  ] as const)("shows one depth prompt only above the threshold", (position, dismiss) => {
    const key = transfer(position);
    if (position === 19901) {
      expect(elem("dialog").textContent).toContain((20001).toLocaleString());
      if (dismiss) {
        elem("dialogDismiss").click();
        expect(finish(key)).toEqual(["cancelled"]);
        expect(mountedHashes()).toEqual(ids(baseRows));
        return;
      }
      elem("dialogAction").click();
    } else expect(elem("dialogAction")).toBeNull();
    expect(last("applyWorktreeHistory").depth).toBe(position + 100);
    stage(key);
    expect(finish(key)).toEqual(["selected"]);
  });
  // Cases: TC-847, TC-879
  it("keeps a newer tag failure visible when depth consent is declined", () => {
    const key = transfer(19901);
    expect(elem("dialog").textContent).toContain((20001).toLocaleString());
    dispatch({ command: "pushTag", repo, tagName: "v177", status: "rejected" });
    const notice = elem("statusNotice");
    expect(notice.textContent).toBe(`${repo}: tag v177 — rejected`);

    elem("dialogDismiss").click();

    expect(finish(key)).toEqual(["cancelled"]);
    expect(notice.textContent).toBe(`${repo}: tag v177 — rejected`);
    expect(notice.classList.contains("visuallyHidden")).toBe(false);
  });

  // Case: TC-847
  it("preserves the active file when depth consent is declined after accepting a reveal", () => {
    const a = begin();
    walk(a, entries("base"));
    open("base");
    elem("scrollContainer").scrollTop = 90;
    mounted("base")!.focus();
    const b = begin({ branchRef: null });
    walk(b, entries("winner"));
    probeReply(b, { kind: "end" });
    found(b, 19901);
    expect(elem("dialog").textContent).toContain("detached history");
    elem("dialogAction").click();
    expect(elem("dialog").textContent).toContain((20001).toLocaleString());
    elem("dialogDismiss").click();
    expect(finish(b)).toEqual(["cancelled"]);
    expect(cursor()).toBe("base");
    expect(mountedHashes()).toEqual(ids(baseRows));
    expect(elem("commitDetails").textContent).toContain("details of base");
    expect(elem("scrollContainer").scrollTop).toBe(90);
    expect(posts("applyWorktreeHistory")).toEqual([]);
  });
  // Case: TC-848
  it("reports distinct walk and probe outcomes", () => {
    for (const [kind, message] of [
      ["null", "lookupFailed"],
      ["empty", "empty"],
      ["end", "noDisplayableMatch"],
      ["error", "lookupFailed"],
      ["changed", "graphChanged"],
      ["cancelled", ""]
    ]) {
      const key = begin();
      walk(key, kind === "null" ? null : kind === "empty" ? [] : entries("winner"));
      if (kind !== "null" && kind !== "empty")
        probeReply(key, { kind: kind as "end" | "error" | "cancelled" | "changed" });
      expect(finish(key), kind).toEqual(["cancelled"]);
      expect(elem("statusNotice").textContent).toBe(
        message ? messages[`fileHistory.${message}`].replace("{0}", filename) : ""
      );
      expect(elem("dialogAction")).toBeNull();
    }
  });
  // Case: TC-848
  it("refreshes legacy row evidence and waits for a pending target graph", () => {
    refresh(baseRows, { fileRowEvidence: undefined });
    const key = begin();
    walk(key, entries("winner"));
    expect(posts("probeWorktreeHistory")).toEqual([]);
    expect(elem("dialogAction")).toBeNull();
    graph(baseRows, { fileRowEvidence: { kind: "unavailable" } });
    expect(finish(key)).toEqual(["cancelled"]);
    expect(elem("statusNotice").textContent).toContain("Could not load");
    const b = begin({ refresh: true });
    walk(b, entries("winner"));
    expect(posts("probeWorktreeHistory")).toEqual([]);
    branches();
    graph();
    walk(b, entries("winner"));
    expect(posts("probeWorktreeHistory")).toHaveLength(1);
  });
  // Case: TC-849
  it("retains an owned modal across a compatible repaint", () => {
    const first = transfer(19901);
    const action = elem("dialogAction");
    refresh();
    expect(elem("dialogAction")).toBe(action);
    const newer = begin();
    walk(newer, entries("winner"));
    found(newer, 19901);
    const owned = elem("dialogAction");
    dispatch({ command: "revokeWorktreeHistory", ...first });
    expect(elem("dialogAction")).toBe(owned);
    owned.click();
    stage(newer);
    expect(finish(newer)).toEqual(["selected"]);
  });
  // Case: TC-850
  it("completes once through coalesced and duplicate graph loads", () => {
    const key = transfer();
    dispatch({ command: "refresh" });
    stage(key);
    expect(finish(key)).toEqual([]);
    branches();
    graph();
    stage(key);
    stage(key);
    expect(finish(key)).toEqual(["selected"]);
    expect(cursor()).toBe("pin");
  });
  // Case: TC-851
  it.each(["error", "missing", "mount"])(
    "preserves the pre-attempt view when a staged destination fails",
    (failure) => {
      const a = begin();
      walk(a, entries("base"));
      const before = state();
      const key = transfer();
      if (failure === "mount") {
        const actual = document.querySelectorAll.bind(document);
        vi.spyOn(document, "querySelectorAll").mockImplementation((selector: string) =>
          selector === ".commit[data-hash]" && mounted("winner")
            ? actual("tr.nonexistent")
            : actual(selector)
        );
      }
      stage(
        key,
        failure === "missing" ? [row("unrelated")] : newRows,
        failure === "error" ? "error" : "ready"
      );
      if (failure === "mount") vi.mocked(document.querySelectorAll).mockRestore();
      expect(finish(key)).toEqual(["cancelled"]);
      expect(cursor()).toBe("base");
      expect(mountedHashes()).toEqual(ids(baseRows));
      expect(state().maxCommits).toBe(before.maxCommits);
    }
  );
  // Case: TC-852
  it("displays file labels as text in worktree prompts", () => {
    const name = "<b id='untrusted'>file</b>";
    let key = begin({ filePath: name });
    walk(key, null);
    expect(elem("statusNotice").textContent).toContain(name);
    expect(elem("untrusted")).toBeNull();
    key = begin({ filePath: name, branchRef: null });
    walk(key, entries("winner"));
    probeReply(key, { kind: "end" });
    found(key, null);
    expect(elem("dialog").textContent).toContain(name);
    expect(elem("untrusted")).toBeNull();
  });
});

describe("returning from a temporary file history graph", () => {
  // Case: TC-851
  it.each(["success", "error"])(
    "drops anchored %s arriving after a newer menu gesture",
    (outcome) => {
      const current = begin();
      walk(current, entries("old"));
      open("base");
      elem("commitDetails").querySelector<HTMLElement>(".highlightFileHistory")!.click();
      const previous = last("fileHistory");
      dispatch({ command: "armWorktreeHistory", viewId, invocationId: "newer" });
      dispatch({ ...previous, entries: outcome === "error" ? null : entries("base") });
      expect(cursor()).toBe("old");
      expect(elem("dialogAction")).toBeNull();
    }
  );
  // Case: TC-853
  it("loads the next page only after an independent scroll near the last match", async () => {
    await boot(null, true);
    branches();
    const rows = Array.from({ length: 30 }, (_, i) => row(`r${i}`));
    graph(rows);
    const key = begin();
    walk(key, entries("r0", "r28"));
    const reads = posts("loadCommits").length;
    const scroller = elem("scrollContainer");
    elem("fileHistoryNext").click();
    expect(cursor()).toBe("r28");
    expect(scroller.scrollTop).toBeGreaterThan(0);
    scroller.dispatchEvent(new Event("scroll"));
    expect(posts("loadCommits")).toHaveLength(reads);
    scroller.scrollTop += 8;
    scroller.dispatchEvent(new Event("scroll"));
    expect(posts("loadCommits")).toHaveLength(reads + 1);
  });
  // Case: TC-840
  it("does not move focus into an unfocused graph on selection", () => {
    vi.mocked(document.hasFocus).mockReturnValue(false);
    const key = begin();
    walk(key, entries("base"));
    expect(cursor()).toBe("base");
    expect(document.activeElement).not.toBe(mounted("base"));
  });
  // Case: TC-855
  it("preserves the new document request after the old anchored reply", async () => {
    open("base");
    elem("commitDetails").querySelector<HTMLElement>(".highlightFileHistory")!.click();
    const a = last("fileHistory");
    await boot();
    branches();
    graph();
    open("base");
    elem("commitDetails").querySelector<HTMLElement>(".highlightFileHistory")!.click();
    const b = last("fileHistory");
    expect(a).toEqual({ ...b, viewId: a.viewId });
    expect(a.viewId).not.toBe(b.viewId);
    dispatch({ ...a, entries: entries("base") });
    expect(cursor()).toBeUndefined();
    dispatch({ ...b, entries: entries("base") });
    expect(cursor()).toBe("base");
  });
  // Case: TC-854
  it.each(["probe", "stage"])("retains pages loaded while the %s is pending", (phase) => {
    const rows = Array.from({ length: 500 }, (_, i) => row(`r${i + 1}`));
    refresh(rows.slice(0, 300));
    const key = begin();
    walk(key, entries("r301"));
    expect(last("probeWorktreeHistory").input.depth).toBe(300);
    if (phase === "stage") found(key, 301, "r301");
    for (const count of [400, 500]) {
      elem("loadMoreCommitsBtn").click();
      expect(last("loadCommits").maxCommits).toBe(count);
      graph(rows.slice(0, count));
    }
    if (phase === "probe") found(key, 301, "r301");
    if (posts("applyWorktreeHistory").length) {
      stage(key, rows.slice(0, last("applyWorktreeHistory").depth));
    }
    expect(cursor()).toBe("r301");
    elem("loadMoreCommitsBtn").click();
    expect(last("loadCommits").maxCommits).toBe(600);
  });
  // Case: TC-854
  it.each([1, 2])("requests live working-tree details after refreshing to %i changes", (count) => {
    const rows = (n: number) => [
      row("*", { parentHashes: ["readme"], message: `Uncommitted Changes (${n})` }),
      ...baseRows
    ];
    const meta = {
      head: "readme",
      history: { kind: "verified", snapshot: "refs", hashes: ids(baseRows), requestedCount: 300 }
    };
    refresh(rows(1), meta);
    document.querySelector<HTMLElement>("tr.unsavedChanges")!.click();
    dispatch({ command: "commitDetails", commitDetails: detail("*") });
    expect(state().expandedCommit?.loading).toBe(false);
    const key = begin();
    walk(key, entries("base"));
    expect(finish(key)).toEqual(["selected"]);
    refresh(rows(count), meta);
    const n = posts("commitDetails").length;
    exit();
    branches();
    graph(rows(count), meta);
    expect(state().expandedCommit?.hash).toBe("*");
    expect(
      posts("commitDetails")
        .slice(n)
        .map((request) => request.commitHash)
    ).toContain("*");
    const original = detail("*");
    const names = count === 1 ? ["renamed.txt"] : ["b.txt", "second.txt"];
    dispatch({
      command: "commitDetails",
      searchKey: last("commitDetails").searchKey,
      commitDetails: {
        ...original,
        fileChanges: names.map((name) => ({
          ...original.fileChanges[0],
          newFilePath: name,
          oldFilePath: name
        }))
      }
    });
    expect(document.querySelector("tr.unsavedChanges")!.textContent).toContain(
      `Uncommitted Changes (${count})`
    );
    expect(state().expandedCommit?.commitDetails?.fileChanges.map((f) => f.newFilePath)).toEqual(
      names
    );
  });
  // Case: TC-854
  it("preserves the active branch filter when a retained entry cannot refresh branches", () => {
    setFilter("branchSelect", "main");
    graph();
    const key = begin({ refresh: true });
    const req = last("loadBranches");
    const previous = posts("loadCommits").length;
    dispatch({
      command: "loadBranches",
      requestId: req.requestId,
      branches: [],
      head: null,
      error: true,
      isRepo: true,
      hard: req.hard
    });
    expect(posts("loadCommits")).toHaveLength(previous);
    expect(state().selectedBranches).toEqual(["main"]);
    expect(finish(key)).toEqual(["cancelled"]);
    expect(elem("statusNotice").textContent).toBe(
      messages["fileHistory.lookupFailed"].replace("{0}", filename)
    );
  });
  // Case: TC-851
  it.each(["probe", "page", "late probe"])(
    "rejects changed %s evidence before selecting a newly loaded match",
    (source) => {
      const key = begin();
      walk(key, entries("winner"));
      elem("loadMoreCommitsBtn").click();
      if (source === "probe") probeReply(key, { kind: "changed" });
      graph(
        [...baseRows, row("winner")],
        source === "page" ? { fileRowEvidence: { kind: "changed" } } : {}
      );
      if (source === "late probe") {
        expect(finish(key)).toEqual([]);
        probeReply(key, { kind: "changed" });
      }
      expect(finish(key)).toEqual(["cancelled"]);
      expect(cursor()).toBeUndefined();
      expect(elem("statusNotice").textContent).toBe(
        messages["fileHistory.graphChanged"].replace("{0}", filename)
      );
    }
  );
  // Case: TC-851
  it("clears the log failure notice when the active graph recovers with identical rows", () => {
    const key = begin();
    walk(key, entries("old"));
    refresh([], { logIncomplete: true, history: { kind: "unavailable" } });
    expect(elem("statusNotice").textContent).toBe(messages["error.fileHistory"]);
    refresh(baseRows);
    expect(cursor()).toBe("old");
    expect(elem("statusNotice").textContent).not.toBe(messages["error.fileHistory"]);
  });

  // Case: TC-851
  it("keeps the active file and cursor when a replacement refresh cannot read the log", async () => {
    const a = begin();
    walk(a, entries("base"));
    const b = begin({ filePath: "another.txt", refresh: true });
    branches();
    graph([], {
      logIncomplete: true,
      history: { kind: "unavailable" },
      fileRowEvidence: { kind: "unavailable" }
    });
    await Promise.resolve();
    expect(finish(b)).toEqual(["cancelled"]);
    expect(cursor()).toBe("base");
    expect(mountedHashes()).toEqual(ids(baseRows));
    expect(elem("statusNotice").textContent).toBe(
      messages["fileHistory.lookupFailed"].replace("{0}", "another.txt")
    );
  });
  // Case: TC-851
  it("continues the selected repository graph when Escape cancels the file lookup", () => {
    const key = begin({ target: other });
    expect(last("loadBranches").repo).toBe(other);
    expect(last("loadBranches")).not.toHaveProperty("worktreeOwner");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(last("worktreeHistoryViewAction")).toMatchObject({
      invocationId: key.invocationId,
      action: "interrupt"
    });
    branches();
    graph([row("selected-repo")]);
    expect(mountedHashes()).toEqual(["selected-repo"]);
    expect(state().currentRepo).toBe(other);
  });
  // Case: TC-851
  it("finishes loading the new repository when its branch listing fails", () => {
    const key = begin({ target: other });
    const req = last("loadBranches");
    dispatch({ ...req, branches: [], head: null, error: true, isRepo: true });
    expect(last("loadCommits").repo).toBe(other);
    graph([row("other-tip")]);
    expect(finish(key)).toEqual(["cancelled"]);
    expect(elem("loadingHeader")).toBeNull();
    expect(mountedHashes()).toEqual(["other-tip"]);
    expect(elem("statusNotice").textContent).toBe(
      messages["fileHistory.lookupFailed"].replace("{0}", filename)
    );
  });
  // Case: TC-858
  it("reads the base on exit even without a watcher refresh before restoring a comparison", () => {
    compare();
    const key = begin();
    walk(key, entries("base"));
    const reads = posts("loadBranches").length;
    exit();
    expect(posts("loadBranches")).toHaveLength(reads + 1);
    expect(mountedHashes()).toEqual([]);
    restore([row("new-tip")]);
    expect(mountedHashes()).toEqual(["new-tip"]);
    expect(elem("commitDetails")).toBeNull();
  });
  // Case: TC-853
  it("keeps the selected file on a failed active refresh and recovers on retry", () => {
    fullTemp();
    const selected = cursor();
    const rows = mountedHashes();
    refresh([], {
      logIncomplete: true,
      history: { kind: "unavailable" },
      fileRowEvidence: { kind: "unavailable" }
    });
    expect(cursor()).toBe(selected);
    expect(mountedHashes()).toEqual(rows);
    expect(elem("statusNotice").textContent).toBe(messages["error.fileHistory"]);
    refresh([...newRows, row("older")]);
    expect(cursor()).toBe(selected);
    expect(mounted("older")).not.toBeNull();
  });
  // Case: TC-857
  it.each(["Escape", "Find"] as const)(
    "finishes reloading the ordinary graph after Exit followed by %s",
    (action) => {
      fullTemp();
      exit();
      if (action === "Find") elem("searchBtn").click();
      else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(ids(state().commits)).toEqual(ids(baseRows));
      const reads = posts("loadCommits").length;
      branches();
      expect(posts("loadCommits")).toHaveLength(reads + 1);
      graph();
      expect(mountedHashes()).toEqual(ids(baseRows));
      expect(ids(state().commits)).toEqual(ids(baseRows));
      expect(elem("loadingHeader")).toBeNull();
      if (action === "Find") expect(document.activeElement).toBe(elem("findInput"));
    }
  );
  // Case: TC-857
  it("completes the base restore if a new entry loses its branch listing", () => {
    fullTemp();
    exit();
    const key = begin();
    const request = last("loadBranches");
    dispatch({ ...request, branches: [], head: null, error: true, isRepo: true });
    expect(finish(key)).toEqual(["cancelled"]);
    graph([row("new-base")]);
    expect(mountedHashes()).toEqual(["new-base"]);
    expect(ids(state().commits)).toEqual(["new-base"]);
  });
  // Case: TC-858
  it.each(["single", "comparison"] as const)(
    "requests current %s details when ref evidence changes under the same hashes",
    (mode) => {
      if (mode === "single") open("base");
      else compare();
      const command = mode === "single" ? "commitDetails" : "compareCommits";
      const key = transfer();
      stage(key);
      exit();
      const reads = posts(command).length;
      branches();
      graph(baseRows, {
        history: {
          kind: "verified",
          hashes: ids(baseRows),
          snapshot: "replacement",
          requestedCount: last("loadCommits").maxCommits
        }
      });
      expect(posts(command)).toHaveLength(reads + 1);
      expect(state().expandedCommit).toMatchObject({ hash: "base", loading: true });
    }
  );
  // Case: TC-853
  it("paginates the active union and restores with two escapes", () => {
    const key = fullTemp();
    elem("loadMoreCommitsBtn").click();
    expect(last("loadCommits")).toMatchObject({ extraStarts: ["tip"], maxCommits: 400 });
    graph([...newRows, row("older")]);
    refresh([...newRows, row("older")]);
    expect(last("loadCommits").extraStarts).toEqual(["tip"]);
    expect(cursor()).toBe("pin");
    open("winner");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(elem("commitDetails")).toBeNull();
    expect(cursor()).toBe("winner");
    document.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true }));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    restore();
    expect(mountedHashes()).toEqual(ids(baseRows));
    expect(state().maxCommits).toBe(300);
    expect(
      posts("worktreeHistoryViewAction").filter(
        (m) => m.invocationId === key.invocationId && m.action === "leave"
      )
    ).toHaveLength(1);
  });
  // Case: TC-854
  it.each([
    [0, 1],
    [1, 0],
    [1, 2]
  ])(
    "restores the current working-tree row after the count changes from %i to %i",
    (before, after) => {
      const rows = (count: number) =>
        count
          ? [
              row("*", { parentHashes: ["readme"], message: `Uncommitted Changes (${count})` }),
              ...baseRows
            ]
          : baseRows;
      const metadata = {
        head: "readme",
        history: { kind: "verified", snapshot: "refs", hashes: ids(baseRows), requestedCount: 300 }
      };
      refresh(rows(before), metadata);
      open("base");
      elem("scrollContainer").scrollTop = 75;
      const key = begin();
      walk(key, entries("base", "old"));
      expect(finish(key)).toEqual(["selected"]);
      refresh(rows(after), metadata);
      const branchReads = posts("loadBranches").length;
      exit();
      if (posts("loadBranches").length > branchReads) {
        branches();
        graph(rows(after), metadata);
      }
      expect(state()).toMatchObject({
        commits: rows(after),
        maxCommits: 300,
        rowTarget: { hash: "base" },
        scrollTop: 75,
        expandedCommit: { hash: "base" }
      });
      const workingRow = document.querySelector("tr.unsavedChanges");
      if (after) expect(workingRow?.textContent).toContain(`Uncommitted Changes (${after})`);
      else expect(workingRow).toBeNull();
    }
  );

  // Case: TC-854
  it("restores target scroll and details after a depth-only entry", () => {
    mounted("base")!.focus();
    open("base");
    elem("scrollContainer").scrollTop = 75;
    const decline = transfer(19901);
    elem("dialogDismiss").click();
    expect(finish(decline)).toEqual(["cancelled"]);
    expect(elem("commitDetails").textContent).toContain("details of base");
    expect(elem("scrollContainer").scrollTop).toBe(75);
    mounted("base")!.focus();
    const key = transfer();
    stage(key);
    exit();
    restore();
    expect(state()).toMatchObject({
      maxCommits: 300,
      rowTarget: { hash: "base" },
      scrollTop: 75,
      expandedCommit: { hash: "base" }
    });
    expect(elem("commitDetails").textContent).toContain("details of base");
  });
  // Case: TC-855
  it.each(["success", "failure", "exit"])(
    "exits anchored replacements before restoring the temporary base",
    (outcome) => {
      fullTemp();
      open("winner");
      elem("commitDetails").querySelector<HTMLElement>(".highlightFileHistory")!.click();
      const req = last("fileHistory");
      expect(req).toMatchObject({ anchorHash: "winner", filePath: "b.txt" });
      if (outcome === "exit") exit();
      dispatch({ ...req, entries: outcome === "failure" ? null : entries("winner") });
      if (outcome !== "exit") {
        expect(elem("fileHistoryPath").textContent).toContain(
          outcome === "success" ? "b.txt" : filename
        );
        if (outcome === "failure") elem("dialogDismiss").click();
        exit();
      }
      restore();
      expect(mountedHashes()).toEqual(ids(baseRows));
      expect(cursor()).toBeUndefined();
      expect(posts("worktreeHistoryViewAction").filter((m) => m.action === "leave")).toHaveLength(
        1
      );
    }
  );
  // Case: TC-856
  it.each(["branch", "author", "remote", "cancel"])(
    "preserves untouched base controls for each committed edit",
    (control) => {
      filtered();
      mounted("base")!.focus();
      const original = last("loadCommits");
      expect(original).toMatchObject({
        branches: ["main"],
        authors: ["Bob"],
        showRemoteBranches: false
      });
      const key = begin();
      walk(key, entries("winner"));
      probeReply(key, { kind: "end" });
      found(key, null);
      elem("dialogAction").click();
      stage(key);
      if (control === "cancel") {
        setFilter("branchSelect", "side", false);
        expect(cursor()).toBe("winner");
        expect(posts("worktreeHistoryViewAction").filter((m) => m.action === "leave")).toEqual([]);
        return;
      }
      if (control === "remote") remote();
      else
        setFilter(
          control === "branch" ? "branchSelect" : "authorSelect",
          control === "branch" ? "side" : "Alice"
        );
      branches();
      const current = last("loadCommits");
      expect(current).toMatchObject({
        maxCommits: 300,
        branches: control === "branch" ? ["side"] : ["main"],
        authors: control === "author" ? ["Alice"] : ["Bob"],
        showRemoteBranches: false
      });
      expect(cursor()).toBeUndefined();
    }
  );
  // Case: TC-857
  it("completes cleanup before Find and rejects a stale repository restore", () => {
    fullTemp();
    elem("searchBtn").click();
    expect(elem("loadingHeader")).not.toBeNull();
    const oldRequest = last("loadBranches");
    dispatch({ command: "selectRepo", repo: other });
    branches();
    graph([row("other-only")]);
    dispatch({
      command: "loadBranches",
      requestId: oldRequest.requestId,
      branches: ["stale"],
      head: "stale",
      isRepo: true,
      hard: true
    });
    expect(mountedHashes()).toEqual(["other-only"]);
    expect(state()).toMatchObject({ currentRepo: other, commitHead: "other-only" });
  });
  // Case: TC-858
  it.each([
    ["single", true],
    ["single", false],
    ["comparison", true],
    ["comparison", false]
  ] as const)(
    "reloads changed refs and restores only surviving detail endpoints",
    (mode, survives) => {
      if (mode === "single") open("base");
      else compare();
      const key = transfer();
      stage(key);
      exit();
      expect(last("loadBranches").repo).toBe(repo);
      const updated = survives
        ? [row("new-tip"), ...baseRows]
        : [row("new-tip"), row(mode === "single" ? "old" : "base")];
      restore(updated);
      expect(mountedHashes()).toEqual(ids(updated));
      if (!survives) {
        expect(elem("commitDetails")).toBeNull();
        return;
      }
      expect(state().expandedCommit).toMatchObject({
        hash: "base",
        compareWithHash: mode === "comparison" ? "old" : null
      });
      expect(elem("commitDetails")).not.toBeNull();
    }
  );
  // Case: TC-859
  it.each(["single", "comparison"])(
    "reissues loading details with restored graph ownership",
    (mode) => {
      if (mode === "single") open("base", true);
      else compare(true);
      const oldCompare = posts("compareCommits").at(-1);
      const key = transfer();
      stage(key);
      exit();
      restore();
      if (mode === "single") {
        const current = last("commitDetails");
        expect(current).toMatchObject({ commitHash: "base", searchKey: { viewId, repo } });
        dispatch({
          command: "commitDetails",
          searchKey: { ...current.searchKey, requestId: -1 },
          commitDetails: { ...detail("base"), body: "obsolete result" }
        });
        expect(elem("commitDetails").textContent).not.toContain("obsolete result");
        dispatch({
          command: "commitDetails",
          searchKey: current.searchKey,
          commitDetails: detail("base")
        });
        expect(elem("commitDetails").textContent).toContain("details of base");
      } else {
        const current = last("compareCommits");
        expect(current.requestId).not.toBe(oldCompare!.requestId);
        dispatch({
          command: "compareCommits",
          requestId: oldCompare!.requestId,
          fromHash: "old",
          toHash: "base",
          fileChanges: []
        });
        expect(state().expandedCommit?.loading).toBe(true);
        dispatch({
          command: "compareCommits",
          requestId: current.requestId,
          fromHash: "old",
          toHash: "base",
          fileChanges: detail("base").fileChanges
        });
        expect(state().expandedCommit?.loading).toBe(false);
      }
    }
  );
  // Case: TC-860
  it.each(["before branches", "after branches"])(
    "restores only the selected repository when recreated %s during a file-menu switch",
    async (phase) => {
      open("base");
      begin({ target: other });
      if (phase === "after branches") branches();
      const saved = state();
      expect(saved).toMatchObject({
        currentRepo: other,
        commits: [],
        commitHead: null,
        moreCommitsAvailable: false,
        expandedCommit: null,
        rowTarget: null,
        worktrees: { branches: {}, detached: [] }
      });
      await boot(saved);
      expect(mountedHashes()).toEqual([]);
      expect(last("loadBranches").repo).toBe(other);
      branches();
      graph([row("other-tip")]);
      expect(mountedHashes()).toEqual(["other-tip"]);
      mounted("other-tip")!.click();
      expect(last("commitDetails")).toMatchObject({ repo: other, commitHash: "other-tip" });
      expect(
        posts("commitDetails").some((msg) => msg.repo === other && msg.commitHash === "base")
      ).toBe(false);
    }
  );
  // Case: TC-860
  it("persists only the base through close and document recreation", async () => {
    const before = state(),
      key = transfer();
    stage(key);
    const projected = state();
    exit();
    for (const snapshot of [projected, state()]) {
      expect(snapshot).toMatchObject({
        commits: before.commits,
        commitHead: before.commitHead,
        gitBranches: before.gitBranches,
        selectedBranches: before.selectedBranches,
        selectedAuthors: before.selectedAuthors,
        maxCommits: before.maxCommits,
        moreCommitsAvailable: before.moreCommitsAvailable
      });
      expect(snapshot).not.toHaveProperty("extraStarts");
      expect(snapshot).not.toHaveProperty("invocationId");
    }
    await boot(projected);
    branches();
    graph();
    walk(key, entries("base"));
    expect(mountedHashes()).toEqual(ids(baseRows));
    expect(cursor()).toBeUndefined();
  });
  // Case: TC-861
  it("retains the compatible worktree history across hide and show", () => {
    fullTemp();
    const applied = posts("worktreeHistoryApplied").length;
    dispatch({ command: "refresh", resume: true });
    branches();
    expect(last("loadCommits").extraStarts).toEqual(["tip"]);
    graph(newRows);
    expect(cursor()).toBe("pin");
    expect(posts("worktreeHistoryApplied")).toHaveLength(applied);
    expect(posts("worktreeHistoryViewAction").filter((m) => m.action === "leave")).toEqual([]);
  });
});

// @see docs/testing/perspectives/src/gitGraphView-test/06-file-history-01.md
describe("worktree history binding in a retained document", () => {
  // Case: TC-449
  it.each([false, true])(
    "replays preflight and binding after a hidden launch (interrupted %s)",
    (interrupted) => {
      const previous = { viewId, repo, originHash: "obsolete", invocationId: "failed" };
      const current = { viewId, repo, originHash: "tip", invocationId: "hidden" };
      const arm = (key: EntryKey) =>
        dispatch({ command: "armWorktreeHistory", viewId, invocationId: key.invocationId });
      arm(previous);
      // Preflight failed with a native notification. The retained document still holds its arm.
      if (interrupted) {
        arm(current);
        mounted("old")!.click();
        expect(last("worktreeHistoryViewAction")).toMatchObject({
          invocationId: current.invocationId,
          action: "interrupt"
        });
      }
      arm(current);
      dispatch({
        command: "beginWorktreeHistory",
        ...current,
        file: { repo, originHash: current.originHash, branchRef: null, filePath: filename },
        refresh: true
      });
      walk(previous, null);
      if (interrupted) {
        walk(current, entries("base"));
        expect(posts("worktreeHistoryApplied")).toEqual([]);
        expect(cursor()).toBeUndefined();
        expect(state().expandedCommit?.hash).toBe("old");
        return;
      }
      branches();
      graph();
      expect(last("worktreeHistoryApplied")).toMatchObject(current);
      walk(current, entries("base"));
      expect(finish(current)).toEqual(["selected"]);
      expect(cursor()).toBe("base");
      expect(elem("statusNotice").textContent).toBe("");
    }
  );
});
