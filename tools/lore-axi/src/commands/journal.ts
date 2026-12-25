import { AxiError } from "axi-sdk-js";
import { callTool } from "../mcp-client.js";
import { CONFIRM_PRODUCTION_FLAG, isConfirmed, parseFlags, withConfirmProduction } from "../args.js";

const VALID_TYPES = ["daily", "milestone", "reflection", "idea"];

/** journal-append <type> <content> [flags] */
export async function journalAppend(args: string[]) {
  const { positionals, flags } = parseFlags(args);
  const [entryType, ...contentParts] = positionals;
  if (!entryType) throw new AxiError("entry_type is required", "VALIDATION_ERROR", ["lore-axi journal-append <type> <content>"]);
  if (!VALID_TYPES.includes(entryType)) {
    throw new AxiError(`invalid type: ${entryType}`, "VALIDATION_ERROR", [`Valid types: ${VALID_TYPES.join(", ")}`]);
  }
  const content = contentParts.join(" ");
  if (!content) throw new AxiError("content is required", "VALIDATION_ERROR", ["lore-axi journal-append <type> <content>"]);

  const params: Record<string, unknown> = { entry_type: entryType, content };
  if (flags.tags) params.tags = String(flags.tags).split(",").map(s => s.trim());
  return callTool("journal_append", params);
}

/** journal-list [--limit 20] */
export async function journalList(args: string[]) {
  const { flags } = parseFlags(args);
  const params: Record<string, unknown> = {};
  if (flags.limit) params.limit = Number(flags.limit);
  return callTool("journal_list", params);
}

/** journal-get <entry-id> */
export async function journalGet(args: string[]) {
  const entryId = args[0];
  if (!entryId) throw new AxiError("entry_id is required", "VALIDATION_ERROR", ["lore-axi journal-get <entry-id>"]);
  return callTool("journal_get", { entry_id: entryId });
}

/** journal-search <query> [flags] */
export async function journalSearch(args: string[]) {
  const { positionals, flags } = parseFlags(args);
  const query = positionals.join(" ").trim();
  if (!query) throw new AxiError("query is required", "VALIDATION_ERROR", ["lore-axi journal-search <query>"]);

  const params: Record<string, unknown> = { query };
  if (flags.limit) params.limit = Number(flags.limit);
  if (flags.type) params.entry_type = String(flags.type);
  return callTool("journal_search", params);
}

/** journal-delete <entry-id> [--confirm] [--confirm-production] */
export async function journalDelete(args: string[]) {
  const { positionals, flags } = parseFlags(args, ["confirm", CONFIRM_PRODUCTION_FLAG]);
  const entryId = positionals[0];
  if (!entryId) throw new AxiError("entry_id is required", "VALIDATION_ERROR", ["lore-axi journal-delete <entry-id> --confirm"]);
  if (!isConfirmed(flags.confirm)) throw new AxiError("--confirm is required for deletion", "VALIDATION_ERROR", ["lore-axi journal-delete <entry-id> --confirm"]);
  return callTool("journal_delete", withConfirmProduction({ entry_id: entryId, confirm: true }, flags));
}
