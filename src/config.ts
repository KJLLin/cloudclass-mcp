import path from "node:path";

export interface AppConfig {
  baseUrl: string;
  token: string;
  timeoutMs: number;
  /** Optional allow-list for local paths that upload_resource may read. */
  allowedRoots: string[];
}

const DEFAULT_TIMEOUT_MS = 120_000;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const rawUrl = (env.CLOUDCLASS_URL || env.CC_URL || "").trim();
  const token = (env.CLOUDCLASS_TOKEN || env.CC_TOKEN || "").trim();

  if (!rawUrl) {
    throw new Error(
      "缺少 CLOUDCLASS_URL。示例：CLOUDCLASS_URL=https://class.example.com"
    );
  }
  if (!token) {
    throw new Error(
      "缺少 CLOUDCLASS_TOKEN。请到云课堂「管理后台 → 系统设置 → 自动化 API」生成令牌，再写入环境变量。"
    );
  }

  let baseUrl: string;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("只支持 http / https");
    }
    baseUrl = parsed.toString().replace(/\/+$/, "");
  } catch (error) {
    throw new Error(
      `CLOUDCLASS_URL 不是有效的网址：${rawUrl}（${(error as Error).message}）`
    );
  }

  const timeoutRaw = Number(env.CLOUDCLASS_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(timeoutRaw)
    ? Math.min(Math.max(Math.trunc(timeoutRaw), 5_000), 600_000)
    : DEFAULT_TIMEOUT_MS;

  const allowedRoots = (env.CLOUDCLASS_MCP_ROOTS || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => path.resolve(item));

  return { baseUrl, token, timeoutMs, allowedRoots };
}
