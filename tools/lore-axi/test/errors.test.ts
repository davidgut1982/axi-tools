import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { AxiError } from "axi-sdk-js";
import { callTool, McpError, setMcpUrl } from "../src/mcp-client.js";
import { runCli, startFakeMcpServer, unusedLocalUrl, type FakeMcpServer } from "./helpers.js";

const NOT_FOUND = {
  ok: false,
  error: "not_found",
  message: "KB entry not found: kb_test_missing",
  env: "test",
  data: {},
};

describe("ok:false responses", () => {
  let server: FakeMcpServer;

  before(async () => {
    server = await startFakeMcpServer((call) => {
      if (call.name === "kb_get") return NOT_FOUND;
      if (call.name === "journal_get") return { ok: false, error: { code: "boom", message: "nested failure" } };
      if (call.name === "kb_list") return { ok: false };
      return { ok: true, data: { entries: [] } };
    });
    setMcpUrl(server.url);
  });

  after(() => server.close());

  it("callTool throws an AxiError carrying the server's code and message", async () => {
    await assert.rejects(callTool("kb_get", { kb_id: "kb_test_missing" }), (err: unknown) => {
      assert.ok(err instanceof AxiError);
      assert.equal(err.code, "not_found");
      assert.equal(err.message, "KB entry not found: kb_test_missing");
      return true;
    });
  });

  it("supports a nested { error: { code, message } } shape", async () => {
    await assert.rejects(callTool("journal_get", {}), { code: "boom", message: "nested failure" });
  });

  it("falls back to SERVER_ERROR when the server gives no code", async () => {
    await assert.rejects(callTool("kb_list", {}), { code: "SERVER_ERROR" });
  });

  it("passes ok:true payloads through unchanged", async () => {
    assert.deepEqual(await callTool("kb_search", { query: "x" }), { ok: true, data: { entries: [] } });
  });

  it("CLI exits non-zero and prints the server error", async () => {
    const result = await runCli(["kb-get", "kb_test_missing"], server.url);
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /error: "KB entry not found: kb_test_missing"/);
    assert.match(result.stdout, /code: not_found/);
  });

  it("CLI still exits 0 on success", async () => {
    const result = await runCli(["kb-search", "anything"], server.url);
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /ok: true/);
  });
});

describe("connection failures", () => {
  let deadUrl: string;

  before(async () => {
    deadUrl = await unusedLocalUrl();
  });

  it("callTool throws CONNECTION_ERROR as an AxiError that names the URL", async () => {
    setMcpUrl(deadUrl);
    await assert.rejects(callTool("kb_list", {}), (err: unknown) => {
      assert.ok(err instanceof McpError);
      assert.ok(err instanceof AxiError);
      assert.equal(err.code, "CONNECTION_ERROR");
      assert.ok(err.message.includes(deadUrl), err.message);
      assert.ok(err.suggestions.some((s) => s.includes("LORE_MCP_URL")));
      return true;
    });
  });

  it("CLI reports code CONNECTION_ERROR (not UNKNOWN) and exits 1", async () => {
    const result = await runCli(["kb-list"], deadUrl);
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /code: CONNECTION_ERROR/);
    assert.doesNotMatch(result.stdout, /UNKNOWN/);
    assert.ok(result.stdout.includes(deadUrl), result.stdout);
  });
});
