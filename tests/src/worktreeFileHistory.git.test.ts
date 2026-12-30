// @see docs/testing/perspectives/src/dataSource-test/07-file-history-02.md
import { execFileSync, spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => ({ Uri: { file: (fsPath: string) => ({ fsPath }) } }));
const showUncommittedChanges = vi.fn(() => false);
vi.mock("../../src/config", () => ({
  getConfig: () => ({
    gitPath: () => ["git"],
    dateType: () => "Author Date",
    showUncommittedChanges
  })
}));
import { DataSource } from "../../src/dataSource";
import { GitHistorySearch } from "../../src/gitHistorySearch";
import { type FileGraphQuery, isWorktreeHistoryMatch, type ProbeInput } from "../../src/types";

function git(dir: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  }).trimEnd();
}
async function init(dir: string, ...options: string[]) {
  await mkdir(dir, { recursive: true });
  git(dir, "init", "-qb", "main", ...options);
  git(dir, "config", "user.name", "Bob");
  git(dir, "config", "user.email", "bob@example.org");
  git(dir, "config", "commit.gpgSign", "false");
}
function commit(dir: string, message = "commit", ...options: string[]) {
  git(dir, "add", "-A");
  git(dir, "commit", "--allow-empty", "-qm", message, ...options);
  return git(dir, "rev-parse", "HEAD");
}
const fresh = () => new AbortController().signal;
const ok = (stdout: string) => ({ kind: "exit" as const, code: 0, stdout, stderr: "" });
const failed = {
  kind: "exit" as const,
  code: 128,
  stdout: "",
  stderr: "simulated Git read failure"
};
let root: string, repo: string, ds: DataSource;
beforeEach(async () => {
  showUncommittedChanges.mockReturnValue(false);
  root = await realpath(await mkdtemp(join(tmpdir(), "keizu-worktree-history-")));
  repo = join(root, "repo");
  await init(repo);
  ds = new DataSource();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});
function pathOf(file: string) {
  return join(repo, file);
}
function put(file: string, text = "") {
  return writeFile(pathOf(file), text);
}
function resolveFile(file: string, signal = fresh()) {
  return ds.resolveWorktreeFile(pathOf(file), signal);
}
function origin(
  dir: string,
  filePath: string,
  originHash: string,
  branchRef: string | null = "refs/heads/main"
) {
  return { kind: "ok", file: { repo: dir.split(sep).join("/"), filePath, originHash, branchRef } };
}
function intercept(fn: (args: string[]) => ReturnType<typeof ok> | undefined) {
  const reads = ds as unknown as {
    spawnGitProcess: (typeof ds)["spawnGitProcess"];
  };
  const real = reads.spawnGitProcess.bind(ds);
  return vi
    .spyOn(reads, "spawnGitProcess")
    .mockImplementation(async (args, cwd, signal) => fn(args) ?? (await real(args, cwd, signal)));
}
function children(fn: (args: string[]) => ReturnType<(typeof ds)["spawnGitChild"]> | undefined) {
  const reads = ds as unknown as { spawnGitChild: (typeof ds)["spawnGitChild"] };
  const real = reads.spawnGitChild.bind(ds);
  return vi
    .spyOn(reads, "spawnGitChild")
    .mockImplementation((args, cwd) => fn(args) ?? real(args, cwd));
}

describe("resolving and traversing the committed file", () => {
  // Case: TC-409
  it("resolves a tracked edit at an unrelated tip", async () => {
    await mkdir(pathOf("src"));
    const name = "src/format.ts";
    await put(name, "committed");
    const changed = commit(repo);
    await put("README", "other");
    const tip = commit(repo);
    await put(name, "dirty");
    const result = await resolveFile(name);
    expect(result).toEqual(origin(repo, name, tip));
    if (result.kind !== "ok") throw new Error("Expected a committed origin");
    const history = await ds.getFileHistory(
      result.file.repo,
      result.file.originHash,
      name,
      fresh()
    );
    expect(history?.map((row) => row.hash)).toEqual([changed]);
  });
  // Case: TC-410
  it("resolves nested and linked worktree origins independently", async () => {
    await put("x", "primary");
    const first = commit(repo);
    const linked = join(root, "linked"),
      nested = pathOf("nested");
    git(repo, "worktree", "add", "-q", "--detach", linked, first);
    await writeFile(join(linked, "x"), "linked");
    const detached = commit(linked);
    await init(nested);
    await writeFile(join(nested, "x"), "nested");
    const own = commit(nested);
    for (const [dir, head, ref] of [
      [repo, first, "refs/heads/main"],
      [linked, detached, null],
      [nested, own, "refs/heads/main"]
    ] as const)
      expect(await ds.resolveWorktreeFile(join(dir, "x"), fresh())).toEqual(
        origin(dir, "x", head, ref)
      );
  });
  // Case: TC-410
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "reports unreadable checkout metadata without selecting an enclosing repository",
    async () => {
      const inner = pathOf("inner");
      await mkdir(inner);
      await put("outer-file", "content");
      await put("inner/target", "outer version");
      commit(repo);
      await init(inner);
      await put("inner/target", "inner version");
      commit(inner);
      for (const admin of [join(inner, ".git"), pathOf(".git")]) {
        await chmod(admin, 0);
        try {
          expect(
            await resolveFile(admin === pathOf(".git") ? "outer-file" : "inner/target")
          ).toEqual({ kind: "error" });
        } finally {
          await chmod(admin, 0o755);
        }
      }
    }
  );

  // Case: TC-411
  it("finds a root addition even when Git suppresses root diff display", async () => {
    await put("target", "content");
    const tip = commit(repo);
    for (const setting of ["false", "true"]) {
      git(repo, "config", "log.showRoot", setting);
      const history = await ds.getFileHistory(repo, tip, "target", fresh(), "worktree");
      expect(history?.map((entry) => entry.hash)).toEqual([tip]);
    }
  });

  // Case: TC-411
  it("accepts empty blobs and exact literal Git names", async () => {
    for (const name of [
      "empty",
      "a[A]",
      "aA",
      "SpAc e",
      "テスト",
      ...(process.platform === "win32" ? [] : ["tab\tfile"])
    ]) {
      await put(name);
      const tip = commit(repo, name);
      expect(await resolveFile(name)).toEqual(origin(repo, name, tip));
      expect(
        (await ds.getFileHistory(repo, tip, name, fresh(), "worktree"))?.map((entry) => entry.hash)
      ).toEqual([tip]);
    }
    const selected = await resolveFile("a[A]");
    expect(selected.kind).toBe("ok");
    if (selected.kind === "ok") {
      const { originHash, filePath } = selected.file;
      const history = await ds.getFileHistory(repo, originHash, filePath, fresh(), "worktree");
      expect(history?.map((entry) => entry.historicalPath)).toEqual(["a[A]"]);
    }
  });
  // Case: TC-441
  it.skipIf(process.platform === "win32")(
    "shows a type change in file history and commit details",
    async () => {
      const name = "tracked";
      await symlink("destination", pathOf(name));
      const birth = commit(repo);
      await rm(pathOf(name));
      await put(name, "regular file");
      const changed = commit(repo);
      expect(await resolveFile(name)).toEqual(origin(repo, name, changed));
      for (const mode of ["worktree", "historical"] as const) {
        const history = await ds.getFileHistory(repo, changed, name, fresh(), mode);
        expect(history?.map(({ hash, type }) => [hash, type])).toEqual([
          [changed, "M"],
          [birth, "A"]
        ]);
      }
      expect((await ds.commitDetails(repo, changed, true, false))?.fileChanges).toContainEqual(
        expect.objectContaining({ type: "M", oldFilePath: name, newFilePath: name })
      );
    }
  );
  // Case: TC-439
  it("ends a copied worktree lineage at the destination birth", async () => {
    for (const [source, destination, text] of [
      ["empty-source", "empty-dest", ""],
      ["source", "copy", "identical file contents"]
    ]) {
      await put(source, text);
      commit(repo);
      await put(destination, text);
      const birth = commit(repo);
      git(repo, "mv", destination, `renamed-${destination}`);
      const renamed = commit(repo);
      const history = await ds.getFileHistory(
        repo,
        renamed,
        `renamed-${destination}`,
        fresh(),
        "worktree"
      );
      expect(
        history?.map(({ hash, type, historicalPath }) => ({ hash, type, historicalPath }))
      ).toEqual([
        { hash: renamed, type: "R", historicalPath: `renamed-${destination}` },
        { hash: birth, type: "A", historicalPath: destination }
      ]);
    }
  });
  // Case: TC-412
  it.skipIf(process.platform === "win32")(
    "preserves symlink leaves through directory aliases",
    async () => {
      await symlink("missing", pathOf("link"));
      const head = commit(repo);
      const alias = join(root, "alias");
      await symlink(repo, alias);
      expect(await ds.resolveWorktreeFile(join(alias, "link"), fresh())).toEqual(
        origin(repo, "link", head)
      );
      expect((await ds.getFileHistory(repo, head, "link", fresh()))?.map((e) => e.hash)).toEqual([
        head
      ]);
    }
  );
  // Case: TC-413
  it("reports the same absence for every absent HEAD path", async () => {
    for (const name of ["old", "renamed", "deleted"]) await put(name, name);
    commit(repo);
    git(repo, "rm", "deleted");
    commit(repo);
    git(repo, "mv", "old", "staged-rename");
    await rename(pathOf("renamed"), pathOf("unstaged-rename"));
    for (const name of ["untracked", "added", "deleted"]) await put(name);
    git(repo, "add", "added");
    for (const filePath of ["untracked", "added", "deleted", "staged-rename", "unstaged-rename"])
      expect(await resolveFile(filePath)).toEqual({ kind: "absent", filePath });
  });
  // Case: TC-414
  it("rejects folders trees and gitlinks", async () => {
    await put("x");
    const oid = commit(repo);
    expect(await ds.resolveWorktreeFile(repo, fresh())).toEqual({ kind: "ineligible" });
    for (const mode of ["040000 tree", "160000 commit"]) {
      const fault = intercept((args) =>
        args.includes("ls-tree") ? ok(`${mode} ${oid}\tx\0`) : undefined
      );
      expect(await resolveFile("x")).toEqual({ kind: "ineligible" });
      fault.mockRestore();
    }
  });
  // Case: TC-415
  it.skipIf(process.platform === "win32")(
    "rejects native paths that alias another graph key",
    async () => {
      const alias = join(root, "a\\b"),
        other = join(root, "a", "b");
      for (const dir of [alias, other]) {
        await init(dir);
        await writeFile(join(dir, "x"), dir);
        commit(dir);
      }
      expect(await ds.resolveWorktreeFile(join(alias, "x"), fresh())).toEqual({
        kind: "ineligible"
      });
      expect(await ds.resolveWorktreeFile(join(other, "x"), fresh())).toEqual(
        origin(other, "x", git(other, "rev-parse", "HEAD"))
      );
      await put("x\\y");
      commit(repo);
      expect(await resolveFile("x\\y")).toEqual({ kind: "ineligible" });
    }
  );
  // Case: TC-416
  it("requires a lossless root and file path", async () => {
    repo = join(root, process.platform === "win32" ? "spaced repo" : "repo \t ");
    await init(repo);
    await mkdir(pathOf("sub"));
    await put("sub/x");
    const head = commit(repo);
    expect(await resolveFile("sub/x")).toEqual(origin(repo, "sub/x", head));
    const other = join(root, "outside");
    await init(other);
    const fault = intercept((args) =>
      args.includes("--show-toplevel") ? ok(`${other}\n`) : undefined
    );
    expect(await resolveFile("sub/x")).toEqual({ kind: "ineligible" });
    fault.mockRestore();
    children((args) =>
      args.includes("--show-toplevel")
        ? spawn(process.execPath, ["-e", "process.stdout.write(Buffer.from([255,10]))"])
        : undefined
    );
    expect(await resolveFile("sub/x")).toEqual({ kind: "error" });
  });
  // Case: TC-417
  it("distinguishes an unborn branch from a revision read failure", async () => {
    await put("x");
    expect(await resolveFile("x")).toEqual({ kind: "unborn" });
    intercept((args) => (args.includes("HEAD^{commit}") ? failed : undefined));
    expect(await resolveFile("x")).toEqual({ kind: "error" });
  });
  // Case: TC-418
  it("reads SHA-256 history and details but rejects malformed revisions", async () => {
    repo = join(root, "sha256");
    await init(repo, "--object-format=sha256");
    await put("x");
    const head = commit(repo);
    expect(head).toHaveLength(64);
    expect(await resolveFile("x")).toEqual(origin(repo, "x", head));
    expect(await ds.getFileHistory(repo, head, "x")).toMatchObject([{ hash: head, type: "A" }]);
    expect(await ds.getFileHistory(repo, head, "x", fresh(), "worktree")).toMatchObject([
      { hash: head, type: "A", historicalPath: "x" }
    ]);
    expect(await ds.commitDetails(repo, head, false, false)).toMatchObject({
      hash: head,
      fileChanges: [{ newFilePath: "x", type: "A" }]
    });
    for (const value of ["123abcd", "invalid"]) {
      const fault = intercept((args) =>
        args.includes("HEAD^{commit}") ? ok(`${value}\n`) : undefined
      );
      expect(await resolveFile("x")).toEqual({ kind: "error" });
      fault.mockRestore();
    }
  });
  // Case: TC-419
  it("validates both revision and attachment at capture close", async () => {
    await put("x");
    const head = commit(repo);
    git(repo, "branch", "other");
    for (const transition of ["detach", "attach", "switch", "advance"]) {
      git(repo, "checkout", "-q", "main");
      if (transition === "attach") git(repo, "checkout", "-q", "--detach");
      let moved = false;
      const fault = intercept((args) => {
        if (args.includes("status") && !moved) {
          moved = true;
          if (transition === "advance") commit(repo, "later");
          else
            git(
              repo,
              "checkout",
              "-q",
              transition === "detach" ? "--detach" : transition === "attach" ? "main" : "other"
            );
        }
        return undefined;
      });
      expect(await resolveFile("x"), transition).toEqual({ kind: "changed" });
      fault.mockRestore();
    }
    git(repo, "checkout", "-q", "--detach", head);
    expect(await resolveFile("x")).toEqual(origin(repo, "x", head, null));
  });
  // Case: TC-420
  it("rejects unverified tree records", async () => {
    await put("x");
    const oid = commit(repo),
      record = `100644 blob ${oid}\tx`;
    for (const result of [
      failed,
      ok(record),
      ok(`${record}\0extra\0`),
      ok("bad\tx\0"),
      ok(`100644 blob ${oid}\ty\0`)
    ]) {
      const fault = intercept((args) => (args.includes("ls-tree") ? result : undefined));
      expect(await resolveFile("x")).toEqual({ kind: "error" });
      fault.mockRestore();
    }
  });
  async function createMergeBirth() {
    await put("f", "first");
    commit(repo);
    git(repo, "rm", "f");
    commit(repo);
    git(repo, "branch", "feature");
    await put("a", "a");
    commit(repo);
    git(repo, "checkout", "-q", "feature");
    await put("b", "b");
    commit(repo);
    git(repo, "checkout", "-q", "main");
    git(repo, "merge", "--no-commit", "feature");
    await put("f", "new incarnation");
    commit(repo);
    await put("f", "last edit");
    return commit(repo);
  }
  // Case: TC-421
  it("traverses qualifying merges from the full worktree origin", async () => {
    await put("f", "base");
    commit(repo);
    git(repo, "checkout", "-qb", "side");
    await put("f", "side");
    commit(repo);
    git(repo, "checkout", "-q", "main");
    await put("f", "main");
    const latest = commit(repo);
    git(repo, "merge", "--no-ff", "-s", "ours", "side", "-m", "retain main");
    const merge = git(repo, "rev-parse", "HEAD");
    await put("README");
    const tip = commit(repo);
    expect(git(repo, "log", "-1", "--format=%H", tip, "--", "f")).toBe(latest);
    expect(await ds.getFileHistory(repo, tip, "f", fresh(), "worktree")).toContainEqual(
      expect.objectContaining({ hash: merge, isMerge: true })
    );
    expect(
      (await ds.getFileHistory(repo, latest, "f", fresh(), "worktree"))?.map((e) => e.hash)
    ).not.toContain(merge);
  });
  // Case: TC-422
  it("distinguishes an empty walk from a failed walk", async () => {
    await put("old", "content");
    commit(repo);
    git(repo, "mv", "old", "new");
    const tip = commit(repo);
    expect(await ds.getFileHistory(repo, tip, "missing", fresh())).toEqual([]);
    expect((await ds.getFileHistory(repo, tip, "new"))?.map((e) => e.historicalPath)).toContain(
      "old"
    );
    for (const matches of [
      (args: string[]) => args.includes("--follow"),
      (args: string[]) => args.includes("--follow") && args.at(-1) === "old",
      (args: string[]) => args.includes("--merges")
    ]) {
      const fault = intercept((args) => (matches(args) ? failed : undefined));
      expect(await ds.getFileHistory(repo, tip, "new", fresh())).toBeNull();
      fault.mockRestore();
    }
    const merged = await createMergeBirth();
    intercept((args) => (args.includes("--parents") ? failed : undefined));
    expect(await ds.getFileHistory(repo, merged, "f", fresh(), "worktree")).toBeNull();
  });
  // Case: TC-423
  it("stops the running Git child and all remaining history reads", async () => {
    await put("old", "content");
    commit(repo);
    git(repo, "mv", "old", "new");
    const head = commit(repo);
    const merged = await createMergeBirth();
    for (const stop of ["--git-dir", "branch", "--show-toplevel", "old", "--merges", "--parents"]) {
      const controller = new AbortController();
      let paused: ReturnType<(typeof ds)["spawnGitChild"]> | undefined;
      const reads = children((args) => {
        if (args.includes(stop)) {
          paused = spawn(process.execPath, ["-e", "process.stdin.resume()"]);
          setImmediate(() => controller.abort());
          return paused;
        }
      });
      if (stop === "--git-dir")
        expect(await ds.isGitRepository(repo, controller.signal)).toBe(false);
      else if (stop === "branch")
        expect((await ds.getBranches(repo, true, controller.signal)).error).toBe(true);
      else if (stop === "--show-toplevel")
        expect(await resolveFile("new", controller.signal)).toEqual({ kind: "error" });
      else
        expect(
          await ds.getFileHistory(
            repo,
            stop === "--parents" ? merged : head,
            stop === "--parents" ? "f" : "new",
            controller.signal,
            "worktree"
          )
        ).toBeNull();
      expect(paused?.killed).toBe(true);
      expect(reads.mock.lastCall?.[0]).toContain(stop);
      reads.mockRestore();
    }
  });
});

describe("checked graph candidates", () => {
  const base = (): FileGraphQuery => ({
    repo,
    branches: [],
    authors: [],
    showRemoteBranches: true,
    commitOrdering: "date",
    extraStarts: []
  });
  function graph(q = base(), depth = 2, source = ds) {
    return source.getCommits(
      q.repo,
      q.branches,
      depth,
      q.showRemoteBranches,
      q.authors,
      q.commitOrdering,
      q.extraStarts
    );
  }
  function probe(
    hashes: string[],
    query = base(),
    signal = fresh(),
    depth = 2,
    overrides: Partial<ProbeInput> = {}
  ) {
    return ds.probeFileHistory(
      { query, depth, prefix: null, appliedRows: null, ...overrides },
      new Set(hashes),
      signal
    );
  }
  function commits(count: number) {
    // Fast-import gives long histories deterministic dates without one subprocess per commit.
    const input = Array.from(
      { length: count },
      (_, i) =>
        `commit refs/heads/main\ncommitter Bob <bob@example.org> ${1700000000 + i} +0000\ndata ${String(i).length}\n${i}\n\n`
    ).join("");
    execFileSync("git", ["fast-import", "--quiet"], {
      cwd: repo,
      input,
      stdio: ["pipe", "pipe", "pipe"]
    });
    git(repo, "reset", "--hard", "HEAD");
    return git(repo, "rev-list", "HEAD").split("\n");
  }
  async function stash() {
    await put("w", "stashed");
    git(repo, "stash", "push", "--include-untracked");
    const id = git(repo, "rev-parse", "refs/stash");
    git(repo, "branch", "stash-alias", id);
    return id;
  }
  function detached(from: string) {
    const wt = join(root, "detached");
    git(repo, "worktree", "add", "-q", "--detach", wt, from);
    const parent = commit(wt, "parent", "--author=Alice <alice@example.org>");
    const tip = commit(wt, "pin", "--author=Alice <alice@example.org>");
    return { wt, parent, tip };
  }
  function checked(load: Awaited<ReturnType<typeof graph>>) {
    if (load.history.kind !== "verified") throw new Error("Expected verified ordinary history");
    return { prefix: load.history, appliedRows: load.fileRowEvidence };
  }
  // Case: TC-436
  it("preserves stash membership on branch aliases when the display reflog fails", async () => {
    await put("target", "base");
    const baseHash = commit(repo);
    await put("target", "modified");
    git(repo, "stash", "push");
    const tip = git(repo, "rev-parse", "refs/stash");
    git(repo, "checkout", "-qb", "alias", tip);
    const history = await ds.getFileHistory(repo, tip, "target", fresh(), "worktree");
    const matches = new Set(history!.map((entry) => entry.hash));
    expect(matches.has(tip)).toBe(true);
    intercept((args) => (args[0] === "reflog" ? failed : undefined));
    const read = await graph(base(), 10);
    expect(read.fileRowEvidence.kind).toBe("unavailable");
    expect(read.commits.find((row) => row.hash === tip)).toMatchObject({
      fileHistoryIneligible: true
    });
    expect(read.commits.find((row) => isWorktreeHistoryMatch(row, matches))?.hash).toBe(baseHash);
  });

  // Case: TC-436
  it.skipIf(process.platform === "win32")(
    "keeps ordinary rows complete with a symlinked mailmap",
    async () => {
      await put("target", "content");
      await put("names", "Bob <bob@example.org>\n");
      await symlink("names", pathOf(".mailmap"));
      const tip = commit(repo);
      const load = await graph(base(), 10);
      expect(load.commits.find((row) => isWorktreeHistoryMatch(row, new Set([tip])))?.hash).toBe(
        tip
      );
      expect(load).toMatchObject({
        supplementalRowsComplete: true,
        fileRowEvidence: { kind: "unavailable" }
      });
    }
  );

  // Case: TC-436
  it("distinguishes removal from a failed repository check", async () => {
    expect(await ds.isGitRepository(repo, undefined, true)).toBe(true);
    expect(await ds.isGitRepository(root, undefined, true)).toBe(false);
    expect(await ds.isGitRepository(join(root, "removed"), undefined, true)).toBe(false);
    intercept(() => failed);
    expect(await ds.isGitRepository(repo, undefined, true)).toBeNull();
  });

  // Case: TC-436
  it("resolves HEAD independently before deciding whether dirty details still exist", async () => {
    showUncommittedChanges.mockReturnValue(true);
    await put("target", "original");
    const head = commit(repo);
    await put("target", "edit");
    let failRevision = false;
    intercept((args) =>
      args[0] === "show-ref" || (failRevision && args.includes("HEAD^{commit}"))
        ? failed
        : undefined
    );
    const recovered = await graph(base(), 10);
    expect(recovered.head).toBe(head);
    expect(recovered.commits[0].hash).toBe("*");
    failRevision = true;
    expect(await graph(base(), 10)).toMatchObject({ workingTreeStatusUnavailable: true });
  });

  // Case: TC-425
  it("keeps all known commits at the largest supported graph depth", async () => {
    const hashes = commits(3);
    const load = await graph(base(), Number.MAX_SAFE_INTEGER);
    expect(load.commits.map((row) => row.hash)).toEqual(hashes);
    expect(load.history).toMatchObject({ kind: "verified", requestedCount: 2_147_483_646 });
    expect(await probe([hashes[2]], base(), fresh(), 2_147_483_646)).toMatchObject({
      kind: "found",
      hash: hashes[2]
    });
  });
  // Case: TC-436
  it("reads the same file, prefix, stream and staged row with signature display enabled", async () => {
    await put("target", "content");
    const unsigned = commit(repo);
    const original = execFileSync("git", ["cat-file", "commit", unsigned], {
      cwd: repo,
      encoding: "utf8"
    });
    // The signature header is sufficient to exercise Git's human-readable verifier output.
    const signed = original.replace(
      "\n\n",
      "\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n dGVzdA==\n -----END PGP SIGNATURE-----\n\n"
    );
    const match = execFileSync("git", ["hash-object", "-w", "-t", "commit", "--stdin"], {
      cwd: repo,
      input: signed,
      encoding: "utf8"
    }).trim();
    git(repo, "update-ref", "refs/heads/main", match, unsigned);
    const tip = commit(repo, "unrelated tip");
    for (const enabled of ["false", "true"]) {
      git(repo, "config", "log.showSignature", enabled);
      const signal = fresh();
      const entries = await ds.getFileHistory(repo, tip, "target", signal, "worktree");
      expect(entries?.map((entry) => entry.hash)).toEqual([match]);
      const input = checked(await graph(base(), 1));
      const hit = await probe([match], base(), signal, 1, input);
      expect(hit).toMatchObject({ kind: "found", hash: match, position: 2 });
      if (hit.kind !== "found") throw new Error("Expected a signed match");
      const stage = await ds.materializeFileHistory(hit.proofId, 2, signal);
      expect(stage.kind === "ready" && stage.load.commits[1].hash).toBe(match);
    }
  });
  // Case: TC-436
  it("materializes a proven match with a tracked file named HEAD", async () => {
    await put("HEAD", "tracked file");
    git(repo, "add", "--", "HEAD");
    git(repo, "commit", "-qm", "file birth");
    const match = git(repo, "rev-parse", "--verify", "HEAD");
    git(repo, "commit", "--allow-empty", "-qm", "other change");
    const signal = fresh();
    const result = await probe([match], base(), signal, 1, checked(await graph(base(), 1)));
    if (result.kind !== "found") throw new Error("Expected the older change");
    expect(await ds.materializeFileHistory(result.proofId, 2, signal)).toMatchObject({
      kind: "ready",
      load: { authors: ["Bob"] }
    });
  });
  // Case: TC-433
  it.each(["missing", "invalid"])(
    "retains readable legacy worktrees with a %s sibling backlink",
    async (failure) => {
      const [start] = commits(2);
      const healthy = detached(start);
      const broken = join(root, "broken");
      git(repo, "worktree", "add", "-q", "--detach", broken, start);
      const backlink = join(git(broken, "rev-parse", "--absolute-git-dir"), "gitdir");
      if (failure === "missing") await rename(backlink, join(root, "held-backlink"));
      else await writeFile(backlink, "invalid\n");
      intercept((args) =>
        args[0] === "worktree" && args.includes("-z")
          ? { kind: "exit", code: 129, stdout: "", stderr: "error: unknown switch `z'\n" }
          : undefined
      );
      const result = await graph();
      expect(result.worktrees.branches.main).toEqual({
        path: repo.split(sep).join("/"),
        isMain: true
      });
      expect(result.worktrees.detached).toContainEqual({
        path: healthy.wt.split(sep).join("/"),
        head: healthy.tip,
        isMain: false
      });
      expect(result.commits.some((row) => row.hash === healthy.tip)).toBe(true);
      expect(result.fileRowEvidence.kind).toBe("unavailable");
      expect(await probe([healthy.tip])).toEqual({ kind: "error" });
    }
  );
  // Case: TC-433
  it("withholds row evidence when a linked checkout has lost its backlink", async () => {
    const [start] = commits(2);
    const { wt, tip } = detached(start);
    const gitdir = git(wt, "rev-parse", "--absolute-git-dir");
    await rename(join(gitdir, "gitdir"), join(gitdir, "held-backlink"));
    expect(git(wt, "rev-parse", "--verify", "HEAD")).toBe(tip);
    expect((await graph()).fileRowEvidence.kind).toBe("unavailable");
    expect(await probe([tip])).toEqual({ kind: "error" });
  });
  // Case: TC-433
  it("rejects an older stash record skipped by both Git reflog projections", async () => {
    commits(2);
    const older = await stash();
    await put("w", "second");
    git(repo, "stash", "push", "--include-untracked");
    expect(await probe([older])).toEqual({ kind: "end" });
    const location = pathOf(".git/logs/refs/stash");
    const raw = await readFile(location, "utf8");
    await writeFile(location, `x${raw.slice(1)}`);
    expect((await graph()).fileRowEvidence.kind).toBe("unavailable");
    expect(await probe([older])).toEqual({ kind: "error" });
  });
  // Case: TC-425
  it("rejects a partial traversal when a commit-graph entry loses its object", async () => {
    await put("target", "born");
    const birth = commit(repo);
    git(repo, "switch", "-qc", "feature");
    const feature = Array.from({ length: 8 }, (_, index) => commit(repo, String(index)));
    git(repo, "switch", "main");
    const tip = commit(repo, "unrelated tip");
    git(repo, "commit-graph", "write", "--reachable");

    const query = { ...base(), branches: ["feature"] };
    const prefix = checked(await graph(query, 1));
    const found = { kind: "found", hash: birth, position: 9 };
    const candidate = () => probe([birth], query, fresh(), 1, prefix);
    expect(await candidate()).toMatchObject(found);
    const middle = feature[2];
    const object = pathOf(`.git/objects/${middle.slice(0, 2)}/${middle.slice(2)}`);
    await rename(object, `${object}.unavailable`);
    try {
      const entries = await ds.getFileHistory(repo, tip, "target", fresh(), "worktree");
      expect(entries?.map((entry) => entry.hash)).toEqual([birth]);
      expect(await graph(query, 20)).toMatchObject({
        logIncomplete: true,
        history: { kind: "unavailable" }
      });
      expect(await candidate()).toEqual({ kind: "error" });
    } finally {
      await rename(`${object}.unavailable`, object);
    }
    expect(await candidate()).toMatchObject(found);
  });

  // Case: TC-425
  it("stops at the matching row before parsing an unrelated older record", async () => {
    commit(repo, "subject containing XX7Nal-YARtTpjCikii9nJxER19D6diSyk-AWkPb");
    commit(repo);
    commit(repo);
    await put("target");
    const match = commit(repo);
    commit(repo);
    const load = await graph(base(), 1);
    expect((await graph(base(), 3)).history.kind).toBe("verified");
    expect(await probe([match], base(), fresh(), 1, checked(load))).toMatchObject({
      kind: "found",
      hash: match,
      position: 2
    });
  });
  // Case: TC-440
  it.skipIf(process.platform === "win32").each([
    ["native", "\n\ncheckout"],
    ["legacy", "\n\ncheckout"],
    ["legacy", "\nlocked"],
    ["legacy", "\nHEAD notes"],
    ["legacy", "\n\nworktree /other"]
  ])("probes from both checkouts with %s output and path suffix %j", async (format, suffix) => {
    await put("target");
    const match = commit(repo);
    commit(repo);
    const linked = join(root, `linked${suffix}`);
    git(repo, "worktree", "add", "-qb", "linked", linked);
    if (format === "legacy") {
      intercept((args) =>
        args[0] === "worktree" && args.includes("-z")
          ? { kind: "exit", code: 129, stdout: "", stderr: "error: unknown switch `z'\n" }
          : undefined
      );
    }
    for (const cwd of [repo, linked]) {
      const query = { ...base(), repo: cwd };
      const load = await graph(query, 1);
      expect(load.worktrees.branches.linked.path).toBe(linked);
      expect(await probe([match], query, fresh(), 1, checked(load))).toMatchObject({
        kind: "found",
        hash: match,
        position: 2
      });
    }
  });
  // Case: TC-440
  it.skipIf(process.platform === "win32").each([true, false])(
    "reads a delimiter inside the legacy main worktree path with linked checkout %s",
    async (withLinked) => {
      const main = join(root, "main\n\nworktree checkout");
      await rename(repo, main);
      repo = main;
      await put("target");
      const match = commit(repo);
      commit(repo);
      const checkouts = [main];
      if (withLinked) {
        const linked = join(root, "linked");
        git(main, "worktree", "add", "-qb", "linked", linked);
        checkouts.push(linked);
      }
      intercept((args) =>
        args[0] === "worktree" && args.includes("-z")
          ? { kind: "exit", code: 129, stdout: "", stderr: "error: unknown switch `z'\n" }
          : undefined
      );
      for (const cwd of checkouts) {
        const query = { ...base(), repo: cwd };
        const load = await graph(query, 1);
        expect(load.worktrees.branches.main.path).toBe(main);
        expect(await probe([match], query, fresh(), 1, checked(load))).toMatchObject({
          kind: "found",
          hash: match,
          position: 2
        });
      }
    }
  );
  // Case: TC-436
  it("distinguishes a failed ordinary log from a verified empty author filter", async () => {
    commit(repo);
    const noMatches = await graph({ ...base(), authors: ["missing author"] }, 1);
    expect(noMatches.commits).toEqual([]);
    expect(noMatches.logIncomplete).toBeUndefined();
    intercept((args) =>
      args[0] === "log" && args.some((arg) => arg.startsWith("--max-count=")) ? failed : undefined
    );
    expect(await graph(base(), 1)).toMatchObject({
      logIncomplete: true,
      history: { kind: "unavailable" }
    });
  });
  // Case: TC-436
  it("rejects a staged graph when its working-tree status read fails", async () => {
    showUncommittedChanges.mockReturnValue(true);
    await put("target");
    const match = commit(repo);
    commit(repo);
    await put("target", "dirty");
    const signal = fresh();
    const baseLoad = await graph(base(), 1);
    expect(baseLoad.commits[0].hash).toBe("*");
    const hit = await probe([match], base(), signal, 1, checked(baseLoad));
    if (hit.kind !== "found") throw new Error(`Expected a match, got ${hit.kind}`);
    const fault = intercept((args) =>
      args.includes("status") && args.includes("-s") ? failed : undefined
    );
    expect(await ds.materializeFileHistory(hit.proofId, 3, signal)).toEqual({ kind: "error" });
    expect(await graph()).toMatchObject({ workingTreeStatusUnavailable: true });
    fault.mockRestore();
    const retried = await graph();
    expect(retried.workingTreeStatusUnavailable).toBeUndefined();
    expect(retried.commits[0].hash).toBe("*");
  });
  // Case: TC-440
  it("captures and probes a linked branch with Unicode whitespace", async () => {
    const name = "release\u30002026\u00a0";
    const file = "target.ts";
    const linked = join(root, "release");
    await put(file, "base");
    const baseHash = commit(repo);
    git(repo, "worktree", "add", "-qb", name, linked);
    await writeFile(join(linked, file), "release");
    const change = commit(linked);
    commit(linked, "unrelated tip");
    expect(await ds.resolveWorktreeFile(join(linked, file), fresh())).toEqual(
      origin(linked, file, git(linked, "rev-parse", "HEAD"), `refs/heads/${name}`)
    );
    const main = { ...base(), branches: ["main"] };
    const ordinary = await graph(main);
    expect(ordinary.fileRowEvidence.kind).toBe("verified");
    expect(ordinary.commits.map((row) => row.hash)).toEqual([baseHash]);
    expect(ordinary.worktrees.branches[name]).toEqual({
      path: linked.split(sep).join("/"),
      isMain: false
    });
    const selected = { ...base(), branches: [name] };
    expect((await ds.getBranches(repo, true)).branches).toContain(name);
    const load = await graph(selected, 1);
    const signal = fresh();
    const found = await probe([change], selected, signal, 1, checked(load));
    expect(found).toMatchObject({ kind: "found", query: selected, hash: change, position: 2 });
    if (found.kind !== "found") throw new Error("Expected an older match on the selected branch");
    const staged = await ds.materializeFileHistory(found.proofId, 2, signal);
    expect(staged.kind === "ready" && staged.load.commits[1].hash).toBe(change);
  });
  // Case: TC-424
  it("prefers an older match retained by the current filter", async () => {
    const older = commit(repo);
    const newer = commit(repo, "newer", "--author=Alice <alice@example.org>");
    const query = { ...base(), authors: ["Bob"] },
      members = [newer, older];
    expect(await probe(members, query)).toMatchObject({ kind: "found", hash: older, query });
    expect((await graph(query)).commits[0].hash).toBe(older);
  });
  // Case: TC-425
  it("counts only ordinary positions beyond a verified prefix", async () => {
    const rows = commits(930);
    detached(rows[3]);
    const load = await graph(base(), 300);
    expect(load.commits.length).toBeGreaterThan(300);
    const close = vi.spyOn(GitHistorySearch.prototype, "close");
    const found = await probe([rows[924]], base(), fresh(), 300, checked(load));
    expect(found).toMatchObject({ kind: "found", hash: rows[924], position: 925 });
    expect(close).toHaveBeenCalled();
    expect((await graph(base(), 925)).commits.map((row) => row.hash)).toContain(rows[924]);
  });
  // Case: TC-426
  it("scans beyond short prefixes and missing page tokens", async () => {
    const rows = commits(8),
      short = await graph(base(), 2);
    expect(await probe([rows[4]], base(), fresh(), 5, checked(short))).toMatchObject({
      kind: "found",
      position: 5,
      hash: rows[4]
    });
    expect(await probe(["missing"], base(), fresh(), 5, checked(short))).toEqual({ kind: "end" });
  });
  // Case: TC-427
  it("checks changed candidates from their own first row", async () => {
    const rows = commits(304),
      { tip } = detached(rows[2]),
      s = fresh();
    const filtered = { ...base(), authors: ["Bob"] };
    expect(await probe([tip], filtered, s, 300, checked(await graph(filtered, 300)))).toEqual({
      kind: "end"
    });
    expect(await probe([tip], base(), s, 300)).toMatchObject({
      kind: "found",
      hash: tip,
      position: null
    });
    expect((await graph(base(), 300)).commits.map((row) => row.hash)).toContain(tip);
  });
  // Case: TC-428
  it("skips branch-reachable stash hashes during the scan", async () => {
    const rows = commits(5),
      stashed = await stash();
    const full = await graph(base(), 30);
    expect(full.commits.find((row) => row.hash === stashed)?.stash?.selector).toBe(
      "refs/stash@{0}"
    );
    const actual = full.commits.find(
      (row) => [stashed, rows[4]].includes(row.hash) && row.stash === null
    );
    const position =
      git(repo, "log", "--date-order", "--branches", "--tags", "--remotes", "--format=%H")
        .split("\n")
        .indexOf(rows[4]) + 1;
    expect(await probe([stashed, rows[4]])).toMatchObject({
      kind: "found",
      hash: actual!.hash,
      position
    });
  });
  // Case: TC-429
  it("exhausts stash-only membership without offering a reveal", async () => {
    commits(4);
    const only = await stash();
    expect(await probe([only])).toEqual({ kind: "end" });
  });
  // Case: TC-430
  it.each(["branch", "detached start"])(
    "keeps the filtered file match when a local path also names the %s",
    async (source) => {
      const query = { ...base(), branches: ["main"] };
      await put("target.ts", "first");
      let match = commit(repo);
      let checkout = repo;
      if (source === "detached start") {
        checkout = join(root, "detached");
        git(repo, "worktree", "add", "-q", "--detach", checkout, match);
        await writeFile(join(checkout, "target.ts"), "detached change");
        match = commit(checkout);
      }
      const tip = commit(checkout, "unrelated");
      if (source === "detached start") {
        query.extraStarts.push(tip);
        await put(tip);
      } else {
        await mkdir(pathOf("main"));
      }
      const signal = fresh();
      const entries = await ds.getFileHistory(checkout, tip, "target.ts", signal, "worktree");
      expect(entries?.[0].hash).toBe(match);
      const load = await graph(query, 1);
      const hit = await probe([match], query, signal, 1, checked(load));
      expect(hit).toMatchObject({ kind: "found", query, hash: match, position: 2 });
      if (hit.kind !== "found") throw new Error("Expected the filtered match");
      const staged = await ds.materializeFileHistory(hit.proofId, 2, signal);
      expect(staged.kind === "ready" && staged.load.commits[1].hash).toBe(match);
    }
  );
  // Case: TC-430
  it("unions detached ancestry with the candidate starts", async () => {
    const rows = commits(5),
      { tip, parent } = detached(rows[4]);
    git(repo, "tag", "v1", rows[2]);
    git(repo, "update-ref", "refs/remotes/origin/tip", rows[1]);
    for (const branches of [[], ["main"]]) {
      const query = { ...base(), branches, extraStarts: [tip] },
        full = await graph(query, 20);
      expect(full.commits.filter((row) => row.hash === parent)).toHaveLength(1);
      expect(full.commits.map((row) => row.hash)).toContain(rows[0]);
      expect(await probe([parent, rows[2]], query, fresh(), 20)).toMatchObject({
        kind: "found",
        hash: full.commits.find((row) => [parent, rows[2]].includes(row.hash))!.hash
      });
    }
  });
  // Case: TC-431
  it("rechecks prior candidate exhaustion before offering a result", async () => {
    const [hash] = commits(5),
      s = fresh();
    expect(await probe([hash], { ...base(), authors: ["Alice"] }, s)).toEqual({ kind: "end" });
    git(repo, "tag", "after-exhaustion");
    expect(await probe([hash], base(), s)).toEqual({ kind: "changed" });
  });
  // Case: TC-432
  it.each(["ref", "graft", "replacement mode", "detached tip", "stash"])(
    "rechecks ordinary and row evidence before reporting hits or end",
    async (change) => {
      const rows = commits(5),
        { wt } = detached(rows[2]);
      await stash();
      for (const [i, members] of [
        [0, [rows[0]]],
        [1, []]
      ] as const) {
        let listings = 0;
        const fault = intercept((args) => {
          if (args[0] === "worktree" && args.includes("-z") && ++listings === 2) {
            switch (change) {
              case "ref":
                git(repo, "tag", `after-window-${i}`);
                break;
              case "graft":
                writeFileSync(pathOf(".git/info/grafts"), `${rows[2 + i]}\n`);
                break;
              case "replacement mode":
                git(repo, "config", "core.useReplaceRefs", i === 0 ? "false" : "true");
                break;
              case "detached tip":
                commit(wt, `move ${i}`);
                break;
              case "stash":
                if (i === 0) git(repo, "stash", "drop");
                else {
                  writeFileSync(pathOf("next"), "another stash");
                  git(repo, "stash", "push", "--include-untracked");
                }
            }
          }
          return undefined;
        });
        expect(await probe([...members], base(), fresh(), 50), change).toEqual({ kind: "changed" });
        fault.mockRestore();
      }
    }
  );
  // Case: TC-433
  it("distinguishes unavailable row evidence from an empty stash", async () => {
    const [hash] = commits(5);
    expect(await probe([hash])).toMatchObject({ kind: "found", hash });
    const { tip } = detached(hash);
    await stash();
    for (const [arg, other, invalid] of [
      ["worktree", "list", failed],
      ["worktree", "list", ok("worktree /unfinished\n")],
      ["reflog", "--", failed],
      ["reflog", "--", ok("bad\n")],
      ["log", "--no-walk=sorted", failed]
    ] as const) {
      const fault = intercept((args) =>
        args[0] === arg && args.includes(other) ? invalid : undefined
      );
      expect(await probe([tip])).toEqual({ kind: "error" });
      fault.mockRestore();
    }
    git(repo, "tag", "visible");
    git(repo, "update-ref", "refs/remotes/origin/broken", hash);
    await writeFile(pathOf(".git/refs/remotes/origin/broken"), `${"f".repeat(40)}\n`);
    const visible = await graph({ ...base(), showRemoteBranches: false }, 20);
    expect(visible.fileRowEvidence).toEqual({ kind: "unavailable" });
    expect(visible.commits.flatMap((row) => row.refs.map((ref) => ref.name))).toContain("visible");
  });
  // Case: TC-434
  it("closes the scan reader on every terminal path", async () => {
    commits(8);
    for (const expected of ["end", "cancelled", "error"]) {
      const c = new AbortController(),
        close = vi.spyOn(GitHistorySearch.prototype, "close");
      const reader = children((args) => {
        if (!args.includes("--skip=2")) return;
        if (expected === "error")
          return spawn(process.execPath, ["-e", "process.stdout.write('broken\\n')"]);
        if (expected === "cancelled") {
          setImmediate(() => c.abort());
          return spawn(process.execPath, ["-e", "process.stdin.resume()"]);
        }
      });
      expect(await probe([], base(), c.signal)).toEqual({ kind: expected });
      expect(close).toHaveBeenCalled();
      reader.mockRestore();
      close.mockRestore();
    }
  });
  // Case: TC-435
  it("materializes the proven query at the accepted depth", async () => {
    const rows = commits(8),
      { parent, tip } = detached(rows[4]);
    for (const commitOrdering of ["date", "author-date", "topo"] as const) {
      const q = { ...base(), commitOrdering, extraStarts: [tip] },
        s = fresh(),
        hit = await probe([parent], q, s);
      if (hit.kind !== "found") throw new Error(`Expected found, got ${hit.kind}`);
      const ready = await ds.materializeFileHistory(hit.proofId, 15, s);
      const full = await graph(q, 15, new DataSource());
      expect(ready).toMatchObject({
        kind: "ready",
        load: { commits: full.commits, head: full.head, fileRowEvidence: full.fileRowEvidence }
      });
    }
  });
  // Case: TC-436
  it("checks eligibility evidence around materialization", async () => {
    const [hash] = commits(5),
      { wt } = detached(hash);
    await stash();
    for (const change of ["pin", "stash", "unreadable"]) {
      const s = fresh(),
        hit = await probe([hash], base(), s);
      if (hit.kind !== "found") throw new Error("Expected a verified proof");
      if (change === "pin") commit(wt);
      else if (change === "stash") git(repo, "stash", "drop");
      else intercept((args) => (args[0] === "worktree" ? failed : undefined));
      expect(await ds.materializeFileHistory(hit.proofId, 10, s)).toEqual({
        kind: change === "unreadable" ? "error" : "changed"
      });
    }
  });
  // Case: TC-437
  it("requires checked evidence before reusing an applied miss", async () => {
    const rows = commits(5),
      input = checked(await graph());
    expect(
      await probe([rows[4]], base(), fresh(), 2, { ...input, appliedRows: { kind: "unavailable" } })
    ).toEqual({ kind: "error" });
    expect(
      await probe([rows[4]], base(), fresh(), 2, {
        ...input,
        prefix: { ...input.prefix, hashes: [rows[1], rows[0]] }
      })
    ).toEqual({ kind: "changed" });
    expect(
      await probe([rows[4]], base(), fresh(), 2, { prefix: input.prefix, appliedRows: null })
    ).toEqual({ kind: "error" });
    expect(await probe([rows[4]])).toMatchObject({ kind: "found", position: 5 });
  });
  // Case: TC-438
  it.each(["append", "full"])(
    "keeps a stash restored during the closing %s read ineligible",
    async (mode) => {
      await put("target", "base");
      const baseHash = commit(repo);
      await put("target", "edit");
      git(repo, "stash", "push");
      const stash = git(repo, "rev-parse", "refs/stash");
      git(repo, "checkout", "-qb", "alias", stash);
      git(repo, "stash", "drop");
      commit(repo, "one");
      commit(repo, "two");
      const query = { ...base(), branches: ["alias"] };
      const first = await graph(query, 2);
      expect(first.pageToken).toBeTypeOf("number");
      const beforeRefs = git(repo, "show-ref", "-d", "--head");
      let reads = 0;
      const fault = intercept((args) => {
        if (args[0] !== "show-ref" || ++reads !== 2) return undefined;
        git(repo, "stash", "store", "-m", "restored", stash);
        return ok(`${beforeRefs}\n`);
      });
      if (mode === "append") {
        expect(
          await ds.getNextHistoryPage({
            ...query,
            command: "loadCommits",
            maxCommits: 8,
            hard: false,
            pageToken: first.pageToken
          })
        ).toBeUndefined();
        fault.mockRestore();
      }
      const load = await graph(query, 8);
      const matches = new Set([stash, baseHash]);
      expect(load.commits.some((row) => row.hash === stash)).toBe(true);
      expect(load.commits.find((row) => isWorktreeHistoryMatch(row, matches))?.hash).toBe(baseHash);
    }
  );

  // Case: TC-438
  it("preserves query identity and ordinary paging across probes", async () => {
    const rows = commits(8),
      { tip, wt } = detached(rows[4]);
    for (const extraStarts of [[tip], []]) {
      if (extraStarts.length === 0) git(repo, "worktree", "remove", wt);
      const q = { ...base(), extraStarts };
      const first = await graph(q, 2);
      expect(await probe([rows[4]], q)).toMatchObject({ kind: "found" });
      const page = await ds.getNextHistoryPage({
        ...q,
        command: "loadCommits",
        maxCommits: 5,
        hard: false,
        pageToken: first.pageToken
      });
      const full = await graph(q, 5, new DataSource());
      if (extraStarts.length) {
        expect(page).toBeUndefined();
        expect((await graph(q, 5)).commits).toEqual(full.commits);
      } else {
        expect(page).toBeDefined();
        expect([...first.commits, ...page!.commits]).toEqual(full.commits);
      }
    }
  });
});
