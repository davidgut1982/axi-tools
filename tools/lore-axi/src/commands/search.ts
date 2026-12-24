import { AxiError } from "axi-sdk-js";
import { callTool } from "../mcp-client.js";
import { parseFlags } from "../args.js";

/** search-local <query> [flags] */
export async function searchLocal(args: string[]) {
  const { positionals, flags } = parseFlags(args);
  const query = positionals.join(" ").trim();
  if (!query) throw new AxiError("query is required", "VALIDATION_ERROR", ["lore-axi search-local <query>"]);
  const params: Record<string, unknown> = { query };
  if (flags.paths) params.paths = String(flags.paths).split(",").map(s => s.trim());
  if (flags["file-types"]) params.file_types = String(flags["file-types"]).split(",").map(s => s.trim());
  return callTool("search_local", params);
}

/** search-corpora <query> [flags] */
export async function searchCorpora(args: string[]) {
  const { positionals, flags } = parseFlags(args);
  const query = positionals.join(" ").trim();
  if (!query) throw new AxiError("query is required", "VALIDATION_ERROR", ["lore-axi search-corpora <query>"]);
  const params: Record<string, unknown> = { query };
  if (flags["corpus-ids"]) params.corpus_ids = String(flags["corpus-ids"]).split(",").map(s => s.trim());
  return callTool("search_corpora", params);
}

/** search-transcripts <query> [flags] */
export async function searchTranscripts(args: string[]) {
  const { positionals, flags } = parseFlags(args);
  const query = positionals.join(" ").trim();
  if (!query) throw new AxiError("query is required", "VALIDATION_ERROR", ["lore-axi search-transcripts <query>"]);
  const params: Record<string, unknown> = { query };
  if (flags.speaker) params.speaker = String(flags.speaker);
  return callTool("search_transcripts", params);
}

/** search-multi <query> */
export async function searchMulti(args: string[]) {
  const query = args.join(" ").trim();
  if (!query) throw new AxiError("query is required", "VALIDATION_ERROR", ["lore-axi search-multi <query>"]);
  return callTool("multi_search", { query });
}

/** search-cluster <results-json> */
export async function searchCluster(args: string[]) {
  const jsonStr = args.join(" ");
  if (!jsonStr) throw new AxiError("results JSON is required", "VALIDATION_ERROR", ["lore-axi search-cluster '<json>'"]);

  let results: unknown;
  try {
    results = JSON.parse(jsonStr);
  } catch {
    throw new AxiError("invalid JSON", "VALIDATION_ERROR", ["lore-axi search-cluster '<valid-json-array>'"]);
  }

  if (!Array.isArray(results)) {
    throw new AxiError("results must be a JSON array", "VALIDATION_ERROR", ["lore-axi search-cluster '<json-array>'"]);
  }

  return callTool("cluster_results", { results });
}

/** search-dedup <results-json> [--threshold 0.9] */
export async function searchDedup(args: string[]) {
  const { positionals, flags } = parseFlags(args);
  const jsonStr = positionals.join(" ");
  if (!jsonStr) throw new AxiError("results JSON is required", "VALIDATION_ERROR", ["lore-axi search-dedup '<json>'"]);
  let results: unknown;
  try {
    results = JSON.parse(jsonStr);
  } catch {
    throw new AxiError("invalid JSON", "VALIDATION_ERROR", ["lore-axi search-dedup '<valid-json-array>'"]);
  }
  if (!Array.isArray(results)) {
    throw new AxiError("results must be a JSON array", "VALIDATION_ERROR", ["lore-axi search-dedup '<json-array>'"]);
  }
  const params: Record<string, unknown> = { results };
  if (flags.threshold) params.threshold = Number(flags.threshold);
  return callTool("deduplicate_results", params);
}
