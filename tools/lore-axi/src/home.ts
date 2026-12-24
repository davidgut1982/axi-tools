import { getMcpUrl } from "./mcp-client.js";

const HELP = [
  "Run `lore-axi <domain>-<action> <args>` — see `--help` for all commands",
  "Run `lore-axi setup hooks` to install session hooks",
  "Set `LORE_MCP_URL` env var to change server (default: http://192.168.1.21:5555/mcp)",
  "Set `LORE_API_KEY` (or `LORE_AXI_API_KEY`) if the server requires an API key",
];

const DOMAINS = [
  { name: "kb", desc: "Knowledge Base — store, search, and manage entries" },
  { name: "inv", desc: "Investigations — track experiments and notes" },
  { name: "journal", desc: "Journal — daily entries and reflections" },
  { name: "mcp", desc: "MCP Index — scan, search, and rebuild tool index" },
  { name: "search", desc: "Search — local files, transcripts, corpora" },
  { name: "telemetry", desc: "Telemetry — feedback, stats, hard negatives" },
  { name: "config", desc: "Config — snapshot configuration" },
];

export function homeCommand(_args: string[] = []): Record<string, unknown> {
  return {
    bin: "lore-axi",
    description: "CLI interface for the lore MCP knowledge server",
    version: "0.1.0",
    server: getMcpUrl(),
    domains: DOMAINS,
    help: HELP,
  };
}
