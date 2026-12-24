import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

// `npm test` runs `npm run build` first (pretest), so dist/ reflects the current source.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST_ENTRY = join(ROOT, "dist", "bin", "lore-axi.js");
const LAUNCHER = join(ROOT, "bin", "lore-axi");
const VERSION = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }).version;
const run = promisify(execFile);

describe("build output", () => {
  const linkDir = mkdtempSync(join(tmpdir(), "lore-axi-link-"));
  after(() => rmSync(linkDir, { recursive: true, force: true }));

  it("dist/bin/lore-axi.js is executable after build (postbuild chmod)", () => {
    const mode = statSync(DIST_ENTRY).mode & 0o777;
    assert.equal(mode & 0o111, 0o111, `mode is ${mode.toString(8)}`);
  });

  it("bin/lore-axi launcher is executable", () => {
    assert.equal(statSync(LAUNCHER).mode & 0o111, 0o111);
  });

  for (const [label, target] of [
    ["dist entry", DIST_ENTRY],
    ["bin/lore-axi launcher", LAUNCHER],
  ] as const) {
    it(`runs through a symlink to the ${label} without node on the command line`, async () => {
      const link = join(linkDir, `lore-axi-${label.replace(/\W+/g, "-")}`);
      symlinkSync(target, link);
      const { stdout } = await run(link, ["--version"]);
      assert.equal(stdout.trim(), VERSION);
    });
  }
});
