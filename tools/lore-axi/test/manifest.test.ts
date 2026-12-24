import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { buildManifest, MANIFEST_PATH, renderManifest } from "../scripts/gen-manifest.js";

describe("manifest.json", () => {
  it("is in sync with the CLI source (run `npm run manifest` to regenerate)", () => {
    assert.equal(readFileSync(MANIFEST_PATH, "utf8"), renderManifest(buildManifest()));
  });

  it("documents the real kb-add signature and the new flag", () => {
    const { commands, version } = buildManifest();
    const byName = new Map(commands.map((c) => [c.name, c]));
    assert.equal(version, "0.1.0");
    assert.deepEqual(byName.get("kb-add")?.args.slice(0, 3), ["<topic>", "<title>", "<content>"]);
    assert.equal(byName.has("jrnl-today"), false);
    for (const name of ["journal-delete", "inv-delete-note", "inv-delete-exp", "kb-ingest-dir", "kb-embeddings"]) {
      assert.ok(byName.get(name)?.args.includes("--confirm-production"), name);
    }
  });
});
