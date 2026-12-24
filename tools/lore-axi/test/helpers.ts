import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** A tools/call request as received by the fake server. */
export interface RecordedCall {
  name: string;
  arguments: Record<string, unknown>;
  /** The raw Authorization header, or undefined when none was sent. */
  authorization: string | undefined;
}

/** Tool payload the fake server returns as the JSON text content of a tools/call result. */
export type ToolResponder = (call: RecordedCall) => Record<string, unknown>;

export interface FakeMcpServerOptions {
  /**
   * Emulate the Lore server's LORE_API_AUTH_MODE=enforce: requests without
   * `Authorization: Bearer <one of these keys>` get 401 {"error":"unauthorized"}.
   */
  requireApiKeys?: string[];
  /**
   * Replace the normal JSON-RPC body for a call: return e.g. `{ error: {...} }`
   * for a JSON-RPC error or `{ result: { isError: true, ... } }` for a tool error.
   * Return undefined to fall back to `respond`.
   */
  rpcOverride?: (call: RecordedCall) => Record<string, unknown> | undefined;
}

export interface FakeMcpServer {
  url: string;
  calls: RecordedCall[];
  close: () => Promise<void>;
}

/**
 * Local stand-in for the lore MCP server. It speaks the same single-POST
 * JSON-RPC shape as production and records every tools/call it receives.
 * Tests never talk to the real server.
 */
export async function startFakeMcpServer(
  respond: ToolResponder = () => ({ ok: true, data: {} }),
  options: FakeMcpServerOptions = {},
): Promise<FakeMcpServer> {
  const calls: RecordedCall[] = [];
  const server: Server = createServer((req, res) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      raw += chunk;
    });
    req.on("end", () => {
      const rpc = JSON.parse(raw) as {
        id: number;
        params: { name: string; arguments?: Record<string, unknown> };
      };
      const call: RecordedCall = {
        name: rpc.params.name,
        arguments: rpc.params.arguments ?? {},
        authorization: req.headers.authorization,
      };
      calls.push(call);
      res.setHeader("Content-Type", "application/json");
      if (options.requireApiKeys && !options.requireApiKeys.some((k) => call.authorization === `Bearer ${k}`)) {
        res.statusCode = 401;
        res.setHeader("WWW-Authenticate", 'Bearer realm="lore"');
        res.end(JSON.stringify({ error: "unauthorized" }));
        return;
      }
      const body = options.rpcOverride?.(call) ?? {
        result: { content: [{ type: "text", text: JSON.stringify(respond(call)) }] },
      };
      res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, ...body }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    calls,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

/** A server that answers every request with a bare HTTP status, for non-2xx tests. */
export async function startStatusServer(
  status: number,
  headers: Record<string, string> = {},
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer((_req, res) => {
    res.writeHead(status, headers);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** A URL on 127.0.0.1 with nothing listening, for connection-failure tests. */
export async function unusedLocalUrl(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${port}/mcp`;
}

export interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

const CLI_ENTRY = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "bin", "lore-axi.ts");

/** Keep every test, in-process or spawned, away from the host's real /etc/lore/api.env. */
process.env["LORE_API_ENV_FILE"] = "/nonexistent/lore/api.env";

/** API key variables are stripped from the inherited env so a developer's own key never leaks into tests. */
const API_KEY_VARS = ["LORE_API_KEY", "LORE_AXI_API_KEY"];

/**
 * Run the real CLI entry point (via tsx) against the given MCP URL.
 * `env` adds variables on top of the inherited environment (minus any API key vars).
 * `nodeArgs` are flags for node itself.
 */
export function runCli(
  args: string[],
  mcpUrl: string,
  env: Record<string, string> = {},
  nodeArgs: string[] = [],
): Promise<CliResult> {
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !API_KEY_VARS.includes(k)));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...nodeArgs, "--import", "tsx", CLI_ENTRY, ...args], {
      env: { ...base, ...env, LORE_MCP_URL: mcpUrl },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30_000,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}
