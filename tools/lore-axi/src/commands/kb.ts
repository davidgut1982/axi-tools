import { AxiError } from "axi-sdk-js";
import { callTool, isUnknownArgumentError } from "../mcp-client.js";
import { CONFIRM_PRODUCTION_FLAG, isConfirmed, parseFlags, parseKeyValuePairs, parseListFlag, coerceValue, withConfirmProduction } from "../args.js";

/** kb-add <topic> <title> <content> [flags] */
export async function kbAdd(args: string[]) {
  const { positionals, flags } = parseFlags(args, ["confirm"]);
  const [topic, title, ...contentParts] = positionals;
  if (!topic) throw new AxiError("topic is required", "VALIDATION_ERROR", ["lore-axi kb-add <topic> <title> <content>"]);
  if (!title) throw new AxiError("title is required", "VALIDATION_ERROR", ["lore-axi kb-add <topic> <title> <content>"]);
  const content = contentParts.join(" ");
  if (!content) throw new AxiError("content is required", "VALIDATION_ERROR", ["lore-axi kb-add <topic> <title> <content>"]);

  const params: Record<string, unknown> = { topic, title, content };
  if (flags.tags) params.tags = String(flags.tags).split(",").map(s => s.trim());
  if (flags.author) params.author = String(flags.author);
  if (flags["source-type"]) params.source_type = String(flags["source-type"]);

  return callTool("kb_add", params);
}

/** kb-search <query> [flags] */
export async function kbSearch(args: string[]) {
  const { positionals, flags } = parseFlags(args, ["semantic", "hybrid"]);
  const query = positionals.join(" ").trim();
  if (!query) throw new AxiError("query is required", "VALIDATION_ERROR", ['lore-axi kb-search <query>']);

  const params: Record<string, unknown> = { query };
  if (flags.topic) params.topic = String(flags.topic);
  if (flags.limit) params.top_k = Number(flags.limit);
  if (flags.semantic) params.semantic = true;
  if (flags.hybrid) params.hybrid = true;

  const excludeTopics = parseListFlag(args, "exclude-topics");
  if (!excludeTopics) return callTool("kb_search", params);

  try {
    return await callTool("kb_search", { ...params, exclude_topics: excludeTopics });
  } catch (err) {
    if (!isUnknownArgumentError(err, "exclude_topics")) throw err;
    return searchThenExclude(params, excludeTopics);
  }
}

/** The server's default and maximum top_k for kb_search. */
const DEFAULT_TOP_K = 20;
const MAX_TOP_K = 200;

/**
 * --exclude-topics for a server without `exclude_topics`: over-fetch, drop the
 * excluded topics here, then cut to the requested size. Best effort, since it
 * can return too few hits when excluded topics fill the over-fetched window.
 * The result is marked with `exclude_topics_applied: client`.
 */
async function searchThenExclude(params: Record<string, unknown>, excludeTopics: string[]) {
  const wanted = (params.top_k as number | undefined) ?? DEFAULT_TOP_K;
  // Widening an invalid limit would make it valid, so leave it for the server to reject.
  const topK = Number.isInteger(wanted) && wanted >= 1 ? Math.min(MAX_TOP_K, Math.max(wanted * 3, 30)) : wanted;
  const response = await callTool("kb_search", { ...params, top_k: topK });
  if (typeof response === "string") return response;

  const data = response.data as { results?: Array<{ topic?: string | null }> } | undefined;
  if (!Array.isArray(data?.results)) return response;

  const normalize = (topic: string) => topic.trim().toLowerCase();
  const excluded = new Set(excludeTopics.map(normalize));
  const results = data.results.filter((r) => r.topic == null || !excluded.has(normalize(r.topic))).slice(0, wanted);
  return {
    ...response,
    message: `Found ${results.length} KB entries (topics excluded by lore-axi)`,
    exclude_topics_applied: "client",
    data: { ...data, results, count: results.length },
  };
}

/** kb-get <id> */
export async function kbGet(args: string[]) {
  const id = args[0];
  if (!id) throw new AxiError("kb_id is required", "VALIDATION_ERROR", ["lore-axi kb-get <id>"]);
  return callTool("kb_get", { kb_id: id });
}

/** kb-list [flags] */
export async function kbList(args: string[]) {
  const { flags } = parseFlags(args);
  const params: Record<string, unknown> = {};
  if (flags.topic) params.topic = String(flags.topic);
  if (flags.limit) params.limit = Number(flags.limit);
  return callTool("kb_list", params);
}

/** kb-update <id> [flags] */
export async function kbUpdate(args: string[]) {
  const { positionals, flags } = parseFlags(args);
  const kbId = positionals[0];
  if (!kbId) throw new AxiError("kb_id is required", "VALIDATION_ERROR", ["lore-axi kb-update <id>"]);

  const params: Record<string, unknown> = { kb_id: kbId };
  if (flags.title) params.title = String(flags.title);
  if (flags.content) params.content = String(flags.content);
  if (flags.topic) params.topic = String(flags.topic);
  if (flags.tags) params.tags = String(flags.tags).split(",").map(s => s.trim());

  return callTool("kb_update", params);
}

/** kb-delete <id> [--confirm] */
export async function kbDelete(args: string[]) {
  const { positionals, flags } = parseFlags(args, ["confirm"]);
  const kbId = positionals[0];
  if (!kbId) throw new AxiError("kb_id is required", "VALIDATION_ERROR", ["lore-axi kb-delete <id> --confirm"]);
  if (!isConfirmed(flags.confirm)) throw new AxiError("--confirm is required for deletion", "VALIDATION_ERROR", ["lore-axi kb-delete <id> --confirm"]);

  return callTool("kb_delete", { kb_id: kbId, confirm: true });
}

/** kb-ingest-doc <path> [flags] */
export async function kbIngestDoc(args: string[]) {
  const { positionals, flags } = parseFlags(args);
  const docPath = positionals[0];
  if (!docPath) throw new AxiError("doc_path is required", "VALIDATION_ERROR", ["lore-axi kb-ingest-doc <path>"]);

  const params: Record<string, unknown> = { doc_path: docPath };
  if (flags.strategy) params.strategy = String(flags.strategy);
  if (flags.tags) params.tags = String(flags.tags).split(",").map(s => s.trim());

  return callTool("kb_ingest_doc", params);
}

/** kb-ingest-dir <dir> [flags] */
export async function kbIngestDir(args: string[]) {
  const { positionals, flags } = parseFlags(args, ["recursive", CONFIRM_PRODUCTION_FLAG]);
  const dirPath = positionals[0];
  if (!dirPath) throw new AxiError("dir_path is required", "VALIDATION_ERROR", ["lore-axi kb-ingest-dir <dir>"]);

  const params: Record<string, unknown> = { dir_path: dirPath };
  if (flags.pattern) params.pattern = String(flags.pattern);
  if (flags.strategy) params.strategy = String(flags.strategy);
  if (flags.recursive) params.recursive = true;
  if (flags["exclude-patterns"]) params.exclude_patterns = String(flags["exclude-patterns"]).split(",").map(s => s.trim());

  return callTool("kb_ingest_dir", withConfirmProduction(params, flags));
}

/** kb-sync [--dir path] */
export async function kbSync(args: string[]) {
  const { flags } = parseFlags(args);
  const params: Record<string, unknown> = {};
  if (flags.dir) params.dir_path = String(flags.dir);
  return callTool("kb_sync_status", params);
}

/** kb-embeddings [flags] */
export async function kbEmbeddings(args: string[]) {
  const { flags } = parseFlags(args, ["dry-run", CONFIRM_PRODUCTION_FLAG]);
  const params: Record<string, unknown> = {};
  if (flags["batch-size"]) params.batch_size = Number(flags["batch-size"]);
  if (flags.limit) params.limit = Number(flags.limit);
  if (flags["dry-run"]) params.dry_run = true;
  return callTool("kb_backfill_embeddings", withConfirmProduction(params, flags));
}

/** kb-embedding-status */
export async function kbEmbeddingStatus(_args: string[]) {
  return callTool("kb_embedding_status", {});
}
