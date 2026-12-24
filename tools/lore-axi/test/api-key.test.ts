import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { AxiError } from "axi-sdk-js";
import { redactSecrets, resolveApiKey } from "../src/api-key.js";
import { callTool, McpError, setMcpUrl } from "../src/mcp-client.js";
import {
  runCli,
  startFakeMcpServer,
  startStatusServer,
  unusedLocalUrl,
  type CliResult,
  type FakeMcpServer,
} from "./helpers.js";

const GOOD = "lore_test_good_key_4f9a";
const OTHER = "lore_test_other_key_77c1";
const WRONG = "lore_test_wrong_key_d3e8";
const OVERRIDE = "lore_test_axi_override_b210";
/** Contains characters that encodeURIComponent changes, to exercise the encoded form. */
const SPECIAL = "lore/test+key=9&x";

/** Every key value used in this file; none may ever show up in CLI output, raw or URL-encoded. */
const ALL_KEYS = [GOOD, OTHER, WRONG, OVERRIDE, SPECIAL, encodeURIComponent(SPECIAL)];

function assertNoKeyIn(result: CliResult): void {
  for (const key of ALL_KEYS) {
    assert.ok(!result.stdout.includes(key), `key leaked to stdout:\n${result.stdout}`);
    assert.ok(!result.stderr.includes(key), `key leaked to stderr:\n${result.stderr}`);
  }
}

/** In-process callTool tests read process.env; isolate them from the developer's own key. */
const saved: Record<string, string | undefined> = {};
function clearKeyEnv(): void {
  for (const k of ["LORE_API_KEY", "LORE_AXI_API_KEY"]) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
}
function restoreKeyEnv(): void {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

describe("resolveApiKey", () => {
  it("returns undefined when neither variable is set", () => {
    assert.equal(resolveApiKey({}), undefined);
  });

  it("uses LORE_API_KEY", () => {
    assert.deepEqual(resolveApiKey({ LORE_API_KEY: GOOD }), { value: GOOD, source: "LORE_API_KEY" });
  });

  it("uses the first comma-separated entry, trimmed", () => {
    assert.deepEqual(resolveApiKey({ LORE_API_KEY: `  ${GOOD} , ${OTHER}` })?.value, GOOD);
  });

  it("LORE_AXI_API_KEY overrides LORE_API_KEY", () => {
    assert.deepEqual(resolveApiKey({ LORE_API_KEY: GOOD, LORE_AXI_API_KEY: OVERRIDE }), {
      value: OVERRIDE,
      source: "LORE_AXI_API_KEY",
    });
  });

  it("treats empty, whitespace-only and empty-first-entry values as unset", () => {
    assert.equal(resolveApiKey({ LORE_API_KEY: "" }), undefined);
    assert.equal(resolveApiKey({ LORE_API_KEY: "   " }), undefined);
    assert.equal(resolveApiKey({ LORE_API_KEY: ` ,${GOOD}` }), undefined);
    assert.equal(resolveApiKey({ LORE_AXI_API_KEY: "", LORE_API_KEY: GOOD })?.source, "LORE_API_KEY");
    assert.deepEqual(resolveApiKey({ LORE_AXI_API_KEY: ` ,${OVERRIDE}`, LORE_API_KEY: GOOD }), {
      value: GOOD,
      source: "LORE_API_KEY",
    });
  });

  it("rejects header-unsafe characters without echoing the value", () => {
    const bad = `${GOOD}\nX-Injected: 1`;
    assert.throws(() => resolveApiKey({ LORE_API_KEY: bad }), (err: unknown) => {
      assert.ok(err instanceof AxiError);
      assert.equal(err.code, "INVALID_API_KEY");
      assert.ok(!err.message.includes(GOOD), err.message);
      assert.ok(!err.suggestions.join("\n").includes(GOOD));
      return true;
    });
  });
});

describe("Authorization header", () => {
  let server: FakeMcpServer;

  before(async () => {
    server = await startFakeMcpServer(() => ({ ok: true, data: { entries: [] } }));
  });
  beforeEach(() => {
    server.calls.length = 0;
  });
  after(() => server.close());

  it("is sent as Bearer <key> when LORE_API_KEY is set", async () => {
    const result = await runCli(["kb-search", "x"], server.url, { LORE_API_KEY: GOOD });
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.equal(server.calls.length, 1);
    assert.equal(server.calls[0].authorization, `Bearer ${GOOD}`);
    assertNoKeyIn(result);
  });

  it("uses the first entry of a comma-separated LORE_API_KEY", async () => {
    const result = await runCli(["kb-search", "x"], server.url, { LORE_API_KEY: ` ${GOOD} ,${OTHER}` });
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.equal(server.calls[0].authorization, `Bearer ${GOOD}`);
  });

  it("LORE_AXI_API_KEY overrides LORE_API_KEY", async () => {
    const result = await runCli(["kb-search", "x"], server.url, { LORE_API_KEY: GOOD, LORE_AXI_API_KEY: OVERRIDE });
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.equal(server.calls[0].authorization, `Bearer ${OVERRIDE}`);
  });

  it("is not sent when no key is set", async () => {
    const result = await runCli(["kb-search", "x"], server.url);
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.equal(server.calls[0].authorization, undefined);
  });

  it("is not sent when LORE_API_KEY is empty", async () => {
    const result = await runCli(["kb-search", "x"], server.url, { LORE_API_KEY: "" });
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.equal(server.calls[0].authorization, undefined);
  });

  it("a header-unsafe key fails INVALID_API_KEY before any request, without printing the key", async () => {
    const result = await runCli(["kb-search", "x"], server.url, { LORE_API_KEY: `${GOOD}\u0001` });
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /code: INVALID_API_KEY/);
    assert.equal(server.calls.length, 0);
    assertNoKeyIn(result);
  });
});

describe("setup config", () => {
  it("reports api_key: set and the source variable, never the value", async () => {
    const result = await runCli(["setup", "config"], "http://127.0.0.1:1/mcp", { LORE_API_KEY: GOOD });
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /api_key: set/);
    assert.match(result.stdout, /api_key_source: LORE_API_KEY/);
    assertNoKeyIn(result);
  });

  it("reports api_key: not set without a key", async () => {
    const result = await runCli(["setup", "config"], "http://127.0.0.1:1/mcp");
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /api_key: not set/);
  });
});

describe("HTTP 401 from an enforcing server", () => {
  let server: FakeMcpServer;

  before(async () => {
    server = await startFakeMcpServer(() => ({ ok: true, data: { entries: [] } }), { requireApiKeys: [GOOD, OTHER] });
  });
  beforeEach(clearKeyEnv);
  afterEach(restoreKeyEnv);
  after(() => server.close());

  it("a valid key gets through", async () => {
    const result = await runCli(["kb-search", "x"], server.url, { LORE_API_KEY: GOOD });
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /ok: true/);
  });

  it("the second server-side key works when the client sends it first", async () => {
    const result = await runCli(["kb-search", "x"], server.url, { LORE_API_KEY: `${OTHER},${GOOD}` });
    assert.equal(result.code, 0, result.stdout + result.stderr);
  });

  it("a wrong key gives UNAUTHORIZED, exit 1, help naming the variable, and no key in output", async () => {
    const result = await runCli(["kb-search", "x"], server.url, { LORE_API_KEY: WRONG });
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /code: UNAUTHORIZED/);
    assert.match(result.stdout, /401 Unauthorized/);
    assert.match(result.stdout, /The API key from LORE_API_KEY was rejected/);
    assert.match(result.stdout, /Set LORE_API_KEY to a valid Lore API key/);
    assert.doesNotMatch(result.stdout, /No API key was sent/);
    assertNoKeyIn(result);
  });

  it("a wrong LORE_AXI_API_KEY is named as the source", async () => {
    const result = await runCli(["kb-search", "x"], server.url, { LORE_API_KEY: GOOD, LORE_AXI_API_KEY: WRONG });
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /The API key from LORE_AXI_API_KEY was rejected/);
    assertNoKeyIn(result);
  });

  it("no key gives UNAUTHORIZED with 'No API key was sent'", async () => {
    const result = await runCli(["kb-search", "x"], server.url);
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /code: UNAUTHORIZED/);
    assert.match(result.stdout, /No API key was sent/);
    assert.match(result.stdout, /Set LORE_API_KEY to a valid Lore API key/);
  });

  it("callTool throws McpError UNAUTHORIZED whose message and help omit the key", async () => {
    process.env["LORE_API_KEY"] = WRONG;
    setMcpUrl(server.url);
    await assert.rejects(callTool("kb_search", { query: "x" }), (err: unknown) => {
      assert.ok(err instanceof McpError);
      assert.equal(err.code, "UNAUTHORIZED");
      const text = [err.message, ...err.suggestions].join("\n");
      assert.ok(!text.includes(WRONG), text);
      return true;
    });
  });

  it("HTTP 403 gives FORBIDDEN, exit 1, and no key in output", async () => {
    const s = await startStatusServer(403);
    try {
      const result = await runCli(["kb-search", "x"], s.url, { LORE_API_KEY: GOOD });
      assert.equal(result.code, 1, result.stdout + result.stderr);
      assert.match(result.stdout, /code: FORBIDDEN/);
      assert.match(result.stdout, /The API key from LORE_API_KEY is not allowed to make this request/);
      assertNoKeyIn(result);
    } finally {
      await s.close();
    }
  });

  it("other HTTP errors keep HTTP_ERROR", async () => {
    const s = await startStatusServer(503);
    try {
      const result = await runCli(["kb-search", "x"], s.url, { LORE_API_KEY: GOOD });
      assert.equal(result.code, 1, result.stdout + result.stderr);
      assert.match(result.stdout, /code: HTTP_ERROR/);
      assertNoKeyIn(result);
    } finally {
      await s.close();
    }
  });

  it("connection errors never include the key", async () => {
    const result = await runCli(["kb-search", "x"], await unusedLocalUrl(), { LORE_API_KEY: GOOD });
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /code: CONNECTION_ERROR/);
    assertNoKeyIn(result);
  });
});

describe("redaction of server-echoed keys", () => {
  let server: FakeMcpServer;

  /** Echo the received Authorization header (and its URL-encoded form) back in every error shape. */
  before(async () => {
    server = await startFakeMcpServer(
      (call) => ({ ok: false, error: "bad_auth", message: `rejected ${call.authorization}`, env: `${call.authorization}` }),
      {
        rpcOverride: (call) => {
          const raw = call.authorization ?? "";
          const echo = `${raw} encoded=${encodeURIComponent(raw.replace(/^Bearer /, ""))}`;
          if (call.name === "kb_search") return { error: { code: -32000, message: `bad token ${echo}` } };
          if (call.name === "kb_list") return { result: { isError: true, content: [{ type: "text", text: `tool failed: ${echo}` }] } };
          return undefined;
        },
      },
    );
  });
  beforeEach(clearKeyEnv);
  afterEach(restoreKeyEnv);
  after(() => server.close());

  it("JSON-RPC error (MCP_ERROR) echoing the key is redacted", async () => {
    const result = await runCli(["kb-search", "x"], server.url, { LORE_API_KEY: SPECIAL });
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /code: MCP_ERROR/);
    assert.match(result.stdout, /Bearer \[redacted\] encoded=\[redacted\]/);
    assertNoKeyIn(result);
  });

  it("isError tool result (MCP_TOOL_ERROR) echoing the key is redacted", async () => {
    const result = await runCli(["kb-list"], server.url, { LORE_AXI_API_KEY: OVERRIDE });
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /code: MCP_TOOL_ERROR/);
    assert.match(result.stdout, /\[redacted\]/);
    assertNoKeyIn(result);
  });

  it("ok:false message and env echoing the key are redacted", async () => {
    process.env["LORE_API_KEY"] = GOOD;
    setMcpUrl(server.url);
    await assert.rejects(callTool("kb_get", { kb_id: "x" }), (err: unknown) => {
      assert.ok(err instanceof McpError);
      assert.equal(err.code, "bad_auth");
      assert.equal(err.message, "rejected Bearer [redacted]");
      assert.equal(err.env, "Bearer [redacted]");
      return true;
    });
  });

  it("redactSecrets covers every comma entry of both variables and their encoded forms", () => {
    const env = { LORE_API_KEY: `${GOOD}, ${SPECIAL}`, LORE_AXI_API_KEY: ` ,${OVERRIDE}` };
    const text = `${GOOD} ${SPECIAL} ${encodeURIComponent(SPECIAL)} ${OVERRIDE}`;
    assert.equal(redactSecrets(text, env), "[redacted] [redacted] [redacted] [redacted]");
    assert.equal(redactSecrets("nothing here", {}), "nothing here");
  });
});
