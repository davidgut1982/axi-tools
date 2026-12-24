import { AxiError } from "axi-sdk-js";

/**
 * Lore API key resolution.
 *
 * Precedence: LORE_AXI_API_KEY > LORE_API_KEY. Each variable may hold a
 * comma-separated list (the server's LORE_API_KEY format); the client sends
 * only the first entry, trimmed, matching the kb script and the Hermes plugin.
 * A variable that is unset, empty, or whose first entry is empty counts as unset.
 *
 * The key value must never reach error messages, help output or logs. Callers
 * only ever display `source` (the variable name).
 */
export const API_KEY_ENV_VARS = ["LORE_AXI_API_KEY", "LORE_API_KEY"] as const;

export type ApiKeyEnvVar = (typeof API_KEY_ENV_VARS)[number];

export interface ApiKey {
  readonly value: string;
  readonly source: ApiKeyEnvVar;
}

/** RFC 9110 field-value characters: visible ASCII, space and tab. Anything else makes fetch() throw with the value in the message. */
const HEADER_SAFE = /^[\x20-\x7e\t]+$/;

export function resolveApiKey(env: NodeJS.ProcessEnv = process.env): ApiKey | undefined {
  for (const source of API_KEY_ENV_VARS) {
    const value = (env[source] ?? "").split(",")[0].trim();
    if (value.length === 0) continue;
    if (!HEADER_SAFE.test(value)) {
      throw new AxiError(`${source} contains characters that are not allowed in an HTTP header`, "INVALID_API_KEY", [
        `Check the value of ${source}; it must be printable ASCII`,
      ]);
    }
    return { value, source };
  }
  return undefined;
}

/** Status line for `setup config`: never the value. */
export function describeApiKey(key: ApiKey | undefined): Record<string, string> {
  return key ? { api_key: "set", api_key_source: key.source } : { api_key: "not set" };
}

/** Help lines for an HTTP 401 from the server. Names the variable, never the value. */
export function unauthorizedHelp(key: ApiKey | undefined): string[] {
  if (!key) {
    return ["No API key was sent", "Set LORE_API_KEY to a valid Lore API key"];
  }
  return [
    `The API key from ${key.source} was rejected`,
    "Set LORE_API_KEY to a valid Lore API key (LORE_AXI_API_KEY overrides it)",
  ];
}
