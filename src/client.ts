import { loadLocalSource } from "./folder.js";
import type {
  CloudClassApi,
  CreateHtmlInput,
  ListResourcesQuery,
  ListResourcesResult,
  ResourceCreated,
  ResourceDetail,
  ResourceFields,
  UpdateResourceInput,
  UploadResourceInput,
  WhoAmIResult,
} from "./types.js";
import { SERVER_NAME, VERSION } from "./version.js";

export interface CloudClassClientOptions {
  baseUrl: string;
  token: string;
  timeoutMs?: number;
  allowedRoots?: string[];
}

export class CloudClassError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status = 0, code?: string) {
    super(message);
    this.name = "CloudClassError";
    this.status = status;
    this.code = code;
  }
}

function appendOptional(form: FormData, key: string, value: string | undefined): void {
  if (value !== undefined && value !== "") form.append(key, value);
}

export class CloudClassClient implements CloudClassApi {
  readonly baseUrl: string;
  readonly allowedRoots: string[];
  private readonly token: string;
  private readonly timeoutMs: number;

  constructor(options: CloudClassClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.token = options.token;
    this.timeoutMs = options.timeoutMs ?? 120_000;
    this.allowedRoots = options.allowedRoots ?? [];
  }

  resourceUrl(id: string): string {
    return `${this.baseUrl}/#/r/${encodeURIComponent(id)}`;
  }

  private endpoint(pathname: string): string {
    return new URL(pathname.replace(/^\/+/, ""), `${this.baseUrl}/`).toString();
  }

  private async request<T>(pathname: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${this.token}`);
    headers.set("accept", "application/json");
    headers.set("user-agent", `${SERVER_NAME}/${VERSION}`);

    let response: Response;
    try {
      response = await fetch(this.endpoint(pathname), {
        ...init,
        headers,
        redirect: "follow",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new CloudClassError(`无法连接云课堂：${message}`);
    }

    const text = await response.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        throw new CloudClassError(
          `云课堂返回了非 JSON 响应（HTTP ${response.status}），请检查 CLOUDCLASS_URL。`,
          response.status
        );
      }
    }

    const record = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    if (!response.ok || record.ok === false) {
      const message =
        (typeof record.error === "string" && record.error) ||
        (typeof record.message === "string" && record.message) ||
        `云课堂请求失败（HTTP ${response.status}）`;
      throw new CloudClassError(
        message,
        response.status,
        typeof record.code === "string" ? record.code : undefined
      );
    }
    return body as T;
  }

  async whoami(): Promise<WhoAmIResult> {
    return this.request<WhoAmIResult>("/api/v1/me");
  }

  async listResources(query: ListResourcesQuery): Promise<ListResourcesResult> {
    const params = new URLSearchParams();
    if (query.q) params.set("q", query.q);
    if (query.kind) params.set("kind", query.kind);
    if (query.category) params.set("category", query.category);
    if (query.sort) params.set("sort", query.sort);
    if (query.mine) params.set("mine", "1");
    params.set("page", String(query.page ?? 1));
    params.set("size", String(query.size ?? 20));
    return this.request<ListResourcesResult>(`/api/v1/resources?${params.toString()}`);
  }

  async getResource(id: string): Promise<{ ok: true; resource: ResourceDetail }> {
    return this.request<{ ok: true; resource: ResourceDetail }>(
      `/api/v1/resources/${encodeURIComponent(id)}`
    );
  }

  private appendFields(form: FormData, input: ResourceFields): void {
    form.append("title", input.title);
    appendOptional(form, "summary", input.summary);
    appendOptional(form, "category", input.category);
    appendOptional(form, "tags", input.tags?.filter(Boolean).join(","));
    appendOptional(form, "cover", input.cover);
    appendOptional(form, "visibility", input.visibility);
    appendOptional(form, "className", input.className);
  }

  async uploadResource(input: UploadResourceInput): Promise<ResourceCreated> {
    const source = await loadLocalSource(input.sourcePath, this.allowedRoots);
    const form = new FormData();
    this.appendFields(form, input);

    const type =
      source.kind === "zip" || source.kind === "dir"
        ? "application/zip"
        : "text/html";
    // Copy into a fresh ArrayBuffer-backed view so the DOM Blob type is portable
    // across Node's typed-array and SharedArrayBuffer variations.
    const fileBytes = new Uint8Array(source.bytes.byteLength);
    fileBytes.set(source.bytes);
    form.append("file", new Blob([fileBytes], { type }), source.filename);

    const created = await this.request<ResourceCreated>("/api/v1/resources", {
      method: "POST",
      body: form,
    });
    return { ...created, url: this.resourceUrl(created.id) };
  }

  async createHtmlResource(input: CreateHtmlInput): Promise<ResourceCreated> {
    if (Buffer.byteLength(input.html, "utf8") > 4 * 1024 * 1024) {
      throw new Error("HTML 内容超过 4MB 上限，请精简后再上传。");
    }
    const payload = {
      title: input.title,
      summary: input.summary,
      category: input.category,
      tags: input.tags?.filter(Boolean).join(","),
      cover: input.cover,
      visibility: input.visibility,
      className: input.className,
      html: input.html,
    };
    const created = await this.request<ResourceCreated>("/api/v1/resources", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    return { ...created, url: this.resourceUrl(created.id) };
  }

  async updateResource(id: string, patch: UpdateResourceInput): Promise<{ ok: true }> {
    const payload: Record<string, unknown> = {};
    if (patch.title !== undefined) payload.title = patch.title;
    if (patch.summary !== undefined) payload.summary = patch.summary;
    if (patch.category !== undefined) payload.category = patch.category;
    if (patch.cover !== undefined) payload.cover = patch.cover;
    if (patch.visibility !== undefined) payload.visibility = patch.visibility;
    if (patch.className !== undefined) payload.className = patch.className;
    if (patch.tags !== undefined) payload.tags = patch.tags.filter(Boolean).join(",");
    if (Object.keys(payload).length === 0) {
      throw new Error("没有需要修改的字段。");
    }
    return this.request<{ ok: true }>(`/api/v1/resources/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  async deleteResource(id: string): Promise<{ ok: true }> {
    return this.request<{ ok: true }>(`/api/v1/resources/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }
}
