import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { zipSync, type Zippable } from "fflate";

export const MAX_PACKAGE_BYTES = 20 * 1024 * 1024;
export const MAX_PACKAGE_FILES = 120;
export const MAX_PACKAGE_FILE_BYTES = 4 * 1024 * 1024;

const SKIP_NAMES = new Set([
  ".DS_Store",
  "node_modules",
  ".git",
  ".svn",
  ".hg",
  "__MACOSX",
]);

export interface PackedFolder {
  bytes: Uint8Array;
  fileCount: number;
  sourceBytes: number;
  skipped: string[];
  entry: string;
}

export interface LocalSource {
  kind: "dir" | "zip" | "html";
  path: string;
  bytes: Uint8Array;
  filename: string;
  packed?: PackedFolder;
}

function expandHome(input: string): string {
  if (input === "~") return homedir();
  if (input.startsWith(`~${path.sep}`) || input.startsWith("~/")) {
    return path.join(homedir(), input.slice(2));
  }
  return input;
}

function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === "" || (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel));
}

export async function resolveLocalPath(input: string, allowedRoots: string[] = []): Promise<string> {
  const absolute = path.resolve(expandHome(input));
  let target: string;
  try {
    target = await realpath(absolute);
  } catch {
    throw new Error(`找不到文件或文件夹：${input}`);
  }

  if (allowedRoots.length > 0) {
    const roots = await Promise.all(
      allowedRoots.map(async (root) => {
        try {
          return await realpath(root);
        } catch {
          return path.resolve(root);
        }
      })
    );
    if (!roots.some((root) => isInside(root, target))) {
      throw new Error(
        `路径不在 CLOUDCLASS_MCP_ROOTS 允许范围内：${input}。` +
          "如确需上传，请把该目录加入环境变量后再试。"
      );
    }
  }
  return target;
}

async function walk(
  root: string,
  dir: string,
  files: Array<{ path: string; bytes: Uint8Array; size: number }>,
  skipped: string[]
): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (SKIP_NAMES.has(entry.name) || entry.name.startsWith("._")) {
      skipped.push(path.relative(root, path.join(dir, entry.name)));
      continue;
    }
    const abs = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      skipped.push(path.relative(root, abs));
      continue;
    }
    if (entry.isDirectory()) {
      await walk(root, abs, files, skipped);
      continue;
    }
    if (!entry.isFile()) continue;

    const info = await stat(abs);
    if (info.size > MAX_PACKAGE_FILE_BYTES) {
      throw new Error(
        `文件 ${path.relative(root, abs)} 为 ${(info.size / 1048576).toFixed(1)}MB，` +
          "超过云课堂单文件 4MB 限制，请先压缩或拆分。"
      );
    }
    const bytes = new Uint8Array(await readFile(abs));
    files.push({
      path: path.relative(root, abs).split(path.sep).join("/"),
      bytes,
      size: info.size,
    });
    if (files.length > MAX_PACKAGE_FILES) {
      throw new Error(`文件数量超过 ${MAX_PACKAGE_FILES} 个，请精简目录后重试。`);
    }
  }
}

/**
 * Zip a folder in memory. The folder root must contain index.html.
 * Hidden macOS AppleDouble files, VCS folders and node_modules are skipped.
 */
export async function packDirectory(root: string): Promise<PackedFolder> {
  const entries = await readdir(root, { withFileTypes: true });
  const index = entries.find(
    (entry) => entry.isFile() && entry.name.toLowerCase() === "index.html"
  );
  if (!index) {
    throw new Error("文件夹根目录缺少 index.html；请把课堂入口页命名为 index.html 后再上传。");
  }

  const files: Array<{ path: string; bytes: Uint8Array; size: number }> = [];
  const skipped: string[] = [];
  await walk(root, root, files, skipped);

  const sourceBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (sourceBytes > MAX_PACKAGE_BYTES) {
    throw new Error(
      `目录原始大小为 ${(sourceBytes / 1048576).toFixed(1)}MB，超过解压后 20MB 限制，请先精简。`
    );
  }

  const zippable: Zippable = {};
  for (const file of files) zippable[file.path] = file.bytes;
  const bytes = zipSync(zippable, { level: 6 });
  if (bytes.byteLength > 24 * 1024 * 1024) {
    throw new Error(
      `压缩后为 ${(bytes.byteLength / 1048576).toFixed(1)}MB，超过 24MB 上限，请先精简或转码。`
    );
  }

  return { bytes, fileCount: files.length, sourceBytes, skipped, entry: "index.html" };
}

export async function loadLocalSource(
  input: string,
  allowedRoots: string[] = []
): Promise<LocalSource> {
  const target = await resolveLocalPath(input, allowedRoots);
  const info = await stat(target);

  if (info.isDirectory()) {
    const packed = await packDirectory(target);
    return {
      kind: "dir",
      path: target,
      filename: `${path.basename(target) || "course"}.zip`,
      packed,
      bytes: packed.bytes,
    };
  }
  if (!info.isFile()) {
    throw new Error(`不是普通文件或文件夹：${input}`);
  }

  const ext = path.extname(target).toLowerCase();
  if (ext === ".zip") {
    if (info.size > 24 * 1024 * 1024) {
      throw new Error(`压缩包为 ${(info.size / 1048576).toFixed(1)}MB，超过 24MB 上限。`);
    }
    return {
      kind: "zip",
      path: target,
      filename: path.basename(target),
      bytes: new Uint8Array(await readFile(target)),
    };
  }
  if (ext === ".html" || ext === ".htm") {
    if (info.size > MAX_PACKAGE_FILE_BYTES) {
      throw new Error("HTML 文件超过 4MB 上限，请精简后再上传。");
    }
    return {
      kind: "html",
      path: target,
      filename: path.basename(target),
      bytes: new Uint8Array(await readFile(target)),
    };
  }

  throw new Error("只支持 .zip、.html、.htm 文件，或包含 index.html 的文件夹。");
}
