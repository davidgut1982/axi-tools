export const TOP_LEVEL_HELP = `lore-axi — CLI interface for the lore MCP knowledge server

Usage: lore-axi <command> [args] [flags]

Commands by domain:

  KB (Knowledge Base):
    kb-add <topic> <title> <content> [--tags tag1,tag2] [--author author] [--source-type type]
    kb-search <query> [--topic topic] [--exclude-topics a,b] [--limit 20] [--semantic] [--hybrid]
    kb-get <id>
    kb-list [--topic topic] [--limit 100]
    kb-update <id> [--title title] [--content content] [--topic topic] [--tags tag1,tag2]
    kb-delete <id> --confirm
    kb-ingest-doc <path> [--strategy chunked|full] [--tags tag1,tag2]
    kb-ingest-dir <dir> [--pattern "*.md"] [--strategy chunked|full] [--recursive] [--confirm-production]
    kb-sync [--dir path]
    kb-embeddings [--batch-size 32] [--limit 1000] [--dry-run] [--confirm-production]
    kb-embedding-status

  Investigation:
    inv-add <topic> <title> <content> [--tags tag1,tag2]
    inv-list [--topic topic]
    inv-get <note-id>
    inv-log-exp <title> [--hypothesis text] [--methodology text] [--results json] [--conclusion text]
    inv-delete-note <note-id> --confirm [--confirm-production]
    inv-delete-exp <experiment-id> --confirm [--confirm-production]
    inv-list-exp

  Journal:
    journal-append <type> <content> [--tags tag1,tag2]
    journal-list [--limit 20]
    journal-get <entry-id>
    journal-search <query> [--limit 20] [--type daily|milestone|reflection|idea]
    journal-delete <entry-id> --confirm [--confirm-production]

  MCP Index:
    mcp-scan
    mcp-search <query> [--limit 20]
    mcp-get-server <server-id>
    mcp-get-tool <tool-name>
    mcp-rebuild

  Search:
    search-local <query> [--paths path1,path2] [--file-types ts,md]
    search-corpora <query> [--corpus-ids id1,id2]
    search-transcripts <query> [--speaker name]
    search-multi <query>
    search-cluster <results-json>
    search-dedup <results-json> [--threshold 0.9]

  Telemetry:
    telemetry-feedback <query-id> [--score 1-5] [--notes text] [--requery]
    telemetry-stats [--session-id id] [--topic topic]
    telemetry-hard-negatives [--signal-type type] [--limit 100]
    telemetry-backfill-embeddings [--batch-size 32] [--limit 1000] [--dry-run]
    telemetry-refresh-hard-negatives [--since date] [--dry-run]
    telemetry-get-hard-negatives [--signal-type type] [--limit 100] [--doc-id id] [--query-text text]

  Setup:
    setup hooks           Install agent session-start hooks (ambient context)
    setup config          Show current MCP server URL and whether an API key is set

Production guard: on a server with LORE_ENV=production, journal-delete,
inv-delete-note, inv-delete-exp, non-dry-run kb-embeddings, and kb-ingest-dir
matching 100 or more files also need --confirm-production. It is never sent
unless you pass it.

Environment:
  LORE_MCP_URL       Server URL (default http://192.168.1.21:5555/mcp)
  LORE_AXI_API_KEY   Lore API key for this CLI; overrides LORE_API_KEY
  LORE_API_KEY       Lore API key, shared with other Lore clients
  LORE_API_ENV_FILE  File to read LORE_API_KEY from when neither variable is set
                     (default /etc/lore/api.env; /dev/null disables). That key is
                     only sent to the default URL, http://knowledge-mcp:5555/mcp,
                     or the LORE_MCP_URL named in the same file.
  A key is sent as "Authorization: Bearer <key>". A comma-separated list uses
  the first entry. A variable whose first entry is empty (e.g.
  LORE_AXI_API_KEY=" ,x") counts as unset and falls through to LORE_API_KEY.
  With no key set, no Authorization header is sent. HTTP 401 exits 1 with code
  UNAUTHORIZED, HTTP 403 with code FORBIDDEN.
  Over the default http:// URL the key travels in cleartext: use it only on a
  trusted network, or point LORE_MCP_URL at an https:// endpoint.

Run with no arguments to see the dashboard.
Run \`lore-axi <command> --help\` for per-command details.
`;

// Per-command help strings (abbreviated for token efficiency)
export const COMMAND_HELP: Record<string, string> = {
  "kb-add": `lore-axi kb-add <topic> <title> <content>

Add a knowledge base entry.

Flags:
  --tags tag1,tag2   Comma-separated tags
  --author name      Entry author
  --source-type type Entry source type

Examples:
  lore-axi kb-add dev react-hooks "React useEffect cleanup pattern..."
  lore-axi kb-add infra servers "Server inventory..." --tags infra,ops --author david
`,

  "kb-search": `lore-axi kb-search <query>

Search the knowledge base with FTS5. Use --semantic or --hybrid for vector search.

Flags:
  --topic topic    Filter by topic
  --exclude-topics a,b  Drop entries in these topics (repeatable; ignores case; wins over --topic)
  --limit n        Max results (default 20)
  --semantic       Use semantic (vector) search
  --hybrid         Use hybrid (semantic + lexical) search

Examples:
  lore-axi kb-search "React hooks cleanup"
  lore-axi kb-search "server config" --hybrid --limit 10
  lore-axi kb-search "server config" --exclude-topics hermes-conversations
`,

  "kb-get": `lore-axi kb-get <id>

Get full KB entry by ID.

Examples:
  lore-axi kb-get kb_abc123
`,

  "kb-list": `lore-axi kb-list

List KB entries, optionally filtered by topic.

Flags:
  --topic topic    Filter by topic
  --limit n        Max results (default 100)

Examples:
  lore-axi kb-list --topic infra --limit 50
`,

  "kb-update": `lore-axi kb-update <id>

Update an existing KB entry.

Flags:
  --title title       New title
  --content content   New content
  --topic topic       New topic
  --tags tag1,tag2    New tags

Examples:
  lore-axi kb-update kb_abc123 --title "Updated title"
`,

  "kb-delete": `lore-axi kb-delete <id>

Delete a KB entry (requires --confirm).

Flags:
  --confirm   Required for deletion

Examples:
  lore-axi kb-delete kb_abc123 --confirm
`,

  "kb-ingest-doc": `lore-axi kb-ingest-doc <path>

Ingest a single markdown file into the KB.

Flags:
  --strategy chunked|full   Chunking strategy (default: chunked)
  --tags tag1,tag2          Comma-separated tags

Examples:
  lore-axi kb-ingest-doc ./notes/react-patterns.md --tags react,frontend
`,

  "kb-ingest-dir": `lore-axi kb-ingest-dir <dir>

Batch ingest a directory of markdown files.

Flags:
  --pattern "*.md"       File pattern (default: *.md)
  --strategy chunked|full Chunking strategy (default: chunked)
  --recursive            Recurse into subdirectories
  --confirm-production   Required when 100 or more files match and the server runs with LORE_ENV=production

Examples:
  lore-axi kb-ingest-dir ./docs --recursive --strategy full
  lore-axi kb-ingest-dir ./docs --recursive --confirm-production
`,

  "kb-sync": `lore-axi kb-sync

Check sync state between source docs and KB.

Flags:
  --dir path   Directory to check

Examples:
  lore-axi kb-sync --dir ./docs
`,

  "kb-embeddings": `lore-axi kb-embeddings

Backfill missing embeddings for KB entries.

Flags:
  --batch-size n   Batch size (default 32)
  --limit n        Max entries (default 1000)
  --dry-run        Preview without writing
  --confirm-production  Required for a non-dry run when the server runs with LORE_ENV=production

Examples:
  lore-axi kb-embeddings --dry-run
  lore-axi kb-embeddings --limit 500 --confirm-production
`,

  "kb-embedding-status": `lore-axi kb-embedding-status

Report embedding coverage for KB entries.
`,

  // Investigation
  "inv-add": `lore-axi inv-add <topic> <title> <content>

Add an investigation entry.

Flags:
  --tags tag1,tag2   Comma-separated tags

Examples:
  lore-axi inv-add performance "Slow API endpoint" "Investigation into /api/search latency"
`,

  "inv-list": `lore-axi inv-list

List investigation entries.

Flags:
  --topic topic   Filter by topic

Examples:
  lore-axi inv-list --topic performance
`,

  "inv-get": `lore-axi inv-get <note-id>

Get full investigation entry by ID.
`,

  "inv-log-exp": `lore-axi inv-log-exp <title>

Log a structured experiment within an investigation.

Flags:
  --hypothesis text     Experiment hypothesis
  --methodology text    Experiment methodology
  --results json        Experiment results (JSON)
  --conclusion text     Experiment conclusion

Examples:
  lore-axi inv-log-exp "Cache experiment" --hypothesis "Adding Redis..." --methodology "A/B test..."
`,

  "inv-delete-note": `lore-axi inv-delete-note <note-id>

Hard-delete an investigation note.

Flags:
  --confirm             Required for deletion
  --confirm-production  Required when the server runs with LORE_ENV=production

Examples:
  lore-axi inv-delete-note note_abc123 --confirm
  lore-axi inv-delete-note note_abc123 --confirm --confirm-production
`,

  "inv-delete-exp": `lore-axi inv-delete-exp <experiment-id>

Hard-delete an investigation experiment.

Flags:
  --confirm             Required for deletion
  --confirm-production  Required when the server runs with LORE_ENV=production

Examples:
  lore-axi inv-delete-exp exp_abc123 --confirm
  lore-axi inv-delete-exp exp_abc123 --confirm --confirm-production
`,

  "inv-list-exp": `lore-axi inv-list-exp

List all logged investigation experiments.
`,

  // Journal
  "journal-append": `lore-axi journal-append <type> <content>

Append a journal entry. type: daily, milestone, reflection, or idea.

Flags:
  --tags tag1,tag2   Comma-separated tags

Examples:
  lore-axi journal-append daily "Deployed v2.3 to production -- smooth rollout"
  lore-axi journal-append reflection "Architecture decision: using event sourcing..."
`,

  "journal-list": `lore-axi journal-list

List journal entries.

Flags:
  --limit n   Max results (default 20)

Examples:
  lore-axi journal-list --limit 10
`,

  "journal-get": `lore-axi journal-get <entry-id>

Get a full journal entry by ID.
`,

  "journal-search": `lore-axi journal-search <query>

Full-text search across journal entries.

Flags:
  --limit n                        Max results (default 20)
  --type daily|milestone|reflection|idea  Filter by type

Examples:
  lore-axi journal-search "deployment" --type milestone
`,

  "journal-delete": `lore-axi journal-delete <entry-id>

Hard-delete a journal entry.

Flags:
  --confirm             Required for deletion
  --confirm-production  Required when the server runs with LORE_ENV=production

Examples:
  lore-axi journal-delete journal_abc123 --confirm
  lore-axi journal-delete journal_abc123 --confirm --confirm-production
`,

  // MCP Index
  "mcp-scan": `lore-axi mcp-scan

Scan all MCP servers and index their tools.
`,

  "mcp-search": `lore-axi mcp-search <query>

Search for MCP tools by description or capability.

Flags:
  --limit n   Max results (default 20)

Examples:
  lore-axi mcp-search "knowledge search"
`,

  "mcp-get-server": `lore-axi mcp-get-server <server-id>

Get all tools for a specific MCP server.
`,

  "mcp-get-tool": `lore-axi mcp-get-tool <tool-name>

Get detailed information about a specific MCP tool.
`,

  "mcp-rebuild": `lore-axi mcp-rebuild

Force rebuild of the entire MCP index.
`,

  // Search
  "search-local": `lore-axi search-local <query>

Search local files by content (lexical mode).

Flags:
  --paths path1,path2    Comma-separated paths to search
  --file-types ts,md     Comma-separated file extensions

Examples:
  lore-axi search-local "useEffect" --paths ./src --file-types ts,tsx
`,

  "search-corpora": `lore-axi search-corpora <query>

Search across corpus manifests (JSONL files).

Flags:
  --corpus-ids id1,id2   Comma-separated corpus IDs

Examples:
  lore-axi search-corpora "machine learning"
`,

  "search-transcripts": `lore-axi search-transcripts <query>

Search transcript segments from Whisper outputs.

Flags:
  --speaker name   Filter by speaker

Examples:
  lore-axi search-transcripts "architecture decision" --speaker david
`,

  "search-multi": `lore-axi search-multi <query>

Search across all configured sources simultaneously.
`,

  "search-cluster": `lore-axi search-cluster <results-json>

Group search results by source type after the fact.
Provide results as JSON string.
`,

  "search-dedup": `lore-axi search-dedup <results-json>

Remove duplicate search results based on text similarity.

Flags:
  --threshold n   Similarity threshold (default 0.9)

Examples:
  lore-axi search-dedup '[{"text":"..."}]' --threshold 0.85
`,

  // Telemetry
  "telemetry-feedback": `lore-axi telemetry-feedback <query-id>

Score or annotate a prior search result.

Flags:
  --score 1-5     User feedback score
  --notes text    Feedback notes
  --requery       Mark as requiring requery

Examples:
  lore-axi telemetry-feedback query_abc123 --score 4 --notes "good results"
`,

  "telemetry-stats": `lore-axi telemetry-stats

Aggregate retrieval telemetry stats.

Flags:
  --session-id id   Filter by session
  --topic topic     Filter by topic
`,

  "telemetry-hard-negatives": `lore-axi telemetry-hard-negatives

Read hard negative (query, document) pairs.

Flags:
  --signal-type type   Signal type filter
  --limit n            Max results (default 100)
`,

  "telemetry-backfill-embeddings": `lore-axi telemetry-backfill-embeddings

Backfill query embeddings for older telemetry rows.

Flags:
  --batch-size n   Batch size (default 32)
  --limit n        Max rows (default 1000)
  --dry-run        Preview without writing
`,

  "telemetry-refresh-hard-negatives": `lore-axi telemetry-refresh-hard-negatives

Refresh hard negative pairs from recent telemetry.

Flags:
  --since date    Scan telemetry since this date
  --dry-run       Preview without writing
`,

  "telemetry-get-hard-negatives": `lore-axi telemetry-get-hard-negatives

Get hard negative pairs with filtering.

Flags:
  --signal-type type   Signal type (explicit/behavioral/all)
  --limit n            Max results (default 100)
  --doc-id id          Filter by document ID
  --query-text text    Filter by query text pattern
`,

  // Config
  "config-snapshot": `lore-axi config-snapshot <name> [key=value...]

Snapshot the current lore configuration.

Examples:
  lore-axi config-snapshot my-config LORE_SEMANTIC_SEARCH=true
`,

  // Setup
  "setup": `lore-axi setup <command>

Setup commands:
  hooks    Install agent session-start hooks for Claude Code, Codex, and OpenCode
  config   Show the current MCP server URL and env var, and whether a Lore API
           key is set (api key: set / not set; the value is never shown)
`,
};
