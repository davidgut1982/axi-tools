import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { DEFAULT_MCP_URL, redactSecrets, resolveApiKey } from "../src/api-key.js";
import { runCli, startFakeMcpServer, startStatusServer, type CliResult, type FakeMcpServer } from "./helpers.js";

const KEY = "lore_test_file_key_91ac";
const OTHER = "lore_test_env_key_5d20";

let dir: string;
let file: string;
let server: FakeMcpServer;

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

const run = (env: Record<string, string> = {}, args = ["kb-search", "x"]): Promise<CliResult> =>
  runCli(args, server.url, { LORE_API_ENV_FILE: file, ...env });

/** A file that names the fake server as the server its key belongs to. */
const forServer = (key = KEY): string => `LORE_API_KEY=${key}\nLORE_MCP_URL=${server.url}\n`;

function assertNoKey(result: CliResult): void {
  assert.ok(!(result.stdout + result.stderr).includes(KEY), result.stdout + result.stderr);
}

describe("key file parsing", () => {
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

describe("key file in the CLI", () => {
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
});
