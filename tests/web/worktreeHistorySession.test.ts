// @see docs/testing/perspectives/web/worktreeHistorySession-test.md
import { describe, expect, it, vi } from "vitest";

import type { EntryKey, FileGraphQuery, ProbeInput, WorktreeHistoryEvent } from "../../src/types";
import { WorktreeHistorySession, WorktreeReveal } from "../../web/worktreeHistorySession";

const key = (invocationId: string, repo = "/repo"): EntryKey => ({
  invocationId,
  viewId: "doc",
  repo,
  originHash: "head"
});
const query: FileGraphQuery = {
  repo: "/repo",
  authors: ["Bob"],
  branches: ["main"],
  showRemoteBranches: false,
  commitOrdering: "topo",
  extraStarts: []
};
const base = { query, rows: ["old"], scrollTop: 102, depth: 300, target: "old", detail: "old" };
const a = key("a"),
  b = key("b"),
  c = key("c");
const file = { repo: query.repo, originHash: "detached", filePath: "x", branchRef: null };
const input: ProbeInput = {
  query,
  depth: 300,
  prefix: { kind: "verified", snapshot: "ordinary", hashes: ["old"], requestedCount: 300 },
  appliedRows: { kind: "verified", snapshot: "rows" }
};
function begin() {
  const s = new WorktreeHistorySession<typeof base>();
  s.begin(a);
  s.capture(a, () => base);
  return s;
}
function active() {
  const s = begin();
  s.select(a, true);
  return s;
}
function nextProbe(r: WorktreeReveal) {
  const step = r.next(1);
  if (step?.kind !== "probe") throw new Error(`Expected probe, got ${step?.kind}`);
  return step;
}
function offer(r: WorktreeReveal, position: number | null, broad = false) {
  let p = nextProbe(r);
  if (broad) {
    r.receiveProbe(p.serial, { kind: "end" });
    p = nextProbe(r);
  }
  r.receiveProbe(p.serial, {
    kind: "found",
    proofId: "proof",
    query: p.input.query,
    hash: "target",
    position
  });
}
const graph: Extract<WorktreeHistoryEvent, { command: "worktreeHistoryGraph" }> = {
  ...a,
  command: "worktreeHistoryGraph",
  proofId: "proof",
  serial: 2,
  result: {
    kind: "ready",
    load: {
      command: "loadCommits",
      commits: [],
      head: null,
      moreCommitsAvailable: false,
      hard: true
    },
    branches: { branches: ["main"], head: "main" }
  }
};
describe("worktree history session ownership", () => {
  // Case: TC-001
  it("supersedes a replacement while retaining the active file base", () => {
    const s = active();
    s.begin(b);
    s.capture(b, () => ({ ...base, depth: 1000 }));
    s.begin(c);
    s.cancel(b);
    s.select(b, true);
    expect(s.owns(c)).toBe(true);
    expect(s.activeKey).toEqual(a);
    expect(s.projection).toEqual(base);
  });
  // Case: TC-002
  it("captures only the target before its first temporary change", () => {
    const s = new WorktreeHistorySession<typeof base>(),
      read = vi.fn(() => base);
    s.begin(a);
    s.capture(key("a", "/restored"), read);
    expect(read).not.toHaveBeenCalled();
    s.capture(a, read);
    s.begin(a);
    s.capture(a, read);
    expect(read).toHaveBeenCalledOnce();
    expect(s.projection).toBe(base);
  });
  // Case: TC-003
  it("restores the original base once across successful replacements", () => {
    const s = active();
    s.begin(b);
    const read = vi.fn(() => ({ ...base, depth: 1025 }));
    s.capture(b, read);
    s.select(b, false);
    expect(s.activeKey).toEqual(b);
    expect(s.temporary).toBe(true);
    s.exit();
    expect(s.restoration).toBe(base);
    s.finishRestore();
    s.exit();
    expect(s.restoration).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });
  // Case: TC-004
  it("releases pending replacement and stale restore ownership", () => {
    const s = active();
    s.begin(b);
    s.exit();
    s.finishRestore();
    s.capture(b, () => base);
    s.select(b, true);
    expect(s.activeKey).toBeUndefined();
    expect(s.projection).toBeUndefined();
    s.begin(c);
    s.cancel(b);
    expect(s.owns(c)).toBe(true);
  });
  // Case: TC-005
  it("restores depth-only sessions from the original base", () => {
    const r = new WorktreeReveal(input, file, 100);
    offer(r, 925);
    expect(r.next(1)).toMatchObject({ kind: "apply", depth: 1025 });
    const s = active();
    expect(s.projection).toEqual(base);
    s.exit();
    expect(s.restoration).toEqual(base);
    s.finishRestore();
    expect(s.projection).toBeUndefined();
  });
  // Case: TC-006
  it("tries distinct candidates in order and discloses their changes", () => {
    const r = new WorktreeReveal(input, file, 100);
    const all = { ...query, branches: [], authors: [], showRemoteBranches: true };
    for (const expected of [query, all, { ...query, extraStarts: ["detached"] }]) {
      const p = nextProbe(r);
      expect(p.input.query).toEqual(expected);
      r.receiveProbe(p.serial, { kind: "end" });
    }
    const last = nextProbe(r);
    expect(last.input).toEqual({
      ...input,
      query: { ...all, extraStarts: ["detached"] },
      prefix: null,
      appliedRows: null
    });
    r.receiveProbe(last.serial, {
      kind: "found",
      proofId: "proof",
      query: last.input.query,
      hash: "win",
      position: null
    });
    expect(r.next(1)).toEqual({ kind: "confirm", offer: "both", depth: 300 });
    const equivalent = new WorktreeReveal(
      { ...input, query: all },
      { ...file, branchRef: "refs/heads/main" },
      100
    );
    equivalent.receiveProbe(nextProbe(equivalent).serial, { kind: "end" });
    expect(equivalent.next(1)).toEqual({ kind: "finish", reason: "end" });
  });
  // Case: TC-007
  it("applies a depth of 20000 without prompting", () => {
    for (const [position, depth] of [
      [19900, 20000],
      [null, 300]
    ] as const) {
      const r = new WorktreeReveal(input, file, 100);
      offer(r, position);
      expect(r.next(1)).toMatchObject({ kind: "apply", depth });
    }
  });
  // Case: TC-008
  it("requires consent above 20000", () => {
    const r = new WorktreeReveal(input, file, 100);
    offer(r, 19901);
    expect(r.next(1)).toEqual({ kind: "confirm", offer: "depth", depth: 20001 });
    expect(r.next(1)).toBeUndefined();
    r.accept();
    expect(r.next(1)).toMatchObject({ kind: "apply", depth: 20001 });
  });
  // Case: TC-009
  it("rolls back both first and second prompt dismissal", () => {
    for (const second of [false, true]) {
      const s = active();
      s.begin(b);
      s.capture(b, () => base);
      const r = new WorktreeReveal(input, file, 100);
      offer(r, 19901, true);
      expect(r.next(1)).toMatchObject({ kind: "confirm", offer: "filters" });
      if (second) {
        r.accept();
        expect(r.next(1)).toMatchObject({ kind: "confirm", offer: "depth" });
      }
      s.cancel(b);
      expect(s.owns(b)).toBe(false);
      expect(s.activeKey).toEqual(a);
      expect(s.projection).toBe(base);
    }
  });
  // Case: TC-010
  it("distinguishes changed unknown cancelled and exhausted probes", () => {
    for (const kind of ["error", "changed", "cancelled", "end"] as const) {
      const r = new WorktreeReveal(input, file, 100);
      r.receiveProbe(nextProbe(r).serial, { kind });
      expect(r.next(1)).toMatchObject(
        kind === "end" ? { kind: "probe" } : { kind: "finish", reason: kind }
      );
    }
  });
  // Case: TC-011
  it("restages a proof at the latest page depth before installing a filtered graph", () => {
    const r = new WorktreeReveal(input, file, 100);
    offer(r, null, true);
    expect(r.next(1)).toMatchObject({ kind: "confirm", offer: "filters" });
    r.accept();
    expect(r.next(1, 400)).toMatchObject({ kind: "apply", serial: 3, depth: 400 });
    expect(r.next(1, 500)).toBeUndefined();
    r.receiveGraph({ ...graph, serial: 3 });
    expect(r.next(1, 500)).toMatchObject({ kind: "apply", serial: 4, depth: 500 });
    r.receiveGraph({ ...graph, serial: 4 });
    expect(r.next(1, 500)).toMatchObject({ kind: "install", depth: 500 });
  });
  // Case: TC-011
  it("commits a staged result once to its owning generation", () => {
    const r = new WorktreeReveal(input, file, 100);
    offer(r, null);
    expect(r.next(1)).toMatchObject({ kind: "apply", serial: 2 });
    for (const wrong of [{ serial: 1 }, { proofId: "older" }]) {
      r.receiveGraph({ ...graph, ...wrong });
      expect(r.next(1)).toBeUndefined();
    }
    r.receiveGraph(graph);
    expect(r.next(2)).toMatchObject({ kind: "apply", serial: 3 });
    r.receiveGraph({ ...graph, serial: 3 });
    expect(r.next(2)).toMatchObject({ kind: "install", graph: graph.result, query });
    r.receiveGraph({ ...graph, serial: 3 });
    expect(r.next(2)).toBeUndefined();
  });
  // Case: TC-012
  it("keeps or dismisses only the owned confirmation", () => {
    const r = new WorktreeReveal(input, file, 100);
    offer(r, 19901);
    expect(r.next(1)).toMatchObject({ kind: "confirm" });
    expect(r.next(2)).toBeUndefined();
    const s = begin();
    s.begin(b);
    s.cancel(a);
    expect(s.owns(b)).toBe(true);
    s.cancel(b);
    expect(s.owns(b)).toBe(false);
  });
  // Case: TC-013
  it("overlays only a committed control on the base", () => {
    const s = active();
    s.begin(b);
    s.cancel(b);
    expect(s.temporary).toBe(true);
    expect(s.projection?.query).toEqual(query);
    s.exit();
    expect(s.temporary).toBe(false);
    expect(s.restoration?.query).toEqual(query);
  });
});
