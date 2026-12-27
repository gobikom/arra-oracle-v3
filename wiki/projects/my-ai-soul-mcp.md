---
title: My AI Soul MCP
type: wiki
status: active
updated: 2026-09-26
oracle_entries: 24
sources:
  - https://github.com/gobikom/my-ai-soul-mcp
project: github.com/gobikom/my-ai-soul-mcp
tags: [wiki, my-ai-soul-mcp, memory, mcp]
---

# My AI Soul MCP

## Overview

Personal AI Memory Layer via MCP — gives 15+ AI platforms shared long-term memory through semantic search (Thai + English). Production as `psak-soul-mcp` (port 8000, systemd). V2 "คิดเองได้" adds autonomous thinking, self-reflection, and soul evolution with human approval gates.

Every AI session starts stateless. This server solves that by providing 18 MCP tools for read/write/search/reflect/handoff/evolve across sessions and platforms. Dual storage: `psi/memory/` files (source of truth) + Qdrant Cloud (vector search). Hybrid search merges FTS5 keyword + Qdrant cosine via Reciprocal Rank Fusion (RRF).

## Architecture

```
my-ai-soul-mcp/
├── src/
│   ├── server.py           # FastAPI + MCP server entry point (port 8000)
│   ├── tools/              # 18 MCP tool implementations
│   ├── services/           # Business logic (memory, search, evolution, handoff)
│   ├── models/             # Pydantic models (Memory, Session, Evolution)
│   └── dashboard/          # HTMX browser UI (4 tabs: Memories, Sessions, Analytics, Soul)
├── psi/
│   └── memory/             # File-based source of truth
│       ├── sessions/       # Session handoff/resume state
│       ├── reflections/    # AI diary entries with extracted lessons
│       └── evolutions/     # Soul evolution proposals + applied changes
├── scripts/
│   ├── daily_digest.py     # Cron: synthesize daily memories into patterns (LLM)
│   ├── weekly_digest.py    # Cron: weekly pattern extraction
│   ├── evolution_proposer.py  # Auto-propose soul evolutions from patterns
│   ├── evolution_metrics.py   # Track evolution acceptance rate
│   ├── migrate.py          # Schema/data migration scripts
│   ├── sync_from_mcp.py    # Pull from Qdrant → local files
│   └── sync_to_mcp.py      # Push local files → Qdrant
├── prompts/                # LLM prompt templates for digest/evolution
├── docs/                   # API docs, architecture decisions
└── pyproject.toml          # name: psak-soul-mcp, v1.0.0
```

**MCP tools (18):**

| Tool | Purpose |
|------|---------|
| `session_resume` | Restore last session context for a project |
| `session_handoff` | Save session state for next session |
| `write_memory` | Save a memory with category + project |
| `read_memory` | Retrieve memories by category/project |
| `unified_search` | Hybrid search (FTS5 + Qdrant cosine, RRF merge) |
| `reflect` | Write AI diary + extract lessons |
| `proactive_save` | Auto-save important patterns mid-session |
| `evolve_soul` | Propose a soul identity evolution |
| `apply_soul_evolution` | Human-approve/reject evolution proposal |
| `list_soul_evolutions` | Browse pending/applied evolutions |
| `learn_repo` | Save structured codebase learning |
| `health_check` | Verify storage + search health |

**Transport:** Streamable HTTP (production, port 8000 behind nginx at mysoul.goko.digital). Clients connect via `mcp-remote` for thin JSON-RPC proxy. One shared instance serves all concurrent agent sessions (MCP Shared Instance Pattern — replaces N×M stdio processes with 1 HTTP service).

**Dedup:** Cosine similarity threshold 0.90 prevents near-duplicate memories.

## Key Decisions

| Decision | Chosen | Rejected | Why |
|----------|--------|----------|-----|
| Storage | Dual: files + Qdrant Cloud | Qdrant only / SQLite only | Files = human-readable, git-tracked; Qdrant = fast vector search |
| Search | Hybrid FTS5 + vector (RRF) | Vector-only / keyword-only | Thai+English needs both approaches; RRF merge balances precision/recall |
| Transport | Streamable HTTP (shared) | stdio per-session | 1 service vs N×M processes; shared instance pattern saves server load |
| Evolution | Human approval required | Auto-apply | Identity changes are sensitive — human must review before applying |
| Platform init | `soul` CLI from soul-skills | Per-platform scripts | 15 platforms × 4 config formats = centralized CLI is the only sane approach |

## Known Issues

- **[MEASURED 2026-09-26, chela#578] soul-mcp tool schemas cost ~3K tokens of the ~8.7K-token chela tool array (62% is MCP)**: FastMCP pastes Python docstrings verbatim (`Args:` sections duplicate the JSON Schema; `list_soul_evolutions` ~900 chars of caveats) and emits `"title"` on every property — pure noise. chela built-ins are already lean (~3.3K tok for 21 tools). Trim path: docstring dedup + title suppression at the server.
- OAuth 2.1 browser flow can stall if Qdrant Cloud is slow (tokens timeout before handshake completes)
- Daily/weekly digest quality depends on LLM prompt — Thai content occasionally mis-categorized
- `sync_from_mcp.py` / `sync_to_mcp.py` are one-directional — no conflict resolution for diverged state
- **[RESOLVED 2026-08-07] FTS empty project column (#1011)**: All 10,685 FTS rows had empty project — project-scoped reads silently unscoped. Fixed in PR #88: write + read paths populate project field. Backfill of existing rows pending (migrate.py --rebuild-fts needs Qdrant CLI credentials)

## Patterns

- **Dual-storage sync**: Files are source of truth; Qdrant is rebuilt from files via sync scripts. Never modify Qdrant directly.
- **MCP Shared Instance**: Single HTTP server + mcp-remote proxies. Eliminates per-session process spawning on multi-agent servers.
- **Session continuity**: `session_handoff` at end → `session_resume` at start = zero-cost context transfer between sessions.
- **Evolution lifecycle**: Pattern detected → `evolve_soul` proposal → human review → `apply_soul_evolution` → reflected in agent behavior.
- **Threat scanning (2026-07-10, E1)**: Write-path `scan_content()` in `_save_to_storage()` covers all 8 write tools. Read-path `sanitize_output()` on search_memory, session_resume, unified_search. Bundled `threat-patterns.json` from Oracle with SHA256 checksum. Returns "BLOCKED:" string (not raise) to preserve tool contract. Loop callers (reflect/learn_repo) log-and-continue. PR #85, 13 tests.

## See Also

- [oracle-v3](oracle-v3.md) — complementary knowledge store (topical/reusable vs temporal/personal)
- [soul-orchestra](soul-orchestra.md) — scores trigger digest/evolution crons
- [soul-skills](soul-skills.md) — `soul` CLI installs MCP config across 15 platforms
