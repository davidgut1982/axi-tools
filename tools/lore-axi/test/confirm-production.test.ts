import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { invDeleteExp, invDeleteNote } from "../src/commands/investigation.js";
import { journalDelete } from "../src/commands/journal.js";
import { kbEmbeddings, kbIngestDir } from "../src/commands/kb.js";
import { setMcpUrl } from "../src/mcp-client.js";
import { startFakeMcpServer, type FakeMcpServer } from "./helpers.js";

type Command = (args: string[]) => Promise<unknown>;

interface GuardedCase {
  command: string;
  run: Command;
  tool: string;
  args: string[];
  expected: Record<string, unknown>;
}

const GUARDED: GuardedCase[] = [
  {
    command: "journal-delete",
    run: journalDelete,
    tool: "journal_delete",
    args: ["jrnl_test", "--confirm"],
    expected: { entry_id: "jrnl_test", confirm: true },
  },
  {
    command: "inv-delete-note",
    run: invDeleteNote,
    tool: "investigation_delete_note",
    args: ["note_test", "--confirm"],
    expected: { note_id: "note_test", confirm: true },
  },
  {
    command: "inv-delete-exp",
    run: invDeleteExp,
    tool: "investigation_delete_experiment",
    args: ["exp_test", "--confirm"],
    expected: { experiment_id: "exp_test", confirm: true },
  },
  {
    command: "kb-ingest-dir",
    run: kbIngestDir,
    tool: "kb_ingest_dir",
    args: ["./docs", "--recursive"],
    expected: { dir_path: "./docs", recursive: true },
  },
  {
    command: "kb-embeddings",
    run: kbEmbeddings,
    tool: "kb_backfill_embeddings",
    args: ["--limit", "5"],
    expected: { limit: 5 },
  },
];

describe("--confirm-production", () => {
  let server: FakeMcpServer;

  before(async () => {
    server = await startFakeMcpServer();
    setMcpUrl(server.url);
  });

  after(() => server.close());

  beforeEach(() => {
    server.calls.length = 0;
  });

  for (const c of GUARDED) {
    it(`${c.command}: does not send confirm_production by default`, async () => {
      await c.run(c.args);
      assert.equal(server.calls.length, 1);
      assert.equal(server.calls[0].name, c.tool);
      assert.deepEqual(server.calls[0].arguments, c.expected);
      assert.equal("confirm_production" in server.calls[0].arguments, false);
    });

    it(`${c.command}: sends confirm_production=true only when the flag is given`, async () => {
      await c.run([...c.args, "--confirm-production"]);
      assert.equal(server.calls.length, 1);
      assert.deepEqual(server.calls[0].arguments, { ...c.expected, confirm_production: true });
    });
  }

  it("is parsed as a boolean and never swallows the following positional", async () => {
    await journalDelete(["--confirm-production", "jrnl_test", "--confirm"]);
    assert.deepEqual(server.calls[0].arguments, {
      entry_id: "jrnl_test",
      confirm: true,
      confirm_production: true,
    });
  });

  for (const c of GUARDED) {
    it(`${c.command}: accepts --confirm-production=true`, async () => {
      await c.run([...c.args, "--confirm-production=true"]);
      assert.deepEqual(server.calls[0].arguments, { ...c.expected, confirm_production: true });
    });
  }

  for (const value of ["false", "yes", "1", "TRUE", ""]) {
    it(`--confirm-production=${JSON.stringify(value)} is treated as not given`, async () => {
      await journalDelete(["jrnl_test", "--confirm", `--confirm-production=${value}`]);
      assert.deepEqual(server.calls[0].arguments, { entry_id: "jrnl_test", confirm: true });
    });
  }

  it("does not bypass the --confirm requirement", async () => {
    await assert.rejects(journalDelete(["jrnl_test", "--confirm-production"]), {
      code: "VALIDATION_ERROR",
    });
    assert.equal(server.calls.length, 0);
  });

  it("kb-embeddings --dry-run without the flag stays unguarded", async () => {
    await kbEmbeddings(["--dry-run"]);
    assert.deepEqual(server.calls[0].arguments, { dry_run: true });
  });
});
