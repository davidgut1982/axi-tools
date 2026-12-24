import { AxiError } from "axi-sdk-js";
import { callTool } from "../mcp-client.js";
import { parseFlags, parseKeyValuePairs, coerceValue } from "../args.js";

/** config-snapshot <name> [key=value...] */
export async function configSnapshot(args: string[]) {
  const { positionals, flags } = parseFlags(args);
  const configName = positionals[0];
  if (!configName) throw new AxiError("config_name is required", "VALIDATION_ERROR", ["lore-axi config-snapshot <name>"]);

  // Build config data from remaining positionals (key=value pairs)
  const configData: Record<string, unknown> = {};
  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      configData[arg.slice(0, eq)] = coerceValue(arg.slice(eq + 1));
    }
  }

  return callTool("snapshot_config", { config_name: configName, config_data: configData });
}
