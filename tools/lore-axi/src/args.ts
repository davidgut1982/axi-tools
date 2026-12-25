import { AxiError } from "axi-sdk-js";

/** `--name` or `--name=...`. Text such as "---\ntitle: x" or "-- note" is not a flag. */
const FLAG = /^--[a-z][\w-]*(=|$)/i;

/**
 * Minimal flag parser for AXI commands.
 * Supports `--key value`, `--key=value`, and boolean `--flag`.
 * Names in `booleans` are always treated as boolean even when followed by a non-flag token.
 * Any other flag needs a value and throws without one: a stand-in value would be
 * stored as real text. `--dry-run` throws unless it is in `booleans`: ignoring it
 * would do the real thing. After a bare `--`, everything is a positional.
 * Everything else is a positional.
 */
export function parseFlags(args: string[], booleans: string[] = []) {
  const positionals: string[] = [];
  const flags: Record<string, string | true> = {};

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === "--") {
      positionals.push(...args.slice(i + 1));
      break;
    }
    if (!FLAG.test(token)) {
      positionals.push(token);
      continue;
    }

    const body = token.slice(2);
    const eq = body.indexOf("=");
    if (/^dry-run(=|$)/.test(body) && !booleans.includes("dry-run")) {
      throw new AxiError("this command has no --dry-run; nothing was sent", "VALIDATION_ERROR", ["Run it without --dry-run to do it for real"]);
    }
    if (eq !== -1) {
      flags[body.slice(0, eq)] = body.slice(eq + 1);
      continue;
    }

    // Commands without a production guard have always accepted and ignored this one.
    if (booleans.includes(body) || body === CONFIRM_PRODUCTION_FLAG) {
      flags[body] = true;
      continue;
    }

    const next = args[i + 1];
    if (next === undefined || next === "--" || FLAG.test(next)) {
      throw new AxiError(`${token} needs a value`, "VALIDATION_ERROR", [
        `If the value itself looks like a flag, write ${token}=<value>`,
      ]);
    }
    flags[body] = next;
    i++;
  }

  return { positionals, flags };
}

/** True for `--flag` and `--flag=true`. Any other value, including `=false`, counts as not given. */
export function isConfirmed(value: string | true | undefined): boolean {
  return value === true || value === "true";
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
  if (isConfirmed(flags[CONFIRM_PRODUCTION_FLAG])) params.confirm_production = true;
  return params;
}

/**
 * Collect a list flag that may be repeated and/or comma-separated:
 * `--name a --name b,c` and `--name=a,b,c` both give ["a", "b", "c"].
 * Returns undefined when the flag is absent. parseFlags keeps only the last
 * occurrence of a flag, so lists read `args` directly. Throws when an
 * occurrence has no usable value: ignoring it would silently drop a filter.
 */
export function parseListFlag(args: string[], name: string): string[] | undefined {
  const flag = `--${name}`;
  const values: string[] = [];
  let given = false;

  for (let i = 0; i < args.length; i++) {
    let raw: string | undefined;
    if (args[i] === flag) raw = args[i + 1]?.startsWith("--") ? undefined : args[i + 1];
    else if (args[i].startsWith(`${flag}=`)) raw = args[i].slice(flag.length + 1);
    else continue;

    given = true;
    const items = (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (items.length === 0) {
      throw new AxiError(`${flag} needs a value`, "VALIDATION_ERROR", [`${flag} <a,b,...> (repeatable)`]);
    }
    values.push(...items);
  }

  return given ? [...new Set(values)] : undefined;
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
