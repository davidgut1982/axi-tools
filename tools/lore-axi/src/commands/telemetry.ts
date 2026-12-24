import { AxiError } from "axi-sdk-js";
import { callTool } from "../mcp-client.js";
import { parseFlags } from "../args.js";

/** telemetry-feedback <query-id> [flags] */
export async function telemetryFeedback(args: string[]) {
  const { positionals, flags } = parseFlags(args, ["requery"]);
  const queryId = positionals[0];
  if (!queryId) throw new AxiError("query_id is required", "VALIDATION_ERROR", ["lore-axi telemetry-feedback <query-id>"]);

  const params: Record<string, unknown> = { query_id: queryId };
  if (flags.score) params.user_feedback_score = Number(flags.score);
  if (flags.notes) params.notes = String(flags.notes);
  if (flags.requery) params.required_requery = true;
  return callTool("log_retrieval_feedback", params);
}

/** telemetry-stats [flags] */
export async function telemetryStats(args: string[]) {
  const { flags } = parseFlags(args);
  const params: Record<string, unknown> = {};
  if (flags["session-id"]) params.session_id = String(flags["session-id"]);
  if (flags.topic) params.topic = String(flags.topic);
  return callTool("get_telemetry_stats", params);
}

/** telemetry-hard-negatives [flags] */
export async function telemetryHardNegatives(args: string[]) {
  const { flags } = parseFlags(args);
  const params: Record<string, unknown> = {};
  if (flags["signal-type"]) params.signal_type = String(flags["signal-type"]);
  if (flags.limit) params.limit = Number(flags.limit);
  return callTool("get_hard_negatives", params);
}

/** telemetry-backfill-embeddings [flags] */
export async function telemetryBackfillEmbeddings(args: string[]) {
  const { flags } = parseFlags(args, ["dry-run"]);
  const params: Record<string, unknown> = {};
  if (flags["batch-size"]) params.batch_size = Number(flags["batch-size"]);
  if (flags.limit) params.limit = Number(flags.limit);
  if (flags["dry-run"]) params.dry_run = true;
  return callTool("backfill_query_embeddings", params);
}

/** telemetry-refresh-hard-negatives [flags] */
export async function telemetryRefreshHardNegatives(args: string[]) {
  const { flags } = parseFlags(args, ["dry-run"]);
  const params: Record<string, unknown> = {};
  if (flags.since) params.since = String(flags.since);
  if (flags["dry-run"]) params.dry_run = true;
  return callTool("refresh_hard_negatives", params);
}

/** telemetry-get-hard-negatives [flags] */
export async function telemetryGetHardNegatives(args: string[]) {
  const { positionals, flags } = parseFlags(args);
  const params: Record<string, unknown> = {};
  if (flags["signal-type"]) params.signal_type = String(flags["signal-type"]);
  if (flags.limit) params.limit = Number(flags.limit);
  if (flags["doc-id"]) params.doc_id = String(flags["doc-id"]);
  if (flags["query-text"]) params.query_text_like = String(flags["query-text"]);
  return callTool("get_hard_negatives", params);
}
