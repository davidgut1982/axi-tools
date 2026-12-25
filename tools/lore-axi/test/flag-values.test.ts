import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { parseFlags } from "../src/args.js";
import { runCli, startFakeMcpServer, type FakeMcpServer } from "./helpers.js";

const FRONT_MATTER = "---\ntitle: x\n---\n--content $(id) `id` \"q\" 'q' a=b\n";

describe("parseFlags values", () => {
  for (const value of [FRONT_MATTER, "---", "-- note", "--not a flag", "-x", ""]) {
    it(`keeps ${JSON.stringify(value)} as a value and as a positional`, () => {
      assert.deepEqual(parseFlags(["id", "--content", value, "--topic", "t"]), {
        positionals: ["id"],
        flags: { content: value, topic: "t" },
      });
      assert.deepEqual(parseFlags(["t", value]).positionals, ["t", value]);
    });
  }

  for (const args of [["--content"], ["--content", "--title", "x"], ["--content", "--title=x"], ["--content", "--"]]) {
    it(`rejects a missing value: ${JSON.stringify(args)}`, () => {
      assert.throws(() => parseFlags(args), { code: "VALIDATION_ERROR", message: "--content needs a value" });
    });
  }

  it("takes anything after = and after --", () => {
    assert.deepEqual(parseFlags(["--content=--title", "--dry-run", "a", "--", "--b", "--"], ["dry-run"]), {
      positionals: ["a", "--b", "--"],
      flags: { content: "--title", "dry-run": true },
    });
  });

  it("still ignores --confirm-production where it has no meaning", () => {
    assert.equal(parseFlags(["id", "--confirm-production"], ["confirm"]).flags["confirm-production"], true);
  });
});

describe("kb writes through the CLI", () => {
  let server: FakeMcpServer;
  beforeEach(async () => {
    server = await startFakeMcpServer();
  });
  afterEach(() => server.close());

  it("sends text starting with --- unchanged", async () => {
    await runCli(["kb-update", "kb_1", "--content", FRONT_MATTER], server.url);
    await runCli(["kb-add", "topic", "title", FRONT_MATTER], server.url);
    assert.deepEqual(server.calls.map((c) => c.arguments), [
      { kb_id: "kb_1", content: FRONT_MATTER },
      { topic: "topic", title: "title", content: FRONT_MATTER },
    ]);
  });

  it("sends nothing when --content has no value", async () => {
    const result = await runCli(["kb-update", "kb_1", "--content", "--title", "x"], server.url);
    assert.notEqual(result.code, 0);
    assert.match(result.stdout + result.stderr, /--content needs a value/);
    assert.equal(server.calls.length, 0);
  });
});
