import { type EntryKey, sameEntryKey } from "../src/types";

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
      this.attempt = { key, base: this.active?.base ?? read() };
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
