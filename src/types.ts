export const CATEGORIES = [
  "chinese",
  "math",
  "english",
  "physics",
  "chemistry",
  "biology",
  "history",
  "geography",
  "politics",
  "it",
  "art",
  "pe",
  "other",
] as const;

export const COVERS = [
  "blue",
  "indigo",
  "violet",
  "green",
  "cyan",
  "amber",
  "rose",
  "slate",
] as const;

export type Category = (typeof CATEGORIES)[number];
export type Cover = (typeof COVERS)[number];
export type Visibility = "public" | "class";
export type ResourceKind = "html" | "pkg";

export interface CloudClassUser {
  id: string;
  username: string;
  displayName?: string;
  role: "admin" | "teacher" | "student";
  className?: string;
}

export interface WhoAmIResult {
  ok: true;
  user: CloudClassUser;
}

export interface ResourceSummary {
  id: string;
  title: string;
  summary: string;
  kind: ResourceKind;
  category: Category;
  tags: string[];
  cover: Cover;
  views: number;
  likes: number;
  featured: boolean;
  visibility: Visibility;
  className: string | null;
  status: string;
  hasFile: boolean;
  fileCount: number;
  linkUrl: string;
  author: string;
  authorAvatar: string;
  authorId: string;
  commentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ResourceFile {
  path: string;
  type: string;
  size: number;
}

export interface ResourceDetail extends ResourceSummary {
  liked: boolean;
  size: number;
  files: ResourceFile[];
  entry: string | null;
}

export interface ListResourcesResult {
  ok: true;
  items: ResourceSummary[];
  total: number;
  page: number;
  size: number;
}

export interface ResourceCreated {
  ok: true;
  id: string;
  kind: ResourceKind;
  files: number;
  url?: string;
}

export interface ListResourcesQuery {
  q?: string;
  kind?: ResourceKind;
  category?: Category;
  sort?: "latest" | "popular" | "liked" | "oldest";
  mine?: boolean;
  page?: number;
  size?: number;
}

export interface ResourceFields {
  title: string;
  summary?: string;
  category?: Category;
  tags?: string[];
  cover?: Cover;
  visibility?: Visibility;
  className?: string;
}

export interface UploadResourceInput extends ResourceFields {
  sourcePath: string;
}

export interface CreateHtmlInput extends ResourceFields {
  html: string;
}

export interface UpdateResourceInput {
  title?: string;
  summary?: string;
  category?: Category;
  tags?: string[];
  cover?: Cover;
  visibility?: Visibility;
  className?: string;
}

/** The subset used by the MCP layer. Keeps the tool layer easy to test. */
export interface CloudClassApi {
  whoami(): Promise<WhoAmIResult>;
  listResources(query: ListResourcesQuery): Promise<ListResourcesResult>;
  getResource(id: string): Promise<{ ok: true; resource: ResourceDetail }>;
  uploadResource(input: UploadResourceInput): Promise<ResourceCreated>;
  createHtmlResource(input: CreateHtmlInput): Promise<ResourceCreated>;
  updateResource(id: string, patch: UpdateResourceInput): Promise<{ ok: true }>;
  deleteResource(id: string): Promise<{ ok: true }>;
  resourceUrl(id: string): string;
}
