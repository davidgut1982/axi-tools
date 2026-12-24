/**
 * Generate manifest.json from the real CLI source so it cannot drift again.
 *
 *   npm run manifest          # rewrite manifest.json
 *   npm run manifest:check    # exit 1 if manifest.json is out of date
 *
 * Command names come from the dispatch table in src/bin/lore-axi.ts (the bin
 * runs the CLI on import, so it is read as text rather than imported).
 * Descriptions, positionals and flags come from COMMAND_HELP in src/help.ts.
 * Generation fails if the two disagree.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { COMMAND_HELP } from "../src/help.js";

export interface ManifestCommand {
  name: string;
  desc: string;
  args: string[];
}

export interface Manifest {
  name: string;
  version: string;
  description: string;
  runtime: string;
  dependencies: string[];
  env: Record<string, string>;
  commands: ManifestCommand[];
  plugin: string;
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const MANIFEST_PATH = join(ROOT, "manifest.json");

/** Commands whose help text has no usable one-line description or flag list. */
const OVERRIDES: Record<string, Omit<ManifestCommand, "name">> = {
  setup: { desc: "Install session-start hooks or show the MCP server URL and API key status", args: ["hooks|config"] },
};

interface PackageJson {
  name: string;
  version: string;
  engines?: { node?: string };
  dependencies?: Record<string, string>;
}

/** Command names registered in the `commands: { ... }` table of the bin entry. */
export function registeredCommands(binSource: string): string[] {
  const start = binSource.indexOf("commands: {");
  if (start === -1) throw new Error("could not find `commands: {` in src/bin/lore-axi.ts");
  const table = binSource.slice(start);
  const names = [...table.matchAll(/^\s{4}(?:"([a-z][a-z0-9-]*)"|([a-z][a-z0-9-]*)):\s/gm)].map(
    (m) => m[1] ?? m[2],
  );
  if (names.length === 0) throw new Error("no commands found in src/bin/lore-axi.ts");
  return names;
}

/** Parse one COMMAND_HELP entry into a manifest command. */
export function commandFromHelp(name: string, help: string): ManifestCommand {
  const override = OVERRIDES[name];
  if (override) return { name, ...override };

  const lines = help.split("\n");
  const usage = lines[0] ?? "";
  const prefix = `lore-axi ${name}`;
  if (!usage.startsWith(prefix)) {
    throw new Error(`help for ${name} must start with "${prefix}", got: ${usage}`);
  }
  const positionals = usage.slice(prefix.length).trim().split(/\s+/).filter(Boolean);

  const desc = lines
    .slice(1)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!desc) throw new Error(`help for ${name} has no description line`);

  const flagsStart = lines.findIndex((l) => l.trim() === "Flags:");
  const flags: string[] = [];
  if (flagsStart !== -1) {
    for (const line of lines.slice(flagsStart + 1)) {
      const m = /^\s+(--[a-z][a-z0-9-]*)/.exec(line);
      if (!m) break;
      flags.push(m[1]);
    }
  }

  return { name, desc: desc.replace(/\.$/, ""), args: [...positionals, ...flags] };
}

export function buildManifest(): Manifest {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as PackageJson;
  const binSource = readFileSync(join(ROOT, "src", "bin", "lore-axi.ts"), "utf8");

  const names = registeredCommands(binSource);
  const missingHelp = names.filter((n) => !(n in COMMAND_HELP));
  const orphanHelp = Object.keys(COMMAND_HELP).filter((n) => !names.includes(n));
  if (missingHelp.length > 0 || orphanHelp.length > 0) {
    throw new Error(
      `commands and help disagree. no help: [${missingHelp.join(", ")}]; help without command: [${orphanHelp.join(", ")}]`,
    );
  }

  return {
    name: pkg.name,
    version: pkg.version,
    description: "Knowledge base, journal, investigations, MCP index, search and telemetry for the lore MCP server",
    runtime: `node ${(pkg.engines?.node ?? ">=18").replace(/^>=\s*/, ">= ")}`,
    dependencies: Object.entries(pkg.dependencies ?? {}).map(([dep, range]) => `${dep}@${range}`),
    env: {
      LORE_MCP_URL: "http://192.168.1.21:5555/mcp",
      LORE_API_KEY: "",
      LORE_AXI_API_KEY: "",
      LORE_API_ENV_FILE: "/etc/lore/api.env",
    },
    commands: names.map((n) => commandFromHelp(n, COMMAND_HELP[n])),
    plugin: "plugin/axi-lore-axi.js",
  };
}

/** Render with one command per line, matching the hand-written manifests in this repo. */
export function renderManifest(manifest: Manifest): string {
  const { commands, plugin, ...rest } = manifest;
  const head = JSON.stringify({ ...rest, commands: [], plugin }, null, 2);
  const body = commands.map((c) => `    ${JSON.stringify(c)}`).join(",\n");
  return `${head.replace('"commands": []', `"commands": [\n${body}\n  ]`)}\n`;
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const rendered = renderManifest(buildManifest());
  if (process.argv.includes("--check")) {
    const current = readFileSync(MANIFEST_PATH, "utf8");
    if (current !== rendered) {
      process.stderr.write("manifest.json is out of date; run `npm run manifest`\n");
      process.exit(1);
    }
    process.stdout.write("manifest.json is up to date\n");
  } else {
    writeFileSync(MANIFEST_PATH, rendered);
    process.stdout.write(`wrote ${MANIFEST_PATH}\n`);
  }
}
