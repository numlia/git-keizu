import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { expect, it, onTestFinished } from "vitest";

const scripts = resolve(".claude/skills/verify-git-keizu/scripts");

it.each(["GIT_DIR", "all six paths"])(
  "isolates shell and standalone Git calls with %s inherited",
  async (condition) => {
    const home = await mkdtemp(join(await realpath(tmpdir()), "keizu-env-"));
    onTestFinished(() => rm(home, { recursive: true }));
    const target = join(home, "target");
    const other = join(home, "other");
    const gitDir = join(other, ".git");
    const env = {
      HOME: home,
      PATH: process.env.PATH,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_ALLOW_PROTOCOL: "file",
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "verify.policy",
      GIT_CONFIG_VALUE_0: "retained"
    };
    function git(cwd: string, ...args: string[]) {
      const result = spawnSync("git", args, { cwd, env, encoding: "utf8" });
      expect(result.status, result.stderr).toBe(0);
      return result.stdout.trim();
    }
    for (const repo of [target, other]) {
      await mkdir(repo);
      git(repo, "init", "-q", "-b", "main", "--template=");
      await writeFile(join(repo, "file"), repo);
      git(repo, "add", "file");
      git(
        repo,
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.org",
        "commit",
        "-qm",
        "initial"
      );
    }
    git(other, "tag", "keep");
    await writeFile(join(other, "file"), "staged");
    git(other, "add", "file");
    const snapshot = async () => ({
      refs: git(other, "show-ref", "--head"),
      index: await readFile(join(gitDir, "index")),
      staged: git(other, "show", ":file"),
      file: await readFile(join(other, "file"), "utf8")
    });
    const before = await snapshot();
    const head = git(target, "rev-parse", "HEAD");
    const dir = join(target, "scripts");
    const runDir = join(target, ".tmp", "verify-git-keizu", "runs", "test");
    await mkdir(dir);
    await mkdir(runDir, { recursive: true });
    await copyFile(join(scripts, "env.sh"), join(dir, "env.sh"));
    await copyFile(join(scripts, "keizu.mjs"), join(dir, "keizu.mjs"));
    await mkdir(join(target, "out"));
    await mkdir(join(target, "src"));
    await mkdir(join(target, "web"));
    await writeFile(join(target, "out", "extension.js"), "");
    await writeFile(
      join(runDir, "instance.json"),
      JSON.stringify({ repoRoot: target, buildHead: head, runDir, pid: -1, port: 0 })
    );
    // Probe Git's effective paths, object stores and policy before forwarding each real call.
    const log = join(home, "probe");
    await writeFile(
      join(home, "git"),
      `#!/bin/bash
set -euo pipefail
export PATH="\${PATH#*:}"
{
  git -C "$2" rev-parse --show-toplevel --absolute-git-dir --path-format=absolute --git-common-dir --git-path index --git-path objects
  git -C "$2" count-objects -v | awk '/^alternate:/ {print}'
  git -C "$2" config --get verify.policy
  git -C "$2" -c protocol.file.allow=never ls-remote "$HOME/target" HEAD
} >> "$HOME/probe"
exec git "$@"
`,
      { mode: 0o700 }
    );
    const options = {
      cwd: home,
      encoding: "utf8" as const,
      env: {
        ...env,
        PATH: `${home}:${env.PATH}`,
        KEIZU_VERIFY_RUN: "test",
        GIT_DIR: gitDir,
        ...(condition === "GIT_DIR"
          ? {}
          : {
              GIT_WORK_TREE: other,
              GIT_COMMON_DIR: gitDir,
              GIT_INDEX_FILE: join(gitDir, "index"),
              GIT_OBJECT_DIRECTORY: join(gitDir, "objects"),
              GIT_ALTERNATE_OBJECT_DIRECTORIES: join(gitDir, "objects")
            })
      }
    };
    const shell = join(home, "shell.sh");
    await writeFile(
      shell,
      'set -eu\nsource "$1"\necho "$RUNS_DIR/$KEIZU_VERIFY_RUN"\ngit -C "$REPO_ROOT" add file\n'
    );
    await writeFile(join(target, "file"), "new target");
    const result = spawnSync("bash", [shell, join(dir, "env.sh")], options);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe(runDir);
    expect(git(target, "show", ":file")).toBe("new target");
    expect(await snapshot()).toEqual(before);
    // The fixture deliberately has no running VS Code; doctor still reports its checkout HEAD.
    const doctor = spawnSync(process.execPath, [join(dir, "keizu.mjs"), "doctor"], options);
    expect(doctor.status, doctor.stderr).toBe(1);
    expect(doctor.stdout).toContain("FAIL process:");
    expect(doctor.stdout).toContain(`ok   head: checkout HEAD ${head.slice(0, 12)}`);
    expect(await snapshot()).toEqual(before);
    const metadata = join(target, ".git");
    const expected = [
      target,
      metadata,
      metadata,
      join(metadata, "index"),
      join(metadata, "objects"),
      "retained",
      `${head}\tHEAD`,
      ""
    ].join("\n");
    expect(await readFile(log, "utf8")).toBe(expected.repeat(4));
  }
);
