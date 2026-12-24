/**
 * Minimal flag parser for AXI commands.
 * Supports `--key value`, `--key=value`, and boolean `--flag`.
 * Names in `booleans` are always treated as boolean even when followed by a non-flag token.
 * Everything else is a positional.
 */
export function parseFlags(args: string[], booleans: string[] = []) {
  const positionals: string[] = [];
  const flags: Record<string, string | true> = {};

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }

    const body = token.slice(2);
    const eq = body.indexOf("=");
    if (eq !== -1) {
      flags[body.slice(0, eq)] = body.slice(eq + 1);
      continue;
    }

    const next = args[i + 1];
    if (next !== undefined && !next.startsWith("--") && !booleans.includes(body)) {
      flags[body] = next;
      i++;
    } else {
      flags[body] = true;
    }
  }

  return { positionals, flags };
}

/**
 * Boolean flag acknowledging a destructive/bulk operation against a server
 * running with LORE_ENV=production. Register it in `parseFlags` booleans so it
 * never swallows the following positional.
 */
export const CONFIRM_PRODUCTION_FLAG = "confirm-production";

/**
 * Add `confirm_production: true` to tool params only when `--confirm-production`
 * (or `--confirm-production=true`) was given. Any other value, including
 * `=false`, is treated as absent. Never sent by default, so the server's
 * production guard stays in force.
 */
export function withConfirmProduction(
  params: Record<string, unknown>,
  flags: Record<string, string | true>,
): Record<string, unknown> {
  const value = flags[CONFIRM_PRODUCTION_FLAG];
  if (value === true || value === "true") params.confirm_production = true;
  return params;
}

/** Parse a `--limit` flag into a clamped positive integer. */
export function parseLimit(
  value: unknown,
  fallback: number,
  max: number,
): number {
  if (typeof value !== "string") return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

/** Convert args to a key=value record (for MCP tool arguments). */
export function parseKeyValuePairs(args: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const arg of args) {
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      result[arg.slice(0, eq)] = arg.slice(eq + 1);
    }
  }
  return result;
}

/** Convert a string value to boolean, number, or keep as string. */
export function coerceValue(value: string): string | number | boolean {
  if (value === "true") return true;
  if (value === "false") return false;
  if (value === "null") return "null";
  const num = Number(value);
  if (String(num) === value && Number.isFinite(num)) return num;
  return value;
}

/** Collapse all runs of whitespace into single spaces. */
export function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Collapse then hard-truncate a single-line value. */
export function truncateLine(text: string, max: number): string {
  const line = collapseWhitespace(text);
  if (line.length <= max) return line;
  return `${line.slice(0, max).trimEnd()} …`;
}
