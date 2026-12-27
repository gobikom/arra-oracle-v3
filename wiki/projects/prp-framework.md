---
title: PRP Framework
type: wiki
status: active
updated: 2026-12-27
oracle_entries: 32
sources:
  - https://github.com/gobikom/prp-framework
project: github.com/gobikom/prp-framework
tags: [wiki, prp-framework, workflow, cross-tool]
---





# PRP Framework

## Code Structure (auto — CK, refreshed 2026-08-01)

- scripts: 18 functions

## Entry Points (auto — CK)

- generate_adapter_file `def generate_adapter_file(adapter_name: str, cmd_name: str, config: dict) -> tuple[str, str]` — scripts/generate-adapters.py (11 connections)
- get_description `def get_description(adapter_name: str, cmd_cfg: dict) -> str` — scripts/generate-adapters.py (5 connections)
- generate_frontmatter_md `def generate_frontmatter_md(adapter_name: str, cmd_name: str, cmd_cfg: dict, adapter_cfg: dict) -> str` — scripts/generate-adapters.py (4 connections)
- generate_codex_frontmatter `def generate_codex_frontmatter(cmd_name: str, cmd_cfg: dict, adapter_cfg: dict) -> str` — scripts/generate-adapters.py (4 connections)
- generate_all `def generate_all(config: dict, adapter_filter: str | None = None, dry_run: bool = False, show_diff: bool = False) -> dict[str, int]` — scripts/generate-adapters.py (4 connections)
- yaml_quote `def yaml_quote(value: str) -> str` — scripts/generate-adapters.py (3 connections)
- generate_alias_content `def generate_alias_content(cmd_name: str, cmd_cfg: dict, adapter_name: str) -> str` — scripts/generate-adapters.py (3 connections)
- wrap_with_xml `def wrap_with_xml(content: str, overlay: dict | None) -> str` — scripts/generate-adapters.py (3 connections)
- generate_toml_content `def generate_toml_content(description: str, prompt_body: str) -> str` — scripts/generate-adapters.py (3 connections)
- main `def main()` — scripts/generate-adapters.py (3 connections)

## Hotspots (auto — CK)

- `scripts/generate-adapters.py` — 23 connections, change_freq=1
- `scripts/generate-adapters.py` — 11 connections, change_freq=0
- `scripts/generate-adapters.py` — 5 connections, change_freq=0
- `scripts/generate-adapters.py` — 4 connections, change_freq=0
- `scripts/generate-adapters.py` — 4 connections, change_freq=0

## Overview

**Prompt-Run-Perfect** — cross-tool AI workflow framework for software development. It works with Claude Code, Codex, OpenCode, Gemini CLI, Google Antigravity and thClaws. Kimi and other tools use the hand-written `adapters/generic/AGENTS.md`. Every task follows the same loop: **Prompt** the AI with structured commands, **Run** the workflow through automated stages, **Perfect** the output via iterative review-fix cycles until quality gates pass.

The latest version is v4.2.0. It has 20 commands in each of 5 generated adapters (19 core + 1 meta, per the v4.2.0 README). One of the 20, `review`, is a deprecated alias for `review-agents --single`. Claude Code also gets 16 agents. `prp-install-all` installs the adapters across agent repositories. For the December 5 retirement check, the locally discovered Codex review skill was from cache version 2.14.1. [Local evidence](https://github.com/gobikom/agent-devops/issues/1467#issuecomment-7433522970)

## Architecture

```
prp-framework/
├── prompts/                    # Canonical prompt files (source of truth), 19 commands
│   ├── plan.md                # Implementation planning
│   ├── implement.md           # Plan execution with validation
│   ├── review-agents.md       # PR review: parallel agents, or --single in one session
│   ├── review-fix.md          # Fix review findings (loop mode)
│   ├── run-all.md             # Full lifecycle orchestration
│   ├── commit.md, pr.md       # Commit and open a PR
│   ├── prd.md, design.md      # PRD and technical design
│   ├── debug.md, qa.md        # Root cause analysis, QA verification
│   ├── verify.md, done.md     # Requirements traceability, issue closure gate
│   ├── ...                    # cleanup, rollback, feature-review, issue-*, project-context
│   └── overlays/              # Per-tool additions (today: claude-code/plan.md)
├── adapters/
│   ├── claude-code/           # generated; installed to .claude/commands/prp-core/
│   ├── codex/                 # generated; Codex + Antigravity, installed to .agents/skills/
│   ├── opencode/              # generated; installed to .opencode/commands/prp/
│   ├── gemini/                # generated (.toml); installed to .gemini/commands/prp/
│   ├── thclaws/               # generated; installed to .thclaws/skills/
│   ├── claude-code-agents/    # 16 agents
│   ├── claude-code-skills/    # prp-core-runner skill
│   ├── claude-code-plugin/    # Plugin marketplace package
│   └── generic/               # Hand-written AGENTS.md
├── adapters.yml                # Adapter generation config
├── scripts/
│   ├── generate-adapters.py   # Single source → 5 adapters
│   ├── install.sh             # Install into a target project
│   ├── review/                # Review scripts (round guard, sandbox, run id, prepare, post, round check, shared tests)
│   └── ...                    # prp-validate, prp-diff, prp-state (token optimization)
├── changelog.d/                # One changelog entry file per PR
├── schemas/                    # Includes the verify feature-map schema
├── templates/                  # Plan/review/commit templates
├── tests/                      # Test suites (commands, adapters, install, scripts, e2e, ...)
└── docs/                       # USER-GUIDE.md, quickstart/, migration/
```

**Adapter generation pipeline:**
1. Edit the canonical prompt in `prompts/<command>.md`
2. Run `python3 scripts/generate-adapters.py` (or `--dry-run` to preview)
3. The generator reads `adapters.yml` and writes 5 adapters
4. Each adapter: frontmatter (YAML/TOML) + prompt body + platform-specific wrapping (XML for Claude Code, TOML for Gemini)
5. Overlays (`prompts/overlays/<tool>/`) add per-tool content without changing the canonical prompt

**Key commands:**

| Command | What it does |
|---------|-------------|
| `prp-plan` | Analyze codebase → create implementation plan with ACs |
| `prp-implement` | Execute plan with validation loops |
| `prp-review-agents` | PR review with specialized agents in parallel: 3 core passes every round (code, security, errors), conditional passes in round 1 only. `--single` runs the passes in one session; that is not multi-agent evidence |
| `prp-review-fix` | Fix review findings. By default it re-reviews once (`review-agents --single`); two reviews in total, then it escalates what remains. `--severity` or `--single-pass` skips the loop |
| `prp-run-all` | Full lifecycle: branch → plan → implement → commit → PR → review and fix. Merges only with `--merge` |
| `prp-qa` | QA via Playwright screenshots, API calls, E2E flows |
| `prp-verify` | Requirements traceability: issue/plan ACs → diff evidence. With a `.prp-verify/feature-map.yaml`, runs the mapped checks |
| `prp-done` | Issue closure gate: checks PR merged, review, verify, and the `## QA Verdict:` comment |

**Token optimization tools:**
- `prp-validate` / `prp-diff` / `prp-state` reduce ~99K tokens per run-all cycle via compact output, parallel execution, and structural diffs

## Key Decisions

| Decision | Chosen | Rejected | Why |
|----------|--------|----------|-----|
| Source of truth | `prompts/` canonical files | Per-adapter editing | Edit once, generate all 5 → zero drift guaranteed |
| Adapter format | Auto-generated via `generate-adapters.py` | Manual per-platform | 20 commands × 5 adapters = 100 files; manual = impossible to keep in sync |
| Installation | Git submodule or local clone + symlink | npm package / pip install | No dependency; works offline; target project stays clean |
| Review model | Multi-agent parallel (3 core passes plus conditional ones) | Single reviewer | Each dimension (security, deps, quality) gets dedicated focus |
| Fix loop | Two total reviews, including the input review | Open-ended review rounds | Blocking findings from R1 can use one fix and one re-review |
| Monorepo | Auto-detect pnpm/Turborepo/Nx/Lerna + `--package` flag | Ignore monorepo structure | Real-world projects are often monorepos; scoping matters |
| Push and review order (2026-11-21, [#263](https://github.com/gobikom/prp-framework/pull/263), squash 9f2a7e95) | `prp-implement` and `prp-pr` push the branch once, at the final head of a round; `prp-review-agents` may run while CI is still pending; `prp-pr` can open a batch PR (several `Fixes #n`, one commit per issue, hunk→issue map) | CI green before any review round (pre-review gate 2026-11-01); incremental pushes; one issue per PR | นุด ordered ship-faster: serial CI → review → fix cycles multiplied rounds. Nothing is weaker: the L2 marker stays bound to the reviewed head, a push during a round voids it, and merge still needs CI green and the clean linked round at the same head. Binding text is soul-orchestra merger-policy.yaml ([SO#1724](https://github.com/gobikom/soul-orchestra/pull/1724)) |
| Static-only source review (2026-12-05) | The current source adapters use static passes. The three former Interrogate entrypoints return fixed retirement notices. | The advisory review pass shipped in v2.15.0 (see Release history). | Retirement resolved agent-devops#1467 by disabling the executable review path in source; the former helper files remain as disconnected source/test artifacts. PRP main `ccbee91` was fetched and its three retired entrypoint stubs contain only a fixed notice plus exit 3. Separately, nine isolated invocations, including the legacy flag spellings, all returned that notice and exit 3. Separately, the discovered local Codex plugin cache is 2.14.1 and its review skill has no Interrogate entrypoint. This covers the reviewed source and the discovered local surface only; other installed clients were not inventoried. [Inert checks](https://github.com/gobikom/agent-devops/issues/1467#issuecomment-7433522970) · [Closure](https://github.com/gobikom/agent-devops/issues/1467#issuecomment-7433612778) |

## Known Issues

- **[RESOLVED] Step C runtime compatibility** — PRP 2.14.1 used standalone `jq` for L2 publication. [PRP #260](https://github.com/gobikom/prp-framework/issues/260) is closed: [#271](https://github.com/gobikom/prp-framework/pull/271) (squash `33ef9c4`) removed that need.
- **[RESOLVED] gen-ai-context sandbox contamination**: chela sandbox runtime dirs (`.sandbox-home`/`.sandbox-tmp`) inside the working repo leaked into PROJECT.md auto-gen filesystem scans — fake "Stack: SQLite" from sqlite3 matches in sandbox .py files, fake API endpoints from an `app.get` prefix collision on `app.getHostCapabilities()` in sandbox mcp-host.js. [PR #133](https://github.com/gobikom/prp-framework/pull/133) was closed unmerged. The fix landed through the re-route [#250](https://github.com/gobikom/prp-framework/pull/250) (`7e44786`), and v4.1.0 excludes `.sandbox-*` from the scans. Rule: scanners must exclude sandbox dot-dirs; consumers should add them to .gitignore and regen.
- `prp-review-agents` agents read absolute paths that resolve to main worktree, not PR worktree — verify findings with `git show <branch>:<file>` (feedback_worktree_agent_path)
- Cross-repo invocation (`--project-dir`) not reliably parsed — use `cd` prefix + absolute path Edit as workaround
- Adapters.yml is the most-changed file (12 changes) — merge conflicts common when multiple PRs touch it
- **[RESOLVED] Release metadata parity** — CI runs `tests/scripts/release-versions.bats`, added by PRP #307, to compare the CHANGELOG heading, README version and Codex plugin manifest. PRP #334 updates those source fields to v2.15.3 and verifies parity on main. As checked December 5, v2.15.2 remains the latest published tag, and the v2.15.3 change is confined to source metadata, merged in PRP #334. The Codex plugin cache observed locally is a separate fact (2.14.1); no plugin installation or fleet rollout of v2.15.3 was verified. [PRP #306](https://github.com/gobikom/prp-framework/issues/306) · [PRP #307](https://github.com/gobikom/prp-framework/pull/307) · [Tagged versions](https://github.com/gobikom/prp-framework/tags) · [v2.15.3 source verification](https://github.com/gobikom/prp-framework/pull/334#issuecomment-7413950656)

### Release history

- v2.15.0 shipped the advisory review pass. [Runner #298](https://github.com/gobikom/prp-framework/pull/298) · [Wiring #299](https://github.com/gobikom/prp-framework/pull/299) · [Release #300](https://github.com/gobikom/prp-framework/pull/300)
- v2.15.1 synchronized the README and plugin manifest. [PRP #301](https://github.com/gobikom/prp-framework/pull/301)
- v2.15.2 included macOS Bash 3.2 run-ID compatibility and advisory review maintenance. [macOS #302](https://github.com/gobikom/prp-framework/issues/302) · [PRP #303](https://github.com/gobikom/prp-framework/pull/303) · [PRP #304](https://github.com/gobikom/prp-framework/pull/304) · [Release notes #305](https://github.com/gobikom/prp-framework/pull/305)

## Patterns

- **v4.1.1 and v4.2.0 (2026-12-27, SHIPPED):** [#469](https://github.com/gobikom/prp-framework/pull/469) merged at main `cb20f10`, tagged `v4.1.1`: `project-context` lost the `--from-business-context` flag and no longer reads `BUSINESS-CONTEXT.md`, whose only producer was removed in v4.1.0 ([#468](https://github.com/gobikom/prp-framework/pull/468)). [#475](https://github.com/gobikom/prp-framework/pull/475) merged at main `ebcc692`, tagged `v4.2.0`. A tracked `.prp` now stops `implement`, `run-all` and `issue-fix` before any work starts; before, the PR review was the first to report it ([#470](https://github.com/gobikom/prp-framework/pull/470), agent-devops#1413). The targeted tests that the three core review passes each ran now run once per round, through `scripts/review/shared-tests.sh` ([#474](https://github.com/gobikom/prp-framework/pull/474), agent-devops#1325); a failed or impossible run is shown and does not stop the round. The bash that `review-agents` carried in its prompt moved into scripts with the same output: `post.sh` ([#471](https://github.com/gobikom/prp-framework/pull/471)), `prepare.sh` ([#472](https://github.com/gobikom/prp-framework/pull/472)) and `round-check.sh` ([#473](https://github.com/gobikom/prp-framework/pull/473)), all in `scripts/review/`. No breaking change and no migration step.
- **v4.0.0 major release and v4.1.0 (2026-12-25 and 2026-12-26, SHIPPED):** PRP [#461](https://github.com/gobikom/prp-framework/pull/461) merged at main `96b2f81`, tagged `v4.0.0`. It is a MAJOR release with three breaking changes: [#458](https://github.com/gobikom/prp-framework/pull/458) (`3f4d674`) removed the nine marketing and bot commands and the `/prp-mkt:` and `/prp-bot:` namespaces; [#459](https://github.com/gobikom/prp-framework/pull/459) (`9dd2e9f`) gave Codex and Antigravity one skill set in `.agents/skills/prp-<name>/` and removed the Antigravity adapter; [#460](https://github.com/gobikom/prp-framework/pull/460) (`436f34c`) merged `feature-review-agents` into `feature-review`, which now runs agents in parallel by default. Existing installs re-run `install.sh`; see `docs/migration/v3.0-to-v4.0.md`. [#467](https://github.com/gobikom/prp-framework/pull/467) merged at main `6516117`, tagged `v4.1.0`: `review-agents --single` ([#463](https://github.com/gobikom/prp-framework/pull/463)), `review` as a deprecated alias with `prompts/review.md` deleted ([#465](https://github.com/gobikom/prp-framework/pull/465)), 15 unused business agents removed and 16 kept ([#464](https://github.com/gobikom/prp-framework/pull/464)), round cap text set to 2 ([#462](https://github.com/gobikom/prp-framework/pull/462)), and one exact `## QA Verdict:` line for `done` ([#466](https://github.com/gobikom/prp-framework/pull/466)). See `docs/migration/v4.0-to-v4.1.md`.
- **v3.0.0 major release (2026-12-11, SHIPPED):** PRP [#381](https://github.com/gobikom/prp-framework/pull/381) merged at main `5fb43b7`, tagged `v3.0.0` with a [GitHub release](https://github.com/gobikom/prp-framework/releases/tag/v3.0.0). It is a MAJOR release because [#374](https://github.com/gobikom/prp-framework/pull/374) (`feat!`) removed `prp-ralph` (the command, its prompt and its Stop hook). The CHANGELOG Breaking Change Policy makes that a major bump and requires `docs/migration/v2.0-to-v3.0.md`; existing installs re-run `install.sh` to drop the stale ralph Stop hook. The release bundles #357, #361 (install writes PRP rules to `<git-common-dir>/info/exclude` when `.gitignore` is tracked, agent-devops#1521), #369, #372, #375, and [#379](https://github.com/gobikom/prp-framework/pull/379) (main `3f03cfc`). #379 is the sandbox hop walk that resolves `..` and name-prefix siblings like the kernel; it closed [#337](https://github.com/gobikom/prp-framework/issues/337) and [#343](https://github.com/gobikom/prp-framework/issues/343). Open follow-ups: [#380](https://github.com/gobikom/prp-framework/issues/380) (hop-walk Mediums), [#377](https://github.com/gobikom/prp-framework/issues/377) (canonicalise bound path inputs), [#382](https://github.com/gobikom/prp-framework/issues/382) (v3.0.0 doc precision).
- **Minimal-code ladder, v2.16.0 (2026-12-10, SHIPPED):** PRP [#348](https://github.com/gobikom/prp-framework/pull/348) added Phase 3.0 to `prp-implement` at main `e9d4cf7`: before writing code for each task, the implementer checks whether it is needed, already in the codebase, covered by stdlib or an existing dependency, and only then writes the smallest change. It applies only to code the plan did not ask for. A planned task, AC or RED test that is not implemented is a reported deviation, never a silent cut, and security and robustness controls always count as needed. The report gains a Minimal-Code Notes section (Reused / Cut, `SECURITY-RELEVANT` flag) carried into the 5.5 review context and the Phase 6 output. Released as v2.16.0 in [#350](https://github.com/gobikom/prp-framework/pull/350) at main `eed9b53` (continues [#349](https://github.com/gobikom/prp-framework/pull/349), closed at the round cap); goko and Mac checkouts fast-forwarded to `eed9b53`, no tag. Next: measure 5-10 PRs before rolling out further ladder items.
- **Declared Bats name reconciliation (2026-12-09, SHIPPED):** PRP [#338](https://github.com/gobikom/prp-framework/pull/338) added an independent hosted CI check at `6191bae`, exercising the actual embedded CI parser with Bats 1.13.0 JUnit fixtures and individual omission checks; the original full CI workflow was unchanged. PRP [#336](https://github.com/gobikom/prp-framework/pull/336) corrected internal double-quote normalization at main `53b3707`: bare double quotes are removed according to their quote context and escaped literal quotes remain. Exact-head CI passed 1,324 tests with zero failures/errors/skips, and the independent check rejected all five fixture omissions. [#335](https://github.com/gobikom/prp-framework/issues/335) closed; the separately observed host-dependent I4 mount test is tracked in [#337](https://github.com/gobikom/prp-framework/issues/337). Source CI changes, not a new framework release.

- **Canonical + overlay**: Single prompt file → platform-specific overlays add wrapping/frontmatter without modifying the source. Overlays support `wrap_before`, `wrap_after`, `skip_before` sections.
- **Two-round ceiling** — PRP 2.14.1 counts the input review and caps review-fix at two. The L2 producer checks the same final footer per trusted comment before dispatch and posting. A partially posted review consumes its run ID. The native Codex package shipped and was verified with 32 skills. [PRP #259](https://github.com/gobikom/prp-framework/pull/259), [README update](https://github.com/gobikom/prp-framework/pull/261).
- **Artifact-based verification**: `prp-review-agents` writes `.prp-output/reviews/pr-<N>-agents-review.md`. With `--single` it writes `pr-<N>-review-<tool>.md`, which is not multi-agent evidence. `safe-merge` blocks a merge that has no accepted review evidence.
- **Review stop** — One clean exact-head round can proceed through the merge checks. When R1 reports a blocker, any qualifying re-review is R2. Remaining blockers at that point follow the applicable follow-up or re-scoping rule.
- **prp-plan §Gate Compliance scaffold (2026-07-09, v2.13.0, agent-devops#799):** `prompts/plan.md` Phase 6 emits an always-present `## Gate Compliance` plan section (tiered: full new_feature/epic_kickoff/post_ship item→task mapping for user-facing changes; enumerated-`N/A` for internal-only, blanket-N/A rejected) so the pre-implement gate-audit (Layer 3) can mechanically verify operational compliance. Loose-coupling: prp scaffolds, `/gate audit` verifies — prp never hard-reads the gate rules YAML (stays tool-agnostic). Conditional `/gate` hint in the base prompt degrades gracefully for non-gate toolchains (no codex overlay — only claude-code has overlay support).
- **Plan artifacts committed to git (2026-07-09, #801):** prp-plan commits the plan artifact to the feature branch (`[ -n "$BR" ]` guards detached-HEAD; never main); prp-implement Phase 5.4 archives via `git mv` (not `mv`) so the completed/ move stays tracked (`.prp-output/**` is gitignored for NEW paths → a plain mv silently un-tracks it).

## See Also

- [soul-orchestra](soul-orchestra.md) — scores reference PRP commands; dev-task uses prp-run-all internally
- [multi-agents](multi-agents.md) — execution engine for PRP-based DAG workflows
- [soul-skills](soul-skills.md) — `soul install` distributes PRP adapters to agent repos
