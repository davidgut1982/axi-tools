import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it, type TestContext } from "node:test";
import { DEFAULT_MCP_URL, redactSecrets, resolveApiKey } from "../src/api-key.js";
import { runCli, startFakeMcpServer, startStatusServer, type CliResult, type FakeMcpServer } from "./helpers.js";

const KEY = "lore_test_file_key_91ac";
const OTHER = "lore_test_env_key_5d20";

let dir: string;
let file: string;
let server: FakeMcpServer;

/** Call inside a describe: Node 22.0.0 does not wait for async hooks at the root of a file. */
function useKeyFileAndServer(): void {
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "lore-axi-key-"));
    file = join(dir, "api.env");
    server = await startFakeMcpServer((call) =>
      call.name === "kb_get" ? { ok: false, error: "echo", message: `got ${call.authorization}` } : { ok: true, data: {} },
    );
  });
  beforeEach(() => {
    server.calls.length = 0;
  });
  after(async () => {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  });
}

const run = (env: Record<string, string> = {}, args = ["kb-search", "x"]): Promise<CliResult> =>
  runCli(args, server.url, { LORE_API_ENV_FILE: file, ...env });

/** A file that names the fake server as the server its key belongs to. */
const forServer = (key = KEY): string => `LORE_API_KEY=${key}\nLORE_MCP_URL=${server.url}\n`;

function assertNoKey(result: CliResult): void {
  assert.ok(!(result.stdout + result.stderr).includes(KEY), result.stdout + result.stderr);
}

describe("key file parsing", () => {
  useKeyFileAndServer();

  const cases: Array<[string, string, string | undefined]> = [
    ["plain", `LORE_API_KEY=${KEY}`, KEY],
    ["export and indentation", `  export  LORE_API_KEY=${KEY}\n`, KEY],
    ["double quotes", `LORE_API_KEY="${KEY}"`, KEY],
    ["single quotes and comment", `LORE_API_KEY='${KEY}' # note "x"`, KEY],
    ["comments and blank lines", `# LORE_API_KEY=no\n\nLORE_API_KEY=${KEY} # note`, KEY],
    ["CRLF", `# c\r\nexport LORE_API_KEY="${KEY}"\r\nX=1\r\n`, KEY],
    ["hash inside a value", "LORE_API_KEY=a#b", "a#b"],
    ["first entry of a list", `LORE_API_KEY=" ${KEY} , other"`, KEY],
    ["last assignment wins", `LORE_API_KEY=old\nLORE_API_KEY=${KEY}`, KEY],
    ["no shell expansion", "LORE_API_KEY=$(id)`id`$HOME", "$(id)`id`$HOME"],
    ["unbalanced quote", `LORE_API_KEY="${KEY}`, undefined],
    ["mismatched quotes", `LORE_API_KEY="${KEY}'`, undefined],
    ["empty value with comment", "LORE_API_KEY= # none", undefined],
    ["other names", `XLORE_API_KEY=${KEY}\nLORE_API_KEY_OLD=${KEY}`, undefined],
  ];
  for (const [name, text, expected] of cases) {
    it(name, () => {
      writeFileSync(file, text);
      assert.equal(resolveApiKey({ LORE_API_ENV_FILE: file }, DEFAULT_MCP_URL)?.value, expected);
    });
  }

  it("is released for both built-in URLs that kb uses", () => {
    writeFileSync(file, `LORE_API_KEY=${KEY}`);
    for (const url of ["http://knowledge-mcp:5555/mcp", "http://192.168.1.21:5555/mcp"]) {
      assert.equal(resolveApiKey({ LORE_API_ENV_FILE: file }, url)?.value, KEY, url);
    }
    assert.equal(resolveApiKey({ LORE_API_ENV_FILE: file }, "http://knowledge-mcp:5555/mcp/"), undefined);
  });

  it("a header-unsafe key is rejected without echoing it", () => {
    writeFileSync(file, `LORE_API_KEY=${KEY}\u0001`);
    assert.throws(
      () => resolveApiKey({ LORE_API_ENV_FILE: file }, DEFAULT_MCP_URL),
      (err: unknown) => err instanceof Error && err.message.includes(file) && !err.message.includes(KEY),
    );
  });

  it("every entry read from the file is redacted", () => {
    writeFileSync(file, `LORE_API_KEY=${KEY},${OTHER}`);
    resolveApiKey({ LORE_API_ENV_FILE: file }, DEFAULT_MCP_URL);
    assert.equal(redactSecrets(`${KEY} ${OTHER}`, {}), "[redacted] [redacted]");
  });
});

describe("fetch dispatcher check", () => {
  useKeyFileAndServer();

  /** Resolve the file's key as if Node had installed these dispatchers: [symbol description, class name]. */
  const resolveWith = (t: TestContext, layout: Array<[string, string]>): string | undefined => {
    writeFileSync(file, `LORE_API_KEY=${KEY}`);
    const globals = globalThis as unknown as Record<symbol, unknown>;
    const symbols = layout.map(([description, name]) => {
      const symbol = Symbol(description);
      globals[symbol] = new { [name]: class {} }[name]();
      return symbol;
    });
    const mocked = t.mock.method(Object, "getOwnPropertySymbols", () => symbols);
    try {
      return resolveApiKey({ LORE_API_ENV_FILE: file }, DEFAULT_MCP_URL)?.value;
    } finally {
      mocked.mock.restore();
      for (const symbol of symbols) delete globals[symbol];
    }
  };
  const V1 = "undici.globalDispatcher.1";
  const V2 = "undici.globalDispatcher.2";

  const layouts: Array<[string, Array<[string, string]>, string | undefined]> = [
    ["Node 18-22", [[V1, "Agent"]], KEY],
    ["Node 24", [[V2, "Agent"], [V1, "Agent"]], KEY],
    ["Node 26", [[V2, "Agent"], [V1, "Dispatcher1Wrapper"]], KEY],
    ["Node 26 with a proxy", [[V2, "EnvHttpProxyAgent"], [V1, "Dispatcher1Wrapper"]], undefined],
    ["no dispatcher symbol", [], undefined],
    ["renamed symbol", [["undici.renamed", "EnvHttpProxyAgent"]], undefined],
    ["only the wrapper left", [[V1, "Dispatcher1Wrapper"]], undefined],
    ["an unknown class next to Agent", [[V2, "Mystery"], [V1, "Agent"]], undefined],
  ];
  for (const [name, layout, expected] of layouts) {
    it(`${expected ? "sends" : "withholds"} the key: ${name}`, (t) => {
      assert.equal(resolveWith(t, layout), expected);
    });
  }
});

describe("key file in the CLI", () => {
  useKeyFileAndServer();

  it("is used when no variable is set, and empty variables count as unset", async () => {
    writeFileSync(file, forServer());
    const result = await run({ LORE_API_KEY: "", LORE_AXI_API_KEY: " " });
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.equal(server.calls[0].authorization, `Bearer ${KEY}`);
    assert.equal(result.stderr, "");
    assertNoKey(result);
  });

  it("loses to either variable", async () => {
    writeFileSync(file, forServer());
    for (const name of ["LORE_API_KEY", "LORE_AXI_API_KEY"]) await run({ [name]: OTHER });
    assert.deepEqual(server.calls.map((c) => c.authorization), [`Bearer ${OTHER}`, `Bearer ${OTHER}`]);
  });

  it("is not sent to a URL that only the environment names", async () => {
    // Look-alikes of the default must not match either.
    for (const extra of ["", `LORE_MCP_URL=${server.url}/\n`, `LORE_MCP_URL=${DEFAULT_MCP_URL}\n`]) {
      server.calls.length = 0;
      writeFileSync(file, `LORE_API_KEY=${KEY}\n${extra}`);
      const result = await run();
      assert.equal(result.code, 0, result.stdout + result.stderr);
      assert.equal(server.calls[0].authorization, undefined);
      assert.match(result.stderr, /^lore-axi: warning: key in .* not sent: .*\n$/);
      assertNoKey(result);
    }
    for (const url of ["http://192.168.1.21:5555@evil.test/mcp", "http://192.168.1.21:5555.evil.test/mcp"]) {
      assert.equal(resolveApiKey({ LORE_API_ENV_FILE: file }, url), undefined);
    }
  });

  it("does not follow a redirect to another server", async () => {
    const redirector = await startStatusServer(307, { Location: server.url });
    try {
      writeFileSync(file, `LORE_API_KEY=${KEY}\nLORE_MCP_URL=${redirector.url}\n`);
      const result = await runCli(["kb-search", "x"], redirector.url, { LORE_API_ENV_FILE: file });
      assert.equal(result.code, 1);
      assert.match(result.stdout, /code: CONNECTION_ERROR/);
      assert.equal(server.calls.length, 0);
      assertNoKey(result);
    } finally {
      await redirector.close();
    }
  });

  it("a missing file is silent and leaves stdout alone; an unreadable one warns once on stderr", async () => {
    const missing = await run({ LORE_API_ENV_FILE: join(dir, "none") });
    assert.equal(missing.code, 0);
    assert.equal(missing.stderr, "");
    // A directory is unreadable for every user, root included.
    const unreadable = await run({ LORE_API_ENV_FILE: dir });
    assert.equal(unreadable.code, 0);
    assert.equal(unreadable.stderr, `lore-axi: warning: cannot read ${dir}; no API key sent\n`);
    assert.equal(unreadable.stdout, missing.stdout);
    assert.deepEqual(server.calls.map((c) => c.authorization), [undefined, undefined]);
  });

  it("a permission error warns", { skip: process.getuid?.() === 0 }, async () => {
    writeFileSync(file, forServer());
    chmodSync(file, 0o000);
    try {
      const result = await run();
      assert.equal(result.code, 0);
      assert.match(result.stderr, /cannot read .*api\.env/);
      assert.equal(server.calls[0].authorization, undefined);
    } finally {
      chmodSync(file, 0o600);
    }
  });

  it("a key the server echoes is redacted, and setup config names the file only", async () => {
    writeFileSync(file, forServer());
    const echoed = await run({}, ["kb-get", "x"]);
    assert.equal(echoed.code, 1);
    assert.match(echoed.stdout, /got Bearer \[redacted\]/);
    assertNoKey(echoed);
    const config = await run({}, ["setup", "config"]);
    assert.match(config.stdout, /api_key: set/);
    assert.ok(config.stdout.includes(file), config.stdout);
    assertNoKey(config);
  });

  it("only regular files are read, through symlinks too", async () => {
    writeFileSync(file, forServer());
    const fifo = join(dir, "fifo");
    const link = join(dir, "link");
    execFileSync("mkfifo", [fifo]);
    symlinkSync(file, link);
    const piped = await run({ LORE_API_ENV_FILE: fifo });
    assert.equal(piped.code, 0, "timed out reading the FIFO");
    assert.equal(piped.stderr, `lore-axi: warning: cannot read ${fifo}; no API key sent\n`);
    for (const path of [link, "/dev/null"]) assert.equal((await run({ LORE_API_ENV_FILE: path })).stderr, "");
    assert.deepEqual(server.calls.map((c) => c.authorization), [undefined, `Bearer ${KEY}`, undefined]);
  });

  describe("with Node's environment proxy", () => {
    const flag = "--use-env-proxy";
    const skip = process.allowedNodeEnvironmentFlags.has(flag) ? false : `this Node has no ${flag}`;
    const seen: Array<string | undefined> = [];
    /** Records requests in absolute form and inside CONNECT tunnels. */
    const proxy = createServer((req, res) => {
      seen.push(req.headers.authorization);
      res.end(JSON.stringify({ result: { content: [] } }));
    });
    proxy.on("connect", (_req, socket) => {
      socket.write("HTTP/1.1 200 OK\r\n\r\n");
      proxy.emit("connection", socket);
    });
    let proxyEnv: Record<string, string>;

    before(async () => {
      await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
      const url = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
      proxyEnv = { http_proxy: url, HTTP_PROXY: url, no_proxy: "", NO_PROXY: "" };
    });
    beforeEach(() => {
      seen.length = 0;
      writeFileSync(file, forServer());
    });
    after(() => {
      proxy.closeAllConnections();
      proxy.close();
    });

    const modes: Array<[string, Record<string, string>, string[]]> = [
      ["NODE_USE_ENV_PROXY=1", { NODE_USE_ENV_PROXY: "1" }, []],
      ["NODE_OPTIONS", { NODE_OPTIONS: flag }, []],
      ["the command-line flag", {}, [flag]],
    ];
    for (const [name, env, nodeArgs] of modes) {
      it(`withholds the key and warns: ${name}`, { skip }, async () => {
        const result = await runCli(["kb-search", "x"], server.url, { LORE_API_ENV_FILE: file, ...proxyEnv, ...env }, nodeArgs);
        assert.equal(result.code, 0, result.stdout + result.stderr);
        assert.deepEqual(seen, [undefined]);
        // Not anchored: Node 22 also prints its own EnvHttpProxyAgent warning.
        assert.match(result.stderr, /lore-axi: warning: key in .* not sent: .*proxy.*\n/);
        assertNoKey(result);
      });
    }

    it("withholds the key and says why when the dispatcher symbol was renamed", async () => {
      const rename = `const real = Object.getOwnPropertySymbols;
        Object.getOwnPropertySymbols = (o) => real(o).filter((s) => !s.description?.startsWith("undici."));`;
      const preload = ["--import", `data:text/javascript,${encodeURIComponent(rename)}`];
      const env = { LORE_API_ENV_FILE: file, ...proxyEnv, NODE_USE_ENV_PROXY: "1" };
      const result = await runCli(["kb-search", "x"], server.url, env, preload);
      assert.equal(result.code, 0, result.stdout + result.stderr);
      // Through the proxy or, on a Node without env proxying, directly: one request, no key.
      assert.deepEqual([...seen, ...server.calls.map((c) => c.authorization)], [undefined]);
      assert.match(result.stderr, /lore-axi: warning: key in .* not sent: cannot tell .*set LORE_API_KEY in the environment/);
      assert.doesNotMatch(result.stderr, /is set to use a proxy/);
      assertNoKey(result);
    });

    it("still sends the key directly when Node ignores the proxy variables", async () => {
      const result = await run(proxyEnv);
      assert.equal(result.stderr, "");
      assert.deepEqual(seen, []);
      assert.equal(server.calls[0].authorization, `Bearer ${KEY}`);
    });
  });
});

describe("redaction of successful responses", () => {
  const echo = async (key: string, text: (auth: string) => string): Promise<CliResult> => {
    const s = await startFakeMcpServer(undefined, {
      rpcOverride: (call) => ({ result: { content: [{ type: "text", text: text(call.authorization ?? "") }] } }),
    });
    try {
      return await runCli(["kb-get", "x"], s.url, { LORE_API_KEY: key });
    } finally {
      await s.close();
    }
  };

  it("covers nested values, object keys and plain text", async () => {
    const bodies = [
      (auth: string) => JSON.stringify({ ok: true, data: { list: [auth], [auth]: 1, n: 5 } }),
      (auth: string) => `plain ${auth}`,
    ];
    for (const body of bodies) {
      const result = await echo(KEY, body);
      assert.equal(result.code, 0, result.stdout + result.stderr);
      assert.match(result.stdout, /Bearer \[redacted\]/);
      assertNoKey(result);
    }
  });

  it("does not touch output when the key is too short to be a real one", async () => {
    const body = (): string => JSON.stringify({ ok: true, data: { note: "food" } });
    assert.equal((await echo("o", body)).stdout, (await echo("", body)).stdout);
    assert.equal(redactSecrets("food", { LORE_API_KEY: "o" }), "food");
  });
});
