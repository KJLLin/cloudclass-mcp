import assert from "node:assert/strict";
import { mkdtemp, mkdir, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { unzipSync } from "fflate";
import { loadLocalSource, packDirectory, resolveLocalPath } from "../src/folder.js";

test("packDirectory requires index.html at the root", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cc-pack-"));
  await writeFile(path.join(dir, "main.html"), "<h1>no index</h1>", "utf8");
  await assert.rejects(() => packDirectory(dir), /index\.html/);
});

test("packDirectory includes assets, skips junk and keeps paths", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cc-pack-"));
  await writeFile(path.join(dir, "index.html"), "<!doctype html><h1>Hello</h1>", "utf8");
  await mkdir(path.join(dir, "assets"));
  await writeFile(path.join(dir, "assets", "app.js"), "console.log(1)", "utf8");
  await writeFile(path.join(dir, ".DS_Store"), "junk", "utf8");
  await mkdir(path.join(dir, "node_modules"));
  await writeFile(path.join(dir, "node_modules", "dep.js"), "junk", "utf8");

  const packed = await packDirectory(dir);
  const files = unzipSync(packed.bytes);
  assert.deepEqual(Object.keys(files).sort(), ["assets/app.js", "index.html"]);
  assert.equal(packed.fileCount, 2);
  assert.ok(packed.skipped.some((item) => item.includes("node_modules")));
});

test("loadLocalSource reads an HTML file", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cc-html-"));
  const file = path.join(dir, "page.html");
  await writeFile(file, "<!doctype html><h1>Page</h1>", "utf8");
  const source = await loadLocalSource(file);
  assert.equal(source.kind, "html");
  assert.equal(source.filename, "page.html");
  assert.ok(source.bytes.byteLength > 10);
});

test("allowed roots reject outside paths", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "cc-root-"));
  const outside = await mkdtemp(path.join(tmpdir(), "cc-outside-"));
  const outsideFile = path.join(outside, "index.html");
  await writeFile(outsideFile, "<!doctype html><h1>Outside</h1>", "utf8");
  const insideFile = path.join(root, "index.html");
  await writeFile(insideFile, "<!doctype html><h1>Inside</h1>", "utf8");

  assert.equal(await resolveLocalPath(insideFile, [root]), await realpath(insideFile));
  await assert.rejects(
    () => resolveLocalPath(outsideFile, [root]),
    /CLOUDCLASS_MCP_ROOTS/
  );
});
