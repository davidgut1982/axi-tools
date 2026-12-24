/**
 * Lightweight JSON-RPC client for the lore MCP server.
 *
 * Uses HTTP POST transport — every call is a single round-trip.
 * The MCP URL defaults to `LORE_MCP_URL` env var or `http://192.168.1.21:5555/mcp`.
 */
export interface McpToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface McpToolResult {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}

let _mcpUrl: string | undefined;

export function getMcpUrl(): string {
  if (_mcpUrl) return _mcpUrl;
  _mcpUrl = process.env["LORE_MCP_URL"] ?? "http://192.168.1.21:5555/mcp";
  return _mcpUrl;
}

export function setMcpUrl(url: string): void {
  _mcpUrl = url;
}

/**
 * Call a lore MCP tool by name.
 * Returns the parsed result text (JSON-parsed if possible, otherwise raw string).
 */
export async function callTool(
  name: string,
  args: Record<string, unknown> = {},
): Promise<Record<string, unknown> | string> {
  const url = getMcpUrl();
  const body = JSON.stringify({
    jsonrpc: "2.0",
    method: "tools/call",
    params: { name, arguments: args },
    id: 1,
  });

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
  } catch (err) {
    throw new McpError(
      `Failed to connect to MCP server at ${url}: ${String(err)}`,
      "CONNECTION_ERROR",
    );
  }

  if (!response.ok) {
    throw new McpError(
      `MCP server returned ${response.status} ${response.statusText}`,
      "HTTP_ERROR",
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new McpError("MCP server returned non-JSON response", "PARSE_ERROR");
  }

  const rpcResponse = data as { error?: { message: string; code: number }; result?: McpToolResult };
  if (rpcResponse.error) {
    throw new McpError(
      `MCP error: ${rpcResponse.error.message} (code ${rpcResponse.error.code})`,
      "MCP_ERROR",
    );
  }

  const result = rpcResponse.result;
  if (!result) {
    throw new McpError("MCP response missing result", "MCP_ERROR");
  }

  if (result.isError) {
    const text = result.content?.[0]?.text ?? "Unknown error";
    throw new McpError(text, "MCP_TOOL_ERROR");
  }

  // Parse the text content
  const text = result.content?.[0]?.text;
  if (text === undefined || text === null) {
    return {};
  }

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Structured error thrown by the MCP client. */
export class McpError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.code = code;
    this.name = "McpError";
  }
}
