import * as path from "node:path";

import * as vscode from "vscode";

import type { DataSource } from "./dataSource";
import { isHistoricalImagePath } from "./types";
import { isValidCommitHash } from "./utils";

interface HistoricalImageResource {
  readonly repo: string;
  readonly ref: string;
  readonly filePath: string;
}

function validHistoricalImageRef(ref: string): boolean {
  return isValidCommitHash(ref.endsWith("^") ? ref.slice(0, -1) : ref);
}

function validHistoricalImagePath(filePath: string): boolean {
  return (
    !filePath.includes("\0") &&
    !filePath.includes("\\") &&
    !filePath.split("/").some((part) => part === "" || part === "." || part === "..") &&
    isHistoricalImagePath(filePath)
  );
}

function encodeRepo(repo: string): string {
  return Buffer.from(repo).toString("base64url");
}

function validateOperands(repo: string, ref: string, filePath: string): void {
  if (
    !path.isAbsolute(repo) ||
    !validHistoricalImageRef(ref) ||
    !validHistoricalImagePath(filePath)
  ) {
    throw new Error(
      "Expected an absolute repository, commit hash and repository-relative image path."
    );
  }
}

export function historicalImageUri(repo: string, ref: string, filePath: string): vscode.Uri {
  validateOperands(repo, ref, filePath);
  return vscode.Uri.from({
    scheme: HistoricalImageFileSystem.scheme,
    path: `/${encodeRepo(repo)}/${ref}/${filePath}`
  });
}

function denyWrite(uri: vscode.Uri): never {
  throw vscode.FileSystemError.NoPermissions(uri);
}

export class HistoricalImageFileSystem implements vscode.FileSystemProvider, vscode.Disposable {
  public static readonly scheme = "git-keizu-image";
  private readonly changes = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  public readonly onDidChangeFile = this.changes.event;

  public constructor(
    private readonly dataSource: Pick<DataSource, "readHistoricalBlob" | "historicalBlobSize">,
    private readonly isRegistered: (repo: string) => boolean
  ) {}

  private parse(uri: vscode.Uri): HistoricalImageResource {
    if (uri.scheme !== HistoricalImageFileSystem.scheme || uri.authority !== "") {
      throw vscode.FileSystemError.FileNotFound(uri);
    }
    const parts = uri.path.split("/");
    if (!uri.path.startsWith("/") || parts.length < 4) {
      throw vscode.FileSystemError.FileNotFound(uri);
    }
    const encodedRepo = parts[1];
    const ref = parts[2];
    const filePath = parts.slice(3).join("/");
    const repo = Buffer.from(encodedRepo, "base64url").toString();
    if (
      encodedRepo === "" ||
      encodeRepo(repo) !== encodedRepo ||
      !path.isAbsolute(repo) ||
      !this.isRegistered(repo) ||
      !validHistoricalImageRef(ref) ||
      !validHistoricalImagePath(filePath)
    ) {
      throw vscode.FileSystemError.FileNotFound(uri);
    }
    return { repo, ref, filePath };
  }

  public async readFile(uri: vscode.Uri): Promise<Uint8Array> {
    const resource = this.parse(uri);
    return this.dataSource.readHistoricalBlob(resource.repo, resource.ref, resource.filePath);
  }

  public async stat(uri: vscode.Uri): Promise<vscode.FileStat> {
    const resource = this.parse(uri);
    return {
      type: vscode.FileType.File,
      size: await this.dataSource.historicalBlobSize(
        resource.repo,
        resource.ref,
        resource.filePath
      ),
      ctime: 0,
      mtime: 0
    };
  }

  public readDirectory(uri: vscode.Uri): never {
    this.parse(uri);
    throw vscode.FileSystemError.FileNotADirectory(uri);
  }

  public readonly writeFile: vscode.FileSystemProvider["writeFile"] = denyWrite;
  public readonly rename: vscode.FileSystemProvider["rename"] = denyWrite;
  public readonly delete: vscode.FileSystemProvider["delete"] = denyWrite;
  public readonly createDirectory: vscode.FileSystemProvider["createDirectory"] = denyWrite;

  public readonly watch: vscode.FileSystemProvider["watch"] = () => vscode.Disposable.from();

  public dispose(): void {
    this.changes.dispose();
  }
}
