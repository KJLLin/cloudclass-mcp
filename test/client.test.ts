import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { zipSync } from "fflate";
import { CloudClassClient, CloudClassError } from "../src/client.js";

let server: ReturnType<typeof createServer>;
let baseUrl = "";
let lastUpload = "";
let lastPatch = "";
let lastCreate = "";

async function bodyOf(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

function json(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
}

before(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const auth = req.headers.authorization;
    if (url.pathname === "/api/v1/me") {
      if (auth !== "Bearer test-token") {
        return json(res, 401, { ok: false, error: "请先登录", code: "unauthorized" });
      }
      return json(res, 200, {
        ok: true,
        user: { id: "u_1", username: "admin", displayName: "管理员", role: "admin" },
      });
    }

    if (url.pathname === "/api/v1/resources" && req.method === "GET") {
      return json(res, 200, { ok: true, items: [], total: 0, page: 2, size: 5 });
    }

    if (url.pathname === "/api/v1/resources" && req.method === "POST") {
      const raw = await bodyOf(req);
      if ((req.headers["content-type"] || "").includes("application/json")) {
        lastCreate = raw;
        return json(res, 200, { ok: true, id: "r_html", kind: "html", files: 0 });
      }
      lastUpload = raw;
      return json(res, 200, { ok: true, id: "r_pkg", kind: "pkg", files: 2 });
    }

    if (url.pathname === "/api/v1/resources/r_pkg" && req.method === "PATCH") {
      lastPatch = await bodyOf(req);
      return json(res, 200, { ok: true });
    }

    if (url.pathname === "/api/v1/resources/r_pkg" && req.method === "DELETE") {
      return json(res, 200, { ok: true });
    }

    if (url.pathname === "/api/v1/resources/r_pkg" && req.method === "GET") {
      return json(res, 200, {
        ok: true,
        resource: {
          id: "r_pkg",
          title: "测试包",
          kind: "pkg",
          files: [{ path: "index.html", type: "text/html; charset=utf-8", size: 12 }],
          entry: "index.html",
          size: 12,
        },
      });
    }

    return json(res, 404, { ok: false, error: "接口不存在" });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("无法启动 mock server");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
});

function makeClient(): CloudClassClient {
  return new CloudClassClient({ baseUrl, token: "test-token", timeoutMs: 5000 });
}

test("whoami sends Bearer token", async () => {
  const me = await makeClient().whoami();
  assert.equal(me.user.username, "admin");
});

test("whoami maps 401 to CloudClassError", async () => {
  const client = new CloudClassClient({ baseUrl, token: "wrong", timeoutMs: 5000 });
  await assert.rejects(
    () => client.whoami(),
    (error: unknown) =>
      error instanceof CloudClassError &&
      error.status === 401 &&
      error.code === "unauthorized"
  );
});

test("listResources sends filters and pagination", async () => {
  const result = await makeClient().listResources({
    q: "农业",
    category: "geography",
    page: 2,
    size: 5,
  });
  assert.equal(result.page, 2);
  assert.equal(result.size, 5);
});

test("uploadResource packages a folder as multipart zip", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cc-mcp-"));
  await writeFile(path.join(dir, "index.html"), "<!doctype html><h1>Hello</h1>", "utf8");
  await writeFile(path.join(dir, "note.txt"), "hello", "utf8");

  const created = await makeClient().uploadResource({
    sourcePath: dir,
    title: "测试课件包",
    category: "geography",
    tags: ["农业", "地理"],
    visibility: "public",
  });

  assert.equal(created.id, "r_pkg");
  assert.equal(created.kind, "pkg");
  assert.match(created.url, /#\/r\/r_pkg$/);
  assert.match(lastUpload, /name="title"/);
  assert.match(lastUpload, /name="tags"/);
  assert.match(lastUpload, /filename=".*\.zip"/);
  assert.match(lastUpload, /application\/zip/);
});

test("createHtmlResource posts JSON and returns URL", async () => {
  const created = await makeClient().createHtmlResource({
    title: "函数图像",
    html: "<!doctype html><html><body><h1>y=x</h1></body></html>",
    category: "math",
  });
  assert.equal(created.id, "r_html");
  assert.match(lastCreate, /"title":"函数图像"/);
  assert.match(lastCreate, /"html":"<!doctype html>/);
});

test("updateResource sends only changed fields", async () => {
  await makeClient().updateResource("r_pkg", { title: "新标题", visibility: "public" });
  assert.match(lastPatch, /"title":"新标题"/);
  assert.doesNotMatch(lastPatch, /summary/);
});

test("deleteResource calls DELETE", async () => {
  const result = await makeClient().deleteResource("r_pkg");
  assert.equal(result.ok, true);
});

test("does not expose token in network errors", async () => {
  const client = new CloudClassClient({
    baseUrl: "http://127.0.0.1:1",
    token: "cc_super_secret",
    timeoutMs: 1000,
  });
  await assert.rejects(
    () => client.whoami(),
    (error: unknown) =>
      error instanceof CloudClassError && !String(error.message).includes("cc_super_secret")
  );
});
