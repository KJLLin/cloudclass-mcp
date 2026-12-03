#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CloudClassClient } from "./client.js";
import { loadConfig } from "./config.js";
import { createCloudClassServer } from "./server.js";
import { SERVER_NAME, VERSION } from "./version.js";

function printHelp(): void {
  console.log(`${SERVER_NAME} ${VERSION}

CloudClass MCP server (stdio). Configure it in your MCP client with:
  CLOUDCLASS_URL   https://your-cloudclass.example.com
  CLOUDCLASS_TOKEN cc_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx

Usage:
  cloudclass-mcp            start the MCP stdio server
  cloudclass-mcp --check    verify URL + token, print the current user
  cloudclass-mcp --version  print version
  cloudclass-mcp --help     show this help

Optional:
  CLOUDCLASS_TIMEOUT_MS     request timeout, default 120000
  CLOUDCLASS_MCP_ROOTS      comma-separated dirs that upload_resource may read
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  if (args.includes("--version") || args.includes("-v")) {
    console.log(VERSION);
    return;
  }

  const config = loadConfig();
  const client = new CloudClassClient(config);

  if (args.includes("--check")) {
    const me = await client.whoami();
    console.log(JSON.stringify(me, null, 2));
    return;
  }

  const server = createCloudClassServer(client);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`${SERVER_NAME} ${VERSION} ready · ${config.baseUrl}`);

  const shutdown = async () => {
    await server.close();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`${SERVER_NAME}: ${message}`);
  process.exit(1);
});
