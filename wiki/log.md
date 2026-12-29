# Wiki Change Log

Append-only record of wiki page updates.

| Date | Action | File | Notes |
|------|--------|------|-------|
| 2026-05-09 | created | index.md | Initial catalog with 4 pilot pages |
| 2026-05-09 | created | projects/soul-orchestra.md | Initial synthesis from Oracle entries |
| 2026-05-09 | created | projects/clienta-ai.md | Initial synthesis from Oracle entries |
| 2026-05-09 | created | projects/auto-ops.md | Initial synthesis from Oracle entries |
| 2026-05-09 | created | projects/oracle-v3.md | Initial synthesis from Oracle entries |
| 2026-05-22 | updated | projects/soul-orchestra.md | Added orphan respawn guard pattern + resolved known issue |
| 2026-05-22 | updated | projects/oracle-v3.md | Added stdio guard pattern, MCP config locations, resolved stdio bypass issue |
| 2026-05-24 | updated | projects/clienta-ai.md | +8 learnings: Docker base image, UAT manual trigger, a11y WCAG, QA waves, Stripe DOM change, batch orchestration |
| 2026-05-24 | updated | projects/auto-ops.md | +1 learning: swap/memory monitoring via /proc/meminfo (PR #39) |
| 2026-05-26 | created | systems/services.md | OpenClaw VPS service inventory — ports, paths, status |
| 2026-05-27 | updated | projects/soul-orchestra.md | +wiki_ref lazy-loading pattern, conductor/wiki/ in architecture tree |
| 2026-05-27 | note | — | PRP token optimization tools merged (prp-framework#96). 4 tools: prp-explore, prp-validate, prp-diff, prp-state. Tracking via agent-devops#340 |
| 2026-06-01 | updated | projects/soul-orchestra.md | +2 resolved issues (#298/#288 DAG deadlock, #322 timeout); +1 pattern (CODE-SIDE vs infra triage); oracle_entries: 57→62 |
| 2026-06-01 | updated | wiki/index.md | soul-orchestra entry count updated (54→62), index refreshed |
| 2026-06-07 | updated | projects/clienta-ai.md | v1.3.5/v1.3.6 shipped, v1.3.7 in progress, gate-keeper + reseller patterns |
- 2026-06-08: clienta-ai.md — v1.3.7 shipped milestone (was 'in progress')
| 2026-06-12 | created | projects/my-ai-soul-mcp.md | Initial synthesis — 18 MCP tools, dual storage, hybrid search, soul evolution |
| 2026-06-12 | created | projects/multi-agents.md | Initial synthesis — DAG executor, pool executor, platform adapters, workspace comms |
| 2026-06-12 | created | projects/prp-framework.md | Initial synthesis — 32 commands, 6 adapters, review-fix loop, token optimization |
| 2026-06-12 | created | projects/soul-skills.md | Initial synthesis — soul CLI, 18 platforms, profiles, skill discovery |
| 2026-06-12 | created | projects/sniper-s50.md | Initial synthesis — S50 backtesting, options trading, walk-forward validation |
| 2026-06-12 | created | projects/btc-trend-hunter.md | Initial synthesis — BTC scalping bot, archived status, lifecycle docs |
| 2026-06-12 | created | projects/agent-psak.md | Initial synthesis — home repo pattern, conductor protocol, memory dual-system |
| 2026-06-12 | updated | wiki/index.md | +7 project pages (4→11), total_pages: 5→12 |
- 2026-06-30 wiki-refresh: CK enrichment — soul-orchestra
- 2026-06-30 wiki-refresh: CK enrichment — agent-psak, auto-ops, btc-trend-hunter, clienta.ai, multi-agents, my-ai-soul-mcp, arra-oracle-v3, prp-framework, sniper-s50, soul-orchestra, soul-skills
- 2026-07-01 clienta-ai: 3 resolved issues (UAT OOM, runner phantom-busy, WS typing feedback)
2026-07-07 | soul-orchestra | Updated Known Issues (3 new active, 3 newly resolved), Patterns (deploy systemd auto-enable, health.jsonl rotation). Batch cleanup: 14 issues closed, 11 PRs.
2026-07-08 | soul-orchestra | Added identity-audit score + /gate fill-row skill patterns. Updated oracle_entries 63→65. 5 carryovers superseded.
2026-07-08 | agent-psak | clienta-ai: prod infra health audit — added billing webhook-only architecture, Stripe webhook fix (#1860), migration auto-resolve, backup→R2, Production Infra Health Audit pattern. oracle_entries 64→66. 1 learning superseded (stripe-live-price-IDs). Issues #1858/#1859/#1860/#1868.
2026-07-09 | agent-psak | Gate-mechanical + tooling batch (#799/#800/#801/#797/#131). soul-skills: adapter-parity known-issue + /gate checklist-centric pre-implement sweep pattern (oracle_entries 8→10). soul-orchestra: Warden checklist-centric sweep + 3-layer gate-readiness pattern (65→66). prp-framework: §Gate Compliance scaffold + commit-plan-artifacts patterns (22→24). 5 PRs merged across 4 repos; behavior-proven (AC5 BLOCK 14 / AC6 PASS 0). No supersede — new learnings extend existing checklist-driven/plan-walk rules.
2026-07-10 | soul-orchestra | +1 key decision (blocked_tools enforcement approach) | PSak
2026-07-10 | soul-skills | +1 pattern (skill usage tracking hook) | PSak
2026-07-10 | oracle-v3 | +1 pattern (E1 threat scanning write+read paths) | PSak
2026-07-10 | my-ai-soul-mcp | +1 pattern (E1 threat scanning _save_to_storage+read paths) | PSak
- 2026-07-15: clienta-ai — v1.12.0 Prepaid Credits shipped, 17/17 ACs, Stripe webhook lesson, widget bundle lesson
2026-07-17 | clienta-ai | PSak | +3 [RESOLVED] entries (post-v1.13 GA fixes: #2043 publicAuth guard, ci-web e2e-smoke, #2035 idempotency lease-lost)
- 2026-07-17: clienta-ai — v1.14.0 Trust Center Phase 2 shipped, 4 new API endpoints, follow-ups #2067/#2069/#2070
- 2026-07-17: Added login token field name + staging account mapping to Known Issues (agent-devops#876)
- 2026-07-17: soul-orchestra — added plan-validate, kickoff protocol, session-end improvement scan, tmux respawn fix (PRs #1083-#1091)
2026-07-19 | psak | Added: v1.15.2 schema drift resolution, CI self-hosted migration, updated oracle_entries 74→77
2026-07-20 | psak | Added: re-embed script fixes resolved (#2153/#2154), oracle_entries 77→78
2026-07-25 | psak | Added: wiki/projects/chela.md — new page (นุด-approved): Phase 0 + locked baselines + Plan B context, oracle_entries 3
2026-07-26 | psak | Added: oracle-v3 P1 known issue — duplicate indexing (~2,559 arra_learn-paired files carry an indexer twin; all 4,141 indexer-scheme rows have NULL expires_at so they never expire) is why expired entries stay searchable; corrects an earlier "read path never filters" diagnosis. Refs agent-devops#960, soul-orchestra#1107. oracle_entries 16→17
- 2026-08-01 wiki-refresh: CK enrichment — agent-psak, auto-ops, btc-trend-hunter, chela, clienta.ai, multi-agents, my-ai-soul-mcp, arra-oracle-v3, prp-framework, sniper-s50, soul-orchestra, soul-skills
2026-08-07 | psak | oracle-v3: Updated known issues with 2026-08-07 health-check data (2,317 orphans, 1,168 drifted, arra_learn skip root cause). oracle_entries 17→18
2026-08-07 | psak | oracle-v3: +2 [RESOLVED] entries (#1010 supersede twin-row, #1012 arra_learn drift). oracle_entries 18→20. soul-orchestra: +1 [RESOLVED] #1006 AGENTS.md drift. 70→71. my-ai-soul-mcp: +1 [RESOLVED] #1011 FTS project column. 22→23
2026-08-07 | psak | auto-ops: +1 [RESOLVED] hook lockout+orphans (#1004/#1005). 20→21. soul-skills: +1 [RESOLVED] ping-reply insurance (#1003). 11→12
2026-08-07 | psak | soul-orchestra: +2 [RESOLVED] Phase 7 HANDOFF truncation (#883, PR#1125) + triage classification (#1009, PR#1124). 71→73
2026-08-08 | psak | clienta-ai: +2 [RESOLVED] Prisma raw SQL (#931, PR#2218) + runner concurrency (#796, PR#2219). 78→80. auto-ops: +1 [RESOLVED] secret staleness check (#932, ops#89). 21→22
2026-08-08 | psak | chela: +2 [RESOLVED] chela-dev promoted (#951) + soul-evolution candidate closed (#949). 3→5
2026-08-08 | psak | soul-orchestra: +2 [RESOLVED] post-implement step 7 (#1022, PR#1131) + auto-deploy CI (#1024, PR#1132). 73→75. auto-ops: +1 [RESOLVED] docs-only safe-merge (#1023, ops#90). 22→23
2026-08-08 | psak | soul-orchestra: +1 [RESOLVED] retro goal-emit (#1107, PR#1133). 75→76. ops: +2 [RESOLVED] cleanup squash (#86) + bypass class-split (#56), both PR#91
- 2026-08-08: chela.md — pre-M7 sweep 28/28 complete (#151 PR #171 merged), oracle_entries 8→9
- 2026-08-08: soul-orchestra.md — [RESOLVED] agent YAML parse error silent drop, oracle_entries 76→77
- 2026-08-08: clienta-ai.md — added 3 [RESOLVED] entries (gitleaks baseline #2211/#2223, i18n #2230, WebSocket pub/sub #2229), updated test-accounts source path, bumped oracle_entries 80→83
- 2026-08-09: clienta-ai.md — 3 [RESOLVED] + 1 [CLOSED] entries (#2212 gitleaks action, #2182/#2183 flaky E2E, #2059 KB re-index duplicate), oracle_entries 83→85
- 2026-08-10 | chela | v1.3.0-v1.3.1: interactive mode (#212, 10 ACs verified), GLM URL fix (#214), GLM_BASE_URL env (#215). D6 trial 4/4 pass. | psak
- 2026-08-11 | chela | #188 AGENTS.md fallback (PR #219), #187 skill/slash support (PR #220), #217 shared setup refactor (PR #218), #216 vendor-audit MANIFEST fix. 8 PRs this session (#213-#220). CI green. | psak
- 2026-08-11 | chela | #221 dynamic model name (removed hardcoded Opus 4.6 from system prompt). Interactive respawn + subscription auth for pool agents. chela_interactive default=true. | psak
- 2026-08-12 | chela | #182 --verbose flag (PR #224): VerboseObserver prints tool/text/result to stderr. Review found UTF-8 byte-slice panics — fixed with char-boundary-safe truncation + catch_unwind isolation. LOC baseline updated. | psak
- 2026-08-12: agent-psak — [RESOLVED] verification scripts (PR #81), stale Oracle goals cleanup (7 entries), duplicate dispatch root cause (soul-orchestra#1150)
- 2026-08-12: soul-orchestra — [RESOLVED] deploy-time timeout validation (#1151 merged, multi-agents#232 closed), runner retry issue filed (#1150)
- 2026-08-14: chela — v1.7.0 shipped (#276/#278): interactive persistence for pool agents, 4-round review, 17 findings fixed
- 2026-08-14: chela — v1.8.0 shipped (#280/#281): structured event log, agent identity, lifecycle events, chela logs CLI
- 2026-08-14: chela — v2 Smarter Core epic (#283): 8 tracks, 3 Oracle learnings (design-gaps, competitor-landscape, code-intelligence-a-b), 4 new tools planned (#290)
- 2026-08-15: chela — v1.9.0 shipped (#290/#299): 3 new tools (write_file, glob_search, http_fetch), 4 review rounds, 24 findings fixed. Binary deployed.
- 2026-08-16 | chela | PSak | [RESOLVED] infra gaps #301/#302/#303 (PR #304), vendor-audit #305 (PR #306). Wiki: status+known-issues updated, oracle_entries 24→25.
- 2026-08-17 | chela | PSak | v1.11.1: agent_send+agent_list (#309/#310) merged+reviewed, post-review fixes. Plans approved: #311/#312 observability (R4), #313 fallback (R6). oracle_entries 25→26.
- 2026-08-17 | chela | PSak | v1.12.1: CLI wiring #325 (--fallback arg). Fallback chain fully usable. #313 complete. oracle_entries 26→27.
- 2026-08-18 chela: v1.13.0 shipped — agent observability (#311/#312), subprocess fix (#336/#338), E2E verified. Status + Known Issues updated.
- 2026-08-18 chela: v1.13.1 — fallback follow-up fixes (#328). Status updated.
- 2026-08-19 chela: v1.14.0 — Task State Machine shipped (#285), max_iterations fix (#277). 3-agent review caught 2 critical gate bypasses. v2 Track 1 complete.
- 2026-08-19 chela: v1.15.0 — 3-tier Task Awareness + Built-in Skills (#347). 8 review rounds, 13 findings. Auto delegation TaskState, built-in skills, durable callback, done-gate hardened.
- 2026-08-22 chela: v1.16.0 — Dynamic loop termination (#350, 10K safety backstop), bridge-mode delegation callback credit (#346, closes duplicate-auto-callback gap), defensive logging (#356). 4 PRs, 10 review agents, CI timeout 10→15 min. oracle_entries 31→33.
- 2026-08-22 | soul-orchestra | [RESOLVED] #1167 identity_mismatch spawn race (PR #1169), #1150 scope corrected (exit 3 = WorkspaceError) | psak
- 2026-08-22 | chela | [RESOLVED] agent-devops#1056 harness parity — v1.17.0 global CLAUDE.md discovery + MCP fixes (PSak)
- 2026-08-26 chela: epic reconciliation — 9 epics verified (27/68 ACs done), all issue checklists updated, #196 closed, Oracle learning superseded
- 2026-08-26 | soul-orchestra | [RESOLVED] infra-collector false disk (#1064) + billing gate test-mode (#1062) — PR #1175 merged
- 2026-08-27 chela: epic #382 Continuous Conversation COMPLETE — 3 layers shipped (PRs #383/#385/#386), v1.19.0 deployed, 20 review fixes, E2E verified. Follow-ups: #387, #388.
- 2026-08-30 chela: #389 --continue flag + #390 hook system Phase 1 shipped (PRs #391/#392). Plans peer-reviewed 5 rounds (13 findings). E2E verified.
- 2026-08-30 chela: v1.20.0 shipped — panic-path hardening #366-#370 (PR #394), version bump (PR #393). PR #371 closed, cherry-picked fresh. Repo fully clean: 0 PRs, 0 branches.
| 2026-08-30 | updated | projects/sniper-s50.md | 3 new learnings: futures TP monitor, EOD sweep, ATR dynamic TP (2026-08-26) |
| 2026-08-30 | updated | projects/agent-psak.md | Bumped entry count for friction-report learning |
| 2026-09-01 | updated | projects/auto-ops.md | +2 Oracle entries: real-infra auth validation and consumer-sweep operational rollout patterns |
| 2026-09-03 | updated | projects/auto-ops.md | +1 Oracle entry: headroom-proxy 192k crash loop fix (ConditionPathExists, headroom-deploy script, PR #62) |
- 2026-09-09: clienta-ai.md — v1.18.0 Intelligent RAG Pipeline shipped (clarify+entity+recency ON by default)
- 2026-09-10: clienta-ai.md — fix PR reference for raw SQL camelCase (#931): #2218 never merged, actual fix is #2263
- 2026-09-10: clienta-ai.md — fix PR ref for raw SQL camelCase (#931): #2218→#2263
- 2026-09-10: chela.md — v1.28.0 Content Store shipped (#440): new chela-store crate, 3 tools, agent_send --ref, CLI, integration roadmap (#457-#461)
- 2026-09-12: chela#313 fallback chain — sonnet hop dead (bare → provider_auth; agent/ rejected, SO#1187 reverted by SO#1189), gap → chela#247; #442 gpt-5.5 restored upstream — PSak
- 2026-09-12: soul-orchestra Known Issues — runner label gap (agent-devops#1100): workflows runs-on openclaw vs runners goko; temp label fix — PSak
- 2026-09-12: chela.md — [RESOLVED] chela#442 sticky-model reset F17 (PR #463 d24d1c5); #223 LOC baselines (PR #462 9b2e18f) — PSak
- 2026-09-12: chela.md — [RESOLVED] bare claude-sonnet-5 via subscription: Claude Code request shape (chela#474) + agent-runner flag (SO#1198); binary deployed — PSak
- 2026-09-12: soul-orchestra.md — Known Issues: host invariant (no main pushes for runners/cron, #129), auto-deploy-identity resolved via PR-per-repo (SO#1199, run 34676829533), rules #1200/#1201 — PSak
- 2026-09-14: chela.md — [RESOLVED] chela#472 context_length_exceeded kills merger (PR #480 5260921): error misclassification + no compact+retry + window not re-derived on fallback — PSak
- 2026-09-20 | chela | +[SHIPPED] chela#491 Secret Isolation (PR #501) | psak
2026-09-20 clienta-ai: added v1.19.0 (intent classification + tone analysis shipped)
- 2026-09-23 chela: v1.34.0 shipped (#554 mark_ac+auto-infer+bridge-reset, #555 retry-scan, #553 UX batch). LOC budgets: kernel 7220, chela 5180, total 37660.
2026-09-26 chela: #577 system-prompt-slim shipped (PR #585) — 6 thclaws patterns ported, prompt override cascade pattern added
- 2026-09-27: chela — added [RESOLVED] chela#606 GLM planning phase fix (PR #607, v1.36.1)
- 2026-10-02: chela — SHIPPED chela-deploy bwrap sandbox (agent-devops#1169, ops#120 e954daa): all cargo and tree code sandboxed, fresh target dir per round (full build ~4-5 min, AC3 accepted)
- 2026-10-03: oracle-v3 — SHIPPED real CI on the fork + Wiki check (agent-devops#1204/#1205, PRs #118 #119); PROJECT.md gotchas + README wiki commands — PSak
- 2026-10-04: wiki-freshness sweep (knowledge-lint at-3eec60c163cc) — 10 pages updated from Oracle learnings newer than each page: agent-psak (SO#1252 exit-4 dispatcher pattern), auto-ops (safe-merge audit facts + lefthook incident), clienta-ai (UAT v1.18.0 stuck 7d), multi-agents (DAG fan-out + is_available race), my-ai-soul-mcp (tool-array ~3K tok), prp-framework (gen-ai-context sandbox leak), sniper-s50 (#207 feed-stale + zero-width ORB), soul-orchestra (secret-handling + 2b-slot), soul-skills (PR#211 reap near-miss + lefthook), chela (#610 Monitor entry, completing stranded 09-29 WIP). oracle-v3 fresh via #120; btc-trend-hunter skipped (archived-by-design).
- 2026-10-05: auto-ops#67 session sync — auto-ops (merge audit phase 1 live: ops#128/#129/#130, B7 51 TP / 1 FP), soul-skills (CI on goko runner #214), soul-orchestra (devlead-codex gpt-6-sol on chela #1257; identity backlog cleared) — PSak
- 2026-10-06: auto-ops#67 session sync (2) — soul-orchestra (#1264 crash-loop breaker shipped, narrowed; #1267/#1265 open; #1260 #1261), auto-ops (ops#132 B7 FP root fix, ops#133 hooks-guard detection, ops#135 Telegram plugin presence live; ops#136 pending) — PSak
- 2026-10-09: chela v1.39.1→v1.39.2 batch shipped (#645/#646/#647/#648/#650/#652/#653); #633 ac38 was real monitor data loss (front_abs); open #469 part 2, #654 — PSak goko session.
- 2026-10-10: chela v1.39.3→v1.39.4 shipped (#656 closes #654 dropped_bytes accounting; #658 closes #469 part 2 decision prompt via 0600 --prompt-file; bumps #657/#660); #633 decision A (conditional: safe-merge chela-deploy hook installs of merger-vouched gobikom/chela merges are an approved route; conditions in post-task §G.2, soul-skills#222 merged 3cb4a0e3f) — PSak goko session.
- 2026-10-14: chela#729 envelope_raise shipped — soul-orchestra#1341 (f94ed999) + chela#742 mirror (5026938ad) + PROJECT.md #1346/#745; chela.md and soul-orchestra.md updated — PSak goko session.
- 2026-10-21: session sync 2026-10-17 mandate — clienta-ai (#2317 SLA monitor 183d615e + UAT measurements, CI collision fixes #2314/#2324/#2325, #2313, #2328, deploy-uat.yml defects, #2330), soul-skills (#248, #253 self-inject, #255 v1.1.0), soul-orchestra (SO#1355 self-compact + resume, #1357), auto-ops (ops#191 disk-hygiene build guard) — PSak-Mac session.
- 2026-10-27: agent-devops#1298 merger REGEN-ONLY restored — soul-orchestra#1450/#1451/#1452 (MERGER_ID_BASELINE b9030a3→5dde708, blob re-pin, generator declare/spend); soul-orchestra.md Key Decisions updated — PSak goko session.
- 2026-10-27: agent-devops#1301 rule-diet Stage 1 tooling shipped — soul-orchestra#1453/#1454/#1455/#1456 (C0a/C0b/C0c-1/C0c-2, last 3d9c822c); soul-orchestra.md Key Decisions updated with the v14.4 binding-invariant lesson — PSak goko session.
- 2026-11-15: agent-devops#1382 model registry pricing — chela.md status v1.44.0 (chela#890/#891/#895); soul-orchestra.md Key Decisions (SO#1627–#1635, #1637 gotcha) — PSak goko session.
- 2026-11-19 — PRP 2.14.1 shipped the two-round ceiling and L2 posting check. The project page and wiki index record the verified native package and the consumer jq follow-up. [PRP #259](https://github.com/gobikom/prp-framework/pull/259), [PRP #260](https://github.com/gobikom/prp-framework/issues/260).
- 2026-11-19: soul-skills#329 CI test deadlines documented with exact merge and run evidence in soul-skills.md.
- 2026-11-19: soul-skills#330 self-hosted CI job budget recorded with exact merge and first-attempt evidence.
- 2026-11-20 — Recorded Chela 1.46.0 install evidence and the separately merged 1.46.1 timeout floor in chela.md. [Install receipt](https://github.com/gobikom/agent-devops/issues/1386#issuecomment-7016404410) · [Chela #948](https://github.com/gobikom/chela/pull/948)
- 2026-11-20 — Documented the merged pool status projection and its live verification dependencies in soul-orchestra.md. [SO #1701](https://github.com/gobikom/soul-orchestra/pull/1701)
- 2026-11-20 — Recorded the shallow-checkout CI evidence race and its lock-lifetime fix in soul-orchestra.md. [SO #1702](https://github.com/gobikom/soul-orchestra/pull/1702)
- 2026-11-20 — Recorded delegate-dev client authentication, task tracking and live verification status in soul-skills.md. [Soul Skills #333](https://github.com/gobikom/soul-skills/pull/333)
- 2026-11-21 — Recorded CI notification routing and main test receipts in multi-agents.md and auto-ops.md, plus the infra-health OK source and rollout receipt in soul-orchestra.md. [Telegram follow-up](https://github.com/gobikom/agent-devops/issues/1405)
- 2026-11-22 — Recorded the ship-faster policy (push once, review alongside CI, batch PR) in soul-orchestra.md and prp-framework.md. [SO #1724](https://github.com/gobikom/soul-orchestra/pull/1724), [PRP #263](https://github.com/gobikom/prp-framework/pull/263)
- 2026-11-29 — Recorded the CI waste cuts (draft skip + fail-first stage, time-budgeted fail-first list, parallel identity ls-remote prefetch) in soul-orchestra.md. [SO #1788](https://github.com/gobikom/soul-orchestra/pull/1788), [SO #1789](https://github.com/gobikom/soul-orchestra/pull/1789), [SO #1790](https://github.com/gobikom/soul-orchestra/pull/1790)
- 2026-12-01 — Recorded the advisory interrogate pass (R1-only, selector-gated, sandboxed, never posted) shipped in PRP v2.15.0 in prp-framework.md. [PRP #299](https://github.com/gobikom/prp-framework/pull/299) (wiring), [PRP #300](https://github.com/gobikom/prp-framework/pull/300) (release cut), [agent-devops#1456](https://github.com/gobikom/agent-devops/issues/1456)
- 2026-12-02 — Recorded PRP v2.15.1/v2.15.2 patch releases and the manual release-version sync gap in prp-framework.md. [PRP #301](https://github.com/gobikom/prp-framework/pull/301), [PRP #303](https://github.com/gobikom/prp-framework/pull/303), [PRP #304](https://github.com/gobikom/prp-framework/pull/304), [PRP #305](https://github.com/gobikom/prp-framework/pull/305), [PRP #306](https://github.com/gobikom/prp-framework/issues/306)
- 2026-12-03 — Recorded the merger-queue-poll sync-path fix and the open state-file guard gap in soul-orchestra.md. [SO #1814](https://github.com/gobikom/soul-orchestra/pull/1814), [SO #1815](https://github.com/gobikom/soul-orchestra/issues/1815)
- 2026-12-05 — Recorded the Chela cache-share rollout, scheduled snapshot evidence, and intermittent report workflow failure in `soul-orchestra.md`. [Cache-share rollout](https://github.com/gobikom/agent-devops/issues/1485#issuecomment-7382021125) · [Scheduled snapshot](https://github.com/gobikom/soul-orchestra/issues/1820#issuecomment-7401041921) · [Workflow failures](https://github.com/gobikom/agent-devops/issues/1499#issuecomment-7411346127)
- 2026-12-05 — Updated `prp-framework.md` for static-only source review and v2.15.3 metadata on main. Published tags still end at v2.15.2. [Retirement evidence](https://github.com/gobikom/agent-devops/issues/1467#issuecomment-7433612778) · [Release parity test](https://github.com/gobikom/prp-framework/pull/307) · [Source metadata](https://github.com/gobikom/prp-framework/pull/334) · [Tagged versions](https://github.com/gobikom/prp-framework/tags)
- 2026-12-05 — Clarified `prp-framework.md` scope for PRP retirement evidence (follow-up to #155, tracked in #156): PRP main `ccbee91` stubs, nine isolated invocations and the 2.14.1 Codex cache are recorded as separate observations (execution checkout not stated; reviewed source and discovered local surface only); former helpers remain as disconnected artifacts; v2.15.3 is source metadata only with no verified plugin installation or fleet rollout; v2.15.0 added to Release history. [Inert checks](https://github.com/gobikom/agent-devops/issues/1467#issuecomment-7433522970) · [Closure](https://github.com/gobikom/agent-devops/issues/1467#issuecomment-7433612778) · [Source verification](https://github.com/gobikom/prp-framework/pull/334#issuecomment-7413950656)
- 2026-12-05 — Recorded the positive Telegram report receipt and 0.2.0 source metadata in `multi-agents.md`. The `http-2xx` evidence records webhook transport acceptance. Receipt rollout and live verification remain pending. [Receipt source](https://github.com/gobikom/multi-agents/pull/259) · [Post-task evidence](https://github.com/gobikom/agent-devops/issues/1499#issuecomment-7435108411)
- 2026-12-05 — Recorded Soul Skills #363 B1b/B1c source evidence in `soul-skills.md`: unexpected probe returns, exact qualification clock bounds, and 1.4.2 source metadata with an isolated build on main `fd7bfef`. Source-only; no release, install or authority activation. [#376](https://github.com/gobikom/soul-skills/pull/376) · [#380](https://github.com/gobikom/soul-skills/pull/380) · [#381](https://github.com/gobikom/soul-skills/pull/381) · [Evidence](https://github.com/gobikom/soul-skills/issues/363#issuecomment-7436282512)
- 2026-12-06 — Corrected `multi-agents.md` (supersedes the 2026-12-05 "rollout and live verification remain pending" line above): the report receipt is recipient-confirmed (transport `http-2xx`, no Telegram API ID) and the 0.2.1 compatibility source (#262, #263 `24563708`) is merged; live checkout stays at `76448de1`, no release tag. [#263](https://github.com/gobikom/multi-agents/pull/263) · [Evidence](https://github.com/gobikom/agent-devops/issues/1499#issuecomment-7443100327)
- 2026-12-07 — Recorded the learning file-name decision in `oracle-v3.md`: names are `<date>_<slug>-<sha256[0:L]>.md` with L = 8, then 16, then 64; a duplicate requires byte-equal stored content; a missing file on the duplicate path is reported explicitly. The fix shipped in #165 and was deployed at `8902d1a` (package version 0.5.1); this follow-up bumps the source version to 0.5.2 (no 0.5.2 release or rollout recorded). [#165](https://github.com/gobikom/arra-oracle-v3/pull/165) · [#140](https://github.com/gobikom/arra-oracle-v3/issues/140)
- 2026-12-09 — Updated `prp-framework.md` with Bats name reconciliation: prerequisite independent CI [#338](https://github.com/gobikom/prp-framework/pull/338) at main `6191bae`, parser fix [#336](https://github.com/gobikom/prp-framework/pull/336) at main `53b3707`; [#335](https://github.com/gobikom/prp-framework/issues/335) closed, exact-head CI 1,324 passed and independent fixture omissions 5/5 rejected. Host-specific I4 remains tracked in #337.
- 2026-12-10 — Updated `prp-framework.md` with the minimal-code ladder: [#348](https://github.com/gobikom/prp-framework/pull/348) at main `e9d4cf7`, released as v2.16.0 in [#350](https://github.com/gobikom/prp-framework/pull/350) at main `eed9b53` (no tag); goko and Mac checkouts at `eed9b53`.
- 2026-12-11 — Updated `prp-framework.md` for the v3.0.0 release: [#381](https://github.com/gobikom/prp-framework/pull/381) at main `5fb43b7`, tag `v3.0.0`. Removed the `prp-ralph` rows (the command was removed by #374), and added the #379 hop walk (main `3f03cfc`, closed #337 and #343) and follow-ups #377, #380 and #382.
- 2026-12-12 — Synced the `index.md` row for `prp-framework.md` with its page (32 entries, updated 2026-12-11, 30 commands at v3.0.0); closes #176.
- 2026-12-26 — Updated `prp-framework.md` and its `index.md` row for PRP v4.0.0 (main `96b2f81`) and v4.1.0 (main `6516117`): 20 commands, 5 adapters, 16 agents, one `.agents/skills` set, `review` as a deprecated alias. Marked two Known Issues resolved (#271, #250). [PRP #461](https://github.com/gobikom/prp-framework/pull/461) · [PRP #467](https://github.com/gobikom/prp-framework/pull/467)
- 2026-12-27 — Updated `prp-framework.md` and its `index.md` row for PRP v4.1.1 (main `cb20f10`) and v4.2.0 (main `ebcc692`): early tracked-`.prp` stop, shared targeted tests once per review round, and the review scripts `post.sh`, `prepare.sh` and `round-check.sh`. [PRP #469](https://github.com/gobikom/prp-framework/pull/469) · [PRP #475](https://github.com/gobikom/prp-framework/pull/475)
- 2026-12-27 — Rewrote `prp-framework.md` for PRP v4.2.1 (main `753b28e`): status, structure, decisions, cautions and open work only. Release history now lives in the PRP CHANGELOG; resolved issues and the CK sections from 2026-08-01 were removed. [PRP #477](https://github.com/gobikom/prp-framework/pull/477)
- 2026-12-27 — Removed the generated CK sections from 2026-08-01 from 11 project pages and deleted `scripts/wiki-refresh.py` (live structure now comes from `ck`). Added the `/correct` skill entry from [#138](https://github.com/gobikom/arra-oracle-v3/pull/138) to `soul-skills.md` and corrected its `index.md` row (22 entries). Added the missing `chela` row to `index.md`.
- 2026-12-29 — Updated `soul-orchestra.md`: context usage for Chela agents shipped ([SO #2096](https://github.com/gobikom/soul-orchestra/pull/2096)); added the open respawn check issue ([SO #2098](https://github.com/gobikom/soul-orchestra/issues/2098)).
- 2026-12-29 — Updated `prp-framework.md` and its `index.md` row for PRP v4.2.2: headless Codex and Antigravity docs, Codex review sub-agents, and `timebox` as the word that voids a report. No open issues. [PRP #481](https://github.com/gobikom/prp-framework/pull/481)
