# lore-axi

CLI for the lore MCP knowledge server: knowledge base, journal, investigations, MCP index, search and telemetry. Output is TOON. Built on [`axi-sdk-js`](https://www.npmjs.com/package/axi-sdk-js).

Unlike most tools in this repo, lore-axi is a TypeScript project with a build step. `src/` is the source of truth. `dist/` is build output and is gitignored.

## Build and run

```shell
cd tools/lore-axi
npm ci
npm run build                  # tsc -> dist/
node dist/bin/lore-axi.js --help
./bin/lore-axi --help          # launcher that imports dist/
```

`npm run build` also marks `dist/bin/lore-axi.js` executable (a `postbuild` step). tsc emits it as mode 644, so without that step running it directly, or through a symlink, fails with `Permission denied` (exit 126).

### Installing on a host

Symlink the committed launcher, not a file under `dist/`:

```shell
ln -sf "$PWD/tools/lore-axi/bin/lore-axi" /usr/local/bin/lore-axi
```

`bin/lore-axi` is tracked and executable in git, and it resolves `dist/` relative to its real path, so the symlink keeps working across rebuilds. Run `npm ci && npm run build` in `tools/lore-axi` after each update.

Server URL: `LORE_MCP_URL`, default `http://192.168.1.21:5555/mcp`. `lore-axi setup config` shows the URL in use.

## API key

When the Lore server has API key auth turned on, set a key and lore-axi sends `Authorization: Bearer <key>` on every MCP request:

| Variable | Precedence | Notes |
|----------|------------|-------|
| `LORE_AXI_API_KEY` | 1 (wins) | Override for this CLI only |
| `LORE_API_KEY` | 2 | The same variable the kb script and the Hermes plugin read |
| `LORE_API_KEY` in `/etc/lore/api.env` | 3 | Read only when neither variable is set; see below |
| none of these | n/a | No `Authorization` header is sent (unchanged behavior) |

Either variable may hold a comma-separated list, the same format as the server's `LORE_API_KEY`. lore-axi sends only the first entry, trimmed. A variable that is empty, or whose first entry is empty after trimming, counts as unset and falls through to the next one. For example, `LORE_AXI_API_KEY=" ,x"` is ignored (the `x` is not used) and `LORE_API_KEY` applies. A key containing characters that are not allowed in an HTTP header fails with `INVALID_API_KEY` before any request is made.

### Key file

Cron jobs, systemd units and shells that don't source `/etc/lore/api.env` still get the key: lore-axi reads the file itself. `LORE_API_ENV_FILE` changes the path; `/dev/null` turns this off. The file is parsed, never executed. It accepts `KEY=value`, `export KEY=value`, matching single or double quotes, `#` comments and CRLF; the last assignment wins, and lines with unbalanced quotes are ignored.

**The file's key is only sent to the Lore server.** The URL in use must be exactly the built-in default or `http://knowledge-mcp:5555/mcp` (the same two URLs the kb script uses), or exactly the `LORE_MCP_URL` written in the same file. Setting `LORE_MCP_URL` only in the environment does not release it: lore-axi warns on stderr and sends no key. HTTP redirects are refused while the file's key is in use, and the key is withheld with a warning when Node is set to use a proxy (`NODE_USE_ENV_PROXY=1` or `--use-env-proxy`) or when lore-axi can't tell, as on Node 18.0.0. Setting `LORE_API_KEY` in the environment works in both cases. To use another endpoint, add `LORE_MCP_URL=https://...` to the file, or set the key in the environment (an environment key goes to whatever URL is in use).

A missing file is silent. A file that exists but can't be read, or isn't a regular file, gives one warning on stderr, and the request goes out without a key. stdout is not affected.

**Cleartext warning:** the default URL is plain `http://`, so the key crosses the LAN unencrypted and anyone who can sniff that segment can read it. Use a key only on a trusted network, or set `LORE_MCP_URL` to an `https://` endpoint (for example behind a TLS reverse proxy).

The key is never printed. Responses, error messages and help lines pass through a redactor that replaces every configured key entry of 8 characters or more (and its URL-encoded form) with `[redacted]`, including text the server echoes back. `lore-axi setup config` reports `api_key: set` plus `api_key_source` (the variable or file it came from), or `api_key: not set`.

```shell
export LORE_API_KEY=lore_xxx
lore-axi setup config
lore-axi kb-search "lore axi" --limit 1
```

If the server rejects a request with HTTP 401 (auth in `enforce` mode, key missing or wrong), lore-axi exits 1 with code `UNAUTHORIZED`. The help says whether a key was sent and which variable or file it came from. In `warn` mode the server accepts requests without a key, so nothing changes on the client.

## Excluding topics: `kb-search --exclude-topics`

```shell
lore-axi kb-search "backup schedule" --hybrid --exclude-topics hermes-conversations,scratch
```

Repeatable and/or comma-separated. Matching ignores case and surrounding whitespace, and entries without a topic are kept. If `--topic` names an excluded topic, nothing is returned. The server filters before it applies `--limit`.

If the server is too old to know `exclude_topics`, lore-axi searches again without it, over-fetches (3x the limit, at least 30, at most 200), filters locally, and adds `exclude_topics_applied: client` to the output. That can return fewer than `--limit` entries. Any other error is reported as usual. Without the flag, requests and output are unchanged.

A lore-axi older than this flag ignores it silently and does not filter.

## Production guard: `--confirm-production`

On a server running with `LORE_ENV=production`, these operations are refused with `production_guard` unless the request includes `confirm_production=true`:

| Command | Also requires |
|---------|---------------|
| `journal-delete <entry-id>` | `--confirm` |
| `inv-delete-note <note-id>` | `--confirm` |
| `inv-delete-exp <experiment-id>` | `--confirm` |
| `kb-ingest-dir <dir>` (only when 100 or more files match) | |
| `kb-embeddings` (when not `--dry-run`) | |

The ingest threshold is the server's `_INGEST_DIR_GUARD_THRESHOLD = 100`, checked as `len(files) >= 100`. Smaller directories ingest without the flag.

Pass `--confirm-production` (or `--confirm-production=true`) to send `confirm_production: true`. It is never sent by default; `--confirm-production=false` or any other value counts as not given. It does not replace `--confirm`. When the guard refuses a request, the error's `help` explains the CLI flag to use and shows the server's `LORE_ENV`:

```shell
lore-axi journal-delete jrnl_abc123 --confirm --confirm-production
lore-axi kb-ingest-dir ./docs --recursive --confirm-production
lore-axi kb-embeddings --limit 500 --confirm-production
```

## Errors and exit codes

| Situation | `code:` in output | Exit |
|-----------|-------------------|------|
| Success | n/a | 0 |
| Usage or validation error | `VALIDATION_ERROR` | 2 |
| Server returned `ok: false` | the server's code, e.g. `not_found`, `production_guard` | 1 |
| Server unreachable | `CONNECTION_ERROR` (message includes the URL) | 1 |
| HTTP 401 (missing or wrong API key) | `UNAUTHORIZED` | 1 |
| HTTP 403 (key not allowed to do this) | `FORBIDDEN` | 1 |
| API key has characters not allowed in a header | `INVALID_API_KEY` | 1 |
| Other non-2xx HTTP, bad JSON, JSON-RPC error | `HTTP_ERROR`, `PARSE_ERROR`, `MCP_ERROR`, `MCP_TOOL_ERROR` | 1 |

## Development

```shell
npm run typecheck        # tsc --noEmit over src/, test/, scripts/
npm test                 # node:test via tsx, against a local fake MCP server (never production)
npm run manifest         # regenerate manifest.json from src/
npm run manifest:check   # fail if manifest.json is stale (also covered by npm test)
```

`manifest.json` is generated: command names come from the dispatch table in `src/bin/lore-axi.ts`, and descriptions, arguments and flags come from `src/help.ts`. Don't hand-edit it. After changing a command or its help text, run `npm run manifest`.
