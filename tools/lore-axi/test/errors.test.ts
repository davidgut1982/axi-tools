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

const PRODUCTION_GUARD = {
  ok: false,
  error: "production_guard",
  message:
    "journal_delete requires confirm_production=true when LORE_ENV=production. " +
    "This prevents accidental large-scale writes. Pass confirm_production=true to proceed.",
  env: "production",
  data: {},
};

describe("ok:false responses", () => {
  let server: FakeMcpServer;

  before(async () => {
    server = await startFakeMcpServer((call) => {
      if (call.name === "kb_get") return NOT_FOUND;
      if (call.name === "journal_get") return { ok: false, error: { code: "boom", message: "nested failure" } };
      if (call.name === "kb_list") return { ok: false };
      if (call.name === "journal_delete" && call.arguments.confirm_production !== true) return PRODUCTION_GUARD;
      if (call.name === "journal_delete") return { ok: false, error: "not_found", message: "Journal entry not found", env: "test" };
      return { ok: true, data: { entries: [] } };
    });
    setMcpUrl(server.url);
  });

  after(() => server.close());

  it("production_guard adds help that names the CLI flag and the server env", async () => {
    await assert.rejects(callTool("journal_delete", { entry_id: "jrnl_test", confirm: true }), (err: unknown) => {
      assert.ok(err instanceof McpError);
      assert.equal(err.code, "production_guard");
      assert.equal(err.message, PRODUCTION_GUARD.message);
      assert.equal(err.env, "production");
      assert.deepEqual(err.suggestions, [
        "Re-run with --confirm-production (deletes also need --confirm)",
        "Server environment: LORE_ENV=production",
      ]);
      return true;
    });
  });

  it("other ok:false codes get no production_guard help but keep env", async () => {
    await assert.rejects(callTool("kb_get", { kb_id: "kb_test_missing" }), (err: unknown) => {
      assert.ok(err instanceof McpError);
      assert.deepEqual(err.suggestions, []);
      assert.equal(err.env, "test");
      return true;
    });
  });

  it("CLI prints the production_guard help and exits 1", async () => {
    const result = await runCli(["journal-delete", "jrnl_test", "--confirm"], server.url);
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /code: production_guard/);
    assert.match(result.stdout, /help\[2\]:.*Re-run with --confirm-production/);
    assert.match(result.stdout, /LORE_ENV=production/);
  });

  it("CLI with --confirm-production=true gets past the guard", async () => {
    const result = await runCli(["journal-delete", "jrnl_test", "--confirm", "--confirm-production=true"], server.url);
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /code: not_found/);
  });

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
