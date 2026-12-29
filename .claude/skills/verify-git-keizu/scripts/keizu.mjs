#!/usr/bin/env node
// Drives the VS Code started by start.sh over CDP. Every call connects, acts, records the action
// in <evidence>/actions.jsonl and disconnects; VS Code keeps running between calls.
// Usage: KEIZU_VERIFY_RUN=<id> node keizu.mjs <command> [args]   (`help` lists the commands)
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_TIMEOUT_MS = 15000;
const VIEW_TIMEOUT_MS = 60000;
const POLL_MS = 250;
const PALETTE_SETTLE_MS = 400;
const PALETTE_RETRY_MS = 1500;
const OPEN_COMMAND = "Git Keizu: View Git Keizu";
const OPEN_COMMAND_JA = "Git Keizu: Git Keizu を表示";
const STATUS_BAR_TEXT = "Git Keizu";
/** The graph webview is the frame that holds the commit table. */
const VIEW_MARKER = "#commitTable";

const HELP = `Commands (selectors are Playwright selectors; --in view (default) or --in workbench):
  free-port                          print a free 127.0.0.1 port (used by start.sh)
  wait-ready [--timeout MS]          wait until the workbench and the Git Keizu status bar item exist
  doctor                             read-only health check of this run's instance (exit 1 on failure)
  info                               print this run's instance.json
  open                               run "${OPEN_COMMAND}" from the command palette, wait for commit rows
  palette TEXT                       open the command palette (F1), type TEXT, run the first match
  click SEL [--button right] [--modifiers Control,Shift] [--position X,Y] [--in ...]
  dblclick SEL [--in ...]            double-click
  hover SEL [--in ...]               move the pointer over the element
  fill SEL VALUE [--in ...]          replace the value of an input
  press KEY                          press a key on whatever has focus (e.g. Escape, Control+f, Enter)
  type TEXT                          type text into whatever has focus
  wait SEL [--state visible|hidden|attached|detached] [--timeout MS] [--in ...]
  text SEL [--all] [--in ...]        print innerText of the first (or every) match
  count SEL [--in ...]               print the number of matches
  attr SEL NAME [--in ...]           print an attribute of the first match
  shot NAME                          full-window screenshot to <evidence>/NAME.png
  aria NAME [--in ...] [--selector SEL]  ARIA snapshot to <evidence>/NAME.aria.yaml
  run FILE.mjs                       run a scenario: export default async ({ page, view, evidence, instance })`;

function revParse(dir, ref) {
  // Standalone CLI calls do not source env.sh. Keep Git policy settings intact.
  const env = { ...process.env };
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_COMMON_DIR",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES"
  ]) {
    delete env[key];
  }
  const result = spawnSync("git", ["-C", dir, "rev-parse", ref], { encoding: "utf8", env });
  if (result.status !== 0) throw new Error(`git rev-parse failed: ${result.stderr}`);
  return result.stdout.trim();
}

function stateRoot() {
  return (
    process.env.KEIZU_VERIFY_HOME ??
    join(revParse(SCRIPT_DIR, "--show-toplevel"), ".tmp", "verify-git-keizu")
  );
}

function loadInstance() {
  const runId = process.env.KEIZU_VERIFY_RUN;
  if (!runId) throw new Error("Set KEIZU_VERIFY_RUN to the run id printed by start.sh");
  if (!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(runId)) {
    throw new Error("Use a simple run id, not a path");
  }
  const file = join(stateRoot(), "runs", runId, "instance.json");
  if (!existsSync(file)) throw new Error(`No running instance for run ${runId} (${file})`);
  return JSON.parse(readFileSync(file, "utf8"));
}

function record(instance, entry) {
  mkdirSync(instance.evidenceDir, { recursive: true });
  appendFileSync(
    join(instance.evidenceDir, "actions.jsonl"),
    `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`
  );
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function loadPlaywright(instance) {
  const module = await import(pathToFileURL(instance.playwright).href);
  return module.chromium ?? module.default.chromium;
}

async function connect(instance, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const chromium = await loadPlaywright(instance);
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${instance.port}`, {
        timeout: Math.max(1000, deadline - Date.now())
      });
      const page = browser
        .contexts()
        .flatMap((context) => context.pages())
        .find((candidate) => candidate.url().includes("workbench.html"));
      if (page !== undefined) return { browser, page };
      await browser.close();
      lastError = new Error("No workbench window yet");
    } catch (error) {
      lastError = error;
    }
    await sleep(POLL_MS);
  }
  throw new Error(`Cannot reach VS Code on CDP port ${instance.port}: ${lastError?.message}`);
}

async function findView(page, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const frame of page.frames()) {
      const marker = frame.locator(VIEW_MARKER);
      if (
        (await marker.count().catch(() => 0)) > 0 &&
        (await marker.isVisible().catch(() => false))
      )
        return frame;
    }
    await sleep(POLL_MS);
  }
  throw new Error(`The Git Keizu view is not open (no visible ${VIEW_MARKER}); run \`open\` first`);
}

// A webview that has just taken focus sometimes swallows F1, so the palette shortcut is pressed
// again until the quick input shows up.
async function openPalette(page, timeoutMs) {
  const input = page.locator(".quick-input-widget input");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await page.keyboard.press("F1");
    try {
      await input.waitFor({ state: "visible", timeout: PALETTE_RETRY_MS });
      return;
    } catch {
      // Not open yet; press again.
    }
  }
  throw new Error("The command palette did not open (F1)");
}

async function scope(page, where) {
  if (where === "workbench") return page;
  if (where === undefined || where === "view") return findView(page, DEFAULT_TIMEOUT_MS);
  throw new Error(`--in must be view or workbench, not ${where}`);
}

function evidencePath(instance, name, extension) {
  mkdirSync(instance.evidenceDir, { recursive: true });
  return join(instance.evidenceDir, `${name}${extension}`);
}

function makeEvidence(instance, page) {
  return {
    dir: instance.evidenceDir,
    shot: async (name) => {
      const path = evidencePath(instance, name, ".png");
      await page.screenshot({ path });
      return path;
    },
    aria: async (name, target) => {
      const path = evidencePath(instance, name, ".aria.yaml");
      const snapshot = await (target ?? page).locator("body").ariaSnapshot();
      appendFileSync(path, `${snapshot}\n`, { flag: "w" });
      return path;
    }
  };
}

async function freePort() {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
}

function processOwnsRun(instance) {
  const cmdlineFile = `/proc/${instance.pid}/cmdline`;
  if (!existsSync(cmdlineFile)) return false;
  // Electron rewrites its process title, so the arguments may be joined by spaces, not NULs.
  const cmdline = ` ${readFileSync(cmdlineFile, "utf8").replaceAll("\0", " ")} `;
  return cmdline.includes(` --user-data-dir=${join(instance.runDir, "profile")} `);
}

// Child processes can inherit the listening fd, so ss may report several owning pids.
function portOwners(port) {
  const result = spawnSync("ss", ["-ltnpH", `sport = :${port}`], { encoding: "utf8" });
  if (result.status !== 0) return null;
  const pids = Array.from(result.stdout.matchAll(/pid=(\d+)/g), (match) => Number(match[1]));
  return pids.length === 0 ? null : pids;
}

function newestMtime(dir) {
  const result = spawnSync("find", [dir, "-type", "f", "-name", "*.ts", "-printf", "%T@\\n"], {
    encoding: "utf8"
  });
  return Math.max(0, ...result.stdout.split("\n").filter(Boolean).map(Number));
}

async function doctor(instance) {
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });
  const owns = processOwnsRun(instance);
  check(
    "process",
    owns,
    owns
      ? `pid ${instance.pid} runs with this run's profile`
      : `pid ${instance.pid} is gone or belongs to something else`
  );
  const owners = portOwners(instance.port);
  check(
    "port",
    owners === null || owners.includes(instance.pid),
    owners === null
      ? `could not read the owner of ${instance.port} (ss without process info); CDP check below decides`
      : `127.0.0.1:${instance.port} is held by pid(s) ${owners.join(", ")}`
  );
  if (owns) {
    try {
      const { browser, page } = await connect(instance, 5000);
      try {
        const title = await page.title();
        check("window", title.includes(basename(instance.repo)), `title "${title}"`);
        const item = page.locator(".statusbar-item", { hasText: STATUS_BAR_TEXT });
        const active = (await item.count()) > 0;
        check(
          "extension",
          active,
          active
            ? "Git Keizu status bar item is shown"
            : "no Git Keizu status bar item (extension inactive or no repository found)"
        );
      } finally {
        await browser.close();
      }
    } catch (error) {
      check("cdp", false, error.message);
    }
  }
  const out = join(instance.repoRoot, "out", "extension.js");
  const outMtime = Math.floor(statSync(out).mtimeMs / 1000);
  check(
    "build-loaded",
    outMtime === instance.outMtime,
    outMtime === instance.outMtime
      ? "out/ is the build that was loaded at start"
      : "out/ was rebuilt after start; restart the run (stop.sh, start.sh) so VS Code loads it"
  );
  const sourceMtime = Math.max(
    newestMtime(join(instance.repoRoot, "src")),
    newestMtime(join(instance.repoRoot, "web"))
  );
  check(
    "build-fresh",
    sourceMtime <= outMtime,
    sourceMtime <= outMtime
      ? "no source under src/ or web/ is newer than out/"
      : "src/ or web/ changed after the build; restart with start.sh (it compiles)"
  );
  const head = revParse(instance.repoRoot, "HEAD");
  check(
    "head",
    true,
    head === instance.buildHead
      ? `checkout HEAD ${head.slice(0, 12)}${instance.buildDirty ? " plus uncommitted src/web changes" : ""}`
      : `HEAD moved from ${instance.buildHead.slice(0, 12)} to ${head.slice(0, 12)} after start`
  );
  return checks;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (command === undefined || command === "help") {
    console.log(HELP);
    return;
  }
  if (command === "free-port") {
    console.log(await freePort());
    return;
  }
  const { values: opts, positionals: args } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      in: { type: "string" },
      button: { type: "string" },
      modifiers: { type: "string" },
      position: { type: "string" },
      state: { type: "string" },
      timeout: { type: "string" },
      selector: { type: "string" },
      all: { type: "boolean" }
    }
  });
  const timeout = opts.timeout === undefined ? DEFAULT_TIMEOUT_MS : Number(opts.timeout);
  const instance = loadInstance();

  if (command === "info") {
    console.log(JSON.stringify(instance, null, 2));
    return;
  }
  if (command === "doctor") {
    const checks = await doctor(instance);
    for (const { name, ok, detail } of checks)
      console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}`);
    if (checks.some((c) => !c.ok)) process.exitCode = 1;
    return;
  }

  let connection;
  try {
    connection = await connect(instance, command === "wait-ready" ? timeout : DEFAULT_TIMEOUT_MS);
    const { page } = connection;
    let result;
    switch (command) {
      case "wait-ready": {
        await page.locator(".monaco-workbench").waitFor({ timeout });
        await page
          .locator(".statusbar-item", { hasText: STATUS_BAR_TEXT })
          .first()
          .waitFor({ timeout });
        if (instance.locale === "ja") {
          const language = await page.locator("html").getAttribute("lang", { timeout });
          if (language !== "ja") throw new Error(`Expected Japanese workbench, got ${language}`);
        }
        result = "workbench ready, Git Keizu active";
        break;
      }
      case "palette":
      case "open": {
        const openCommand = instance.locale === "ja" ? OPEN_COMMAND_JA : OPEN_COMMAND;
        const text = command === "open" ? openCommand : args[0];
        await openPalette(page, timeout);
        await page.keyboard.type(text);
        await page.waitForTimeout(PALETTE_SETTLE_MS);
        await page.locator(".quick-input-list .monaco-list-row").first().waitFor({ timeout });
        await page.keyboard.press("Enter");
        if (command === "open") {
          const view = await findView(page, VIEW_TIMEOUT_MS);
          await view.locator(".commit").first().waitFor({ timeout: VIEW_TIMEOUT_MS });
          if (
            instance.locale === "ja" &&
            (await view.locator("html").getAttribute("lang")) !== "ja"
          ) {
            throw new Error("Git Keizu did not open in Japanese");
          }
          result = `view open, ${await view.locator(".commit").count()} commit rows`;
        } else {
          result = `ran "${text}"`;
        }
        break;
      }
      case "click":
      case "dblclick":
      case "hover": {
        const target = (await scope(page, opts.in)).locator(args[0]).first();
        const options = { timeout };
        if (opts.position !== undefined) {
          const [x, y] = opts.position.split(",").map(Number);
          options.position = { x, y };
        }
        if (command !== "hover") {
          if (opts.button !== undefined) options.button = opts.button;
          if (opts.modifiers !== undefined) options.modifiers = opts.modifiers.split(",");
        }
        await target[command](options);
        result = `${command} ${args[0]}`;
        break;
      }
      case "fill": {
        await (await scope(page, opts.in)).locator(args[0]).first().fill(args[1], { timeout });
        result = `filled ${args[0]}`;
        break;
      }
      case "press": {
        await page.keyboard.press(args[0]);
        result = `pressed ${args[0]}`;
        break;
      }
      case "type": {
        await page.keyboard.type(args[0]);
        result = `typed ${args[0].length} characters`;
        break;
      }
      case "wait": {
        await (
          await scope(page, opts.in)
        )
          .locator(args[0])
          .first()
          .waitFor({ state: opts.state ?? "visible", timeout });
        result = `${args[0]} is ${opts.state ?? "visible"}`;
        break;
      }
      case "text": {
        const locator = (await scope(page, opts.in)).locator(args[0]);
        result = opts.all
          ? (await locator.allInnerTexts()).join("\n")
          : await locator.first().innerText({ timeout });
        break;
      }
      case "count": {
        result = String(await (await scope(page, opts.in)).locator(args[0]).count());
        break;
      }
      case "attr": {
        result = String(
          await (
            await scope(page, opts.in)
          )
            .locator(args[0])
            .first()
            .getAttribute(args[1], { timeout })
        );
        break;
      }
      case "shot": {
        result = await makeEvidence(instance, page).shot(args[0]);
        break;
      }
      case "aria": {
        const frame = await scope(page, opts.in);
        const target = opts.selector === undefined ? frame : frame.locator(opts.selector).first();
        const path = evidencePath(instance, args[0], ".aria.yaml");
        const snapshot = await (
          opts.selector === undefined ? target.locator("body") : target
        ).ariaSnapshot({ timeout });
        appendFileSync(path, `${snapshot}\n`, { flag: "w" });
        result = path;
        break;
      }
      case "run": {
        const scenario = await import(pathToFileURL(resolve(args[0])).href);
        result = await scenario.default({
          page,
          view: (timeoutMs = DEFAULT_TIMEOUT_MS) => findView(page, timeoutMs),
          evidence: makeEvidence(instance, page),
          instance
        });
        break;
      }
      default:
        throw new Error(`Unknown command ${command}\n${HELP}`);
    }
    record(instance, { command, args, opts, ok: true, result });
    if (result !== undefined)
      console.log(typeof result === "string" ? result : JSON.stringify(result, null, 2));
  } catch (error) {
    record(instance, { command, args, opts, ok: false, error: error.message.split("\n")[0] });
    throw error;
  } finally {
    await connection?.browser.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
