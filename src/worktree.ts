import { isSafeGitRefArgument } from "./refValidation";
import type { DetachedWorktreeInfo, WorktreeCollection, WorktreeMap } from "./types";
import { isValidCommitHash } from "./utils";

const REFS_HEADS_PREFIX = "refs/heads/";
const WORKTREE_FIELD_PREFIX = "worktree ";
const HEAD_FIELD_PREFIX = "HEAD ";
const BRANCH_FIELD_PREFIX = "branch ";
const BARE_FIELD = "bare";
const DETACHED_FIELD = "detached";

/**
 * Parse the output of `git worktree list --porcelain` into a WorktreeCollection.
 * Each entry is separated by blank lines and is classified in the order
 * bare (always excluded), branch, detached. A record that is contradictory,
 * incomplete or carries an invalid HEAD is dropped on its own, so the
 * remaining records are still parsed.
 */
export function parseWorktreeList(stdout: string): WorktreeCollection {
  return parseCheckedWorktreeList(stdout).worktrees;
}

export function parseCheckedWorktreeList(
  stdout: string,
  separator: "\n" | "\0" = "\n"
): {
  worktrees: WorktreeCollection;
  complete: boolean;
} {
  const branches: WorktreeMap = {};
  const detached: DetachedWorktreeInfo[] = [];
  const paths = new Set<string>();
  const recordSeparator = separator.repeat(2);
  let complete = stdout.endsWith(recordSeparator);
  const entries = stdout.split(recordSeparator);

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry === "") continue;

    const lines = entry.split(separator);
    let path = "";
    let head = "";
    let branch: string | null = null;
    let isBare = false;
    let isDetached = false;

    for (const line of lines) {
      if (line.startsWith(WORKTREE_FIELD_PREFIX)) {
        if (path !== "") complete = false;
        path = line.substring(WORKTREE_FIELD_PREFIX.length);
      } else if (line.startsWith(HEAD_FIELD_PREFIX)) {
        if (head !== "") complete = false;
        head = line.substring(HEAD_FIELD_PREFIX.length);
      } else if (line.startsWith(BRANCH_FIELD_PREFIX)) {
        if (branch !== null) complete = false;
        const fullRef = line.substring(BRANCH_FIELD_PREFIX.length);
        if (!fullRef.startsWith(REFS_HEADS_PREFIX) || !isSafeGitRefArgument(fullRef))
          complete = false;
        branch = fullRef.startsWith(REFS_HEADS_PREFIX)
          ? fullRef.substring(REFS_HEADS_PREFIX.length)
          : fullRef;
      } else if (line === BARE_FIELD) {
        if (isBare) complete = false;
        isBare = true;
      } else if (line === DETACHED_FIELD) {
        if (isDetached) complete = false;
        isDetached = true;
      } else if (!/^(locked|prunable)( |$)/.test(line)) {
        complete = false;
      }
    }

    if (
      !lines[0].startsWith(WORKTREE_FIELD_PREFIX) ||
      path === "" ||
      paths.has(path) ||
      (isBare
        ? branch !== null || isDetached
        : !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(head) ||
          (branch !== null) === isDetached ||
          branch === "")
    )
      complete = false;
    paths.add(path);
    if (isBare || path === "") continue;

    const isMain = i === 0;
    if (branch !== null && branch !== "" && !isDetached) {
      branches[branch] = { path, isMain };
    } else if (branch === null && isDetached && isValidCommitHash(head)) {
      detached.push({ path, isMain, head });
    }
  }

  detached.sort((a, b) => a.path.localeCompare(b.path));

  return { worktrees: { branches, detached }, complete: complete && paths.size > 0 };
}

/** Old Git prints paths verbatim. Its administrative backlinks delimit the linked records. */
export function parseLegacyWorktreeList(stdout: string, linkedPaths: ReadonlySet<string>) {
  if (!stdout.endsWith("\n\n")) return parseCheckedWorktreeList("");
  let remaining = stdout.slice(0, -2);
  const links = new Set(linkedPaths);
  const records: string[] = [];
  while (remaining) {
    const attributes =
      /\n(HEAD (?:[0-9a-f]{40}|[0-9a-f]{64})\n(?:branch [^\n]+|detached)|bare)(?:\n(?:locked|prunable)(?: [^\n]*)?)*$/.exec(
        remaining
      );
    if (!attributes) return parseCheckedWorktreeList("");
    const prefix = remaining.slice(0, attributes.index);
    let pathname: string;
    if (links.size) {
      const matches = [...links].filter((name) => prefix.endsWith(`\n\nworktree ${name}`));
      if (matches.length !== 1) return parseCheckedWorktreeList("");
      pathname = matches[0];
      links.delete(pathname);
      remaining = prefix.slice(0, -`\n\nworktree ${pathname}`.length);
    } else {
      if (!prefix.startsWith(WORKTREE_FIELD_PREFIX) || prefix.includes("\n\nworktree "))
        return parseCheckedWorktreeList("");
      pathname = prefix.slice(WORKTREE_FIELD_PREFIX.length);
      remaining = "";
    }
    records.push([`worktree ${pathname}`, ...attributes[0].slice(1).split("\n")].join("\0"));
  }
  if (links.size) return parseCheckedWorktreeList("");
  return parseCheckedWorktreeList(`${records.reverse().join("\0\0")}\0\0`, "\0");
}
