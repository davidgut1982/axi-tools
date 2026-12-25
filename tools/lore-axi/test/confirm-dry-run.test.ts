import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { invDeleteExp, invDeleteNote } from "../src/commands/investigation.js";
import { journalAppend, journalDelete } from "../src/commands/journal.js";
import { kbAdd, kbDelete, kbEmbeddings, kbUpdate } from "../src/commands/kb.js";
import { setMcpUrl } from "../src/mcp-client.js";
import { startFakeMcpServer, type FakeMcpServer } from "./helpers.js";

let server: FakeMcpServer;
beforeEach(async () => {
  server = await startFakeMcpServer();
  setMcpUrl(server.url);
});
afterEach(() => server.close());

describe("--confirm on delete commands", () => {
  for (const run of [kbDelete, journalDelete, invDeleteNote, invDeleteExp]) {
    for (const value of ["false", "no", "0", ""]) {
      it(`${run.name}: --confirm=${JSON.stringify(value)} deletes nothing`, async () => {
        await assert.rejects(run(["id_1", `--confirm=${value}`]), { code: "VALIDATION_ERROR" });
        assert.equal(server.calls.length, 0);
      });
    }

    it(`${run.name}: --confirm and --confirm=true delete`, async () => {
      await run(["id_1", "--confirm"]);
      await run(["id_1", "--confirm=true"]);
      assert.deepEqual(server.calls.map((c) => c.arguments.confirm), [true, true]);
    });
  }
});

describe("--dry-run on commands without one", () => {
  const writes = { kbAdd: [kbAdd, "t", "title", "text"], kbUpdate: [kbUpdate, "kb_1", "--content", "x"], journalAppend: [journalAppend, "daily", "x"] } as const;
  for (const [name, [run, ...args]] of Object.entries(writes)) {
    for (const given of [[...args, "--dry-run"], ["--dry-run", ...args], [...args, "--dry-run=true"]]) {
      it(`${name} ${given.join(" ")} writes nothing`, async () => {
        await assert.rejects(run(given), { code: "VALIDATION_ERROR", message: /no --dry-run/ });
        assert.equal(server.calls.length, 0);
      });
    }
  }

  it("still works where it exists, and as text", async () => {
    await kbEmbeddings(["--dry-run"]);
    await kbAdd(["t", "title", "--", "--dry-run"]);
    assert.deepEqual(server.calls.map((c) => c.arguments), [{ dry_run: true }, { topic: "t", title: "title", content: "--dry-run" }]);
  });
});
