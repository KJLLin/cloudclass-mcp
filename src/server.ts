import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  CATEGORIES,
  COVERS,
  type CloudClassApi,
  type ResourceCreated,
} from "./types.js";
import { SERVER_NAME, VERSION } from "./version.js";

const categorySchema = z.enum(CATEGORIES);
const coverSchema = z.enum(COVERS);
const visibilitySchema = z.enum(["public", "class"]);

const commonFields = {
  summary: z.string().max(200).optional().describe("资源简介，200 字以内"),
  category: categorySchema.optional().describe("学科分类"),
  tags: z
    .array(z.string().trim().min(1).max(24))
    .max(12)
    .optional()
    .describe("标签数组，例如 [\"农业\",\"地理\"]"),
  cover: coverSchema.optional().describe("封面配色"),
  visibility: visibilitySchema.optional().describe("public 公开；class 仅指定班级"),
  className: z.string().max(30).optional().describe("visibility=class 时必填"),
};

const titleSchema = z.string().trim().min(2).max(60).describe("资源标题，2–60 字");
const resourceIdSchema = z.string().trim().min(3).describe("资源 ID，例如 r_xxx");

function jsonResult(value: unknown): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
  };
}

function errorResult(error: unknown): CallToolResult {
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: "text", text: `操作失败：${message}` }],
  };
}

function createdResult(created: ResourceCreated, title: string): CallToolResult {
  const content: CallToolResult["content"] = [
    {
      type: "text",
      text: `${JSON.stringify({ ...created, title }, null, 2)}\n\n资源页：${created.url}`,
    },
  ];
  if (created.url) {
    content.push({
      type: "resource_link",
      uri: created.url,
      name: title,
      description: "云课堂资源页",
    });
  }
  return { content };
}

function requireClassName<T extends { visibility?: string; className?: string }>(
  value: T
): string | null {
  if (value.visibility === "class" && !value.className) {
    return "visibility=class 时必须提供 className";
  }
  return null;
}

export interface CloudClassServerOptions {
  /** Optional prefix for tool names. Defaults to "cloudclass". */
  toolPrefix?: string;
}

export function createCloudClassServer(
  api: CloudClassApi,
  options: CloudClassServerOptions = {}
): McpServer {
  const prefix = options.toolPrefix ?? "cloudclass";
  const name = (suffix: string) => `${prefix}_${suffix}`;

  const server = new McpServer(
    { name: SERVER_NAME, version: VERSION },
    {
      instructions: [
        "CloudClass MCP 把课件发布到云课堂。",
        "上传前先用 cloudclass_whoami 确认令牌和身份；标题、可见性要向用户确认。",
        "cloudclass_upload_resource 支持 .zip、.html 或包含 index.html 的文件夹；文件夹会在本地自动打包。",
        "删除资源不可恢复，必须先得到用户明确同意，再把 confirm 设为 true。",
        "不要把令牌写进资源内容、文件名或提示词。",
      ].join("\n"),
    }
  );

  server.registerTool(
    name("whoami"),
    {
      title: "验证云课堂令牌",
      description:
        "Return the CloudClass user bound to CLOUDCLASS_TOKEN. Use this before publishing to confirm the token works and whether the account can upload.",
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => {
      try {
        return jsonResult(await api.whoami());
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    name("list_resources"),
    {
      title: "列出云课堂资源",
      description:
        "List published CloudClass resources. Supports keyword, kind, category, sort and pagination. Read-only.",
      inputSchema: z.object({
        q: z.string().max(60).optional().describe("标题/简介/标签关键词"),
        kind: z.enum(["html", "pkg"]).optional().describe("html 单页；pkg 课件包"),
        category: categorySchema.optional(),
        sort: z.enum(["latest", "popular", "liked", "oldest"]).optional(),
        mine: z.boolean().optional().describe("只看当前令牌账号发布的资源"),
        page: z.number().int().min(1).max(500).default(1),
        size: z.number().int().min(1).max(60).default(20),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        return jsonResult(await api.listResources(args));
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    name("get_resource"),
    {
      title: "查看资源详情",
      description:
        "Get one CloudClass resource, including its file list and package entry point. Read-only.",
      inputSchema: z.object({ resource_id: resourceIdSchema }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ resource_id }) => {
      try {
        return jsonResult(await api.getResource(resource_id));
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    name("upload_resource"),
    {
      title: "上传课件到云课堂",
      description:
        "Upload a local .zip, .html/.htm file, or a folder containing index.html. Folders are zipped automatically. The token account must be a teacher or admin.",
      inputSchema: z
        .object({
          source_path: z
            .string()
            .trim()
            .min(1)
            .describe("本地绝对路径：zip、html，或包含 index.html 的文件夹"),
          title: titleSchema,
          ...commonFields,
        })
        .refine((value) => !requireClassName(value), {
          message: "visibility=class 时必须提供 className",
          path: ["className"],
        }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const created = await api.uploadResource({
          sourcePath: args.source_path,
          title: args.title,
          summary: args.summary,
          category: args.category,
          tags: args.tags,
          cover: args.cover,
          visibility: args.visibility,
          className: args.className,
        });
        return createdResult(created, args.title);
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    name("create_html_resource"),
    {
      title: "用 HTML 创建资源",
      description:
        "Publish a single HTML document without writing a file first. Useful for AI-generated interactive pages. The HTML limit is 4 MB.",
      inputSchema: z
        .object({
          title: titleSchema,
          html: z.string().min(30).describe("完整 HTML 文档"),
          ...commonFields,
        })
        .refine((value) => !requireClassName(value), {
          message: "visibility=class 时必须提供 className",
          path: ["className"],
        }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const created = await api.createHtmlResource({
          html: args.html,
          title: args.title,
          summary: args.summary,
          category: args.category,
          tags: args.tags,
          cover: args.cover,
          visibility: args.visibility,
          className: args.className,
        });
        return createdResult(created, args.title);
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    name("update_resource"),
    {
      title: "修改资源信息",
      description:
        "Update title, summary, tags, category, cover or visibility of a resource. Does not replace the uploaded files.",
      inputSchema: z
        .object({
          resource_id: resourceIdSchema,
          title: titleSchema.optional(),
          ...commonFields,
        })
        .refine((value) => !requireClassName(value), {
          message: "visibility=class 时必须提供 className",
          path: ["className"],
        }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    async ({ resource_id, ...patch }) => {
      try {
        if (Object.values(patch).every((value) => value === undefined)) {
          throw new Error("至少提供一个要修改的字段。");
        }
        const result = await api.updateResource(resource_id, patch);
        return jsonResult({ ...result, id: resource_id, url: api.resourceUrl(resource_id) });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    name("delete_resource"),
    {
      title: "删除资源",
      description:
        "Permanently delete a resource and its files. Only call after the user explicitly confirms; confirm must be true.",
      inputSchema: z.object({
        resource_id: resourceIdSchema,
        confirm: z.literal(true).describe("必须显式设为 true 才会删除，无法恢复"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: true,
      },
    },
    async ({ resource_id }) => {
      try {
        await api.deleteResource(resource_id);
        return jsonResult({ ok: true, id: resource_id, deleted: true });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  return server;
}
