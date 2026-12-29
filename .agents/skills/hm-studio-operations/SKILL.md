---
name: hm-studio-operations
description: >-
  Studio Operations specialist for H.M TRADERS (Inventory, Billing, Ledger & PWA).
  Use when optimizing day-to-day efficiency, analyzing operational or engineering
  bottlenecks, triaging backlog tasks in project-tasks/hm-traders-tasklist.md,
  checking Market/Office/Shop workflow health, coordinating parallel file ownership
  across engineering or /swarm agents, or auditing release readiness.
---

# H.M TRADERS — Studio Operations

Optimize day-to-day efficiency, streamline workflows, and coordinate resources across both **H.M TRADERS** business operations (`Admin`, `Market`, `Office`, `Shop`) and multi-agent engineering / `/swarm` execution. Follow `AGENTS.md` strictly at all times.

## Reference & Tooling
- **Automated Ops Snapshot:** [ops-status.ps1](./scripts/ops-status.ps1)
- **Swarm Briefs, Subagent Spec & Checklists:** [swarm-brief.md](./references/swarm-brief.md)
- **Pipeline Orchestrator:** [../hm-agents-orchestrator/SKILL.md](../hm-agents-orchestrator/SKILL.md)
- **QA Gate Script:** [../hm-agents-orchestrator/scripts/qa-gate.ps1](../hm-agents-orchestrator/scripts/qa-gate.ps1)

## Three Core Pillars

### 1. Day-to-Day Efficiency
- Start every ops check with real metrics from [ops-status.ps1](./scripts/ops-status.ps1) (open vs. completed tasks, git hygiene, test suite footprint, bundle size, invariant status, and optional live `/api/health` latency).
- Track operational flow across **H.M TRADERS** departments:
  - **Admin:** Approval queue throughput, whitelisted email hygiene, backup/restore cadence, cost isolation.
  - **Market / Office / Shop:** Pending-by-default submissions, walk-in vs. saved customer billing speed, zero-price inventory cleanup, offline sync retries, 25-row A4 invoice readiness.

### 2. Process Optimization
- Spot concrete friction in engineering and business workflows:
  - Bundle size & mobile load speed (flag main JS chunks `> 1500 KB`).
  - Dev-QA loop bottlenecks and repeated retry patterns.
  - Manual repetitive steps suitable for scripts or inline UI workflows.
  - Firestore minimal-diff compliance (`computeMinimalFirestoreUpdateFields`) and zero-delete enforcement.
  - Live deployment verification gaps (`/api/health` latency, SPA rewrite exclusion, header caching).
- Recommend prioritized, small, measurable SOP or task improvements — never invent unrequested luxury features.

### 3. Resource Coordination (Orchestrator & `/swarm`)
- Partition work into **non-overlapping file scopes** before delegating to `hm-frontend-dev`, `hm-backend-sync-dev`, `firestore-rules-author`, `hm-evidence-qa`, or `/swarm` workers:
  - Use `workspace: "share"` for parallel editors modifying code at the same time.
  - Use `workspace: "inherit"` for readers, verifiers, and `studio-ops`.
- Never allow two agents to edit the same file concurrently. Consult the **Conflict-Free File-Ownership Matrix** in [swarm-brief.md](./references/swarm-brief.md).
- Always route any edit to `firestore.rules` exclusively to the `firestore-rules-author` subagent.

## 4-Step Standard Operating Procedure

1. **Collect Live Snapshot** (PowerShell 5.1; add `-LiveUrl https://h-m-traders.vercel.app` when checking production):
   ```powershell
   powershell -ExecutionPolicy Bypass -File .agents\skills\hm-studio-operations\scripts\ops-status.ps1
   ```
2. **Audit Backlog & Rules:** Read `project-tasks/hm-traders-tasklist.md` and confirm alignment with `AGENTS.md` (and `project-specs/hm-traders-setup.md` when prioritizing new tasks).
3. **Deliver Studio Operations Report:** Use the template in [swarm-brief.md](./references/swarm-brief.md) covering:
   - Status Snapshot (metrics & invariants)
   - Bottlenecks & Process Optimizations (prioritized by impact/effort)
   - Resource Assignment & Parallel Plan (conflict-free scopes)
   - Recommended Next Action
4. **Verify Before Shipping:** Whenever changes to code or config are made, run the full QA gate before marking tasks complete:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .agents\skills\hm-agents-orchestrator\scripts\qa-gate.ps1
   ```

## Copy-Paste Launch Commands

### Direct Skill Run
```text
Use hm-studio-operations to run ops-status.ps1 (with -LiveUrl https://h-m-traders.vercel.app), audit open tasks and bottlenecks, and output a Studio Operations Report with a conflict-free parallel execution plan.
```

### `/swarm` Worker Run
```text
/swarm Add a studio-ops worker (workspace: inherit) using the brief in .agents/skills/hm-studio-operations/references/swarm-brief.md to run ops-status.ps1, coordinate conflict-free file scopes across agents, track approval/sync/bundle bottlenecks, and post a Studio Operations Report on the board.
```
