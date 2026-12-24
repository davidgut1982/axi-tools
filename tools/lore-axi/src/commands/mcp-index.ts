import { AxiError } from "axi-sdk-js";
import { callTool } from "../mcp-client.js";
import { parseFlags } from "../args.js";

/** mcp-scan */
export async function mcpScan(_args: string[]) {
  return callTool("mcp_index_scan", {});
}

/** mcp-search <query> [--limit 20] */
export async function mcpSearch(args: string[]) {
  const { positionals, flags } = parseFlags(args);
  const query = positionals.join(" ").trim();
  if (!query) throw new AxiError("query is required", "VALIDATION_ERROR", ["lore-axi mcp-search <query>"]);
  const params: Record<string, unknown> = { query };
  if (flags.limit) params.limit = Number(flags.limit);
  return callTool("mcp_index_search", params);
}

/** mcp-get-server <server-id> */
export async function mcpGetServer(args: string[]) {
  const serverId = args[0];
  if (!serverId) throw new AxiError("server_id is required", "VALIDATION_ERROR", ["lore-axi mcp-get-server <server-id>"]);
  return callTool("mcp_index_get_server", { server_id: serverId });
}

/** mcp-get-tool <tool-name> */
export async function mcpGetTool(args: string[]) {
  const toolName = args[0];
  if (!toolName) throw new AxiError("tool_name is required", "VALIDATION_ERROR", ["lore-axi mcp-get-tool <tool-name>"]);
  return callTool("mcp_index_get_tool", { tool_name: toolName });
}

/** mcp-rebuild */
export async function mcpRebuild(_args: string[]) {
  return callTool("mcp_index_rebuild", {});
}
