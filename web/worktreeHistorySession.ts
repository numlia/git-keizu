import {
  type EntryKey,
  type FileGraphQuery,
  type ProbeInput,
  type ProbeResult,
  projectHistoryDepth,
  type RequestLoadCommits,
  sameEntryKey,
  type WorktreeFile,
  type WorktreeHistoryEvent
} from "../src/types";

// Full graph reload and repaint timings: docs/testing/history-search-calibration.md.
export const SEARCH_CONFIRMATION_DEPTH = 20_000;
type Offer = "filters" | "detached" | "both" | "depth";
type Candidate = { query: FileGraphQuery; offer?: Exclude<Offer, "depth"> };
type GraphReply = Extract<WorktreeHistoryEvent, { command: "worktreeHistoryGraph" }>;
type Failure = "end" | "changed" | "error" | "cancelled";
type RevealStep =
  | { kind: "probe"; input: ProbeInput; serial: number }
  | { kind: "confirm"; offer: Offer; depth: number }
  | { kind: "apply"; proofId: string; depth: number; serial: number }
  | {
      kind: "install";
      query: FileGraphQuery;
      depth: number;
      graph: Extract<GraphReply["result"], { kind: "ready" }>;
    }
  | { kind: "finish"; reason: Failure };

function candidates(current: FileGraphQuery, file: WorktreeFile): Candidate[] {
  const all = { ...current, branches: [], authors: [], showRemoteBranches: true, extraStarts: [] };
  const result: Candidate[] = [{ query: current }];
  const add = (query: FileGraphQuery, offer: Candidate["offer"]) => {
    if (!result.some((candidate) => sameHistoryQuery(candidate.query, query)))
      result.push({ query, offer });
  };
  const filtered =
    current.branches.length > 0 || current.authors.length > 0 || !current.showRemoteBranches;
  add(all, "filters");
  if (file.branchRef === null) {
    add(
      { ...current, extraStarts: [...new Set([...current.extraStarts, file.originHash])] },
      "detached"
    );
    add({ ...all, extraStarts: [file.originHash] }, filtered ? "both" : "detached");
  }
  return result;
}

export type HistoryQuery = Pick<
  RequestLoadCommits,
  "repo" | "branches" | "authors" | "showRemoteBranches" | "commitOrdering" | "extraStarts"
>;

export function sameHistoryQuery(a: HistoryQuery, b: HistoryQuery): boolean {
  const equal = (left: string[], right: string[]) =>
    left.length === right.length && left.every((value, i) => value === right[i]);
  return (
    a.repo === b.repo &&
    a.commitOrdering === b.commitOrdering &&
    a.showRemoteBranches === b.showRemoteBranches &&
    equal(a.branches, b.branches) &&
    equal(a.authors, b.authors) &&
    equal(a.extraStarts ?? [], b.extraStarts ?? [])
  );
}

/** Each step is consumed once. A normal graph refresh can drain before the next step runs. */
export class WorktreeReveal {
  private readonly candidates: Candidate[];
  private index = 0;
  private serial = 0;
  private phase:
    | "candidate"
    | "probing"
    | "found"
    | "confirming"
    | "applying"
    | "staged"
    | "finished" = "candidate";
  private failure?: Failure;
  private found?: Extract<ProbeResult, { kind: "found" }>;
  private offers: Offer[] = [];
  private graph?: Extract<GraphReply["result"], { kind: "ready" }>;
  private depth: number;
  private applyGeneration?: number;
  private applyDepth?: number;

  constructor(
    readonly base: ProbeInput,
    file: WorktreeFile,
    private readonly increment: number
  ) {
    this.candidates = candidates(base.query, file);
    this.depth = base.depth;
  }

  public receiveProbe(serial: number, result: ProbeResult): void {
    if (this.phase !== "probing" || serial !== this.serial) return;
    if (result.kind === "end") {
      this.index++;
      this.phase = "candidate";
    } else if (result.kind === "found") {
      const candidate = this.candidates[this.index];
      if (!sameHistoryQuery(candidate.query, result.query)) return;
      this.found = result;
      this.depth = projectHistoryDepth(this.base.depth, result.position, this.increment);
      this.offers = candidate.offer ? [candidate.offer] : [];
      if (this.depth > SEARCH_CONFIRMATION_DEPTH) this.offers.push("depth");
      this.phase = "found";
    } else this.failure = result.kind;
  }

  public get terminalFailure(): Failure | undefined {
    return this.failure;
  }

  public get awaitingVerification(): boolean {
    return this.phase === "probing" || this.phase === "applying";
  }

  public accept(): void {
    if (this.phase === "confirming") this.phase = "found";
  }

  public receiveGraph(message: GraphReply): void {
    if (
      this.phase !== "applying" ||
      this.serial !== message.serial ||
      this.found?.proofId !== message.proofId
    )
      return;
    if (message.result.kind === "ready") {
      this.graph = message.result;
      this.phase = "staged";
    } else this.failure = message.result.kind;
  }

  public next(generation: number, currentDepth = this.base.depth): RevealStep | undefined {
    if (this.failure) return { kind: "finish", reason: this.failure };
    if (this.phase === "candidate") {
      const candidate = this.candidates[this.index];
      if (!candidate) return { kind: "finish", reason: "end" };
      this.phase = "probing";
      const input =
        this.index === 0
          ? this.base
          : { query: candidate.query, depth: this.base.depth, prefix: null, appliedRows: null };
      return { kind: "probe", input, serial: ++this.serial };
    }
    if (this.found && currentDepth > this.depth) {
      if (this.depth <= SEARCH_CONFIRMATION_DEPTH && currentDepth > SEARCH_CONFIRMATION_DEPTH)
        this.offers.push("depth");
      this.depth = currentDepth;
    }
    if (this.phase === "staged" && this.graph && this.found) {
      if (this.applyGeneration === generation && this.applyDepth === this.depth) {
        this.phase = "finished";
        return { kind: "install", query: this.found.query, depth: this.depth, graph: this.graph };
      }
      this.phase = "found";
    }
    if (this.phase === "found" && this.found) {
      const offer = this.offers.shift();
      if (offer) {
        this.phase = "confirming";
        return { kind: "confirm", offer, depth: this.depth };
      }
      this.phase = "applying";
      this.applyGeneration = generation;
      this.applyDepth = this.depth;
      return {
        kind: "apply",
        proofId: this.found.proofId,
        depth: this.depth,
        serial: ++this.serial
      };
    }
    return undefined;
  }
}

// An attempt takes its first snapshot in the target repository. A replacement may stage
// a different graph, but only the first successful entry establishes the return point.
export class WorktreeHistorySession<Base> {
  private attempt?: { key: EntryKey; base?: Base };
  private active?: { key: EntryKey; base: Base; temporary: boolean };
  private restoring?: Base;

  public begin(key: EntryKey): void {
    if (this.owns(key)) return;
    this.attempt = { key };
  }

  public owns(key: EntryKey): boolean {
    return !!this.attempt && sameEntryKey(this.attempt.key, key);
  }

  public capture(key: EntryKey, read: () => Base): void {
    if (this.attempt && this.owns(key) && !this.attempt.base) {
      this.attempt = { key, base: this.active?.base ?? this.restoring ?? read() };
    }
  }

  public select(key: EntryKey, temporary: boolean): void {
    if (!this.owns(key) || !this.attempt?.base) return;
    this.active = {
      key,
      base: this.attempt.base,
      temporary: temporary || !!this.active?.temporary
    };
    this.attempt = undefined;
  }

  public cancel(key: EntryKey): void {
    if (this.owns(key)) this.attempt = undefined;
  }

  public get activeKey(): EntryKey | undefined {
    return this.active?.key;
  }

  public get temporary(): boolean {
    return !!this.active?.temporary;
  }

  public get projection(): Base | undefined {
    return this.restoring ?? this.active?.base ?? this.attempt?.base;
  }

  public get restoration(): Base | undefined {
    return this.restoring;
  }

  public exit(): void {
    this.restoring ??= this.active?.base;
    this.attempt = undefined;
    this.active = undefined;
  }

  public finishRestore(): void {
    this.restoring = undefined;
  }
}
