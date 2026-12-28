#!/usr/bin/env node
/**
 * NKS-Web MCP — CLI entrypoint.
 *
 * Transports:
 *   stdio (default) — for local Claude Desktop / Claude Code use
 *   http            — Streamable HTTP for remote hosting (gateway / ChatGPT)
 *
 * Environment:
 *   NKSWEB_URL         required, e.g. https://nks-web.cz
 *   NKSWEB_API_KEY     required
 *   MCP_TRANSPORT      stdio | http   (default: stdio)
 *   MCP_HTTP_PORT      default: 3000  (only when MCP_TRANSPORT=http)
 *   MCP_HTTP_HOST      default: 127.0.0.1
 *   MCP_HTTP_TOKEN     bearer token of the callers, required when the server
 *                      is not limited to this machine; empty is an error
 *   MCP_HTTP_ALLOWED_HOSTS    extra Host names, comma-separated
 *   MCP_HTTP_ALLOWED_ORIGINS  Origins of web clients, comma-separated (default: none)
 *   MCP_HTTP_PATH      default: /mcp
 *   MCP_STATELESS      1 to disable session IDs (default: stateful)
 */

import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createNksWebServer, NKSWEB_SERVER_NAME } from "./server.js";
import { createHttpServer, readHttpSettings } from "./http.js";
import { NksWebConfig } from "./client.js";

function getConfig(): NksWebConfig {
  const baseUrl = process.env.NKSWEB_URL;
  const apiKey = process.env.NKSWEB_API_KEY;

  if (!baseUrl) {
    console.error("Missing NKSWEB_URL environment variable");
    process.exit(1);
  }
  if (!apiKey) {
    console.error("Missing NKSWEB_API_KEY environment variable");
    process.exit(1);
  }

  return { baseUrl: baseUrl.replace(/\/+$/, ""), apiKey };
}

async function runStdio(server: McpServer): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`${NKSWEB_SERVER_NAME} running on stdio`);
}

async function runHttp(server: McpServer): Promise<void> {
  const settings = readHttpSettings(process.env);
  const stateless = process.env.MCP_STATELESS === "1";

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: stateless ? undefined : () => randomUUID(),
  });
  await server.connect(transport);

  const httpServer = createHttpServer(settings, (req, res) => transport.handleRequest(req, res));
  httpServer.listen(settings.port, settings.host, () => {
    const { port } = httpServer.address() as AddressInfo;
    console.error(
      `${NKSWEB_SERVER_NAME} running on http://${settings.host}:${port}${settings.path}` +
        (settings.token ? " (bearer token required)" : " (this machine only)")
    );
  });
}

async function main(): Promise<void> {
  const config = getConfig();
  const server = await createNksWebServer(config);

  const transport = (process.env.MCP_TRANSPORT ?? "stdio").toLowerCase();
  switch (transport) {
    case "stdio":
      await runStdio(server);
      break;
    case "http":
      await runHttp(server);
      break;
    default:
      console.error(`Unknown MCP_TRANSPORT='${transport}', expected stdio|http`);
      process.exit(1);
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
