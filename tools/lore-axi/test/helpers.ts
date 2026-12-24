import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** A tools/call request as received by the fake server. */
export interface RecordedCall {
  name: string;
  arguments: Record<string, unknown>;
}

/** Tool payload the fake server returns as the JSON text content of a tools/call result. */
export type ToolResponder = (call: RecordedCall) => Record<string, unknown>;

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
      const call: RecordedCall = { name: rpc.params.name, arguments: rpc.params.arguments ?? {} };
      calls.push(call);
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: rpc.id,
          result: { content: [{ type: "text", text: JSON.stringify(respond(call)) }] },
        }),
      );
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

/** Run the real CLI entry point (via tsx) against the given MCP URL. */
export function runCli(args: string[], mcpUrl: string): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", CLI_ENTRY, ...args], {
      env: { ...process.env, LORE_MCP_URL: mcpUrl },
      stdio: ["ignore", "pipe", "pipe"],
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
