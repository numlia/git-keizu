import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import english from "../../l10n/web/web.l10n.en.json";
import japanese from "../../l10n/web/web.l10n.ja.json";
import { getWebviewLocale, hasMessage, t } from "../../web/i18n";

const originalMessages = globalThis.webviewMessages;
const originalLocale = globalThis.webviewLocale;

// @see docs/testing/perspectives/l10n/web/web.l10n.en.json-test.md
// @see docs/testing/perspectives/l10n/web/web.l10n.ja.json-test.md
describe.each([
  { locale: "en", bundle: english },
  { locale: "ja", bundle: japanese }
] as const)("full-history search translations in $locale", ({ locale, bundle }) => {
  // Case: TC-106, TC-108
  it("renders distinct localized find controls, progress and failure reasons", () => {
    globalThis.webviewMessages = bundle;
    const keys = [
      "find.fullScope",
      "find.start",
      "find.continue",
      "find.cancel",
      "find.return",
      "find.running",
      "find.paused",
      "find.complete",
      "find.noResults",
      "find.cancelled",
      "find.excludeStashes",
      "find.readError",
      "find.zeroLengthRegex",
      "find.historyChanged",
      "find.unavailable",
      "find.reloadFirst",
      "find.targetMissing",
      "find.targetChanged"
    ] as const;
    const translated = keys.map((key) => {
      const result = t(key, 42);
      expect(result).toMatch(locale === "ja" ? /[ぁ-んァ-ン一-龯]/ : /[A-Za-z]/);
      expect(result).not.toBe(key);
      expect(result).not.toMatch(/\{\d+\}/);
      return result;
    });
    expect(new Set(translated).size).toBe(keys.length);
    const detail = "git exited with code 128";
    expect(t("find.readError", detail)).toBe(
      locale === "en" ? `History search failed. ${detail}` : `履歴の検索に失敗しました。${detail}`
    );
    expect(t("find.historyChanged")).toBe(
      locale === "en"
        ? "Full history search ended because history changed."
        : "履歴が更新されたため全履歴検索を終了しました。"
    );
    expect(t("find.unavailable")).toBe(
      locale === "en"
        ? "Could not verify history. Reload and search again."
        : "履歴を確認できませんでした。再読み込みして検索し直してください。"
    );
  });

  // Case: TC-107
  it("places counts, paused suffixes and confirmation depths in their localized roles", () => {
    globalThis.webviewMessages = bundle;
    const isEnglish = locale === "en";
    expect(t("find.loadedScope", 303)).toBe(
      isEnglish ? "Searching loaded commits (303)" : "読み込み済みのコミット（303件）を検索"
    );
    expect(t("find.fullPosition", 0, 1, 1)).toBe(
      isEnglish ? "0 of 1 (1 unloaded)" : "0 / 1（未読込 1）"
    );
    expect(t("find.fullPosition", 3, "12+", "9+")).toBe(
      isEnglish ? "3 of 12+ (9+ unloaded)" : "3 / 12+（未読込 9+）"
    );
    expect(t("find.confirmLoad", "12,345", "12,445")).toBe(
      isEnglish
        ? "Load up to 12,445 commits to go to the match at position 12,345?"
        : "先頭から約12,345件目のコミットへ移動するため、12,445件まで読み込みますか？"
    );
    for (const key of Object.keys(english).filter((key) => key.startsWith("find."))) {
      const other: Record<string, string> = japanese;
      expect(Object.hasOwn(other, key)).toBe(true);
      const slots = (text: string) => text.match(/\{\d+\}/g)?.sort() ?? [];
      expect(slots(other[key])).toEqual(slots((english as Record<string, string>)[key]));
    }
  });
});

afterEach(() => {
  globalThis.webviewMessages = originalMessages;
  globalThis.webviewLocale = originalLocale;
});

describe("web i18n helper", () => {
  it("TC-001: returns a translated key with placeholders", () => {
    // Given: webviewMessages contains a template with two placeholders
    globalThis.webviewMessages = { greeting: "Hello {0}, {1}" };

    // When: t is called with arguments
    const result = t("greeting", "Git", "Keizu");

    // Then: placeholders are replaced in order
    expect(result).toBe("Hello Git, Keizu");
  });

  it("TC-002: falls back to the key for missing messages", () => {
    // Given: webviewMessages does not contain the key
    globalThis.webviewMessages = {};

    // When: t is called
    const result = t("missing.key");

    // Then: the key itself is returned
    expect(result).toBe("missing.key");
  });

  it("TC-003: replaces missing placeholder arguments with an empty string", () => {
    // Given: a template references an argument that is not provided
    globalThis.webviewMessages = { missingArg: "Value: {0}/{1}" };

    // When: t is called with only one argument
    const result = t("missingArg", "A");

    // Then: the missing argument is rendered as an empty string
    expect(result).toBe("Value: A/");
  });

  it("TC-004: treats undefined global messages as an empty dictionary", () => {
    // Given: webviewMessages is unavailable
    delete (globalThis as Partial<typeof globalThis>).webviewMessages;

    // When: t is called
    const result = t("fallback.key");

    // Then: the helper falls back to the key
    expect(result).toBe("fallback.key");
  });

  // Cases below reference perspectives: docs/testing/perspectives/l10n/web/web.l10n.ja.json-test.md
  it("Japanese l10n JSON contains the commit-origin Create Branch key (l10n TC-001)", () => {
    // Case: TC-001 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const jsonPath = resolve(process.cwd(), "l10n/web/web.l10n.ja.json");
    const messages = JSON.parse(readFileSync(jsonPath, "utf-8"));

    // When: looking up the commit-origin Create Branch dialog key
    const key = "Enter the name of the branch you would like to create from commit {0}:";
    const value = messages[key];

    // Then: a non-empty Japanese translation is present
    expect(typeof value).toBe("string");
    expect(value).toContain("コミット");
    expect(value).toContain("{0}");
  });

  it("Japanese l10n JSON keeps the stash-origin Create Branch key intact (l10n TC-002)", () => {
    // Case: TC-002 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const jsonPath = resolve(process.cwd(), "l10n/web/web.l10n.ja.json");
    const messages = JSON.parse(readFileSync(jsonPath, "utf-8"));

    // When: looking up the stash-origin Create Branch dialog key
    const key = "Enter the name of the branch you would like to create from {0}:";
    const value = messages[key];

    // Then: the original Japanese translation is preserved
    expect(value).toBe("{0} から作成するブランチ名を入力してください:");
  });

  it("TC-005: normalizes locale to ja only when webviewLocale is ja", () => {
    // Given: locale is ja
    globalThis.webviewLocale = "ja";

    // When/Then: ja is returned
    expect(getWebviewLocale()).toBe("ja");

    // Given: locale is not ja
    globalThis.webviewLocale = "en";

    // When/Then: en is returned
    expect(getWebviewLocale()).toBe("en");
  });
});

// S1 (en) / S2 (ja): worktree 操作エラーの翻訳キー (Feature 045)
// @see docs/testing/perspectives/l10n/web/web.l10n.en.json-test.md
// @see docs/testing/perspectives/l10n/web/web.l10n.ja.json-test.md
describe("worktree open/reveal error l10n keys (Feature 045)", () => {
  const OPEN_WORKTREE_KEY = "error.openWorktreeInNewWindow";
  const REVEAL_WORKTREE_KEY = "error.revealWorktreeInOS";

  function loadBundle(fileName: string): Record<string, string> {
    const jsonPath = resolve(process.cwd(), `l10n/web/${fileName}`);
    return JSON.parse(readFileSync(jsonPath, "utf-8"));
  }

  it("English l10n JSON contains a non-empty open-worktree error key (en l10n TC-001)", () => {
    // Case: TC-001 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const messages = loadBundle("web.l10n.en.json");

    // When: looking up the open-worktree error key
    const value = messages[OPEN_WORKTREE_KEY];

    // Then: the key exists with a non-empty English string
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("English l10n JSON contains a non-empty reveal-worktree error key (en l10n TC-002)", () => {
    // Case: TC-002 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const messages = loadBundle("web.l10n.en.json");

    // When: looking up the reveal-worktree error key
    const value = messages[REVEAL_WORKTREE_KEY];

    // Then: the key exists with a non-empty English string
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("Japanese l10n JSON contains a non-empty open-worktree error key (ja l10n TC-003)", () => {
    // Case: TC-003 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const messages = loadBundle("web.l10n.ja.json");

    // When: looking up the open-worktree error key
    const value = messages[OPEN_WORKTREE_KEY];

    // Then: the key exists with a non-empty Japanese string
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("Japanese l10n JSON contains a non-empty reveal-worktree error key (ja l10n TC-004)", () => {
    // Case: TC-004 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const messages = loadBundle("web.l10n.ja.json");

    // When: looking up the reveal-worktree error key
    const value = messages[REVEAL_WORKTREE_KEY];

    // Then: the key exists with a non-empty Japanese string
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });
});

// S2 (en) / S3 (ja): 安全な checkout と Push 先選択の翻訳キー (Feature 047)
// @see docs/testing/perspectives/l10n/web/web.l10n.en.json-test.md
// @see docs/testing/perspectives/l10n/web/web.l10n.ja.json-test.md
describe("safe checkout and push selection l10n keys (Feature 047)", () => {
  const ADDED_KEYS = [
    "error.checkoutBranchExists",
    "error.checkoutInvalidRef",
    "error.pushNoRemotes",
    "push.selectRemote",
    "push.selectRemoteAction"
  ];

  function loadBundle(fileName: string): Record<string, string> {
    const jsonPath = resolve(process.cwd(), `l10n/web/${fileName}`);
    return JSON.parse(readFileSync(jsonPath, "utf-8"));
  }

  function missingKeys(bundle: Record<string, string>): string[] {
    return ADDED_KEYS.filter((key) => bundle[key] === undefined);
  }

  it("English bundle has a non-empty branch-exists reason (en l10n TC-003)", () => {
    // Case: TC-003 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const messages = loadBundle("web.l10n.en.json");

    // When: looking up the branch-exists reason
    const value = messages["error.checkoutBranchExists"];

    // Then: the key exists with a non-empty English string
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("English bundle has a non-empty invalid-ref reason (en l10n TC-004)", () => {
    // Case: TC-004 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const messages = loadBundle("web.l10n.en.json");

    // When: looking up the invalid-ref reason
    const value = messages["error.checkoutInvalidRef"];

    // Then: the key exists with a non-empty English string
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("English bundle has a non-empty no-remotes reason (en l10n TC-005)", () => {
    // Case: TC-005 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const messages = loadBundle("web.l10n.en.json");

    // When: looking up the no-remotes reason
    const value = messages["error.pushNoRemotes"];

    // Then: the key exists with a non-empty English string
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("English bundle has a non-empty remote selection prompt (en l10n TC-006)", () => {
    // Case: TC-006 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const messages = loadBundle("web.l10n.en.json");

    // When: looking up the selection prompt
    const value = messages["push.selectRemote"];

    // Then: the key exists with a non-empty English string
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("English bundle has a non-empty remote selection action label (en l10n TC-007)", () => {
    // Case: TC-007 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const messages = loadBundle("web.l10n.en.json");

    // When: looking up the selection action label
    const value = messages["push.selectRemoteAction"];

    // Then: the key exists with a non-empty English string
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("Japanese bundle is missing none of the added keys (en l10n TC-008)", () => {
    // Case: TC-008 (l10n/web/web.l10n.en.json-test.md)
    // Given: both l10n bundles on disk
    const japanese = loadBundle("web.l10n.ja.json");

    // When: the added key set is compared against the Japanese bundle
    const missing = missingKeys(japanese);

    // Then: no key was added to English only
    expect(missing).toEqual([]);
  });

  it("Japanese bundle has a non-empty branch-exists reason (ja l10n TC-005)", () => {
    // Case: TC-005 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const messages = loadBundle("web.l10n.ja.json");

    // When: looking up the branch-exists reason
    const value = messages["error.checkoutBranchExists"];

    // Then: the key exists with a non-empty Japanese string
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("Japanese bundle has a non-empty invalid-ref reason (ja l10n TC-006)", () => {
    // Case: TC-006 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const messages = loadBundle("web.l10n.ja.json");

    // When: looking up the invalid-ref reason
    const value = messages["error.checkoutInvalidRef"];

    // Then: the key exists with a non-empty Japanese string
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("Japanese bundle has a non-empty no-remotes reason (ja l10n TC-007)", () => {
    // Case: TC-007 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const messages = loadBundle("web.l10n.ja.json");

    // When: looking up the no-remotes reason
    const value = messages["error.pushNoRemotes"];

    // Then: the key exists with a non-empty Japanese string
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("Japanese bundle has a non-empty remote selection prompt (ja l10n TC-008)", () => {
    // Case: TC-008 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const messages = loadBundle("web.l10n.ja.json");

    // When: looking up the selection prompt
    const value = messages["push.selectRemote"];

    // Then: the key exists with a non-empty Japanese string
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("Japanese bundle has a non-empty remote selection action label (ja l10n TC-009)", () => {
    // Case: TC-009 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const messages = loadBundle("web.l10n.ja.json");

    // When: looking up the selection action label
    const value = messages["push.selectRemoteAction"];

    // Then: the key exists with a non-empty Japanese string
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("English bundle is complete and Japanese values are translated (ja l10n TC-010)", () => {
    // Case: TC-010 (l10n/web/web.l10n.ja.json-test.md)
    // Given: both l10n bundles on disk
    const english = loadBundle("web.l10n.en.json");
    const japanese = loadBundle("web.l10n.ja.json");

    // When: the added key set is compared against English and against the raw keys
    const missing = missingKeys(english);
    const untranslated = ADDED_KEYS.filter((key) => japanese[key] === key);

    // Then: no key was added to Japanese only and no value fell back to the raw key
    expect(missing).toEqual([]);
    expect(untranslated).toEqual([]);
  });
});

// S3 (en) / S4 (ja): matching remote checkout and pull translations (Feature 051)
// @see docs/testing/perspectives/l10n/web/web.l10n.en.json-test.md
// @see docs/testing/perspectives/l10n/web/web.l10n.ja.json-test.md
describe("matching remote checkout and pull l10n keys (Feature 051)", () => {
  const PROMPT_KEY =
    "Enter the local branch name for checking out {0}. If a branch with the same name already exists, the selected remote branch will be pulled after checkout:";
  const REMOTE_NOT_FOUND_KEY = "error.checkoutRemoteNotFound";
  const ADDED_KEYS = [PROMPT_KEY, REMOTE_NOT_FOUND_KEY];

  function loadBundle(fileName: string): Record<string, string> {
    const jsonPath = resolve(process.cwd(), `l10n/web/${fileName}`);
    return JSON.parse(readFileSync(jsonPath, "utf-8"));
  }

  function placeholders(value: string): string[] {
    return value.match(/\{\d+\}/g) ?? [];
  }

  it("English bundle has a non-empty checkout-and-pull prompt (en l10n TC-009)", () => {
    // Case: TC-009 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English Feature 051 locale bundle
    const english = loadBundle("web.l10n.en.json");

    // When: the matching checkout-and-pull prompt is read
    const value = english[PROMPT_KEY];

    // Then: it is a non-empty English string containing exactly one {0} placeholder
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
    expect(placeholders(value)).toEqual(["{0}"]);
  });

  it("English bundle has a non-empty remote-not-found reason (en l10n TC-010)", () => {
    // Case: TC-010 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English Feature 051 locale bundle
    const english = loadBundle("web.l10n.en.json");

    // When: the remote-not-found reason is read
    const value = english[REMOTE_NOT_FOUND_KEY];

    // Then: a non-empty English string is present
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  });

  it("Japanese has the English key set and matching placeholders (en l10n TC-011)", () => {
    // Case: TC-011 (l10n/web/web.l10n.en.json-test.md)
    // Given: both Feature 051 locale bundles
    const english = loadBundle("web.l10n.en.json");
    const japanese = loadBundle("web.l10n.ja.json");

    // When: Japanese keys and prompt placeholders are compared with English
    const missingInJapanese = ADDED_KEYS.filter((key) => japanese[key] === undefined);

    // Then: no key is missing and both prompts contain only {0}
    expect(missingInJapanese).toEqual([]);
    expect(placeholders(english[PROMPT_KEY])).toEqual(["{0}"]);
    expect(placeholders(japanese[PROMPT_KEY])).toEqual(["{0}"]);
  });

  it("Japanese prompt explains the selected remote branch pull (ja l10n TC-011)", () => {
    // Case: TC-011 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese Feature 051 locale bundle
    const japanese = loadBundle("web.l10n.ja.json");

    // When: the matching checkout-and-pull prompt is read
    const value = japanese[PROMPT_KEY];

    // Then: it is non-empty, names the selected remote branch and pull, and keeps one placeholder
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
    expect(value).toContain("選択したリモートブランチ");
    expect(value).toContain("pull");
    expect(placeholders(value)).toEqual(["{0}"]);
  });

  it("Japanese has a translated remote-not-found reason (ja l10n TC-012)", () => {
    // Case: TC-012 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese Feature 051 locale bundle
    const japanese = loadBundle("web.l10n.ja.json");

    // When: the remote-not-found reason is read
    const value = japanese[REMOTE_NOT_FOUND_KEY];

    // Then: it is non-empty and is not the raw key fallback
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
    expect(value).not.toBe(REMOTE_NOT_FOUND_KEY);
  });

  it("English has the Japanese key set and Japanese values are translated (ja l10n TC-013)", () => {
    // Case: TC-013 (l10n/web/web.l10n.ja.json-test.md)
    // Given: both Feature 051 locale bundles
    const english = loadBundle("web.l10n.en.json");
    const japanese = loadBundle("web.l10n.ja.json");

    // When: English keys, placeholders, and Japanese raw fallbacks are compared
    const missingInEnglish = ADDED_KEYS.filter((key) => english[key] === undefined);
    const rawJapaneseValues = ADDED_KEYS.filter((key) => japanese[key] === key);

    // Then: key and placeholder parity hold and neither Japanese value is a raw key
    expect(missingInEnglish).toEqual([]);
    expect(placeholders(english[PROMPT_KEY])).toEqual(["{0}"]);
    expect(placeholders(japanese[PROMPT_KEY])).toEqual(["{0}"]);
    expect(rawJapaneseValues).toEqual([]);
  });
});

// S6 (en) / S7 (ja): deleteBranch not fully merged 説明の固定値 (Feature 055-03 改訂)
// @see docs/testing/perspectives/l10n/web/web.l10n.en.json-test.md
// @see docs/testing/perspectives/l10n/web/web.l10n.ja.json-test.md
describe("delete branch not fully merged l10n keys", () => {
  const SUMMARY_KEY = "error.deleteBranchNotFullyMerged.summary";
  const REASON_KEY = "error.deleteBranchNotFullyMerged.reason";
  const GUIDANCE_KEY = "error.deleteBranchNotFullyMerged.guidance";
  const RAW_OUTPUT_LABEL_KEY = "dialog.originalGitOutput";
  const ADDED_KEYS = [SUMMARY_KEY, REASON_KEY, GUIDANCE_KEY, RAW_OUTPUT_LABEL_KEY];

  const ENGLISH_VALUES: Record<string, string> = {
    [SUMMARY_KEY]:
      "Git could not confirm that this branch is fully merged into its upstream branch, or into the current branch when no upstream is configured.",
    [REASON_KEY]:
      "Squash merges and rebases can incorporate the changes without connecting the original commits. The same error also appears when unmerged commits remain. When deletion is opened from Branch Cleanup, the panel's comparison target can differ from the upstream branch Git checks, or from the current branch when no upstream is configured. This error also appears when the branch is merged into the panel's target but not into that Git reference.",
    [GUIDANCE_KEY]:
      "Before using Force Delete, confirm that the branch has no commits or changes you still need. If it is safe to remove, enable Force Delete in the delete dialog and try again.",
    [RAW_OUTPUT_LABEL_KEY]: "Original Git output"
  };

  const JAPANESE_VALUES: Record<string, string> = {
    [SUMMARY_KEY]:
      "Git は、このブランチが upstream、または upstream 未設定時の現在のブランチに完全にマージ済みであることを確認できませんでした。",
    [REASON_KEY]:
      "スカッシュマージやリベースでは、変更内容が取り込まれていても元のコミットが履歴につながらず、このエラーが出ることがあります。未取り込みのコミットが残っている場合にも同じエラーが出ます。ブランチ整理から削除を開いた場合、パネルの比較先は、Git が確認する upstream、または upstream 未設定時の現在のブランチと異なることがあります。削除対象がパネルの比較先にはマージ済みでも、Git が確認するブランチへマージ済みでなければ、同じエラーが出ます。",
    [GUIDANCE_KEY]:
      "強制削除する前に、このブランチにだけ存在する必要なコミットや変更がないことを確認してください。確認できた場合は、削除ダイアログで「強制削除」を有効にして再度削除できます。",
    [RAW_OUTPUT_LABEL_KEY]: "Git からの原文"
  };

  function loadBundle(fileName: string): Record<string, string> {
    const jsonPath = resolve(process.cwd(), `l10n/web/${fileName}`);
    return JSON.parse(readFileSync(jsonPath, "utf-8"));
  }

  function placeholders(value: string): string[] {
    return value.match(/\{\d+\}/g) ?? [];
  }

  it("English bundle holds the four fixed explanation values without placeholders (en l10n TC-017)", () => {
    // Case: TC-017 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const english = loadBundle("web.l10n.en.json");

    // When/Then: the revised summary/reason and the unchanged guidance/raw-output label each
    // exactly equal the fixed English wording and contain no {n} placeholder
    for (const key of ADDED_KEYS) {
      expect(english[key]).toBe(ENGLISH_VALUES[key]);
      expect(placeholders(english[key])).toEqual([]);
    }
  });

  it("Japanese bundle is missing none of the four explanation keys (en l10n TC-018)", () => {
    // Case: TC-018 (l10n/web/web.l10n.en.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const japanese = loadBundle("web.l10n.ja.json");

    // When: the four-key set is compared against the Japanese bundle
    const missing = ADDED_KEYS.filter((key) => japanese[key] === undefined);

    // Then: no key was added to English only
    expect(missing).toEqual([]);
  });

  it("Japanese bundle holds the four fixed translated values without placeholders (ja l10n TC-019)", () => {
    // Case: TC-019 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const japanese = loadBundle("web.l10n.ja.json");

    // When/Then: the revised summary/reason and the unchanged guidance/raw-output label each
    // exactly equal the fixed Japanese wording, contain no {n} placeholder, and are not raw keys
    for (const key of ADDED_KEYS) {
      expect(japanese[key]).toBe(JAPANESE_VALUES[key]);
      expect(placeholders(japanese[key])).toEqual([]);
      expect(japanese[key]).not.toBe(key);
    }
  });

  it("English bundle is missing none of the four explanation keys (ja l10n TC-020)", () => {
    // Case: TC-020 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the English l10n bundle on disk
    const english = loadBundle("web.l10n.en.json");

    // When: the four-key set is compared against the English bundle
    const missing = ADDED_KEYS.filter((key) => english[key] === undefined);

    // Then: no key was added to Japanese only
    expect(missing).toEqual([]);
  });
});

// S5 (en) / S6 (ja): branch cleanup panel のキー集合 (Feature 055-03)
// @see docs/testing/perspectives/l10n/web/web.l10n.en.json-test.md
// @see docs/testing/perspectives/l10n/web/web.l10n.ja.json-test.md
describe("branch cleanup panel l10n keys (Feature 055-03)", () => {
  const CLEANUP_KEYS = [
    "cleanup.title",
    "cleanup.comparison",
    "cleanup.comparison.auto",
    "cleanup.column.branch",
    "cleanup.column.lastCommit",
    "cleanup.column.ancestry",
    "cleanup.column.aheadBehind",
    "cleanup.column.tree",
    "cleanup.column.upstream",
    "cleanup.column.worktree",
    "cleanup.column.actions",
    "cleanup.ancestry.ancestor",
    "cleanup.ancestry.notAncestor",
    "cleanup.aheadBehind.known",
    "cleanup.tree.same",
    "cleanup.tree.different",
    "cleanup.upstream.unset",
    "cleanup.upstream.gone",
    "cleanup.worktree.unused",
    "cleanup.worktree.used",
    "cleanup.state.unknown",
    "cleanup.state.notSelected",
    "cleanup.loading",
    "cleanup.error",
    "cleanup.empty",
    "cleanup.action.show",
    "cleanup.action.createWorktree",
    "cleanup.action.delete"
  ];
  const UNKNOWN_KEY = "cleanup.state.unknown";
  const NOT_SELECTED_KEY = "cleanup.state.notSelected";

  function loadBundle(fileName: string): Record<string, string> {
    const jsonPath = resolve(process.cwd(), `l10n/web/${fileName}`);
    return JSON.parse(readFileSync(jsonPath, "utf-8"));
  }

  function placeholderSet(value: string): string[] {
    return [...value.matchAll(/\{\d+\}/g)].map((match) => match[0]).sort();
  }

  it("English bundle contains every panel key with a non-empty value (en TC-014)", () => {
    // Case: TC-014 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const messages = loadBundle("web.l10n.en.json");

    // When/Then: each panel key exists with a non-empty English string
    for (const key of CLEANUP_KEYS) {
      const value = messages[key];
      expect(typeof value, `type of ${key}`).toBe("string");
      expect(value.length, `length of ${key}`).toBeGreaterThan(0);
    }
  });

  it("English unknown and notSelected wordings are distinct (en TC-015)", () => {
    // Case: TC-015 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const messages = loadBundle("web.l10n.en.json");

    // When/Then: the two state wordings never collapse into one value
    expect(messages[UNKNOWN_KEY]).not.toBe(messages[NOT_SELECTED_KEY]);
  });

  it("Japanese bundle misses no English panel key and placeholders match (en TC-016)", () => {
    // Case: TC-016 (l10n/web/web.l10n.en.json-test.md)
    // Given: both web l10n bundles on disk
    const enMessages = loadBundle("web.l10n.en.json");
    const jaMessages = loadBundle("web.l10n.ja.json");

    // When: the key sets and placeholder sets are compared
    const missingInJa = CLEANUP_KEYS.filter((key) => jaMessages[key] === undefined);

    // Then: nothing is missing on the Japanese side and each key keeps the same {N} set
    expect(missingInJa).toEqual([]);
    for (const key of CLEANUP_KEYS) {
      expect(placeholderSet(jaMessages[key]), `placeholders of ${key}`).toEqual(
        placeholderSet(enMessages[key])
      );
    }
  });

  it("Japanese bundle contains every panel key with a non-empty value (ja TC-016)", () => {
    // Case: TC-016 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const messages = loadBundle("web.l10n.ja.json");

    // When/Then: each panel key exists with a non-empty Japanese string
    for (const key of CLEANUP_KEYS) {
      const value = messages[key];
      expect(typeof value, `type of ${key}`).toBe("string");
      expect(value.length, `length of ${key}`).toBeGreaterThan(0);
    }
  });

  it("Japanese values are translated and keep the state wordings distinct (ja TC-017)", () => {
    // Case: TC-017 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const messages = loadBundle("web.l10n.ja.json");

    // When/Then: no raw key leaks as its own value and the state wordings differ
    for (const key of CLEANUP_KEYS) {
      expect(messages[key], `raw key fallback of ${key}`).not.toBe(key);
    }
    expect(messages[UNKNOWN_KEY]).not.toBe(messages[NOT_SELECTED_KEY]);
  });

  it("English bundle misses no Japanese panel key and placeholders match (ja TC-018)", () => {
    // Case: TC-018 (l10n/web/web.l10n.ja.json-test.md)
    // Given: both web l10n bundles on disk
    const enMessages = loadBundle("web.l10n.en.json");
    const jaMessages = loadBundle("web.l10n.ja.json");

    // When: the key sets are compared in both directions over the panel key set
    const missingInEn = CLEANUP_KEYS.filter((key) => enMessages[key] === undefined);
    const missingInJa = CLEANUP_KEYS.filter((key) => jaMessages[key] === undefined);

    // Then: neither locale misses a key and each key keeps the same {N} set
    expect(missingInEn).toEqual([]);
    expect(missingInJa).toEqual([]);
    for (const key of CLEANUP_KEYS) {
      expect(placeholderSet(enMessages[key]), `placeholders of ${key}`).toEqual(
        placeholderSet(jaMessages[key])
      );
    }
  });
});

// S7 (en) / S8 (ja): 比較先自動解決 label のキー (Feature 055-03 follow-up)
// @see docs/testing/perspectives/l10n/web/web.l10n.en.json-test.md
// @see docs/testing/perspectives/l10n/web/web.l10n.ja.json-test.md
describe("comparison auto-resolved label l10n key", () => {
  const AUTO_RESOLVED_KEY = "cleanup.comparison.autoResolved";
  const ENGLISH_VALUE = "Automatic ({0})";
  const JAPANESE_VALUE = "自動 ({0})";

  function loadBundle(fileName: string): Record<string, string> {
    const jsonPath = resolve(process.cwd(), `l10n/web/${fileName}`);
    return JSON.parse(readFileSync(jsonPath, "utf-8"));
  }

  function placeholderSet(value: string): string[] {
    return [...value.matchAll(/\{\d+\}/g)].map((match) => match[0]).sort();
  }

  it("English bundle holds the fixed auto-resolved value with only {0} (en l10n TC-019)", () => {
    // Case: TC-019 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const english = loadBundle("web.l10n.en.json");

    // When: the auto-resolved label key is read
    const value = english[AUTO_RESOLVED_KEY];

    // Then: the value exactly equals the fixed wording and its placeholder set is only {0}
    expect(value).toBe(ENGLISH_VALUE);
    expect(placeholderSet(value)).toEqual(["{0}"]);
  });

  it("Japanese bundle has the auto-resolved key with a matching placeholder set (en l10n TC-020)", () => {
    // Case: TC-020 (l10n/web/web.l10n.en.json-test.md)
    // Given: both web l10n bundles on disk
    const english = loadBundle("web.l10n.en.json");
    const japanese = loadBundle("web.l10n.ja.json");

    // When: the key presence and placeholder sets are compared
    const missingInJa = [AUTO_RESOLVED_KEY].filter((key) => japanese[key] === undefined);

    // Then: the key is not missing on the Japanese side and both locales keep only {0}
    expect(missingInJa).toEqual([]);
    expect(placeholderSet(english[AUTO_RESOLVED_KEY])).toEqual(["{0}"]);
    expect(placeholderSet(japanese[AUTO_RESOLVED_KEY])).toEqual(["{0}"]);
  });

  it("Japanese bundle holds the fixed translated auto-resolved value (ja l10n TC-021)", () => {
    // Case: TC-021 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const japanese = loadBundle("web.l10n.ja.json");

    // When: the auto-resolved label key is read
    const value = japanese[AUTO_RESOLVED_KEY];

    // Then: the value exactly equals the fixed wording, keeps only {0}, and is not the raw key
    expect(value).toBe(JAPANESE_VALUE);
    expect(placeholderSet(value)).toEqual(["{0}"]);
    expect(value).not.toBe(AUTO_RESOLVED_KEY);
  });

  it("English bundle has the auto-resolved key with a matching placeholder set (ja l10n TC-022)", () => {
    // Case: TC-022 (l10n/web/web.l10n.ja.json-test.md)
    // Given: both web l10n bundles on disk
    const english = loadBundle("web.l10n.en.json");
    const japanese = loadBundle("web.l10n.ja.json");

    // When: the key presence and placeholder sets are compared
    const missingInEn = [AUTO_RESOLVED_KEY].filter((key) => english[key] === undefined);

    // Then: the key is not missing on the English side and both locales keep only {0}
    expect(missingInEn).toEqual([]);
    expect(placeholderSet(english[AUTO_RESOLVED_KEY])).toEqual(["{0}"]);
    expect(placeholderSet(japanese[AUTO_RESOLVED_KEY])).toEqual(["{0}"]);
  });
});

// @see docs/testing/perspectives/l10n/web/web.l10n.en.json-test.md
// @see docs/testing/perspectives/l10n/web/web.l10n.ja.json-test.md
describe("file history l10n keys (Feature 055-07)", () => {
  const FILE_HISTORY_KEYS = [
    "context.highlightFileHistory",
    "fileHistory.loading",
    "fileHistory.position",
    "fileHistory.previous",
    "fileHistory.next",
    "fileHistory.exit",
    "fileHistory.notInFirstParentDiff",
    "fileHistory.noResults",
    "error.fileHistory"
  ] as const;
  const POSITION_KEY = "fileHistory.position";
  const ENGLISH_VALUES: Record<(typeof FILE_HISTORY_KEYS)[number], string> = {
    "context.highlightFileHistory": "Highlight File History",
    "fileHistory.loading": "Loading file history ...",
    "fileHistory.position": "{0} of {1}",
    "fileHistory.previous": "Previous match",
    "fileHistory.next": "Next match",
    "fileHistory.exit": "Exit",
    "fileHistory.notInFirstParentDiff":
      "This file's change is not part of the diff against the first parent.",
    "fileHistory.noResults": "No history was found for this file.",
    "error.fileHistory": "Unable to load file history"
  };
  const JAPANESE_VALUES: Record<(typeof FILE_HISTORY_KEYS)[number], string> = {
    "context.highlightFileHistory": "ファイル履歴を強調",
    "fileHistory.loading": "ファイル履歴を読み込み中 ...",
    "fileHistory.position": "{0} / {1}",
    "fileHistory.previous": "前の一致",
    "fileHistory.next": "次の一致",
    "fileHistory.exit": "解除",
    "fileHistory.notInFirstParentDiff": "このファイルの変更は第 1 親との差分にはありません",
    "fileHistory.noResults": "このファイルの履歴が見つかりません",
    "error.fileHistory": "ファイル履歴を読み込めません"
  };
  const EXISTING_KEYS = ["context.openFile", "error.fetch", "find.placeholder", "find.position"];

  function loadBundle(fileName: string): Record<string, string> {
    const jsonPath = resolve(process.cwd(), "l10n/web", fileName);
    return JSON.parse(readFileSync(jsonPath, "utf-8")) as Record<string, string>;
  }

  function placeholderSet(value: string): string[] {
    return [...value.matchAll(/\{\d+\}/g)].map((match) => match[0]).sort();
  }

  function pick(bundle: Record<string, string>): Record<string, string | undefined> {
    return Object.fromEntries(FILE_HISTORY_KEYS.map((key) => [key, bundle[key]]));
  }

  it("English bundle holds the nine fixed file history values (en l10n TC-021)", () => {
    // Case: TC-021 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const english = loadBundle("web.l10n.en.json");

    // When: the nine keys are read
    // Then: every key exists with exactly the fixed wording
    expect(pick(english)).toEqual(ENGLISH_VALUES);
  });

  it("English placeholders exist only on the position key (en l10n TC-022)", () => {
    // Case: TC-022 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const english = loadBundle("web.l10n.en.json");

    // When: the placeholder sets are extracted
    // Then: position has {0} and {1}; the other eight keys have none
    expect(placeholderSet(english[POSITION_KEY])).toEqual(["{0}", "{1}"]);
    for (const key of FILE_HISTORY_KEYS.filter((k) => k !== POSITION_KEY)) {
      expect(placeholderSet(english[key]), key).toEqual([]);
    }
  });

  it("Japanese bundle has all nine keys with matching placeholder sets (en l10n TC-023)", () => {
    // Case: TC-023 (l10n/web/web.l10n.en.json-test.md)
    // Given: both bundles on disk
    const english = loadBundle("web.l10n.en.json");
    const japanese = loadBundle("web.l10n.ja.json");

    // When: presence and placeholder sets are compared per key
    const missingInJa = FILE_HISTORY_KEYS.filter((key) => japanese[key] === undefined);

    // Then: nothing is missing on the Japanese side and every placeholder set matches
    expect(missingInJa).toEqual([]);
    for (const key of FILE_HISTORY_KEYS) {
      expect(placeholderSet(japanese[key]), key).toEqual(placeholderSet(english[key]));
    }
  });

  it("English bundle keeps its existing keys and has no empty value (en l10n TC-024)", () => {
    // Case: TC-024 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const english = loadBundle("web.l10n.en.json");

    // When: existing keys and all values are inspected
    const emptyKeys = Object.keys(english).filter((key) => english[key] === "");

    // Then: the existing keys are still present and no value is an empty string
    for (const key of EXISTING_KEYS) {
      expect(english[key], key).toBeDefined();
    }
    expect(emptyKeys).toEqual([]);
  });

  it("Japanese bundle holds the nine fixed translated values (ja l10n TC-023)", () => {
    // Case: TC-023 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const japanese = loadBundle("web.l10n.ja.json");

    // When: the nine keys are read
    // Then: every key exists with exactly the fixed wording
    expect(pick(japanese)).toEqual(JAPANESE_VALUES);
  });

  it("Japanese placeholders exist only on the position key (ja l10n TC-024)", () => {
    // Case: TC-024 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const japanese = loadBundle("web.l10n.ja.json");

    // When: the placeholder sets are extracted
    // Then: position has {0} and {1}; the other eight keys have none
    expect(placeholderSet(japanese[POSITION_KEY])).toEqual(["{0}", "{1}"]);
    for (const key of FILE_HISTORY_KEYS.filter((k) => k !== POSITION_KEY)) {
      expect(placeholderSet(japanese[key]), key).toEqual([]);
    }
  });

  it("Japanese values are never the raw key (ja l10n TC-025)", () => {
    // Case: TC-025 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const japanese = loadBundle("web.l10n.ja.json");

    // When: each value is compared with its key
    const untranslated = FILE_HISTORY_KEYS.filter((key) => japanese[key] === key);

    // Then: no key falls back to its own name
    expect(untranslated).toEqual([]);
  });

  it("English bundle has all nine keys with matching placeholder sets (ja l10n TC-026)", () => {
    // Case: TC-026 (l10n/web/web.l10n.ja.json-test.md)
    // Given: both bundles on disk
    const english = loadBundle("web.l10n.en.json");
    const japanese = loadBundle("web.l10n.ja.json");

    // When: presence and placeholder sets are compared per key
    const missingInEn = FILE_HISTORY_KEYS.filter((key) => english[key] === undefined);

    // Then: nothing is missing on the English side and every placeholder set matches
    expect(missingInEn).toEqual([]);
    for (const key of FILE_HISTORY_KEYS) {
      expect(placeholderSet(english[key]), key).toEqual(placeholderSet(japanese[key]));
    }
  });
});

// @see docs/testing/perspectives/l10n/web/web.l10n.en.json-test.md
// @see docs/testing/perspectives/l10n/web/web.l10n.ja.json-test.md
describe("detached worktree removal confirmation l10n key (Feature 053)", () => {
  const REMOVE_DETACHED_WORKTREE_KEY = "Are you sure you want to remove the worktree at {0}?";
  const PATH_PLACEHOLDER = "{0}";

  function loadBundle(fileName: string): Record<string, string> {
    const jsonPath = resolve(process.cwd(), `l10n/web/${fileName}`);
    return JSON.parse(readFileSync(jsonPath, "utf-8"));
  }

  it("English l10n JSON contains the confirmation key with the path placeholder (en l10n TC-025)", () => {
    // Case: TC-025 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const messages = loadBundle("web.l10n.en.json");

    // When: looking up the detached worktree removal confirmation key
    const value = messages[REMOVE_DETACHED_WORKTREE_KEY];

    // Then: the key exists with a non-empty string that keeps the path placeholder
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
    expect(value).toContain(PATH_PLACEHOLDER);
  });

  it("Japanese l10n JSON contains the confirmation key with the path placeholder (ja l10n TC-027)", () => {
    // Case: TC-027 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const messages = loadBundle("web.l10n.ja.json");

    // When: looking up the detached worktree removal confirmation key
    const value = messages[REMOVE_DETACHED_WORKTREE_KEY];

    // Then: the key exists with a non-empty string that keeps the path placeholder
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
    expect(value).toContain(PATH_PLACEHOLDER);
  });
});

// @see docs/testing/perspectives/web/i18n-test.md
// @see docs/testing/perspectives/l10n/web/web.l10n.en.json-test.md
// @see docs/testing/perspectives/l10n/web/web.l10n.ja.json-test.md
describe("hidden ref badge counter label (Feature 059-02)", () => {
  const SHOW_HIDDEN_KEY = "refs.showHidden";
  const EXISTING_KEYS = ["table.description", "table.loadMoreCommits", "find.placeholder"];

  function loadBundle(fileName: string): Record<string, string> {
    const jsonPath = resolve(process.cwd(), "l10n/web", fileName);
    return JSON.parse(readFileSync(jsonPath, "utf-8")) as Record<string, string>;
  }

  function placeholderSet(value: string): string[] {
    return [...value.matchAll(/\{\d+\}/g)].map((match) => match[0]).sort();
  }

  it("inserts the count into the English label (i18n TC-006)", () => {
    // Case: TC-006 (web/i18n-test.md)
    // Given: the real English bundle
    globalThis.webviewMessages = loadBundle("web.l10n.en.json");

    // When/Then: the number is inserted by the existing t
    expect(t(SHOW_HIDDEN_KEY, 4)).toBe("Show 4 hidden badges");
  });

  it("inserts the count into the Japanese label (i18n TC-007)", () => {
    // Case: TC-007 (web/i18n-test.md)
    // Given: the real Japanese bundle
    globalThis.webviewMessages = loadBundle("web.l10n.ja.json");

    // When/Then: the number is inserted by the existing t
    expect(t(SHOW_HIDDEN_KEY, 4)).toBe("非表示のバッジ 4 件を表示");
  });

  it.each([
    { count: 9, expected: "Show 9 hidden badges" },
    { count: 10, expected: "Show 10 hidden badges" },
    { count: 99, expected: "Show 99 hidden badges" },
    { count: 100, expected: "Show 100 hidden badges" }
  ])("keeps the label intact for $count hidden badges (i18n TC-008)", (entry) => {
    // Case: TC-008 (web/i18n-test.md)
    // Given: the real English bundle
    globalThis.webviewMessages = loadBundle("web.l10n.en.json");

    // When/Then: every digit count is inserted as-is
    expect(t(SHOW_HIDDEN_KEY, entry.count)).toBe(entry.expected);
  });

  it("does not add a thousands separator (i18n TC-009)", () => {
    // Case: TC-009 (web/i18n-test.md)
    // Given: the real English bundle
    globalThis.webviewMessages = loadBundle("web.l10n.en.json");

    // When/Then: 1000 stays 1000
    expect(t(SHOW_HIDDEN_KEY, 1000)).toBe("Show 1000 hidden badges");
  });

  it("English bundle holds the fixed counter label with only {0} (en l10n TC-026)", () => {
    // Case: TC-026 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const english = loadBundle("web.l10n.en.json");

    // When/Then: the value is exactly the plan wording with one placeholder
    expect(english[SHOW_HIDDEN_KEY]).toBe("Show {0} hidden badges");
    expect(placeholderSet(english[SHOW_HIDDEN_KEY])).toEqual(["{0}"]);
  });

  it("Japanese bundle has the key with the same placeholders (en l10n TC-027)", () => {
    // Case: TC-027 (l10n/web/web.l10n.en.json-test.md)
    // Given: both bundles on disk
    const english = loadBundle("web.l10n.en.json");
    const japanese = loadBundle("web.l10n.ja.json");

    // When/Then: the Japanese key exists and both placeholder sets are {0}
    expect(japanese[SHOW_HIDDEN_KEY]).toBeDefined();
    expect(placeholderSet(japanese[SHOW_HIDDEN_KEY])).toEqual(["{0}"]);
    expect(placeholderSet(english[SHOW_HIDDEN_KEY])).toEqual(["{0}"]);
  });

  it("English bundle keeps its existing keys and has no empty value (en l10n TC-028)", () => {
    // Case: TC-028 (l10n/web/web.l10n.en.json-test.md)
    // Given: the English l10n bundle on disk
    const english = loadBundle("web.l10n.en.json");

    // When: existing keys and all values are inspected
    const emptyKeys = Object.keys(english).filter((key) => english[key] === "");

    // Then: the existing keys remain and no value is empty
    for (const key of EXISTING_KEYS) {
      expect(english[key], key).toBeDefined();
    }
    expect(Object.keys(english).filter((key) => key.startsWith("find.")).length).toBeGreaterThan(0);
    expect(emptyKeys).toEqual([]);
  });

  it("Japanese bundle holds the fixed counter label with only {0} (ja l10n TC-028)", () => {
    // Case: TC-028 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const japanese = loadBundle("web.l10n.ja.json");

    // When/Then: the value is exactly the plan wording with one placeholder
    expect(japanese[SHOW_HIDDEN_KEY]).toBe("非表示のバッジ {0} 件を表示");
    expect(placeholderSet(japanese[SHOW_HIDDEN_KEY])).toEqual(["{0}"]);
  });

  it("Japanese value is not the raw key (ja l10n TC-029)", () => {
    // Case: TC-029 (l10n/web/web.l10n.ja.json-test.md)
    // Given: the Japanese l10n bundle on disk
    const japanese = loadBundle("web.l10n.ja.json");

    // When/Then: no raw key fallback
    expect(japanese[SHOW_HIDDEN_KEY]).not.toBe(SHOW_HIDDEN_KEY);
  });

  it("English bundle has the key with the same placeholders (ja l10n TC-030)", () => {
    // Case: TC-030 (l10n/web/web.l10n.ja.json-test.md)
    // Given: both bundles on disk
    const english = loadBundle("web.l10n.en.json");
    const japanese = loadBundle("web.l10n.ja.json");

    // When/Then: the English key exists and both placeholder sets match
    expect(english[SHOW_HIDDEN_KEY]).toBeDefined();
    expect(placeholderSet(english[SHOW_HIDDEN_KEY])).toEqual(
      placeholderSet(japanese[SHOW_HIDDEN_KEY])
    );
  });
});

// S3: path highlight UI keys resolve in both real dictionaries
// @see docs/testing/perspectives/web/i18n-test.md
describe("path highlight l10n keys (S3)", () => {
  function loadBundle(fileName: string): Record<string, string> {
    const jsonPath = resolve(process.cwd(), "l10n/web", fileName);
    return JSON.parse(readFileSync(jsonPath, "utf-8")) as Record<string, string>;
  }

  // Plan §3.6: every key with its English and Japanese wording.
  const PATH_HIGHLIGHT_LABELS: [key: string, english: string, japanese: string][] = [
    ["pathHighlight.menu", "Highlight path", "経路を強調"],
    ["Direct parents and children", "Direct parents and children", "直接の親・子"],
    ["Ancestors and descendants", "Ancestors and descendants", "全祖先と全子孫"],
    ["First-parent ancestors", "First-parent ancestors", "第一親の祖先"],
    ["All ancestors", "All ancestors", "全祖先"],
    ["pathHighlight.mode", "Mode", "モード"],
    ["pathHighlight.loadedOnly", "Loaded history only", "読み込み済みの履歴のみ"],
    ["pathHighlight.clear", "Clear path highlight", "経路の強調を解除"],
    ["pathHighlight.branchAtSelection", "Branch at selection", "選択時点のブランチ"],
    [
      "pathHighlight.targetOutside",
      "Target is outside loaded history",
      "対象は読み込み済み履歴の範囲外です"
    ],
    ["pathHighlight.outside", "Outside loaded history", "読み込み済み履歴の範囲外"]
  ];

  it.each(PATH_HIGHLIGHT_LABELS)(
    "resolves %s to the English wording from the real bundle (TC-010)",
    (key, english) => {
      // Case: TC-010
      // Given: the English bundle on disk is the active dictionary
      globalThis.webviewMessages = loadBundle("web.l10n.en.json");

      // When: the key is translated
      const result = t(key);

      // Then: the plan wording is returned (a key fallback would equal the key for mode values)
      expect(result).toBe(english);
      expect(globalThis.webviewMessages[key]).toBeDefined();
    }
  );

  it.each(PATH_HIGHLIGHT_LABELS)(
    "resolves %s to the Japanese wording from the real bundle (TC-011)",
    (key, _english, japanese) => {
      // Case: TC-011
      // Given: the Japanese bundle on disk is the active dictionary
      globalThis.webviewMessages = loadBundle("web.l10n.ja.json");

      // When: the key is translated
      const result = t(key);

      // Then: the Japanese wording is returned, not the English key
      expect(result).toBe(japanese);
      expect(result).not.toBe(key);
    }
  );
});

describe("keyboard accessibility a11y keys (Feature 061-05)", () => {
  const A11Y_KEYS = [
    "a11y.commitHistory",
    "a11y.operationTarget",
    "a11y.detailsOpen",
    "a11y.compareBase",
    "a11y.compareTarget",
    "a11y.head",
    "a11y.workingTree",
    "a11y.stash",
    "a11y.actionFor",
    "a11y.commitsLoaded",
    "a11y.noCommits",
    "a11y.commitOrdering"
  ] as const;
  type A11yKey = (typeof A11Y_KEYS)[number];
  const ACTION_FOR_KEY: A11yKey = "a11y.actionFor";
  const COMMITS_LOADED_KEY: A11yKey = "a11y.commitsLoaded";
  const A11Y_PREFIX = "a11y.";
  const ENGLISH_VALUES: Record<A11yKey, string> = {
    "a11y.commitHistory": "Commit history",
    "a11y.operationTarget": "Navigation target",
    "a11y.detailsOpen": "Details open",
    "a11y.compareBase": "Comparison base",
    "a11y.compareTarget": "Comparison target",
    "a11y.head": "HEAD",
    "a11y.workingTree": "Working tree",
    "a11y.stash": "Stash",
    "a11y.actionFor": "{0}: {1}",
    "a11y.commitsLoaded": "{0} commits loaded",
    "a11y.noCommits": "No commits to display",
    "a11y.commitOrdering": "Commit ordering"
  };
  const JAPANESE_VALUES: Record<A11yKey, string> = {
    "a11y.commitHistory": "コミット履歴",
    "a11y.operationTarget": "操作対象",
    "a11y.detailsOpen": "詳細表示中",
    "a11y.compareBase": "比較の起点",
    "a11y.compareTarget": "比較対象",
    "a11y.head": "HEAD",
    "a11y.workingTree": "作業ツリー",
    "a11y.stash": "スタッシュ",
    "a11y.actionFor": "{0}: {1}",
    "a11y.commitsLoaded": "{0}件のコミットを読み込みました",
    "a11y.noCommits": "表示するコミットはありません",
    "a11y.commitOrdering": "コミットの並び順"
  };

  function loadBundle(fileName: string): Record<string, string> {
    const jsonPath = resolve(process.cwd(), "l10n/web", fileName);
    return JSON.parse(readFileSync(jsonPath, "utf-8")) as Record<string, string>;
  }

  function placeholderSet(value: string): string[] {
    return [...value.matchAll(/\{\d+\}/g)].map((match) => match[0]).sort();
  }

  function pick(bundle: Record<string, string>): Record<string, string | undefined> {
    return Object.fromEntries(A11Y_KEYS.map((key) => [key, bundle[key]]));
  }

  function a11yKeys(bundle: Record<string, string>): string[] {
    return Object.keys(bundle)
      .filter((key) => key.startsWith(A11Y_PREFIX))
      .sort();
  }

  /** Every `"a11y.<name>"` string literal in web/*.ts (keys may be held in constants). */
  function referencedA11yKeys(): string[] {
    const webDir = resolve(process.cwd(), "web");
    const literals = readdirSync(webDir)
      .filter((fileName) => fileName.endsWith(".ts"))
      .flatMap((fileName) => [
        ...readFileSync(resolve(webDir, fileName), "utf-8").matchAll(/"(a11y\.[A-Za-z]+)"/g)
      ])
      .map((match) => match[1]);
    return [...new Set(literals)].sort();
  }

  it("English bundle holds the twelve keys with non-empty values (en l10n TC-101)", () => {
    // Case: TC-101 (l10n/web/web.l10n.en.json-test.md S11, K45)
    // Given: the English bundle on disk
    const english = loadBundle("web.l10n.en.json");
    // When: the twelve keys are read
    // Then: each exists as a non-empty string
    for (const key of A11Y_KEYS) {
      expect(typeof english[key], key).toBe("string");
      expect(english[key].length, key).toBeGreaterThan(0);
    }
  });

  it("English bundle holds exactly the fixed values of the Task 11 table (en l10n TC-102)", () => {
    // Case: TC-102 (l10n/web/web.l10n.en.json-test.md S11, K45)
    // Given: the English bundle on disk
    // When: the twelve values are compared with the table
    // Then: they match exactly
    expect(pick(loadBundle("web.l10n.en.json"))).toEqual(ENGLISH_VALUES);
  });

  it("English placeholders exist only on actionFor and commitsLoaded (en l10n TC-103)", () => {
    // Case: TC-103 (l10n/web/web.l10n.en.json-test.md S11, K45)
    // Given: the English bundle on disk
    const english = loadBundle("web.l10n.en.json");
    // When: the placeholder sets are extracted
    // Then: actionFor has {0} and {1}, commitsLoaded has {0}, the other ten have none
    expect(placeholderSet(english[ACTION_FOR_KEY])).toEqual(["{0}", "{1}"]);
    expect(placeholderSet(english[COMMITS_LOADED_KEY])).toEqual(["{0}"]);
    for (const key of A11Y_KEYS.filter((k) => k !== ACTION_FOR_KEY && k !== COMMITS_LOADED_KEY)) {
      expect(placeholderSet(english[key]), key).toEqual([]);
    }
  });

  it("keeps the a11y key sets of both locales in parity (en l10n TC-104 / ja l10n TC-104)", () => {
    // Case: TC-104 (l10n/web/web.l10n.en.json-test.md S11 and web.l10n.ja.json-test.md S12)
    // Given: both bundles on disk
    const english = a11yKeys(loadBundle("web.l10n.en.json"));
    const japanese = a11yKeys(loadBundle("web.l10n.ja.json"));
    // When: the a11y.-prefixed key sets are compared in both directions
    // Then: neither locale has a key the other lacks
    expect(english.filter((key) => !japanese.includes(key))).toEqual([]);
    expect(japanese.filter((key) => !english.includes(key))).toEqual([]);
  });

  it("references every a11y key from web/ and defines every referenced one (en l10n TC-105)", () => {
    // Case: TC-105 (l10n/web/web.l10n.en.json-test.md S11, Task 11 completion condition)
    // Given: the English bundle and the webview sources
    const english = loadBundle("web.l10n.en.json");
    // When: the "a11y.*" literals of web/*.ts are collected
    const referenced = referencedA11yKeys();
    // Then: the twelve keys are all referenced, and no referenced key is missing from the bundle
    for (const key of A11Y_KEYS) expect(referenced, key).toContain(key);
    expect(referenced.filter((key) => english[key] === undefined)).toEqual([]);
    expect(a11yKeys(english).filter((key) => !referenced.includes(key))).toEqual([]);
  });

  it("Japanese bundle holds the twelve keys without raw key fallback (ja l10n TC-101)", () => {
    // Case: TC-101 (l10n/web/web.l10n.ja.json-test.md S12, K45)
    // Given: the Japanese bundle on disk
    const japanese = loadBundle("web.l10n.ja.json");
    // When: the twelve keys are read
    // Then: each exists, is non-empty and is not the key string itself
    for (const key of A11Y_KEYS) {
      expect(typeof japanese[key], key).toBe("string");
      expect(japanese[key].length, key).toBeGreaterThan(0);
      expect(japanese[key], key).not.toBe(key);
    }
  });

  it("Japanese bundle holds exactly the fixed values of the Task 11 table (ja l10n TC-102)", () => {
    // Case: TC-102 (l10n/web/web.l10n.ja.json-test.md S12, K45; HEAD and {0}: {1} are shared)
    // Given: the Japanese bundle on disk
    // When: the twelve values are compared with the table
    // Then: they match exactly
    expect(pick(loadBundle("web.l10n.ja.json"))).toEqual(JAPANESE_VALUES);
  });

  it("Japanese placeholders match the English sets (ja l10n TC-103)", () => {
    // Case: TC-103 (l10n/web/web.l10n.ja.json-test.md S12, K45)
    // Given: both bundles on disk
    const english = loadBundle("web.l10n.en.json");
    const japanese = loadBundle("web.l10n.ja.json");
    // When: the placeholder sets of each key are compared
    // Then: every key carries the same placeholders in both locales
    for (const key of A11Y_KEYS) {
      expect(placeholderSet(japanese[key]), key).toEqual(placeholderSet(english[key]));
    }
    expect(placeholderSet(japanese[ACTION_FOR_KEY])).toEqual(["{0}", "{1}"]);
    expect(placeholderSet(japanese[COMMITS_LOADED_KEY])).toEqual(["{0}"]);
  });
});

// @see docs/testing/perspectives/l10n/web/web.l10n.en.json-test.md (S13)
// @see docs/testing/perspectives/l10n/web/web.l10n.ja.json-test.md (S14)
// @see docs/testing/perspectives/web/i18n-test.md (S4)
describe("Push Tag remote selection strings (Feature 065-01)", () => {
  const PUSH_TAG_KEYS = [
    "pushTag.confirm",
    "pushTag.choose",
    "pushTag.placeholder",
    "pushTag.lookupFailed",
    "pushTag.invalidTarget",
    "pushTag.result"
  ] as const;
  const REUSED_KEYS = ["error.pushTag", "error.pushNoRemotes", "push.selectRemoteAction"] as const;
  const ALL_KEYS = [...PUSH_TAG_KEYS, ...REUSED_KEYS];
  type StringKey = (typeof ALL_KEYS)[number];
  const LEGACY_PROMPT_KEY = "Are you sure you want to push the tag {0}?";
  const ENGLISH_VALUES: Record<StringKey, string> = {
    "pushTag.confirm": "Push tag {0} to {1}?",
    "pushTag.choose": "Select a remote for tag {0}:",
    "pushTag.placeholder": "Select a remote",
    "pushTag.lookupFailed": "Unable to verify the list of remotes.",
    "pushTag.invalidTarget": "The tag or selected remote is invalid or no longer available.",
    "pushTag.result": "{0}: tag {1} — {2}",
    "error.pushTag": "Unable to Push Tag",
    "error.pushNoRemotes": "This repository has no remotes configured.",
    "push.selectRemoteAction": "Push"
  };
  const JAPANESE_VALUES: Record<StringKey, string> = {
    "pushTag.confirm": "タグ{0}を{1}にプッシュしますか？",
    "pushTag.choose": "タグ{0}のプッシュ先を選択してください。",
    "pushTag.placeholder": "リモートを選択",
    "pushTag.lookupFailed": "リモートの一覧を確認できません。",
    "pushTag.invalidTarget": "タグまたは選択したリモートが無効か、存在しません。",
    "pushTag.result": "{0}のタグ{1}：{2}",
    "error.pushTag": "タグをプッシュできません",
    "error.pushNoRemotes": "このリポジトリにはリモートが登録されていません。",
    "push.selectRemoteAction": "プッシュ"
  };
  const PLACEHOLDERS: Record<StringKey, string[]> = {
    "pushTag.confirm": ["{0}", "{1}"],
    "pushTag.choose": ["{0}"],
    "pushTag.placeholder": [],
    "pushTag.lookupFailed": [],
    "pushTag.invalidTarget": [],
    "pushTag.result": ["{0}", "{1}", "{2}"],
    "error.pushTag": [],
    "error.pushNoRemotes": [],
    "push.selectRemoteAction": []
  };

  function loadBundle(fileName: string): Record<string, string> {
    const jsonPath = resolve(process.cwd(), "l10n/web", fileName);
    return JSON.parse(readFileSync(jsonPath, "utf-8")) as Record<string, string>;
  }

  function placeholderSet(value: string): string[] {
    return [...value.matchAll(/\{\d+\}/g)].map((match) => match[0]).sort();
  }

  function pick(bundle: Record<string, string>): Record<string, string | undefined> {
    return Object.fromEntries(ALL_KEYS.map((key) => [key, bundle[key]]));
  }

  it("English bundle holds the exact new and reused values and their slots (en l10n TC-109)", () => {
    // Case: TC-109 (l10n/web/web.l10n.en.json-test.md S13)
    // Given: the English bundle on disk
    const bundle = loadBundle("web.l10n.en.json");

    // When: the six new and three reused keys are read
    // Then: the whole values match, so a missing key cannot pass as its own name
    expect(pick(bundle)).toEqual(ENGLISH_VALUES);
    expect(bundle["Cannot display the tag and destination. Nothing was pushed."]).toBe(
      "Cannot display the tag and destination. Nothing was pushed."
    );
    for (const key of ALL_KEYS) {
      expect(placeholderSet(bundle[key]), key).toEqual(PLACEHOLDERS[key]);
    }
  });

  it("English bundle no longer holds the tag-only prompt (en l10n TC-110)", () => {
    // Case: TC-110 (l10n/web/web.l10n.en.json-test.md S13)
    // Given: the English bundle on disk
    const bundle = loadBundle("web.l10n.en.json");

    // Then: the legacy key is not an own key of the bundle
    expect(Object.prototype.hasOwnProperty.call(bundle, LEGACY_PROMPT_KEY)).toBe(false);
  });

  it("Japanese bundle holds the exact new and reused values with the English slots (ja l10n TC-109)", () => {
    // Case: TC-109 (l10n/web/web.l10n.ja.json-test.md S14)
    // Given: both bundles on disk
    const bundle = loadBundle("web.l10n.ja.json");
    const englishBundle = loadBundle("web.l10n.en.json");

    // When: the six new and three reused keys are read
    // Then: the whole values match, so neither the English text nor the key passes as Japanese
    expect(pick(bundle)).toEqual(JAPANESE_VALUES);
    expect(bundle["Cannot display the tag and destination. Nothing was pushed."]).toBe(
      "タグと送信先を表示できないため、プッシュを中止しました。"
    );
    for (const key of ALL_KEYS) {
      expect(placeholderSet(bundle[key]), key).toEqual(placeholderSet(englishBundle[key]));
    }
  });

  it("Japanese bundle no longer holds the tag-only prompt (ja l10n TC-110)", () => {
    // Case: TC-110 (l10n/web/web.l10n.ja.json-test.md S14)
    // Given: the Japanese bundle on disk
    const bundle = loadBundle("web.l10n.ja.json");

    // Then: the legacy key is not an own key of the bundle
    expect(Object.prototype.hasOwnProperty.call(bundle, LEGACY_PROMPT_KEY)).toBe(false);
  });

  it.each([
    { locale: "en", fileName: "web.l10n.en.json", expected: "Push tag v177 to github?" },
    { locale: "ja", fileName: "web.l10n.ja.json", expected: "タグv177をgithubにプッシュしますか？" }
  ])("renders the confirmation prompt with tag then remote in $locale (TC-012)", (variant) => {
    // Case: TC-012 (web/i18n-test.md S4)
    // Given: the real bundle is the active dictionary
    globalThis.webviewMessages = loadBundle(variant.fileName);

    // When: the prompt is rendered with the tag and the remote
    const result = t("pushTag.confirm", "v177", "github");

    // Then: both arguments are substituted in that order and no placeholder remains
    expect(result).toBe(variant.expected);
    expect(result).not.toMatch(/\{\d+\}/);
  });

  it.each([
    { locale: "en", fileName: "web.l10n.en.json", expected: '/repo: tag v<foo>&" — a&b' },
    { locale: "ja", fileName: "web.l10n.ja.json", expected: '/repoのタグv<foo>&"：a&b' }
  ])("renders the displaced result notice without escaping in $locale (TC-013)", (variant) => {
    // Case: TC-013 (web/i18n-test.md S4)
    // Given: the real bundle is the active dictionary
    globalThis.webviewMessages = loadBundle(variant.fileName);

    // When: the notice is rendered with names that hold HTML metacharacters
    const result = t("pushTag.result", "/repo", 'v<foo>&"', "a&b");

    // Then: the arguments appear as given and no placeholder remains
    expect(result).toBe(variant.expected);
    expect(result).not.toMatch(/\{\d+\}/);
  });

  // Case: TC-014 (web/i18n-test.md S4)
  it("leaves missing Push Tag messages to the caller (TC-014)", () => {
    globalThis.webviewMessages = {};

    expect(hasMessage("pushTag.confirm", "{0}", "{1}")).toBe(false);
    expect(t("pushTag.confirm", "v177", "github")).toBe("pushTag.confirm");
    expect(t("dialog.yes")).toBe("dialog.yes");
    expect(t("push.selectRemoteAction")).toBe("push.selectRemoteAction");
  });

  it("keeps the shared test dictionary aligned with the English bundle (TC-012, TC-013)", () => {
    // Case: TC-012, TC-013 (web/i18n-test.md S4: tests/web/setup.ts carries the same entries)
    // Given: the dictionary tests/web/setup.ts installed before this file changed it
    const sharedDictionary = originalMessages as Record<string, string>;

    // Then: its Push Tag entries equal the real English values
    expect(pick(sharedDictionary)).toEqual(ENGLISH_VALUES);
    expect(Object.prototype.hasOwnProperty.call(sharedDictionary, LEGACY_PROMPT_KEY)).toBe(false);
  });
});
