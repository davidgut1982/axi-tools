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

Server URL: `LORE_MCP_URL`, default `http://192.168.1.21:5555/mcp`. `lore-axi setup config` shows the URL in use.

## Production guard: `--confirm-production`

On a server running with `LORE_ENV=production`, these operations are refused with `production_guard` unless the request includes `confirm_production=true`:

| Command | Also requires |
|---------|---------------|
| `journal-delete <entry-id>` | `--confirm` |
| `inv-delete-note <note-id>` | `--confirm` |
| `inv-delete-exp <experiment-id>` | `--confirm` |
| `kb-ingest-dir <dir>` | |
| `kb-embeddings` (when not `--dry-run`) | |

Pass `--confirm-production` to send `confirm_production: true`. It is never sent by default and does not replace `--confirm`:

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
| Non-2xx HTTP, bad JSON, JSON-RPC error | `HTTP_ERROR`, `PARSE_ERROR`, `MCP_ERROR`, `MCP_TOOL_ERROR` | 1 |

## Development

```shell
npm run typecheck        # tsc --noEmit over src/, test/, scripts/
npm test                 # node:test via tsx, against a local fake MCP server (never production)
npm run manifest         # regenerate manifest.json from src/
npm run manifest:check   # fail if manifest.json is stale (also covered by npm test)
```

`manifest.json` is generated: command names come from the dispatch table in `src/bin/lore-axi.ts`, and descriptions, arguments and flags come from `src/help.ts`. Don't hand-edit it. After changing a command or its help text, run `npm run manifest`.
