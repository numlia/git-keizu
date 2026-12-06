// Usage: node capture-file-history.mjs <demo-repo-path>
import {
  clickAt,
  installCursor,
  moveCursor,
  POINTER_PARK,
  pressKey,
  requireRepoPath,
  startScreencast,
  stopScreencast,
  waitForGraph,
  withVSCode
} from "./lib.mjs";

const CURSOR_START = { x: 190, y: 380 };
const MENU_HOLD_MS = 1500;
const MATCH_HOLD_MS = 1400;
const FINAL_HOLD_SECONDS = 2;

await withVSCode(requireRepoPath(process.argv), async (page) => {
  await page.keyboard.press("Control+Shift+e");
  const explorer = page.locator(".explorer-folders-view");
  const src = explorer.getByText("src", { exact: true });
  const file = explorer.getByText("map.ts", { exact: true });
  if (!(await file.isVisible())) await src.click();
  await file.waitFor({ state: "visible" });

  let cursor = await installCursor(page, CURSOR_START);
  const recording = await startScreencast(page, "file-history");
  await page.waitForTimeout(700);
  cursor = await clickAt(page, cursor, file, { button: "right" });
  const command = page.getByRole("menuitem", { name: "Show File History in Git Keizu" });
  await command.waitFor({ state: "visible" });
  await page.waitForTimeout(MENU_HOLD_MS);
  cursor = await clickAt(page, cursor, command);

  const graph = await waitForGraph(page);
  const current = graph.locator("tr.fileHistoryCurrent");
  await current.filter({ hasText: "Highlight the selected trail" }).waitFor();
  await moveCursor(page, cursor, POINTER_PARK);
  await page.waitForTimeout(MATCH_HOLD_MS);

  for (const subject of ["Add trail difficulty legend", "Rename renderer module to map"]) {
    await pressKey(page, "ArrowDown", "↓");
    await current.filter({ hasText: subject }).waitFor();
    await graph.locator("#commitDetails .gitFile.fileHistoryCurrent").waitFor();
    await page.waitForTimeout(MATCH_HOLD_MS);
  }
  await stopScreencast(recording, FINAL_HOLD_SECONDS);
});
