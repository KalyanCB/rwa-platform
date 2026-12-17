# Per-department Daily Routines — plan (suggested; build after HK is finalized)

Captured 2026-12-17. Decisions deferred to Claude's suggestion; this is the recommended design
to build as the next phase, once HK's forms/SLA are settled. Not built yet.

## Problem

HK's Daily Routines (Planned for Today → Checklist → Deployment) are live, but MEP, Security,
Management (and Garden/STP/Gas/Acc) each have **different** routines. Today every checklist form
is society-wide, so adding other depts' forms would dump them all into HK's one list.

## The unifying key

`service_contracts.department` already enumerates the departments: **HK, Mgmt, Security, MEP,
Garden, STP, Gas, Acc**. Hang everything off that same code so each dept's pieces line up:
deployment sheet ↔ agreed capacity ↔ checklist forms ↔ day plan ↔ (future) SLA.

## Recommended design — one engine, a `department` dimension

1. **Tag forms with a department.** Add `department` to `ChecklistTemplate` (a column, default
   `'HK'` for existing forms; values = the service_contracts codes). Set it in Build Forms.
2. **Per-department Daily Routines, mobile-first — role × department drives the view** (not a
   menu to navigate). Open app → land on "Today", scoped to the logged-in person:
   - **Supervisor** (HK/MEP/STP…): a flat **"My checklists today"** — only the activities assigned
     to *them*, big tap-to-fill rows (remarks + photo), TO DO → DONE. No planning, no admin tabs.
     ~80% of field users; this is the primary mobile screen.
   - **AFM / FM**: **Plan** (Planned for Today — assign/freeze) + **Verify** queue + **Deploy** sheet.
   - **MC / committee**: oversight (agreed-vs-deployed, SLA, exceptions), read-mostly.
   - **Department is DERIVED from membership**, not selected. One-department staff never see a
     switcher; the dept chip appears **only** for multi-department people (AFM over HK+MEP, MC).
   - Role decides the screen (executor vs planner vs oversight) over the SAME data; Build Forms /
     deployment config stay off the field-staff view. The whole flow (Deployment → Planned for
     Today → Checklist → SLA) repeats per dept on the same engine.
   - API: add `?department=` to `GET/PUT .../day-plan` and to the template list; filter forms by it.
   - Freeze becomes **per department per day** → add `department` to `checklist_day_plan_locks`
     (unique on society+department+plan_date). Day-plan rows need no change (they inherit the
     form's department); the assignee column stays.
3. **Assignee pool per department.** HK = HK Supervisors + AFM; MEP = MEP supervisors + AFM;
   Security = SO/ASO; etc. Derive each dept's pool from its roles (or its service_contract roster).
4. **Spatial vs flat is per form, not per dept.** Keep `area`: `tower` (spatial, HK's floor/
   coverage board) and `common_area`, plus treat non-spatial forms as **flat** (Planned-for-Today
   + fill, no coverage grid). Default non-HK forms to flat; flip a dept to spatial later by setting
   `area=tower` on its forms — no rework. (User was unsure which non-HK depts are spatial; this
   defers that safely.)

## Routine TYPES vary by department (not just cadence)

"Daily/weekly/monthly" is one routine type. Departments compose several, and the building blocks
mostly already exist in the platform — a department enables the types it needs:

| Type | Mechanism (existing/near) | Depts |
|------|---------------------------|-------|
| **Spatial round** | checklist consolidated/coverage board (`area=tower`) | HK |
| **Periodic activity checklist** | Planned-for-Today cadence (daily/weekly/monthly) | HK, MEP daily, most |
| **PPM** (planned preventive maintenance) | a cadence form **linked to an asset/equipment** (Asset module); extend cadence enum with `quarterly/half_yearly/annual`; "Planned for Today" surfaces PPM items **due** this period | MEP (and lifts/DG/pumps/fire) |
| **Operational readings / logs** | the **readings engine** (numeric meters/parameters), NOT pass/fail checklist | STP, water, DG, energy |

So the per-department Daily Routines is a **composition**: rounds + activity checklists + PPM
(asset-scheduled) + readings. HK = spatial round + periodic activities. MEP = daily checks + PPM.
STP = detailed operational readings + maybe periodic checks. Security = shift posts/patrols.

Implications for the model:
- Extend `ChecklistTemplate.attrs.cadence` (or a `cadence` column) to include `quarterly`,
  `half_yearly`, `annual` for PPM frequencies.
- PPM forms link to an **asset** (`asset_id` on the template or day-plan row) and are "due"
  based on last-done + frequency; Planned-for-Today lists what's due, not a daily toggle.
- STP/parameter routines route to the **readings engine**, surfaced in the same department
  Daily Routines view alongside checklists — one dept screen, multiple routine types.

## Build steps (when we take it up)

- Migration: `checklist_templates.department` (default 'HK', backfill existing → 'HK');
  `checklist_day_plan_locks.department` (+ change unique key).
- API: department filter on day-plan + template list; freeze keyed by department.
- Build Forms: department selector on each checklist form (reuse the service_contracts codes).
- Daily Routines UI: department switcher (chips/tabs), scoped to the user's departments; HK's
  board stays for `area=tower`, others render flat.
- Seed non-HK forms per the SLA sheet's MEP / Management tabs (need those captured — see
  [docs/sla_scorecard_plan.md]).

## Open questions (revisit at build time)

- Which non-HK departments (if any) actually need the spatial tower/floor board vs flat lists.
- Exact assignee pool per department (roles).
- Whether some small departments (Gas, Acc) need Daily Routines at all, or only a deployment sheet.
