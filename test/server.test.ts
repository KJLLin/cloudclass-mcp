import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createCloudClassServer } from "../src/server.js";
import type {
  CloudClassApi,
  CreateHtmlInput,
  UploadResourceInput,
  UpdateResourceInput,
} from "../src/types.js";

function textOf(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const item = result.content.find((entry) => entry.type === "text");
  assert.ok(item && item.type === "text");
  return item.text;
}

test("server exposes the CloudClass tools and delegates calls", async () => {
  let uploaded: UploadResourceInput | undefined;
  let updated: { id: string; patch: UpdateResourceInput } | undefined;
  let deleted = "";

  const fake: CloudClassApi = {
    whoami: async () => ({
      ok: true,
      user: { id: "u_1", username: "admin", role: "admin" },
    }),
    listResources: async () => ({ ok: true, items: [], total: 0, page: 1, size: 20 }),
    getResource: async (id) => ({
      ok: true,
      resource: {
        id,
        title: "Demo",
        summary: "",
        kind: "pkg",
        category: "other",
        tags: [],
        cover: "blue",
        views: 0,
        likes: 0,
        featured: false,
        visibility: "public",
        className: null,
        status: "published",
        hasFile: true,
        fileCount: 1,
        linkUrl: "",
        author: "admin",
        authorAvatar: "grad",
        authorId: "u_1",
        commentCount: 0,
        createdAt: "",
        updatedAt: "",
        liked: false,
        size: 10,
        files: [{ path: "index.html", type: "text/html", size: 10 }],
        entry: "index.html",
      },
    }),
    uploadResource: async (input) => {
      uploaded = input;
      return { ok: true, id: "r_new", kind: "pkg", files: 3, url: "https://x/#/r/r_new" };
    },
    createHtmlResource: async (input: CreateHtmlInput) => ({
      ok: true,
      id: "r_html",
      kind: "html",
      files: 0,
      url: "https://x/#/r/r_html",
    }),
    updateResource: async (id, patch) => {
      updated = { id, patch };
      return { ok: true };
    },
    deleteResource: async (id) => {
      deleted = id;
      return { ok: true };
    },
    resourceUrl: (id) => `https://x/#/r/${id}`,
  };

  const server = createCloudClassServer(fake);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);

  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientTransport);

  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((tool) => tool.name).sort(),
    [
      "cloudclass_create_html_resource",
      "cloudclass_delete_resource",
      "cloudclass_get_resource",
      "cloudclass_list_resources",
      "cloudclass_update_resource",
      "cloudclass_upload_resource",
      "cloudclass_whoami",
    ]
  );

  const me = await client.callTool({ name: "cloudclass_whoami", arguments: {} });
  assert.match(textOf(me), /"username": "admin"/);

  const upload = await client.callTool({
    name: "cloudclass_upload_resource",
    arguments: {
      source_path: "/tmp/course",
      title: "新课",
      tags: ["农业", "地理"],
    },
  });
  assert.equal(uploaded?.sourcePath, "/tmp/course");
  assert.deepEqual(uploaded?.tags, ["农业", "地理"]);
  assert.match(textOf(upload), /r_new/);
  assert.ok(upload.content.some((entry) => entry.type === "resource_link"));

  await client.callTool({
    name: "cloudclass_update_resource",
    arguments: { resource_id: "r_new", title: "改名" },
  });
  assert.equal(updated?.id, "r_new");
  assert.equal(updated?.patch.title, "改名");

  await client.callTool({
    name: "cloudclass_delete_resource",
    arguments: { resource_id: "r_new", confirm: true },
  });
  assert.equal(deleted, "r_new");

  await client.close();
  await server.close();
});
