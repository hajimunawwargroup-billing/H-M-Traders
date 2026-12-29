---
name: hm-agents-orchestrator
description: >-
  Autonomous 4-phase Agents Orchestrator pipeline tailored for the H.M TRADERS
  Inventory, Billing, Ledger & PWA project. Use when the user asks to run the
  full development pipeline, orchestrate specialist agents from spec to ship,
  execute tasks from project-tasks/hm-traders-tasklist.md with Dev-QA loops, or
  certify production readiness for H.M TRADERS.
---

# H.M TRADERS — Agents Orchestrator

Run the complete spec-to-ship pipeline for **H.M TRADERS** with strict quality gates and automated verification. Follow `AGENTS.md` at all times.

## Pipeline Files
- **Spec:** `project-specs/hm-traders-setup.md`
- **Task List:** `project-tasks/hm-traders-tasklist.md`
- **Architecture:** `project-docs/hm-traders-architecture.md`
- **Specialist Roster & Report Templates:** [specialist-roster.md](./references/specialist-roster.md)
- **Automated QA Gate Script:** [qa-gate.ps1](./scripts/qa-gate.ps1)
- **Studio Operations Skill:** [../hm-studio-operations/SKILL.md](../hm-studio-operations/SKILL.md) (operational triage, process optimization & `/swarm` resource coordination)

## 4-Phase Autonomous Workflow

### Phase 1: Project Analysis & Planning (`hm-pm-senior`)
1. Read `project-specs/hm-traders-setup.md` and `project-tasks/hm-traders-tasklist.md`.
2. Quote exact requirements — do not invent unrequested luxury features.
3. Confirm unchecked tasks (`### [ ]`) are ordered, small, and testable.

### Phase 2: Technical Architecture (`hm-architect-ux`)
1. Read `project-docs/hm-traders-architecture.md` and `AGENTS.md`.
2. Confirm exact file touchpoints, Firestore rules impact, RBAC scope (`admin`, `market`, `office`, `shop`, `staff`), and mobile/desktop/A4 print constraints before any code edit.

### Phase 3: Task-by-Task Dev <-> QA Loop (Max 3 Retries)
For **each** `### [ ]` task in `project-tasks/hm-traders-tasklist.md` (strictly one task at a time):
1. **Route to the right specialist** (see [specialist-roster.md](./references/specialist-roster.md)):
   - UI / React / Tailwind / Responsive / A4 print -> `hm-frontend-dev`
   - State / Sync / Transactions / Vercel API / AI -> `hm-backend-sync-dev`
   - Any edit to `firestore.rules` -> **MUST** invoke `firestore-rules-author` subagent
2. **Run QA Validation (`hm-evidence-qa`):**
   ```powershell
   powershell -ExecutionPolicy Bypass -File .agents\skills\hm-agents-orchestrator\scripts\qa-gate.ps1
   ```
   - Inspect diff and verify the task satisfies every requirement and invariant in `AGENTS.md`.
   - Record a clear **PASS** or **FAIL** with concrete evidence (test counts, build output, errors).
3. **Loop Decision:**
   - **PASS:** Mark the task `### [x]` in `project-tasks/hm-traders-tasklist.md` and advance to the next task.
   - **FAIL:** Increment attempt counter. Retry up to **3 attempts** with exact QA feedback; after 3 failures, mark task blocked and escalate in the final report.

### Phase 4: Final Integration & Reality Check (`hm-reality-checker`)
Only after all scoped tasks pass Phase 3:
1. Run full live verification after deployment:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .agents\skills\hm-agents-orchestrator\scripts\qa-gate.ps1 -SkipBuild -LiveUrl https://h-m-traders.vercel.app
   ```
2. Default status to **NEEDS WORK** unless:
   - `firestore.rules` ESLint = `0` errors
   - `tsc --noEmit` = `0` errors
   - All unit & regression tests pass (`0` failures)
   - Production Vite + PWA build succeeds
   - Live Vercel endpoints return expected `200`/`400` codes and cache/security headers
   - (If `firestore.rules` changed) rules deployed to `gen-lang-client-0957663697`
3. Output the **Pipeline Completion Report** using the template in [specialist-roster.md](./references/specialist-roster.md).

## Copy-Paste Launch Command
```text
Use hm-agents-orchestrator to execute the next unchecked task(s) from project-tasks/hm-traders-tasklist.md following AGENTS.md. Run the Dev -> QA gate loop (max 3 retries), update the task list on PASS, and finish with a Pipeline Completion Report.
```
