import { describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";

import { HistoricalImageFileSystem, historicalImageUri } from "../../src/historicalImageFileSystem";

vi.mock("vscode", () => {
  const error = (code: string) => () => Object.assign(new Error(code), { code });
  return {
    Uri: {
      from: ({ scheme, path }: { scheme: string; path: string }) => ({
        scheme,
        authority: "",
        path,
        toString: () => `${scheme}://${path}`
      })
    },
    FileSystemError: {
      FileNotFound: error("FileNotFound"),
      FileNotADirectory: error("FileNotADirectory"),
      NoPermissions: error("NoPermissions")
    },
    FileType: { File: 1 },
    EventEmitter: class {
      event = vi.fn();
      dispose = vi.fn();
    },
    Disposable: { from: () => ({ dispose: vi.fn() }) }
  };
});

const REPO = "/test/repo";
const OTHER_REPO = "/test/other-repo";
const SELECTED = "b".repeat(40);
const FILE_PATH = "pics/old #%.JPG";

function makeUri(path: string, scheme = HistoricalImageFileSystem.scheme, authority = "") {
  return { scheme, authority, path } as vscode.Uri;
}

describe("historical image file system", () => {
  const parentBytes = Uint8Array.of(0, 1, 2, 255);
  const selectedBytes = Uint8Array.of(137, 80, 78, 71, 0);

  function setup(registeredRepos = [REPO]) {
    const dataSource = {
      readHistoricalBlob: vi.fn(),
      historicalBlobSize: vi.fn()
    };
    const provider = new HistoricalImageFileSystem(dataSource, (repo) =>
      registeredRepos.includes(repo)
    );
    return { dataSource, provider };
  }

  // Case: TC-871
  it("round-trips special paths as distinct parent and selected resources", async () => {
    const { dataSource, provider } = setup();
    dataSource.readHistoricalBlob
      .mockResolvedValueOnce(Buffer.from(parentBytes))
      .mockResolvedValueOnce(Buffer.from(selectedBytes));
    dataSource.historicalBlobSize
      .mockResolvedValueOnce(parentBytes.length)
      .mockResolvedValueOnce(selectedBytes.length);
    const parentUri = historicalImageUri(REPO, `${SELECTED}^`, FILE_PATH);
    const selectedUri = historicalImageUri(REPO, SELECTED, FILE_PATH);

    expect(parentUri.scheme).toBe("git-keizu-image");
    expect(parentUri.path.endsWith(`/${SELECTED}^/${FILE_PATH}`)).toBe(true);
    expect(parentUri.path).not.toBe(selectedUri.path);
    expect(Array.from(await provider.readFile(parentUri))).toEqual(Array.from(parentBytes));
    expect(Array.from(await provider.readFile(selectedUri))).toEqual(Array.from(selectedBytes));
    expect(dataSource.readHistoricalBlob.mock.calls).toStrictEqual([
      [REPO, `${SELECTED}^`, FILE_PATH],
      [REPO, SELECTED, FILE_PATH]
    ]);
    await expect(provider.stat(parentUri)).resolves.toStrictEqual({
      type: vscode.FileType.File,
      size: parentBytes.length,
      ctime: 0,
      mtime: 0
    });
    await expect(provider.stat(selectedUri)).resolves.toMatchObject({ size: selectedBytes.length });
    expect(dataSource.historicalBlobSize.mock.calls).toStrictEqual([
      [REPO, `${SELECTED}^`, FILE_PATH],
      [REPO, SELECTED, FILE_PATH]
    ]);
  });

  // Case: TC-872
  it("rejects unregistered, corrupt and invalid resources before Git", async () => {
    const { dataSource, provider } = setup();
    const encodedRepo = Buffer.from(REPO).toString("base64url");
    const encodedOtherRepo = Buffer.from(OTHER_REPO).toString("base64url");
    const cases = [
      makeUri(`/${encodedOtherRepo}/${SELECTED}/${FILE_PATH}`),
      makeUri(`/${encodedRepo}=/${SELECTED}/${FILE_PATH}`),
      makeUri(`/${encodedRepo}/not-a-ref/${FILE_PATH}`),
      makeUri(`/${encodedRepo}/${SELECTED}//absolute.png`),
      makeUri(`/${encodedRepo}/${SELECTED}/../outside.png`),
      makeUri(`/${encodedRepo}/${SELECTED}/pics/back\\slash.png`),
      makeUri(`/${encodedRepo}/${SELECTED}/pics/text.txt`),
      makeUri(`/${encodedRepo}/${SELECTED}/pics/trailing/`),
      makeUri(`/${encodedRepo}/${SELECTED}/${FILE_PATH}`, "file"),
      makeUri(`/${encodedRepo}/${SELECTED}/${FILE_PATH}`, HistoricalImageFileSystem.scheme, "host")
    ];

    for (const uri of cases) {
      await expect(provider.readFile(uri)).rejects.toMatchObject({ code: "FileNotFound" });
      await expect(provider.stat(uri)).rejects.toMatchObject({ code: "FileNotFound" });
    }
    expect(dataSource.readHistoricalBlob).not.toHaveBeenCalled();
    expect(dataSource.historicalBlobSize).not.toHaveBeenCalled();
  });

  // Case: TC-873
  it("rejects invalid operands in the factory before creating a resource", () => {
    for (const args of [
      ["relative/repo", SELECTED, FILE_PATH],
      [REPO, "not-a-ref", FILE_PATH],
      [REPO, `${SELECTED}^^`, FILE_PATH],
      [REPO, SELECTED, "../outside.png"],
      [REPO, SELECTED, "pics/text.txt"]
    ] as const) {
      expect(() => historicalImageUri(...args)).toThrow(/absolute repository/);
    }
  });

  // Case: TC-874
  it("is read-only and exposes no directory entries", async () => {
    const { provider } = setup();
    const uri = historicalImageUri(REPO, SELECTED, FILE_PATH);

    expect(() => provider.readDirectory(uri)).toThrow(
      expect.objectContaining({ code: "FileNotADirectory" })
    );
    for (const mutate of [
      () => provider.writeFile(uri, Uint8Array.of(1), { create: false, overwrite: true }),
      () => provider.rename(uri, uri, { overwrite: true }),
      () => provider.delete(uri, { recursive: false }),
      () => provider.createDirectory(uri)
    ]) {
      expect(mutate).toThrow(expect.objectContaining({ code: "NoPermissions" }));
    }
    expect(() => provider.watch(uri, { recursive: false, excludes: [] }).dispose()).not.toThrow();
    expect(() => provider.dispose()).not.toThrow();
  });
});
