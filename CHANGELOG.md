# Changelog

## 1.0.0 — 2026-12-03

- 首个公开版本。
- 7 个 MCP 工具：身份验证、列表、详情、上传、HTML 发布、修改、删除。
- 支持 `.zip`、`.html` 和包含 `index.html` 的文件夹；文件夹在本地自动打包。
- 支持 `CLOUDCLASS_MCP_ROOTS` 本地路径白名单。
- 删除工具要求显式 `confirm: true`。
- Node 20+ / stdio transport；不额外开放端口。
