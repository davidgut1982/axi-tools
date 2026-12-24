import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { kbSearch } from "../src/commands/kb.js";
import { parseListFlag } from "../src/args.js";
import { setMcpUrl } from "../src/mcp-client.js";
import { runCli, startFakeMcpServer, type FakeMcpServer, type RecordedCall } from "./helpers.js";

/** JSON-RPC error body captured from a lore server without `exclude_topics`. */
const UNKNOWN_ARGUMENT = {
  error: {
    code: -32603,
    message: "Tool execution error",
    data:
      "1 validation error for call[kb_search]\nexclude_topics\n" +
      "  Unexpected keyword argument [type=unexpected_keyword_argument, input_value=['x'], input_type=list]\n" +
      "    For further information visit https://errors.pydantic.dev/2.13/v/unexpected_keyword_argument",
  },
};

const hit = (kb_id: string, topic: string | null) => ({ kb_id, title: kb_id, topic });
const envelope = (results: unknown[]) => ({
  ok: true,
  message: `Found ${results.length} KB entries (mode=hybrid)`,
  data: { results, count: results.length, search_mode: "hybrid" },
});
const rejectNewArgument = (call: RecordedCall) => ("exclude_topics" in call.arguments ? UNKNOWN_ARGUMENT : undefined);

let server: FakeMcpServer;
async function start(...args: Parameters<typeof startFakeMcpServer>) {
  server = await startFakeMcpServer(...args);
  setMcpUrl(server.url);
}

describe("parseListFlag", () => {
  it("returns undefined when absent", () => {
    assert.equal(parseListFlag(["q", "--exclude-topicsx", "a"], "exclude-topics"), undefined);
  });

  it("merges repeated, comma-separated and = forms", () => {
    assert.deepEqual(
      parseListFlag(["--exclude-topics", "a, b,", "q", "--exclude-topics=c", "--exclude-topics", "a"], "exclude-topics"),
      ["a", "b", "c"],
    );
  });

  for (const args of [["--f"], ["--f", "--hybrid"], ["--f="], ["--f", " , "]]) {
    it(`rejects a missing value: ${JSON.stringify(args)}`, () => {
      assert.throws(() => parseListFlag(args, "f"), { code: "VALIDATION_ERROR" });
    });
  }
});

describe("kb-search --exclude-topics", () => {
  afterEach(() => server.close());

  it("sends the same request as before when the flag is absent", async () => {
    await start();
    await kbSearch(["some", "query", "--hybrid", "--limit", "5", "--topic", "t"]);
    assert.deepEqual(server.calls.map((c) => c.arguments), [{ query: "some query", topic: "t", top_k: 5, hybrid: true }]);
  });

  it("sends exclude_topics and returns the server's result untouched", async () => {
    const response = envelope([hit("kb_1", "homelab")]);
    await start(() => response);
    const result = await kbSearch(["q", "--exclude-topics", "a,b", "--exclude-topics", "c", "--limit", "5"]);
    assert.deepEqual(server.calls.map((c) => c.arguments), [{ query: "q", top_k: 5, exclude_topics: ["a", "b", "c"] }]);
    assert.deepEqual(result, response);
  });

  it("old server: over-fetches, filters locally, keeps null topics and honours the limit", async () => {
    const results = [
      hit("n1", "hermes-conversations"),
      hit("n2", " Hermes-Conversations "),
      hit("k1", null),
      hit("k2", "homelab"),
      hit("k3", "homelab"),
    ];
    await start(() => envelope(results), { rpcOverride: rejectNewArgument });
    const result = (await kbSearch(["q", "--hybrid", "--limit", "2", "--exclude-topics", "HERMES-conversations"])) as any;
    assert.deepEqual(server.calls[1].arguments, { query: "q", hybrid: true, top_k: 30 });
    assert.deepEqual(result.data.results.map((r: any) => r.kb_id), ["k1", "k2"]);
    assert.equal(result.data.count, 2);
    assert.equal(result.exclude_topics_applied, "client");
  });

  for (const [limit, topK] of [[undefined, 60], ["50", 150], ["100", 200]] as const) {
    it(`old server: limit ${limit ?? "default"} over-fetches ${topK}`, async () => {
      await start(() => envelope([]), { rpcOverride: rejectNewArgument });
      await kbSearch(["q", "--exclude-topics", "a", ...(limit ? ["--limit", limit] : [])]);
      assert.equal(server.calls[1].arguments.top_k, topK);
    });
  }

  for (const limit of ["0", "-1", "abc", "2.5"]) {
    it(`old server: --limit ${limit} fails the same way as without the flag`, async () => {
      // Like the real server, reject any top_k that is not a positive integer.
      const invalid = { ok: false, error: "invalid_input", message: "top_k must be at least 1" };
      await start(
        (c) => {
          const topK = c.arguments.top_k as number | null;
          return Number.isInteger(topK) && topK! >= 1 ? envelope([hit("k1", "homelab")]) : invalid;
        },
        { rpcOverride: rejectNewArgument },
      );
      const plain = await kbSearch(["q", "--limit", limit]).catch((e) => e);
      const flagged = await kbSearch(["q", "--limit", limit, "--exclude-topics", "a"]).catch((e) => e);
      assert.equal(plain.code, "invalid_input");
      assert.deepEqual([flagged.code, flagged.message], [plain.code, plain.message]);
      assert.deepEqual(server.calls[2].arguments, server.calls[0].arguments);
    });
  }

  const unrelated: Array<[string, Record<string, unknown>]> = [
    ["a different JSON-RPC error", { error: { code: -32603, message: "Tool execution error", data: "db is down" } }],
    ["another unknown argument", {
      error: { ...UNKNOWN_ARGUMENT.error, data: UNKNOWN_ARGUMENT.error.data.replace("exclude_topics", "hybrid") },
    }],
    ["an invalid exclude_topics value", {
      error: { code: -32603, message: "Tool execution error", data: "1 validation error\nexclude_topics\n  Input should be a valid list" },
    }],
    ["ok:false", { result: { content: [{ type: "text", text: '{"ok":false,"error":"unexpected_exception","message":"exclude_topics boom"}' }] } }],
  ];
  for (const [name, body] of unrelated) {
    it(`does not retry on ${name}`, async () => {
      await start(undefined, { rpcOverride: () => body });
      await assert.rejects(kbSearch(["q", "--exclude-topics", "a"]));
      assert.equal(server.calls.length, 1);
    });
  }

  it("does not hide an error from the fallback search", async () => {
    await start(undefined, {
      rpcOverride: (c) => rejectNewArgument(c) ?? { error: { code: -32603, message: "still broken" } },
    });
    await assert.rejects(kbSearch(["q", "--exclude-topics", "a"]), /still broken/);
  });

  it("CLI exits 0 through the fallback and prints only the kept topics", async () => {
    await start(() => envelope([hit("n1", "hermes-conversations"), hit("k1", "homelab")]), { rpcOverride: rejectNewArgument });
    const { code, stdout } = await runCli(["kb-search", "q", "--exclude-topics", "hermes-conversations"], server.url);
    assert.equal(code, 0);
    assert.match(stdout, /k1/);
    assert.doesNotMatch(stdout, /n1/);
  });
});
