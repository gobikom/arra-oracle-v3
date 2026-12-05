---
title: Soul Skills
type: wiki
status: active
updated: 2026-12-05
oracle_entries: 22
sources:
  - https://github.com/gobikom/soul-skills
project: github.com/gobikom/soul-skills
tags: [wiki, soul-skills, cli, distribution]
---





# Soul Skills

## Code Structure (auto — CK, refreshed 2026-08-01)

- src/skills: 132 functions, 17 interfaces, 8 types
- src/cli: 73 functions, 9 interfaces, 3 types
- __tests__: 26 functions, 5 interfaces, 3 types
- scripts: 15 functions, 1 interface
- src: 2 functions
- src/hooks: 1 function

## Entry Points (auto — CK)

- installSkills `async function installSkills( targetAgents: string[], options: InstallOptions ): Promise<void` — src/cli/installer.ts (20 connections)
- discoverSkills `async function discoverSkills(): Promise<Skill[]` — src/cli/skill-source.ts (9 connections)
- initAntigravity `function initAntigravity(serverUrl: string, token: string, projectDir: string): string[]` — src/cli/platforms.ts (8 connections)
- initWindsurf `function initWindsurf(serverUrl: string, token: string, projectDir: string): string[]` — src/cli/platforms.ts (8 connections)
- initAmazonQ `function initAmazonQ( serverUrl: string, token: string, projectDir: string, globalConfig = false, ): string[]` — src/cli/platforms.ts (8 connections)
- validate `function validate(content: string, gate?: string, projectDir?: string): ValidationResult` — src/skills/gate/scripts/gate-audit-validate.ts (7 connections)
- isCompiled `function isCompiled(): boolean` — src/cli/skill-source.ts (7 connections)
- detectInstalledAgents `function detectInstalledAgents(): string[]` — src/cli/agents.ts (7 connections)
- initOpencode `function initOpencode(serverUrl: string, token: string, projectDir: string): string[]` — src/cli/platforms.ts (7 connections)
- parseMarkdownTableWithHeader `function parseMarkdownTableWithHeader(section: string): ParsedTable` — src/skills/gate/scripts/gate-audit-validate.ts (6 connections)

## Hotspots (auto — CK)

- `dependencies` — 48 connections, change_freq=0
- `dependencies` — 48 connections, change_freq=0
- `dependencies` — 26 connections, change_freq=0
- `src/cli/installer.ts` — 24 connections, change_freq=1
- `src/skills/project/scripts/utils.ts` — 24 connections, change_freq=0

## Overview

Unified skill distribution for AI coding agents. Single CLI (`soul`) installs skills across 18+ platforms: Claude Code, Codex, Cursor, OpenCode, Gemini CLI, Windsurf, Amazon Q, Antigravity, ChatGPT, Claude Desktop, Aider, and more. Previously split across 2 repos (arra-oracle-skills + my-ai-soul-mcp); merged for simplicity — one repo, one CLI, one installer.

29 active skills covering session management, orchestration, delegation, gate-keeping, project tracking, introspection, and operations. Skills are authored as `SKILL.md` files with YAML frontmatter, then compiled into platform-specific adapter formats.

## Architecture

```
soul-skills/
├── src/
│   ├── cli/
│   │   ├── index.ts           # Entry point — `soul` command (commander)
│   │   ├── installer.ts       # Core install/uninstall logic (20+ connections)
│   │   ├── skill-source.ts    # Skill discovery (filesystem + VFS for compiled binary)
│   │   ├── agents.ts          # 18 agent/platform configs + detectInstalledAgents()
│   │   ├── platforms.ts       # Tier 3 MCP config writers (Windsurf, Amazon Q, etc.)
│   │   ├── types.ts           # Interfaces (Skill, InstallOptions, etc.)
│   │   ├── fs-utils.ts        # Cross-platform file ops + shell mode detection
│   │   └── commands/          # CLI subcommands
│   │       ├── install.ts     # `soul install` — main install flow
│   │       ├── init.ts        # `soul init` — platform-specific MCP setup
│   │       ├── inject.ts      # `soul inject` — inject skills into existing repo
│   │       ├── select.ts      # `soul select` — interactive skill picker
│   │       ├── uninstall.ts   # `soul uninstall`
│   │       ├── contacts.ts    # `soul contacts` — agent contact book
│   │       ├── xray.ts        # `soul xray` — inspect memory/skills/sessions
│   │       ├── profiles.ts    # `soul profiles` — list available profiles
│   │       └── shortcut.ts    # `soul shortcut` — register shell shortcuts
│   ├── profiles.ts            # Profile definitions (seed/standard/full + features)
│   ├── skills/                # 29 active skills (SKILL.md per skill)
│   │   ├── gate/              # CI/CD gate keeper (check, execute, knowledge scripts)
│   │   ├── project/           # Project management (reunion, offload, resolve-slug)
│   │   ├── dig/               # Session mining (Python)
│   │   ├── e2e-results/       # Parse Playwright results from GitHub Actions
│   │   ├── _deprecated/       # 12 deprecated skills
│   │   └── _template/         # Template for new skills
│   ├── adapters/              # 18 platform-specific skill formats (auto-generated)
│   └── hooks/                 # Git hooks
├── scripts/
│   ├── compile.ts             # Generate command stubs from SKILL.md files
│   ├── generate-vfs.ts        # Virtual filesystem for compiled binary builds
│   ├── generate-table.ts      # README skill table generator
│   └── release.sh             # Version bump + release
├── __tests__/                 # Bun test suite (e2e, integration, unit)
├── install.sh                 # curl|bash installer
└── package.json               # name: soul-skills, bin: soul
```

**Key concepts:**

| Concept | Description |
|---------|-------------|
| **Skill** | A `SKILL.md` file with YAML frontmatter — instructions for AI agents |
| **Profile** | Curated skill set: `seed` (11), `standard` (18), `full` (27) |
| **Feature** | Add-on skill group: `+soul`, `+memory`, `+network`, `+workspace` |
| **Adapter** | Platform-specific format of a skill (SKILL.md, .toml, .mdc, .md) |
| **Tier** | Platform capability level: Tier 1 (native dirs), Tier 2 (docs+MCP), Tier 3 (remote MCP), Tier 4 (read-only) |

**Global install:**
```bash
soul-install-all              # Update + install in all repos under ~/repos/
soul-install-all --dry-run    # Preview without executing
```

## Key Decisions

- **2026-10-03 SHIPPED CI on the goko self-hosted runner (#214, auto-ops#67 (a)).** Runner `goko-runner-soul-skills` (user unit). `ci.yml` runs `bun install --frozen-lockfile --ignore-scripts`, because lefthook's prepare/postinstall would write into goko's global hooksPath guard (agent-devops#1191). Then `bun test`, assert-test-count reading the test log (one suite run), and a README sync check. Checkout is pinned by SHA (v4.4.0). `.no-ci` is removed. A mutation run (#215) went red, which proves the gate. One test timeout was raised (cloud-delegate-l2-recipe, 4.4–4.7s on goko vs 5s).

| Decision | Chosen | Rejected | Why |
|----------|--------|----------|-----|
| Runtime | Bun + TypeScript | Node.js / Python | Fast startup, native test runner, single-file compile support |
| Skill format | SKILL.md (YAML frontmatter) | JSON / TOML config | Human-readable, git-diffable, matches Claude Code native format |
| Distribution | Single CLI (`soul`) | Per-platform scripts | 18 platforms × N skills = centralized management is the only scalable approach |
| Profiles | Tiered (seed/standard/full) | Install-all-or-nothing | Different agents need different skill sets; seed is minimal, full is everything |
| Compiled binary | VFS for embedded skills | Require source checkout | `soul` can be distributed as single Bun binary with all skills embedded |

## Known Issues

- **Pool authentication and tracking merged 2026-11-20.** The delegate-dev client reads a private derived credential, submits once, and uses the accepted task ID for bounded status lookups. The HTTP transaction timer also covers a response that keeps sending bytes. CI passed on first attempt at `b834dca`. All 45 focused tests and the CLI build passed at squash `a43a448e`. One live POST was accepted and the same task was tracked through terminal timeout. Disposable tests also exercised completion. The installed client and its credential provisioning remain to verify. [Soul Skills #333](https://github.com/gobikom/soul-skills/pull/333) · [Live evidence](https://github.com/gobikom/soul-skills/pull/333#issuecomment-7027022481)
- **[2026-10-01, PR #211 near-miss] Terminal-signal reap rules are unsafe when DONE can arrive before content integration**: Warden's first DONE arrived while review rounds 3–6 existed ONLY as an untracked worktree file — had the reap run at the letter's moment, that work would have been destroyed. Saved by: DONE cited the artifact PATH (signal carried a pointer, not a claim of integration) + operator read the file instead of reaping on signal. Protocol shape: reap rules REQUIRE a preservation check (all files committed / embedded / explicitly disposable) before force-removal; DONE messages distinguish "seat complete" from "content preserved". Corollary: untracked files are invisible to every commit-based safety claim — only `git status` reveals them.
- **[2026-10-02 INCIDENT, #213 L2] `bun install` without `--ignore-scripts` overwrote the GLOBAL pre-commit delegator**: lefthook postinstall ran `lefthook install -f` into the global hooks dir (core.hooksPath), renaming the delegator to `pre-commit.old` — no repo-local pre-commit ran anywhere on goko, silently. Rule for this repo's worktrees: `bun install --ignore-scripts` always.
- **[RESOLVED 2026-10-17] `bun install` hook writes outside the repo (#240, PR #248 → 334b44be)**: `prepare` is guarded and the lefthook postinstall is blocked, so an install no longer touches the global hooks dir.
- **[SHIPPED 2026-10-17] /pre-compact Step 5 self-inject (SO#1355 PR-2, PR #253 → cf133f5a)**: after a same-run gate PASS the skill queues `/compact` into its own tmux pane and writes a `compact-request` marker; the SessionStart(compact) hook from soul-orchestra#1357 claims the marker and injects a resume line. `PRECOMPACT_SELF_INJECT=0` opts out. Live proof on goko 2026-10-17 (SO#1355 comment 6234429126), on Claude Code panes only — chela fleet panes are unverified (see soul-orchestra Known Issues, SO#1355). Installed on goko via `scripts/install-skills.sh --global` at cf133f5. Version bumped to 1.1.0 in PR #255 (3d049054).
- Skill discovery relies on filesystem walk — compiled binary uses VFS (virtual filesystem) which must be regenerated after adding skills
- `detectInstalledAgents()` checks for Claude Code, Codex, Gemini, etc. config dirs — may false-positive on empty dirs
- `initWindsurf` / `initAmazonQ` require mcp-remote bridge — extra dependency for Tier 3 platforms
- **Adapter parity (2026-07-09, #797/#131):** some skills ship as BOTH `src/skills/<name>/SKILL.md` (Claude) AND a separate hand-maintained `src/adapters/codex/<name>/SKILL.md` (codex). These do NOT auto-sync — `soul install` regenerates the gitignored `.claude/.codex` install-copies from each source but never syncs codex-adapter FROM skills. A fix to one leaves the other stale (ping got fixed in src/skills + codex ping-reply but codex ping was forgotten → #131). When fixing ping/ping-reply/gate/delegate-*, grep ALL copies and fix each.
- **[RESOLVED 2026-08-07] Ping-reply insurance file silent failure (#1003)**: Insurance file write had no logging — failures were invisible. Fixed in PR #165: syslog instrumentation (tag: ping-reply) for INSURANCE_WRITTEN, MKDIR_FAIL, WRITE_FAIL, NO_REPLY_PATH. Root cause of original dir absence not yet established.

## Patterns

- **[2026-12-05 source-only] Managed-owner qualification diagnostic, exact clock bounds (#363 B1b/B1c).** The private Python diagnostic classifies an unexpected liveness-probe return as `internal-probe-error`, distinct from an unavailable observation ([#376](https://github.com/gobikom/soul-skills/pull/376)). Qualification requires two affirmative in-window observations and compares the `asserted_at` lease bounds exactly, without integer conversion of large Decimal or Fraction samples ([#380](https://github.com/gobikom/soul-skills/pull/380)). Source version 1.4.2 and an idempotent compile and isolated build (`dist/index.js`, 130377 bytes) are verified from the merged source `fd7bfef` ([#381](https://github.com/gobikom/soul-skills/pull/381), [evidence](https://github.com/gobikom/soul-skills/issues/363#issuecomment-7436282512)); main CI [run 47508156400](https://github.com/gobikom/soul-skills/actions/runs/47508156400) on `fd7bfef` was in progress (started 2026-12-05 10:12 UTC) when recorded; its result is not recorded here. No package publication, tag, installation, provisioning or authority activation ran, and integration remains open on #363.
- **[RESOLVED 2026-11-19] Bun timeouts in CI prerequisites**. PR #329 (`9373c3f`) raised the deadlines for recursive Git fixture cleanup and three audit subprocess tests to 30 seconds. CI attempt 1 ran 1,392 tests across 40 files, with 1,390 passed and two skipped. The test and hook failure paths remained observable in separate probes. [PR #329](https://github.com/gobikom/soul-skills/pull/329)
- **[RESOLVED 2026-11-19] Self-hosted CI job budget**. PR #330 (`19e6666`) changed the test-job ceiling from 15 to 25 minutes. The exact-head job completed in 15 minutes 17 seconds with all 40 test files collected. Workflow parsing confirmed that the job ceiling was the only behavior change. [PR #330](https://github.com/gobikom/soul-skills/pull/330)

- **SKILL.md convention**: Every skill is a directory with `SKILL.md` (instructions) + optional `scripts/` (helper scripts in TypeScript/Python). YAML frontmatter defines name, description, trigger patterns, tier.
- **`/gate` pre-implement = checklist-centric sweep (2026-07-09, agent-devops#799):** `src/skills/gate/SKILL.md` Step 3e-1 iterates every APPLICABLE `new_feature` + `post_ship` item (+ `multi_phase_epic` when epic-gated) from the project rules YAML and BLOCKs on unowned operational items — catching gaps with no acceptance criterion (smoke-test, seed data, entry points). `rules/_default.yaml` now ships generic new_feature/post_ship/multi_phase_epic checklists so the sweep works fleet-wide, not just for clienta-ai. Behavior-proven: BLOCK on gappy plan (14 items), PASS on compliant (0).
- **Profile composition**: `standard = seed + [additional skills]`, `full = standard + [more]`. Features (`+soul`, `+memory`) are orthogonal add-ons.
- **Skill usage tracking (2026-07-10, E4)**: PostToolUse hook (matcher: Skill) logs every invocation to `~/.claude/skill-usage.log`. Format: `ISO8601 | skill_name | agent_id | session_name`. Script: `scripts/skill-usage-hook.sh`. Async, non-blocking, auto-rotate at 10MB. Data foundation for E2 (Skill Curator) staleness detection.
- **Global installer**: `soul-install-all` iterates `~/repos/**` directories, runs `soul install --profile standard` in each. Idempotent — safe to re-run.
- **extract-acs count validation (2026-08-08, #118/PR#167):** `validate-counts.sh` script + SKILL.md Step 5.5 enforce AC count parity between issue checkboxes and frozen inventory. 3-round review caught critical tilde-bug in round 1; 238/238 tests green. Deploy with `soul-install-all`.

## See Also

- [my-ai-soul-mcp](my-ai-soul-mcp.md) — `soul init` configures MCP connection to this memory server
- [prp-framework](prp-framework.md) — PRP adapters complementary to soul skills; separate install via `prp-install-all`
- [soul-orchestra](soul-orchestra.md) — agent definitions reference skill profiles
