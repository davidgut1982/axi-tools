import { AxiError } from "axi-sdk-js";
import { callTool } from "../mcp-client.js";
import { CONFIRM_PRODUCTION_FLAG, isConfirmed, parseFlags, withConfirmProduction } from "../args.js";

/** inv-add <topic> <title> <content> [flags] */
export async function invAdd(args: string[]) {
  const { positionals, flags } = parseFlags(args);
  const [topic, title, ...contentParts] = positionals;
  if (!topic) throw new AxiError("topic is required", "VALIDATION_ERROR", ["lore-axi inv-add <topic> <title> <content>"]);
  if (!title) throw new AxiError("title is required", "VALIDATION_ERROR", ["lore-axi inv-add <topic> <title> <content>"]);
  const content = contentParts.join(" ");
  if (!content) throw new AxiError("content is required", "VALIDATION_ERROR", ["lore-axi inv-add <topic> <title> <content>"]);

  const params: Record<string, unknown> = { topic, title, content };
  if (flags.tags) params.tags = String(flags.tags).split(",").map(s => s.trim());
  return callTool("investigation_add", params);
}

/** inv-list [--topic topic] */
export async function invList(args: string[]) {
  const { flags } = parseFlags(args);
  const params: Record<string, unknown> = {};
  if (flags.topic) params.topic = String(flags.topic);
  return callTool("investigation_list", params);
}

/** inv-get <note-id> */
export async function invGet(args: string[]) {
  const noteId = args[0];
  if (!noteId) throw new AxiError("note_id is required", "VALIDATION_ERROR", ["lore-axi inv-get <note-id>"]);
  return callTool("investigation_get", { note_id: noteId });
}

/** inv-log-exp <title> [flags] */
export async function invLogExp(args: string[]) {
  const { positionals, flags } = parseFlags(args);
  const title = positionals.join(" ").trim();
  if (!title) throw new AxiError("title is required", "VALIDATION_ERROR", ["lore-axi inv-log-exp <title>"]);

  const params: Record<string, unknown> = { title };
  if (flags.hypothesis) params.hypothesis = String(flags.hypothesis);
  if (flags.methodology) params.methodology = String(flags.methodology);
  if (flags.results) {
    try {
      params.results = JSON.parse(String(flags.results));
    } catch {
      throw new AxiError("--results must be valid JSON", "VALIDATION_ERROR", ["lore-axi inv-log-exp <title> --results '{\"key\":\"value\"}'"]);
    }
  }
  if (flags.conclusion) params.conclusion = String(flags.conclusion);
  return callTool("investigation_log_experiment", params);
}

/** inv-delete-note <note-id> [--confirm] [--confirm-production] */
export async function invDeleteNote(args: string[]) {
  const { positionals, flags } = parseFlags(args, ["confirm", CONFIRM_PRODUCTION_FLAG]);
  const noteId = positionals[0];
  if (!noteId) throw new AxiError("note_id is required", "VALIDATION_ERROR", ["lore-axi inv-delete-note <note-id> --confirm"]);
  if (!isConfirmed(flags.confirm)) throw new AxiError("--confirm is required for deletion", "VALIDATION_ERROR", ["lore-axi inv-delete-note <note-id> --confirm"]);
  return callTool("investigation_delete_note", withConfirmProduction({ note_id: noteId, confirm: true }, flags));
}

/** inv-delete-exp <experiment-id> [--confirm] [--confirm-production] */
export async function invDeleteExp(args: string[]) {
  const { positionals, flags } = parseFlags(args, ["confirm", CONFIRM_PRODUCTION_FLAG]);
  const expId = positionals[0];
  if (!expId) throw new AxiError("experiment_id is required", "VALIDATION_ERROR", ["lore-axi inv-delete-exp <experiment-id> --confirm"]);
  if (!isConfirmed(flags.confirm)) throw new AxiError("--confirm is required for deletion", "VALIDATION_ERROR", ["lore-axi inv-delete-exp <experiment-id> --confirm"]);
  return callTool("investigation_delete_experiment", withConfirmProduction({ experiment_id: expId, confirm: true }, flags));
}

/** inv-list-exp */
export async function invListExp(_args: string[]) {
  return callTool("investigation_list_experiments", {});
}
