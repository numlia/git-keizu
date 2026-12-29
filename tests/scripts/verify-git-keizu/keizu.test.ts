import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { expect, it, onTestFinished } from "vitest";

const cli = resolve(".claude/skills/verify-git-keizu/scripts/keizu.mjs");

async function readRunInfo(runId: string) {
  const home = await mkdtemp(join(tmpdir(), "keizu-info-"));
  onTestFinished(() => rm(home, { recursive: true }));
  const active = join(home, "runs", "ja-1.0");
  const saved = join(home, "evidence", "finished");
  await mkdir(active, { recursive: true });
  await mkdir(saved, { recursive: true });
  await writeFile(join(active, "instance.json"), JSON.stringify({ runId: "ja-1.0" }));
  await writeFile(join(saved, "instance.json"), JSON.stringify({ runId: "finished" }));
  return spawnSync(process.execPath, [cli, "info"], {
    encoding: "utf8",
    env: { ...process.env, KEIZU_VERIFY_HOME: home, KEIZU_VERIFY_RUN: runId }
  });
}

it("reads metadata for a run ID with an embedded dot", async () => {
  const result = await readRunInfo("ja-1.0");
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({ runId: "ja-1.0" });
});

it.each(["../evidence/finished", ".", "..", ".hidden", "nested/run"])(
  "rejects run ID %s before looking up metadata",
  async (runId) => {
    const result = await readRunInfo(runId);
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe("Use a simple run id, not a path");
    expect(result.stdout).toBe("");
  }
);

it("records a failed readiness connection in the run's action log", async () => {
  const home = await mkdtemp(join(tmpdir(), "keizu-actions-"));
  try {
    const runDir = join(home, "runs", "offline");
    const evidenceDir = join(home, "evidence", "offline");
    const playwright = join(home, "playwright.mjs");
    await mkdir(runDir, { recursive: true });
    await writeFile(
      playwright,
      'export const chromium = { async connectOverCDP() { throw new Error("connection refused"); } };'
    );
    await writeFile(
      join(runDir, "instance.json"),
      JSON.stringify({ evidenceDir, playwright, port: 1234 })
    );

    const result = spawnSync(process.execPath, [cli, "wait-ready", "--timeout", "250"], {
      encoding: "utf8",
      env: { ...process.env, KEIZU_VERIFY_HOME: home, KEIZU_VERIFY_RUN: "offline" }
    });
    const error = "Cannot reach VS Code on CDP port 1234: connection refused";
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe(error);
    const log = await readFile(join(evidenceDir, "actions.jsonl"), "utf8");
    expect(JSON.parse(log)).toEqual({
      at: expect.any(String),
      command: "wait-ready",
      args: [],
      opts: { timeout: "250" },
      ok: false,
      error
    });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
