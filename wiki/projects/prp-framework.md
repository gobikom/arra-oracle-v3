---
title: PRP Framework
type: wiki
status: active
updated: 2026-12-29
oracle_entries: 32
sources:
  - https://github.com/gobikom/prp-framework
project: github.com/gobikom/prp-framework
tags: [wiki, prp-framework, workflow, cross-tool]
---

# PRP Framework

**Prompt-Run-Perfect** is a set of workflow commands for AI coding tools: plan, implement, review, fix, merge. Each command is one prompt, written once and generated for every tool.

## Status (v4.2.2, 2026-12-29)

- Main is `58bdd90`, tagged `v4.2.2` ([#481](https://github.com/gobikom/prp-framework/pull/481)). 4.x versions have tags only; the newest GitHub release is still v3.0.6, so read the tags or the [CHANGELOG](https://github.com/gobikom/prp-framework/blob/main/CHANGELOG.md) for the current version.
- 20 commands, 5 generated adapters, 16 Claude Code agents. `review` is a deprecated alias for `review-agents --single`.
- Removed in 4.0 and 4.1: the marketing and bot commands, the separate Antigravity adapter, `feature-review-agents` (now part of `feature-review`) and 15 business agents. Upgrade steps are in [docs/migration](https://github.com/gobikom/prp-framework/tree/main/docs/migration).

## Calling a command

| Tool | Form | Installed to |
|------|------|--------------|
| Claude Code | `/prp-core:prp-plan` | `.claude/commands/prp-core/` |
| Codex | `$prp-plan` | `.agents/skills/` |
| Antigravity | `prp-plan` | `.agents/skills/` (same files as Codex) |
| OpenCode, Gemini CLI | `/prp:plan` | `.opencode/commands/prp/`, `.gemini/commands/prp/` |
| thClaws | `/prp-plan` | `.thclaws/skills/` |
| Kimi and others | natural language | `adapters/generic/AGENTS.md`, written by hand |

The [Codex](https://github.com/gobikom/prp-framework/blob/main/docs/quickstart/codex.md) and [Antigravity](https://github.com/gobikom/prp-framework/blob/main/docs/quickstart/antigravity.md) quickstarts cover headless runs (`codex exec`, `agy -p`), required permissions and what each sandbox does not stop.

## Structure

| Path | What it holds |
|------|---------------|
| `prompts/` | The source of every command. Edit here. `prompts/overlays/<tool>/` adds text for one tool |
| `adapters.yml` | Names, descriptions and output format per tool |
| `scripts/generate-adapters.py` | Writes the 5 adapters from `prompts/`. Run it after every prompt edit |
| `adapters/` | Generated output, plus the hand-written agents, skill, plugin package and `generic/` |
| `scripts/install.sh` | Links the commands into a project's tool folders |
| `scripts/review/` | The deterministic parts of a review: private clone of the PR head, round guard, run id, shared tests, posting |
| `changelog.d/` | One changelog file per PR, folded into `CHANGELOG.md` at release |
| `tests/` | Bats suites; CI also checks that every declared test really ran |

## Key decisions

| Decision | Why |
|----------|-----|
| One source in `prompts/`, adapters generated | 20 commands for 5 tools is 100 files; edited by hand they drift apart |
| Installed as a submodule or clone with symlinks, not a package | Works offline, and updating `.prp` updates the commands |
| Multi-agent review: code, security and errors every round, other passes in round 1 only | Each pass gets its own focus, without paying for all of them again on a small fix |
| At most two reviews per PR, counting the first | Open-ended rounds cost more than they found; what is left after two is escalated |
| Review never runs the PR's code through the old interrogate pass ([agent-devops#1467](https://github.com/gobikom/agent-devops/issues/1467)) | That pass executed code under review. The flags are still accepted and ignored |
| Push once per round, review while CI runs ([#263](https://github.com/gobikom/prp-framework/pull/263)) | Waiting for CI, then review, then fixes multiplied the rounds. Merge still needs both at the same head |
| Review bash moved from the prompt into `scripts/review/` (4.2.0) | Scripts can be tested; bash inside a prompt cannot |
| `plan` always writes a Gate Compliance section ([agent-devops#799](https://github.com/gobikom/agent-devops/issues/799)) | A gate audit can check it. PRP does not read the gate rules itself, so it stays usable elsewhere |

## Cautions

- `.prp` must not be tracked as files in the target project. Since 4.2.0 `implement`, `run-all` and `issue-fix` stop before any work when it is.
- After an update that adds or removes commands, run `install.sh` again. Links refresh the content of existing commands, not the list of commands.
- When a PR changes prp-framework itself, its review runs the helper scripts from that PR's own head, because `.prp` points at the repository under review. Read changes in `scripts/review/` with that in mind.
- `adapters.yml` and the generated adapters conflict easily when two PRs edit prompts. Merge one, rebase the other, regenerate.
- `review-agents --single` is one session. It does not count as multi-agent evidence for `safe-merge`.

## Open work

- No open issues as of 2026-12-29.

## See also

- [soul-orchestra](soul-orchestra.md): scores call PRP commands
- [multi-agents](multi-agents.md): runs PRP-based workflows
- [soul-skills](soul-skills.md): skills installed next to the PRP commands
