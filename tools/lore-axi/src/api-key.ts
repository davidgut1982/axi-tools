import { readFileSync } from "node:fs";
import { AxiError } from "axi-sdk-js";

/**
 * Lore API key resolution.
 *
 * Precedence: LORE_AXI_API_KEY > LORE_API_KEY. Each variable may hold a
 * comma-separated list (the server's LORE_API_KEY format); the client sends
 * only the first entry, trimmed, matching the kb script and the Hermes plugin.
 * A variable that is unset, empty, or whose first entry is empty counts as unset.
 * With neither set, LORE_API_KEY is read from an env file, see keyFromFile().
 *
 * The key value must never reach error messages, help output or logs. Callers
 * only ever display `source` (the variable name or file path).
 */
export const API_KEY_ENV_VARS = ["LORE_AXI_API_KEY", "LORE_API_KEY"] as const;

export const DEFAULT_MCP_URL = "http://192.168.1.21:5555/mcp";
const DEFAULT_ENV_FILE = "/etc/lore/api.env";

export interface ApiKey {
  readonly value: string;
  readonly source: string;
  /** Set when the key came from the env file, which is bound to one URL. */
  readonly fromFile?: true;
}

/** RFC 9110 field-value characters: visible ASCII, space and tab. Anything else makes fetch() throw with the value in the message. */
const HEADER_SAFE = /^[\x20-\x7e\t]+$/;

/** `url` is where the key will be sent; without it the env file is not consulted. */
export function resolveApiKey(env: NodeJS.ProcessEnv = process.env, url?: string): ApiKey | undefined {
  for (const source of API_KEY_ENV_VARS) {
    const key = parseKey(env[source], source);
    if (key) return key;
  }
  return url === undefined ? undefined : keyFromFile(env["LORE_API_ENV_FILE"] || DEFAULT_ENV_FILE, url);
}

function parseKey(raw: string | undefined, source: string): ApiKey | undefined {
  const value = (raw ?? "").split(",")[0].trim();
  if (value.length === 0) return undefined;
  if (!HEADER_SAFE.test(value)) {
    throw new AxiError(`${source} contains characters that are not allowed in an HTTP header`, "INVALID_API_KEY", [
      `Check the value of ${source}; it must be printable ASCII`,
    ]);
  }
  return { value, source };
}

/** `[export ]NAME=value` with optional matching quotes and trailing comment. Other lines are ignored. */
const ENV_LINE =
  /^\s*(?:export\s+)?(LORE_API_KEY|LORE_MCP_URL)=(?:\s*"([^"]*)"|\s*'([^']*)'|((?!\s*["']).*?))\s*(?:\s#.*)?$/;

/** Raw LORE_API_KEY values read from env files, so redactSecrets() covers them too. */
const fileKeys = new Set<string>();
const warned = new Set<string>();

/** One stderr line per problem per run; stdout stays machine-readable. */
function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  process.stderr.write(`lore-axi: warning: ${message}\n`);
}

/**
 * The key from the env file, for processes whose environment has none (cron,
 * systemd). The file is parsed, never executed. Its key is only released when
 * `url` is exactly the built-in default or the LORE_MCP_URL named in the same
 * file, so a LORE_MCP_URL in the environment cannot send it elsewhere.
 */
function keyFromFile(path: string, url: string): ApiKey | undefined {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") warnOnce(`cannot read ${path}; no API key sent`);
    return undefined;
  }
  const vars: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = ENV_LINE.exec(line);
    if (m) vars[m[1]] = (m[2] ?? m[3] ?? m[4]).trim();
  }
  const raw = vars["LORE_API_KEY"];
  if (!raw) return undefined;
  fileKeys.add(raw);
  if (url !== DEFAULT_MCP_URL && url !== vars["LORE_MCP_URL"]) {
    warnOnce(`key in ${path} not sent: the URL is not the default or that file's LORE_MCP_URL`);
    return undefined;
  }
  const key = parseKey(raw, path);
  return key && { ...key, fromFile: true };
}

export const REDACTED = "[redacted]";

/**
 * Replace every configured key in `text` with "[redacted]". This covers all
 * comma-separated entries of both variables and the env file, not only the one that is sent,
 * plus their URL-encoded forms. It never throws (a header-unsafe key still
 * gets redacted), so it is safe to call from error constructors.
 */
export function redactSecrets(text: string, env: NodeJS.ProcessEnv = process.env): string {
  const secrets = new Set<string>();
  for (const raw of [...API_KEY_ENV_VARS.map((name) => env[name] ?? ""), ...fileKeys]) {
    for (const entry of raw.split(",")) {
      const value = entry.trim();
      if (value.length === 0) continue;
      secrets.add(value);
      secrets.add(encodeURIComponent(value));
    }
  }
  // Longest first, so a key that contains a shorter key is replaced whole.
  let out = text;
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
    out = out.split(secret).join(REDACTED);
  }
  return out;
}

/** Status line for `setup config`: never the value. */
export function describeApiKey(key: ApiKey | undefined): Record<string, string> {
  return key ? { api_key: "set", api_key_source: key.source } : { api_key: "not set" };
}

/** Help lines for an HTTP 403: the key was accepted as a key but is not allowed to do this. */
export function forbiddenHelp(key: ApiKey | undefined): string[] {
  return [
    key ? `The API key from ${key.source} is not allowed to make this request` : "No API key was sent",
    "Check the key's permissions on the Lore server",
  ];
}

/** Help lines for an HTTP 401 from the server. Names the variable or file, never the value. */
export function unauthorizedHelp(key: ApiKey | undefined): string[] {
  if (!key) {
    return ["No API key was sent", "Set LORE_API_KEY to a valid Lore API key"];
  }
  return [
    `The API key from ${key.source} was rejected`,
    "Set LORE_API_KEY to a valid Lore API key (LORE_AXI_API_KEY overrides it)",
  ];
}
