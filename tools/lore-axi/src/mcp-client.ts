import { AxiError } from "axi-sdk-js";
import { DEFAULT_MCP_URL, forbiddenHelp, redactDeep, redactSecrets, resolveApiKey, unauthorizedHelp } from "./api-key.js";

/**
 * Lightweight JSON-RPC client for the lore MCP server.
 *
 * Uses HTTP POST transport — every call is a single round-trip.
 * The MCP URL defaults to `LORE_MCP_URL` env var or `http://192.168.1.21:5555/mcp`.
 * When a Lore API key is configured (see api-key.ts), every request carries
 * `Authorization: Bearer <key>`; with no key, no Authorization header is sent.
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
  _mcpUrl = process.env["LORE_MCP_URL"] ?? DEFAULT_MCP_URL;
  return _mcpUrl;
}

export function setMcpUrl(url: string): void {
  _mcpUrl = url;
}

/**
 * Call a lore MCP tool by name.
 * Returns the parsed result text (JSON-parsed if possible, otherwise raw string).
 * Throws McpError (an AxiError) on transport, protocol, or `ok:false` tool failures.
 */
export async function callTool(
  name: string,
  args: Record<string, unknown> = {},
): Promise<Record<string, unknown> | string> {
  const url = getMcpUrl();
  const apiKey = resolveApiKey(process.env, url);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey.value}`;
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
      headers,
      body,
      // Early Node 18 releases forward Authorization across a cross-origin redirect.
      redirect: apiKey?.fromFile ? "error" : "follow",
    });
  } catch (err) {
    throw new McpError(
      `Failed to connect to lore MCP server at ${url}: ${describeCause(err)}`,
      "CONNECTION_ERROR",
      [
        "Check that the lore MCP server is running and reachable",
        "Set LORE_MCP_URL to override the server URL (`lore-axi setup config` shows the current one)",
      ],
    );
  }

  if (response.status === 401) {
    throw new McpError(
      `MCP server at ${url} returned 401 Unauthorized`,
      "UNAUTHORIZED",
      unauthorizedHelp(apiKey),
    );
  }

  if (response.status === 403) {
    throw new McpError(`MCP server at ${url} returned 403 Forbidden`, "FORBIDDEN", forbiddenHelp(apiKey));
  }

  if (!response.ok) {
    throw new McpError(
      `MCP server at ${url} returned ${response.status} ${response.statusText}`,
      "HTTP_ERROR",
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new McpError("MCP server returned non-JSON response", "PARSE_ERROR");
  }

  const rpcResponse = data as { error?: { message: string; code: number; data?: unknown }; result?: McpToolResult };
  if (rpcResponse.error) {
    throw new McpError(
      `MCP error: ${rpcResponse.error.message} (code ${rpcResponse.error.code})`,
      "MCP_ERROR",
      [],
      undefined,
      firstNonEmpty(rpcResponse.error.data),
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

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return redactSecrets(text);
  }

  throwIfServerError(parsed);
  return redactDeep(parsed) as Record<string, unknown>;
}

/**
 * The lore server reports tool-level failures inside a successful JSON-RPC
 * result as `{ ok: false, error: "<code>", message: "..." }`. Surface those as
 * errors so the CLI exits non-zero, keeping the server's code and message.
 */
function throwIfServerError(parsed: unknown): void {
  if (!isRecord(parsed) || parsed.ok !== false) return;

  const { error, message } = parsed;
  const nested = isRecord(error) ? error : undefined;
  const code = firstNonEmpty(error, nested?.code) ?? "SERVER_ERROR";
  const text = firstNonEmpty(message, nested?.message) ?? "lore MCP server returned ok:false";
  const env = firstNonEmpty(parsed.env);
  throw new McpError(text, code, suggestionsFor(code, env), env);
}

export const PRODUCTION_GUARD_CODE = "production_guard";

/**
 * The server's production_guard message says "pass confirm_production=true",
 * which is a tool argument, not a CLI flag. Translate it into the CLI flag.
 */
function suggestionsFor(code: string, env: string | undefined): string[] {
  if (code !== PRODUCTION_GUARD_CODE) return [];
  const suggestions = ["Re-run with --confirm-production (deletes also need --confirm)"];
  if (env) suggestions.push(`Server environment: LORE_ENV=${env}`);
  return suggestions;
}

function firstNonEmpty(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * True when the server rejected the call because it does not know argument
 * `name` (a lore server older than this CLI). The server reports pydantic's
 * validation text, one argument name per line followed by its problem:
 *
 *     1 validation error for call[kb_search]
 *     exclude_topics
 *       Unexpected keyword argument [type=unexpected_keyword_argument, ...]
 *
 * Matching the name on its own line keeps every other failure an error.
 */
export function isUnknownArgumentError(err: unknown, name: string): boolean {
  if (!(err instanceof McpError)) return false;
  const lines = `${err.message}\n${err.detail ?? ""}`.split("\n");
  return lines.some((line, i) => line.trim() === name && /^\s*Unexpected keyword argument\b/.test(lines[i + 1] ?? ""));
}

/** fetch() wraps socket errors as `TypeError: fetch failed`; surface the underlying cause. */
function describeCause(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause: unknown = (err as Error & { cause?: unknown }).cause;
  if (cause instanceof Error && cause.message) return `${err.message} (${cause.message})`;
  return err.message;
}

/**
 * Structured error thrown by the MCP client. Extends AxiError so the AXI runner
 * renders its specific code (instead of UNKNOWN) and exits non-zero.
 * `env` is the server's reported environment (e.g. "production") for ok:false results.
 * `detail` is the JSON-RPC error's `data` text. It is for code to inspect and is not rendered.
 *
 * Every McpError passes through here, so this is the one place the configured
 * API key is redacted from the message, help lines, env and detail. That covers text
 * from fetch internals and anything the server echoes back (JSON-RPC errors,
 * isError results, ok:false payloads).
 */
export class McpError extends AxiError {
  readonly env: string | undefined;
  readonly detail: string | undefined;

  constructor(message: string, code: string, suggestions: string[] = [], env?: string, detail?: string) {
    super(redactSecrets(message), code, suggestions.map((s) => redactSecrets(s)));
    this.name = "McpError";
    this.env = env === undefined ? undefined : redactSecrets(env);
    this.detail = detail === undefined ? undefined : redactSecrets(detail);
  }
}
