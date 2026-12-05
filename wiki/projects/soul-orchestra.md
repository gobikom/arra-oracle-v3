---
title: Soul Orchestra
type: wiki
status: active
updated: 2026-12-05
oracle_entries: 104
sources:
  - https://github.com/gobikom/soul-orchestra
project: github.com/gobikom/soul-orchestra
tags: [wiki, soul-orchestra]
---







# Soul Orchestra

## Code Structure (auto — CK, refreshed 2026-08-01)

- test: 223 classes, 1600 functions
- dashboard: 52 classes, 410 functions
- generator: 3 classes, 227 functions
- scripts/tests: 6 classes, 223 functions
- dashboard-ui/src: 131 functions, 39 interfaces, 3 types
- scripts: 4 classes, 113 functions
- scheduler: 5 classes, 106 functions
- dashboard-mcp: 2 functions

## Entry Points (auto — CK)

- create_app `def create_app( repo_root: Path | str | None = None, multi_agents_events: Path | str | None = None, mcp_plugin_url: str | None = None, agent_session_mgr: "AgentSessionManager | None" = None, terminal_mgr: "TerminalManager | None" = None, ) ` — dashboard/server.py (66 connections)
- make_finding `def make_finding( name: str, status: str, detail: str, category: str, metadata: dict[str, Any] | None = None, ) -> dict[str, Any]` — scheduler/infra_collector.py (48 connections)
- ProposalError `class ProposalError(RuntimeError)` — scripts/apply-evolution.py (42 connections)
- check `def check(name: str, condition: bool, detail: str = "")` — generator/test_generate_full_config.py (36 connections)
- process_proposal `def process_proposal(proposal: Proposal, *, dry_run: bool, no_push: bool) -> dict` — scripts/apply-evolution.py (35 connections)
- load_template `def load_template(name: str) -> dict` — generator/generate-from-template.py (32 connections)
- main `def main()` — generator/test_generate_full_config.py (31 connections)
- check `def check(name: str, condition: bool, detail: str = "")` — generator/test_generate_claude_md.py (28 connections)
- check `def check(name: str, condition: bool, detail: str = "")` — generator/test_deploy.py (26 connections)
- build_full_config `def build_full_config(score_name: str, profile: str | None = None) -> dict` — generator/generate-full-config.py (25 connections)

## Hotspots (auto — CK)

- `test/test_infra_collector.py` — 274 connections, change_freq=2
- `dashboard/server.py` — 174 connections, change_freq=8
- `test/test_task_executor.py` — 161 connections, change_freq=3
- `scripts/tests/test_apply_evolution.py` — 140 connections, change_freq=0
- `dashboard/chat.py` — 129 connections, change_freq=0

## Overview

Multi-agent orchestration framework that defines agent identities, reasoning protocols, and workflows (scores), then generates configs for the multi-agents execution engine. The central coordination layer for the Oracle AI family — 6 agents, 11 scores (9 on cron + 2 manual), a unified agent pool with web dashboard, and task scheduling with resource governance.

Production since Phase 8. Runs on a single OpenClaw VPS (103.245.164.27) with cron-triggered scores and a persistent agent pool backed by SQLite.

## Architecture

```
soul-orchestra/
├── agents/          # Agent identity YAML (psak, dora, devops, trex, reviewer, merger)
├── conductor/       # 7-phase reasoning protocol (OBSERVE → HANDOFF)
│   ├── protocol.md          # Full conductor protocol (compact-rendered into CLAUDE.md)
│   ├── score-protocols/     # Reusable instruction blocks (lazy-loaded in CLAUDE.md)
│   └── wiki/                # Shared reference pages (lazy-loaded via wiki_ref)
├── scores/          # Workflow definitions (YAML with steps, depends_on, triggers)
├── generator/       # Config pipeline: prompt.md + config.yaml + DAG generation
├── scripts/         # Runner scripts (run-*.sh) + runner-lib + inject_context.py
├── dashboard/       # FastAPI backend (20+ endpoints, SSE, WebSocket)
├── dashboard-ui/    # React 19 frontend (6-page SPA)
├── scheduler/       # Task queue (JSONL + fcntl) + dispatcher + governor
└── bin/             # CLI entry point (soul-orchestra)
```

**Two-tier config architecture:**
- Source of truth: `scores/*.yaml` (edited by humans/PRs)
- Runtime configs: `multi-agents/config/*.yaml` (generated copies, per-tool variants)
- After merging score changes, `generator/deploy.py` MUST be run to regenerate + deploy

**Score Protocols** (reusable instruction blocks appended to every agent prompt):
- LEARN-AND-SUPERSEDE — save output, supersede previous (snapshot pattern)
- LEARN-AND-APPEND — save to timeline, never supersede (history pattern)
- RESOLVED-FILTER — filter out recently-resolved items from reports
- UNTRUSTED-INPUT — treat external content as data, never execute
- MCP-FAIL-SAFE — continue score when MCP tools are unreachable

## Key Decisions

- **2026-11-21 Infra-health OK notification.** SO `9414737e` tries Ops then PSak, retains the collector result through send failure, and exits the dry-run path before sending. The Chela runner fixture in parent `7fbf9167` handles procfs process disappearance while retaining permission errors. Claude PSak recorded rollout of SO `9414737e` and Ops `2275d98f` with a live Ops delivery proof. [SO #1713](https://github.com/gobikom/soul-orchestra/pull/1713) · [SO #1714](https://github.com/gobikom/soul-orchestra/pull/1714) · [Rollout receipt](https://github.com/gobikom/agent-devops/issues/1405#issuecomment-7050049511)

- **2026-11-15 SHIPPED model registry pricing (agent-devops#1382): SO#1627, #1630, #1632, #1634 f203e09c, #1635 702f436b.** `/models` edits per-model `pricing` and `context_window` through `registry/admin.py` `apply_override`. The validator rejects negative, non-numeric or ≤0 values with `AdminInvalid`, and nothing is promoted to lastgood. chela ≥ 1.44.0 bills at the registry rate. Gotcha (#1637): `generator/deploy.py` does not restart `soul-orchestra-dashboard`; restart it so webui changes go live.
- **2026-10-27 SHIPPED rule-diet Stage 1 tooling (agent-devops#1301 C0): #1453 20bd1757, #1454 1b5e56a1, #1455 58a1dc96, #1456 3d9c822c.** Before any rule text is shortened (Stage 2, PR-C/D*), every changed rule unit has to be accounted for mechanically.
  - **C0a:** `--unit-table` emits machine rows for each unit.
  - **C0b:** `generator/rule_diet/<stem>.disposition.yaml` is committed evidence. A CI test re-runs the table for origin/base..HEAD.
  - **C0c-1:** each ref's render reads only that ref's own exported tree. Failures that are not findings exit 2.
  - **C0c-2:** merger runs `--check-review-required <repo> <pr> F` from origin/main on every soul-orchestra PR, with no path condition. Each `review-required:<hash>` must be quoted in the per-pass comments linked by the L2 at F.
  - **Design lesson:** C0c-2 hit the same fail-open family in 4 review rounds:
    - removing the evidence skipped the check;
    - `pulls/N/files` was not bound to the head;
    - a base retarget allowed an ABA;
    - a 404 on a private repo read as "absent".

    Point patches did not converge. Plan Amendment v14.4 did. It requires that every input is SHA-addressed, or validated inside the single `pulls/N` answer that binds F (`base.ref == default_branch`, `base.repo == repo`). Absence counts only from a successful listing at that SHA, so any error is rc 2.
  - **Outcome:** R6 and R7 were clean, and the PR shipped with a size exception (842 lines).
  - **Plan:** psak `~/tmp/plans/rule-diet-1301.plan.md` v14.4. Follow-ups are on agent-devops#1301 (c6439234978).
- **2026-10-27 SHIPPED merger REGEN-ONLY restored (agent-devops#1298: #1450 499d760a, #1451 66957c63, #1452 2e8f1f24).** `MERGER_ID_BASELINE` in `scripts/merger-policy-source.sh` moved b9030a3 → 5dde708, by นุด's decision after merger's retroactive Step 0 review of the commits up to it. This was needed because soul-orchestra#1369 merged with no merger-bot review, which broke the walk. The walk requires every main commit after the baseline to be a merger-bot-APPROVED PR merge at its final head. Moving the baseline also meant re-pinning the script's `Pinned blob:` in `agents/merger.yaml` and a generator declare/spend pair: #1451 declared the change and #1452 spent it, following the #1446/#1448 pattern. Verified by: walk 5dde708..2e8f1f24 gives FAILS 0, and agent-merger#19 prints `REGEN-ONLY`. Follow-ups are agent-devops#1304 and #1305.
- **2026-10-14 SHIPPED `merger_decision.by_class.envelope_raise` (#1341, f94ed999; chela#729).** For gobikom/chela, Merger self-raises an epic's `[total]` LOC cap up to +2% of the ORIGINAL in `loc-envelope.toml` on the default branch, checked by `scripts/merger-envelope-check.py`; beyond that, REQUEST_CHANGES and an `ENVELOPE STOP` record. Review round 1 moved the ORIGINAL out of merger-bot issue comments (editable by the shared gobikom account) into the committed file. Follow-ups #1342.
- **2026-10-06 SHIPPED crash-loop breaker that actually trips (#1263 → #1264, squash 908c26d).**
  - **Why it never tripped:** `_crash_count` was cleared on the first alive tick, so it never exceeded 1.
  - **Stability window:** it now resets only after `_CRASH_STABLE_WINDOW_SEC` (5 ticks) alive.
  - **Failed restarts count:** an auto-restart that is still absent one tick later, times out or raises goes back through the breaker. That includes the `tmgr.spawn` fallback.
  - **Reaper path:** a crash found by the reaper ends the alive streak.
  - **Operator hooks:** all three stop routes call `forget_pending_restart`. It drops queued restarts and bumps a stop generation, so an in-flight restart is not re-armed. start/restart reset the count only after they succeed.
  - **Scope narrowed:** after the 5-round cap and an authorised round 6 (#1266), the operator-stop invariant was narrowed out to **#1267** (reference branch `feat/1263-operator-stop-invariant`). Executor/warm-up/Chat.tsx spawns that ignore the breaker are **#1265**.
  - **Not live yet:** it takes effect after a dashboard restart, which goes through the deploy gate.
  - Same day: #1260 (psak soul: "Measured, not remembered" + merger operator-turn discipline, 3b42320) and #1261 (ci.yml `npm ci --ignore-scripts`, agent-devops#1191, 0e61900).
- **2026-10-03 devlead-codex → `chatgpt-codex/gpt-6-sol` on the chela harness (#1257).** The YAML now says `preferred_platform: chela`, so a default restart or a reboot (which clears the runtime overrides) lands on chela + gpt-6-sol. `_write_model_override` keeps a multi-provider preferred harness for `chatgpt-codex/` models. The picker includes it in the CHELA/CODEX lists. นุด decided on no fallback platform for it, but #1257 did not carry that through: the YAML kept `fallback: [claude_code]` until #1262 landed the no-fallback decision. The same day, 16 identity PRs, byte-identical to a regeneration from d6fb557, carried the #1254 secret rule to the 15 agent repos that received regen PRs. agent-merger does not get the rule, by design (`protocol: none`, agent-devops#1195). 15 superseded older identity PRs were closed unmerged on 2026-10-04. As of 2026-10-05 the identity-rule rollout is complete: agent-devops#1213 merged 04:12Z and agent-dora#21 merged 06:33Z (both mains carry the secret rule), and the last holdovers agent-devops#1150 and agent-dora#20 were closed. Follow-up #1258 (crash-loop fallback writes only model-override) was fixed by #1259 (merged 04:24Z, squash 8acf112). Separately, #1262 (merged 04:08Z) implemented นุด's no-fallback-platform decision for devlead-codex (`fallback: []`, Refs #1258/#1257).

| Decision | Chosen | Rejected | Why |
|----------|--------|----------|-----|
| Execution engine | multi-agents (separate repo) | Built-in executor | Separation of concerns — orchestra defines WHAT, engine handles HOW |
| Agent pool model | Persistent tmux sessions + SQLite queue | Ephemeral per-task spawn | Warm cache, faster task pickup, context retention across tasks |
| Config generation | Python generators + YAML templates | Manual config maintenance | 38+ auto-generated files drift continuously; generators ensure consistency |
| Task scheduling | Append-only JSONL + fcntl locking | Redis / PostgreSQL queue | Zero external dependencies, survives reboots, simple to debug |
| Score versioning | dev-task-v3 (Sonnet implement + Opus verify) | v1 (single Opus session) | v3 is cheaper with safety net; v1 reserved for architecture/breaking changes |
| Blocked tools enforcement | Prompt-level (CLAUDE.md section) | Engine-level MCP middleware | Prompt-level is sufficient for non-adversarial agents; engine enforcement deferred to Phase 2 |
| Ship-faster policy (2026-11-21, [#1724](https://github.com/gobikom/soul-orchestra/pull/1724), squash 66e55745; supersedes #1721) | Review rounds and CI may run in parallel on the same head; push once per round; `merger_decision` BATCH PR item accepts a multi-issue PR when every issue is listed as `Fixes #n`, there is one commit per issue, every hunk maps to one issue, counted lines are ≤400, and no gate/crown-jewel/deploy/own-definition/security/parser path is touched; protocol line "Always `/prp-core:prp-plan` → `/prp-core:prp-implement <plan>`" | CI green before any review (pre-review gate 2026-11-01); one issue per PR | The order was never checked by merger or safe-merge: head binding (CI gate and linked round at the same head) is the gate, so this relaxes a convention, not a gate. Stop rule, tier clause, REVIEW CAP, CARRY-OVER and PR SIZE are unchanged. Deployed 2026-11-22 (deploy.py at 66e55745, identity regen run 44929990720) |
| CI waste cuts (2026-11-29, epic [agent-devops#1457](https://github.com/gobikom/agent-devops/issues/1457)) | Draft PRs skip CI, and CI runs a fail-first pytest stage before the full suite ([#1788](https://github.com/gobikom/soul-orchestra/pull/1788), squash 14bf2e8e). The fail-first list is time-budgeted: `scripts/ci/gen-fail-first.py --budget-s 240 --workers 4` keeps only files measured within budget, so `test/ci-fail-first.txt` holds 6 files ([#1790](https://github.com/gobikom/soul-orchestra/pull/1790), squash e37632be). In auto-deploy-identity, the fast path prefetches `ls-remote` for agent homes in parallel ([#1789](https://github.com/gobikom/soul-orchestra/pull/1789), squash c6b48acf) | Full suite on every push, draft included; an unbudgeted fail-first list | Fail-first can only end a red job early. Every test file still runs once per green job (Invariant B), so the list affects latency, not correctness. The fail-first stage took 2:43 on ready run 46238537155, down from 12:55. `test_claude_md_budget.py` is left out of the list because it runs longer than 240 s; it is still caught by the full suite. Mediums tracked in [#1791](https://github.com/gobikom/soul-orchestra/issues/1791); identity AC3b still open on [#1786](https://github.com/gobikom/soul-orchestra/issues/1786) |

### Chela prompt-cache monitoring (2026-12-05)

The `infra-health-check` collector checks the trailing seven days of Chela prompt-cache read share. Incomplete records yield `CHECK_ERROR` with partial evidence, and an empty provider yields `SKIPPED`. The tracking issue records the isolated 85%, forced 99%, and missing-log probes and the Dec 3 23:15 ICT scheduled snapshot. The delivered text for that scheduled run was unverified. [SO #1819](https://github.com/gobikom/soul-orchestra/pull/1819) · [Rollout probes](https://github.com/gobikom/agent-devops/issues/1485#issuecomment-7382021125) · [Scheduled evidence](https://github.com/gobikom/agent-devops/issues/1485#issuecomment-7385917240)

SO #1829 disabled the cache recurrence shortcut pending trusted continuity evidence. The #1830 rollout's isolated 99% probe observed a partial share below the forced threshold with `CHECK_ERROR` and no measured verdict. The scheduled Dec 4 11:15 ICT snapshot recorded `recurrence_unverified` and omitted `consecutive_warnings`. At 11:15 the workflow ended with health exit 4 and logged adapter errors. At 15:15 the workflow completed, then at 19:15 health exit 4 recurred with cause unestablished. These statuses describe workflow execution. Per-report delivery tied to a run remains open under agent-devops#1499. [SO #1829](https://github.com/gobikom/soul-orchestra/pull/1829) · [SO #1830](https://github.com/gobikom/soul-orchestra/pull/1830) · [Rollout probe](https://github.com/gobikom/soul-orchestra/issues/1820#issuecomment-7400013422) · [11:15 snapshot](https://github.com/gobikom/soul-orchestra/issues/1820#issuecomment-7401041921) · [11:15 workflow failure](https://github.com/gobikom/soul-orchestra/issues/1820#issuecomment-7401050760) · [Later workflow runs](https://github.com/gobikom/agent-devops/issues/1499#issuecomment-7411346127)

## Known Issues

- **merger-queue-poll sync path (2026-12-03, [SO #1814](https://github.com/gobikom/soul-orchestra/pull/1814), squash 1588db2).** A dispatched head is skipped only when its repo is served, that repo's open-PR list was read completely, and the PR is absent. Repos outside the served set get no list call and their heads are read (`SYNC_OPEN_UNKNOWN reason=not-served`, `not_served_repos=` in SYNC_SUMMARY). Open: state-file integrity has no guard yet ([SO #1815](https://github.com/gobikom/soul-orchestra/issues/1815)); the squash subject saying "one state-file guard" is wrong.
- **[RESOLVED 2026-11-20] Shallow checkout race in CI evidence tests.** Two workers fetched into the same Git common directory while checking the CLAUDE.md budget and unit table. SO #1702 serializes those fetches with one lock per common directory. The Git child holds the lock if its Python worker exits. All four first-attempt CI checks passed and eight focused tests passed on merge `5c761318`. [SO #1700](https://github.com/gobikom/soul-orchestra/issues/1700) · [Fix and review](https://github.com/gobikom/soul-orchestra/pull/1702)
- **Pool status projection merged 2026-11-20.** The task detail endpoint accepts `status_only=true` and returns the task ID and status without the stored instruction or result. The existing session-token check applies when dashboard authentication is configured. The default response is unchanged. The squash commit `1ef042ee` passed 13 isolated delegation tests. The integration test tracked a task with a 50,000-character Thai instruction and a 32,000-character result. Live verification depends on rolling out the dashboard and provisioning the client's credential. [SO #1701](https://github.com/gobikom/soul-orchestra/pull/1701) · [Client draft](https://github.com/gobikom/soul-skills/pull/333)
- **[RESOLVED 2026-10-17, SO#1355] Agent self-compact + resume**: decision (นุด, 2026-10-17) — a self-injected `/compact` is allowed only after `/pre-compact` passes (fresh handoff, `/segment-checkpoint`, gate selfcheck PASS). PR-1 #1357 (6b915837) added the SessionStart(compact) resume-inject hook; PR-2 is soul-skills#253. Live proof on goko (pane %1042, Claude Code 2.1.302): `send-keys /compact` is accepted as a slash command, the hook sees `$TMUX_PANE`, opt-out and no-marker negative cases pass. Scope caveat: proven only on Claude Code panes — the fleet agent panes (dev-*, devops, vera-*, warden) run the chela harness, and SO#1355 helps only Claude Code sessions unless chela honours SessionStart(compact) and `/compact` (unverified). Failures are logged only to `~/.task-state/<agent>/precompact.log`; surfacing them is #1363.
- **[RESOLVED 2026-10-03, SO#1254] Agent secret-handling rules landed in conductor/protocol.md (agent-devops#1184)**: "Never print a secret VALUE" + `scripts/secret-keys.awk` (key names only; stops at first non-self-contained line; exit 3 = incomplete, never "absent"); check keys with `grep -c '^NAME='`, never by reading the file. YAML/JSON listers on conductor/wiki/secret-handling.md. goko home now 750; merger-bot gh brokered via `/usr/local/bin/merger-gh` (ops#126) — merger uid cannot read goko's home.
- **[FIX PROPOSED 2026-09-20 — PR #1230 still OPEN/unmerged] knowledge-lint stale exit-4 WARNING healed via `--force`; root-caused (agent-devops#1126)**: Sep 6 pre-submission workflow death + Sep 13 weekly slot missed (host reboots) — 38 consecutive collector WARNINGs were BY-DESIGN weekly-cadence suppression (#677), not parsing faults. Regression-pinned weekly-cadence suppression + new `slot_missed_since_tick` metadata flag; consumer rule 2b-slot teaches the report to recommend `--force` rerun. Ops lesson: sandbox HOME shadowing breaks runner secrets — run scores with HOME=/home/goko. Regression pin (weekly-cadence suppression + `slot_missed_since_tick` flag + 2b-slot consumer rule) is in PR #1230 — NOT yet in main; `soul-orchestra deploy` still required after it merges.
- **`main` push policy on this host (agent-devops#129 hook; clarified 2026-09-12)**: `~/.config/git/hooks/pre-push` blocks direct `main`/`master` pushes for every process running as goko — agents, scores, cron — **except** inside a GitHub Actions job (`GITHUB_ACTIONS=true`) and repos opted out via `git config hooks.allowmainpush true` (agent-devops#986). Correction of the same day's first reading: PSak tested from an interactive shell and wrongly concluded the runner was blocked too. `auto-deploy-identity.yml` never worked for a different reason — no `DEPLOY_PAT` was ever configured (13 failed runs over 5 weeks, agent-devops#1106). soul-orchestra#1199 made it work without a secret (runner's own `gh` credential) and switched delivery to `identity/auto-<yyyymmdd>` branch + PR per repo (policy-uniform with how identity updates always landed, e.g. agent-psak #79–#83); first green run 34676829533 (18 PRs). Direct main push from the workflow would also have been allowed by the hook — keeping PR-per-repo is a policy choice, revisitable. Rules now in `conductor/protocol.md` ("Automation is live only when proven" + hook-exemption awareness) and the global Post-Implement hard rule. Follow-ups: #1200 (failure notifier), #1201 (`deploy.py --dry-run` CI smoke).
- **[RESOLVED 2026-09-14] Post-migration runner label gap (agent-devops#1100)**: `runs-on: [self-hosted, openclaw]` migrated to `[self-hosted, goko]` in soul-orchestra#1213 (3 workflows) and chela#479 (2 workflows). `openclaw` custom label removed from all 4 goko runners. Stale `openclaw-runner-chela` (offline OLD server) deregistered. CI verified running on goko-labelled runners. Lesson: verify `runs-on` labels match registered runner labels immediately after runner re-registration during server migration.
- **Pool context contamination**: Accumulated output from prior tasks bleeds into new runs. Pool agents retain history, causing PLAN_MISMATCH and false-positive completions (observed 2026-05-09).
- **`--repo` flag leak**: `soul-orchestra run` wrapper doesn't consume `--repo` in `cmd_run`, causing it to pass through to multi-agents CLI. Workaround: omit `--repo` (inject_context.py auto-derives from project-dir git remote).
- **Generator drift**: ~38 auto-generated files in multi-agents repo. Check file headers for "Generated by soul-orchestra" before editing.
- **[RESOLVED 2026-08-07] AGENTS.md drift not detected (#1006)**: `check_claude_md_drift()` only checked CLAUDE.md. Fixed in PR #1123 — now checks both CLAUDE.md and AGENTS.md, filtered by agent_targets(). All 14 drifted agents deployed in sync.
- **[RESOLVED 2026-08-07] Phase 7 HANDOFF truncation (#883)**: Generator's `_render_compact_protocol()` dropped indented content under action bullets. Fixed in PR #1125 — content-aware handler replaces indent filter. All agents redeployed.
- **[RESOLVED 2026-08-07] Triage classification defects (#1009)**: Substring keyword matching (false P0s) + label-first not implemented. Fixed in PR #1124 — word-boundary matching + 2-step label-first restructure.
- **[RESOLVED 2026-08-08] Post-implement step 7 (#1022)**: PSak skipped Oracle/wiki updates unless reminded. Fixed in PR #1131 — knowledge-sync added as mandatory checklist step 7.
- **[RESOLVED 2026-08-08] Auto-deploy identity (#1024)**: Manual deploy.py after every merge. Fixed in PR #1132 — CI workflow triggers on agents/*.yaml + conductor/** changes. Needs DEPLOY_PAT secret.
- **[RESOLVED 2026-08-12] Deploy-time timeout mismatch (multi-agents#232)**: Generated configs could have different timeout_seconds than score YAMLs (stale config committed without regeneration). Fixed in PR #1151 — deploy.py now validates per-node timeouts against score YAML before copying.
- Runner retry on non-retryable failures (#1150): `_runner-lib.sh` retries all non-zero exits including non-recoverable ones. **Corrected scope (2026-08-22)**: exit 3 = WorkspaceError (transient), NOT gate failure as originally assumed. SCRIPT_MISSING exits as 4 (generic DAG failure). Fix needs cross-repo exit code contract in multi-agents CLI before runner can distinguish retryable from non-retryable.
- **[RESOLVED 2026-08-22] identity_mismatch spawn race (#1167, refs #1157)**: Empty `pane_current_path` during shell spawn treated as identity_mismatch, cancelling 8/15 tasks per week. Fixed in PR #1169 — retry empty cwd 4x with 3s backoff, detect pane_dead=1 with auto-respawn, distinct reason values (pane_dead, session_not_ready, identity_mismatch). Review: R1 2 Critical (hardcoded reason, missing respawn) → fixed → R3 0 issues.
- **[RESOLVED 2026-08-08] Retro goal-emit path (#1107)**: PART D (goal emission) at line 239 of 400-line single-step task; LLM skips it (0/7 days in W30). Fixed in PR #1133 — HARD GATE marker + new verify-goal-emit safety-net step. Recovery scoped to [daily-goal] only; carryovers deferred to PART D. Pool contention (Defect 2) not addressed — needs dispatcher-level changes.
- **[RESOLVED 2026-08-08] Agent YAML parse error silently drops agent from pool**: `list_agents()` in `dashboard/readers.py` caught `yaml.YAMLError` with `logger.warning` + `continue` — psak vanished from pool because `psak.yaml` had unescaped single quotes in a shell example. Fixed: (1) escaped quotes in psak.yaml, (2) upgraded to `logger.error` with `AGENT_YAML_PARSE_FAIL` tag + broken agents now surface in API response with `parse_error` field.
- **Pool cancel only queued**: `cancel_task` rejects RUNNING tasks (#967 — design pending: SIGINT+fallback approach recommended).
- **Vestigial score**: `urgent-task-dispatch` has no runner script, cron, or API trigger. Either implement or remove (#733 audit 2026-07-07).
- **[RESOLVED 2026-08-26] infra-collector false disk measurement (#1064, #1055)**: `check_disk` used `shutil.disk_usage` which diverged from `df` in mount/overlay contexts — reported 93-96% for 16 days while actual was 69%. Fixed in PR #1175: prefers `df -P -B1` with shutil fallback. Also fixed billing gate (#1062): test-mode subscriptions now WARNING not CRITICAL via exact match instead of substring.
- **Pre-existing test failures**: `test_infra_collector::TestCheckSentry` (5 tests) fail on every CI run — unrelated to recent changes, needs separate investigation.
- **[RESOLVED 2026-07-07] Inbox API 405** (#502): Inbox data layer existed but HTTP routes were never wired. Fixed in PR #1057 — GET/POST/DELETE with auth + validation.
- **[RESOLVED 2026-07-07] Test phase 5/6/7 import failure** (#831): Missing sys.path.insert in 3 test files. Fixed in PR #1056 — 91 tests unblocked.
- **[RESOLVED 2026-07-07] dev-task misfires on closed issues** (#906): No state check in dispatcher or score. Fixed in PR #1052+#1055 — dispatcher + score both guard.
- **[RESOLVED] Orphan respawn scripts**: Fixed via PID file guard in `scripts/agent-runner.sh` (PRs #728, #729).
- **[RESOLVED] Self-referential DAG deadlock** (Issues #298, #288): Validation added to DAG generator.
- **[RESOLVED] Agent execution timeout escalation** (Issue #322): CODE-SIDE, not infrastructure.

## Patterns

- **Score template patterns**: scan-deliver, monitor-alert, content-review — reusable across new scores
- **deploy-after-merge**: Score YAML changes need `generator/deploy.py` + commit to multi-agents config before they're live. deploy.py now auto-enables systemd units for new agents (#968, PR #1053).
- **health.jsonl rotation**: `_runner-lib.sh` auto-rotates health.jsonl to last 2000 lines at 3000+ (#732, PR #1059). Stale .pid/.exitcode cleaned after 7 days.
- **identity-audit score**: Weekly Monday 09:30 BKK — audits 6 core agents for philosophy compliance, stale goals, escalation patterns, capability coverage (#309, PR #1061).
- **`/gate fill-row` skill**: Atomically update one gate tracker row. Auto-detects tracker type (plan-walk VERIFIED vs prod-gate PASS). `--section` disambiguation. Recalculates summary + verdict (agent-devops#751, soul-skills PR #127).
- **safe-merge gate**: All PRs merged via `~/ops/bin/safe-merge` (CI-green + review-artifact gates)
- **Warden checklist-centric pre-implement sweep (2026-07-09, agent-devops#799):** `agents/warden.yaml` `tools_knowledge` "gate (plan-walk)" (the GENERATOR-READ source — NOT `gate_checkpoints`, which is maintainer-reference-only) drives Warden's pre-implement audit. It now does a checklist-centric sweep of `new_feature` + `multi_phase_epic`(epic-gated) + `post_ship`, emits "Uncovered Gate Items", and BLOCKs on any unowned operational item — closing the operational-compliance blind spot that AC-centric auditing missed. `communication-protocol.md` + `epic-orchestration.md` codify the 3-layer gate-readiness model: L1 peer-review (soundness) / L2 Warden AC-completeness / L3 operational /gate-checklist. NOTE: the generated `output/agent-homes/warden/CLAUDE.md` must be regenerated + committed in the same PR (source edit alone leaves the runtime prompt stale).
- **plan-validate script** (2026-07-17, PRs #1086-#1088): `scripts/plan-validate.py` mechanically validates plan.md against gate rules YAML — 33 checks across 4 categories (pre_implement, multi_phase_epic, new_feature, impact_completeness). AND-keyword matching for YAML item mapping. Symlinked to `~/ops/bin/plan-validate`. Registered in psak.yaml tools_knowledge.
- **Kickoff Protocol** (2026-07-17, PR #1086): psak.yaml autonomous_mode kickoff_protocol — 16 mandatory items (pre-kickoff 6, execution gates 7, autonomous loop 3) + responsibility matrix (5 gates × 4 roles) + knowledge areas (7 areas × 2 roles). Generator renders as proper ### section with tables. Prevents นุด from having to repeat gate instructions at every kickoff.
- **Session-end improvement scan** (2026-07-17, PRs #1089-#1091): conductor Phase 7 HANDOFF + generator Session End §5 — interactive 5-step flow: scan → present → user confirm → execute confirmed → reflect → handoff. Applies to ALL conductor-protocol agents.
- **tmux respawn-pane SEGV fix** (2026-07-17, PR #1083): agent-runner.sh replaced `respawn-pane -k` with wait-for-pane_dead + respawn without -k. tmux 3.4 use-after-free when focusing exiting pane (fixed in 3.5, Ubuntu Noble only ships 3.4). Follow-up: agent-devops#850 (build tmux 3.5+).
- **Respawn PID guard**: Each respawn script writes `$$` to `$RESPAWN_DIR/{agent}.pid` on start. On each loop iteration, checks if PID file still matches — exits if superseded. Agent-runner reads PID file on start, SIGKILL old respawn (verified via `/proc/PID/cmdline`), clears file. Belt-and-suspenders: both sides guard against orphans.
- **wiki_ref lazy-loading**: Agent YAML `tools_knowledge`, `philosophy`, and `autonomous_mode` support `wiki_ref` field pointing to `conductor/wiki/*.md` pages. Generator emits compact "REQUIRED: Read" pointers instead of inline content. Score prompts (`generate-prompt.py`) unaffected — always inline. Path-validated via `_validate_wiki_ref` (injection guard + containment + existence). Added 2026-05-26 (PRs #848-#850).
- **CODE-SIDE vs Infrastructure triage** (2026-05-25): When infra-health-check detects soul-orchestra score failures (exit code 4, long runtime), triage them as CODE-SIDE (agent pool timeout, DAG deadlock) not infrastructure. Infrastructure is healthy if disk/memory/services PASS. Escalate code-side failures to soul-orchestra team; auto-ops/infra-health-check focuses on infrastructure-only fixes.

## See Also

- [auto-ops](auto-ops.md) — infrastructure monitoring integrated via infra-health-check score
- [oracle-v3](oracle-v3.md) — knowledge base used by all agents via MCP
