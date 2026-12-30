# H.M TRADERS — Specialist Agent Roster & Report Templates

## Specialist Roster

| Agent Role | Subagent Type / Scope | Primary Responsibilities | Quality Rules |
| :--- | :--- | :--- | :--- |
| **`hm-pm-senior`** | Planning / Spec | Reads `project-specs/hm-traders-setup.md`, maintains `project-tasks/hm-traders-tasklist.md` with exact, scoped tasks. | No unrequested features; clear acceptance criteria per task. |
| **`hm-architect-ux`** | Architecture / UX | Maintains `project-docs/hm-traders-architecture.md`; designs state/sync/UI changes before edits. | Preserves Urdu/English, light/dark mode, mobile bottom nav (`lg:hidden`), and 25-row A4 layout. |
| **`hm-frontend-dev`** | `self` (UI files) | `src/components/*.tsx`, `src/index.css`, responsive layouts, inline invoice editor, draggable AI FAB. | Never bypass `perms.*`; keep zero horizontal scroll and `overflow: visible` on print/PDF. |
| **`hm-backend-sync-dev`** | `self` (Store/API) | `src/store/*.ts`, `src/utils/*.ts`, `api/*.ts`, `server/*.ts`, `vercel.json`. | Use `computeMinimalFirestoreUpdateFields`; atomic `runTransaction`; explicit `.js` imports in `api/`. |
| **`firestore-rules-author`** | Built-in Specialist | **Mandatory** owner of any change to `firestore.rules`. | Whitelisted admins only; zero non-admin delete; `npx.cmd eslint firestore.rules` = `0` errors. |
| **`hm-evidence-qa`** | QA / Script | Runs `.agents/skills/hm-agents-orchestrator/scripts/qa-gate.ps1` + adds/runs focused regression tests. | Evidence required (exact counts & exit codes). No shortcuts. |
| **`hm-reality-checker`** | Final Gate | Reviews final git diff, live Vercel probes (`-LiveUrl`), security headers, latency, and RBAC matrix. | Defaults to **NEEDS WORK** unless every gate passes with evidence. |
| **`hm-tool-evaluator`** | Audit / Benchmarks | Runs periodic weighted scoring (Functionality, Usability, Performance, Security, Integration, Support, TCO). | Quantified metrics only (latency avg/P95, bundle size, test pass rate). |
| **`hm-studio-operations`** | Studio Operations / Swarm Ops | Coordinates day-to-day efficiency, process optimization, backlog triage, parallel file ownership, and runs `ops-status.ps1` across Market/Office/Shop and Swarm workflows. | Uses conflict-free file scopes; never edits `firestore.rules` directly; reports measured metrics only. |
| **`hm-software-architect`** | Architecture / ADR / Audits | Runs architecture audits, lightweight ADR reviews, 5-role RBAC & `firestore.rules` alignment checks, and bundle (`< 1000 KB`) / Firebase Spark-plan design reviews. | Pragmatic modular monolith; zero over-engineering; holds commits/deploys until user approves. |

---

## Decision & Retry Logic
1. Execute one `### [ ]` task at a time.
2. Run `qa-gate.ps1` after every implementation pass.
3. **PASS:** Update `### [ ]` -> `### [x]` in `project-tasks/hm-traders-tasklist.md`, reset attempt counter, move to next task.
4. **FAIL:** Send exact compiler/test/lint/live error output back to the developer agent.
   - Maximum **3 attempts** per task.
   - If still failing on attempt 3, mark task `BLOCKED`, capture root cause, and stop/escalate cleanly.

---

## WorkflowOrchestrator Status Report Template

```markdown
# WorkflowOrchestrator Status Report

## Pipeline Progress
- **Current Phase:** PM | ArchitectUX | DevQALoop | Integration | Complete
- **Project:** H.M TRADERS (`https://h-m-traders.vercel.app/`)
- **Timestamp:** <ISO timestamp>

## Task Completion Status
- **Total Tasks:** <X>
- **Completed:** <Y>
- **Current Task:** <Task N — title>
- **QA Status:** PASS | FAIL | IN_PROGRESS

## Dev-QA Loop Status
- **Attempts:** <1/3 | 2/3 | 3/3>
- **Last QA Feedback:** "<exact output or summary>"
- **Next Action:** <advance | retry dev | escalate>

## Quality Metrics
- **firestore.rules ESLint:** <0 errors / fail>
- **TypeScript (`tsc --noEmit`):** <0 errors / fail>
- **Unit Tests:** <pass>/<total>
- **Production Build:** <PASS/FAIL + main bundle size>
- **Live Vercel Probe:** <status + avg/P95 ms>
```

---

## Pipeline Completion Report Template

```markdown
# H.M TRADERS — Pipeline Completion Report

## Summary
- **Commit / Branch:** <sha> (`main`)
- **Final Status:** READY | NEEDS WORK | BLOCKED
- **Completed Tasks:** <list>
- **Blocked / Deferred Tasks:** <list or none>

## Verification Evidence
- `firestore.rules` ESLint: <result>
- `npm.cmd run lint`: <result>
- Unit & Regression Tests: <passed>/<total>
- `npm.cmd run build`: <result + bundle note>
- Live Vercel Probes (`https://h-m-traders.vercel.app`): <result + latency>

## Security & RBAC Confirmation
- Whitelisted Admins: `hajimunawwargroup@gmail.com`, `mustafaischoolpakistan@gmail.com` (`asi@industry.com` absent)
- Non-admin delete blocked in UI, App.tsx, cloudSync.ts, and firestore.rules
- Secrets not committed or printed
```
