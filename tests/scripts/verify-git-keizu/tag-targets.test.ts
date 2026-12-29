import { spawnSync } from "node:child_process";
import { mkdtemp, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { expect, it, onTestFinished } from "vitest";

const guard = resolve(".claude/skills/verify-git-keizu/scripts/tag-targets.sh");

async function createDemo() {
  const home = await mkdtemp(join(await realpath(tmpdir()), "keizu-targets-"));
  onTestFinished(() => rm(home, { recursive: true }));
  const env = {
    PATH: process.env.PATH,
    HOME: home,
    KEIZU_VERIFY_HOME: home,
    KEIZU_VERIFY_RUN: "ja-1.0",
    GIT_ALLOW_PROTOCOL: "file",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1"
  };
  const run = join(home, "runs", env.KEIZU_VERIFY_RUN);
  const repo = join(run, "demo", "trailmap");
  const origin = join(run, "origin.git");
  const backup = join(run, "backup.git");
  function git(...args: string[]): void {
    const result = spawnSync("git", args, { env, encoding: "utf8" });
    expect(result.status, result.stderr).toBe(0);
  }
  git("init", "-q", "--template=", repo);
  git("init", "-q", "--bare", "--template=", origin);
  git("-C", repo, "remote", "add", "origin", origin);
  await writeFile(join(run, "instance.json"), JSON.stringify({ repo, locale: "ja" }));
  const check = () => spawnSync("bash", [guard], { env, encoding: "utf8" });
  return { git, run, repo, origin, backup, check };
}

it("lists both exact local push targets", async () => {
  const { git, repo, origin, backup, check } = await createDemo();
  git("init", "-q", "--bare", "--template=", backup);
  git("-C", repo, "remote", "add", "backup", backup);
  git("-C", repo, "remote", "set-url", "origin", `${origin}.fetch`);
  git("-C", repo, "config", "remote.origin.pushurl", origin);
  const result = check();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toBe(`backup: ${backup}\norigin: ${origin}\n`);
});

it.each([
  { name: "a trailing newline", urls: (origin: string) => [`${origin}\n`] },
  { name: "an empty final push URL", urls: (origin: string) => [origin, ""] },
  { name: "a second destination", urls: (origin: string) => [origin, `${origin}.other`] }
])("rejects $name in origin's push configuration", async ({ urls }) => {
  const { git, repo, origin, check } = await createDemo();
  // Git versions that clear the list on an empty value must also get an unsafe fallback.
  git("-C", repo, "remote", "set-url", "origin", `${origin}.fetch`);
  for (const url of urls(origin)) {
    git("-C", repo, "config", "--add", "remote.origin.pushurl", url);
  }
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toBe("Unsafe push target for origin; do not push\n");
  expect(result.stdout).toBe("");
});

it.each([".git", "commondir", "symlink"])("rejects an origin redirected via %s", async (kind) => {
  const { git, origin, backup, check } = await createDemo();
  git("init", "-q", "--bare", "--template=", backup);
  if (kind === "symlink") {
    await rename(origin, `${origin}.old`);
    await symlink(backup, origin, "dir");
  } else {
    await writeFile(join(origin, kind), kind === ".git" ? `gitdir: ${backup}\n` : `${backup}\n`);
  }
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toBe("Unsafe push target for origin; do not push\n");
  expect(result.stdout).toBe("");
});

it.each(["locale", "repo"])("rejects a different demo %s", async (field) => {
  const { run, repo, check } = await createDemo();
  const instance = { repo, locale: "ja", [field]: field === "locale" ? "en" : `${repo}.other` };
  await writeFile(join(run, "instance.json"), JSON.stringify(instance));
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toBe("Requires this run's Japanese demo\n");
  expect(result.stdout).toBe("");
});
