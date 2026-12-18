# Role Access Matrix — who can do what, and where

_Snapshot: 2026-12-18 · Society: Lansum Etania (`c450fe56-…f55c57`)._

**Source of truth**
- Permission catalog + default grants: `app/core/permissions.py`
- Actual per-role grants (tunable by MC on the Role Access screen): DB `role_permissions`
- **Where** (which sections a role sees): `frontend/apps/web/src/nav.ts` → `buildConsoleMenu`
- Backend enforcement: `app/auth/deps.py` (`require_*`), `app/api/v1/softservices.py`

---

## 1. Tiers

| Tier | Roles | Access model |
|---|---|---|
| **App Admin** | platform operator (`platform_admin`, mobile 9620199899) | Absolute superuser bypass. |
| **Committee** | President, Vice President, Secretary, Joint Secretary, Treasurer, Joint Treasurer, MC Member | **Superuser** (`is_superuser`) — same as App Admin, applied directly. Only **Clusters/Sub-clusters** create/edit/delete go through maker-checker (a 2nd committee member approves). |
| **Management** | CRM, FM, AFM, ASO, Security Officer, Clubhouse Executive, HelpDesk Executive, Accountant, Project Supervisor | RBAC — explicit `role_permissions` grants. |
| **Staff** | MEP, MEP Supervisor, Plumber, Electrician, Housekeeping, Security, Garden | RBAC — operational-only grants. |

`privileged` (sees everything) = App Admin **or** `is_superuser` **or** tier `committee`.

---

## 2. Permission → section map (the "where")

A section appears for a role when the role is `privileged`, or satisfies the gate below:

| Section (menu) | Route | Gate |
|---|---|---|
| Executive Dashboard | `/exec-dashboard` | tier `management` (or privileged) |
| Water | `/water` | `water:view` |
| Electricity | `/electricity` | `readings:view` |
| STP | `/stp` | `readings:view` |
| Fire | `/fire` | `readings:view` |
| Gas Bank | `/gas` | `readings:view` |
| Soft Services | `/softservices` | role ∈ **HK_ROLES** = {HK Supervisor, AFM, Security Officer, FM, CRM, MC} |
| Action Board | `/action-tracker` | role ∈ **ACTION_ROLES** = {AFM, Security Officer, FM, CRM, MC} |
| Payments & Procurement | `/payments` | tier `management` **or** role ∈ {FM, AFM, CRM, MC, Accountant, Security Officer} |
| Assets | `/assets` | `assets:view` |
| Readings (all templates) | `/readings` | `readings:view` |
| AMC | `/contracts` | `amc:view` |
| Clusters | `/clusters` | `clusters:view` |
| Members | `/members` | `members:view` |
| Role Access · Approvals · Configuration | `/access` `/approvals` `/config` | privileged only |
| Leases · Compliance | — | privileged only (coming soon) |

> **Submit vs view:** `readings:submit` lets a role actually fill the Electricity/STP/Fire/Gas capture forms and any reading log; `readings:view` lets them open the section + dashboards. Management & all operational staff have both.

---

## 3. Committee (all 7 roles)

**Can do:** everything (superuser). **Where:** every section, including Role Access, Approvals, Configuration, Exec Dashboard, Soft Services, Action Board, Payments.
**Constraint:** Clusters/sub-clusters create/edit/delete require a 2nd committee approval (maker-checker).

---

## 4. Management

Grants from DB. **All management also get Exec Dashboard + Payments** (tier gate).

| Role | Permission grants | Sections (where) |
|---|---|---|
| **FM** | assets:create/edit/view, readings:submit/view, water:view | Exec, Water, Electricity, STP, Fire, Gas, Readings, Assets, **Soft Services** (fill+verify), **Action**, Payments |
| **AFM** | amc:view, assets:view, clusters:view, members:view, readings:submit/view, water:view | Exec, Water, Electricity/STP/Fire/Gas/Readings, Assets, AMC, Clusters, Members, **Soft Services** (fill+verify), **Action**, Payments |
| **Security Officer** | same as AFM | same as AFM (in HK, ACTION, FINANCE lists) |
| **CRM** | amc:view, assets:view, clusters:view, members:view, readings:submit/view, water:view | Exec, Water, readings sections, Assets, AMC, Clusters, Members, **Soft Services** (fill), **Action**, Payments |
| **Accountant** | amc:view, assets:move/view, clusters:view, members:view, readings:submit/view, water:view | Exec, Water, readings sections, Assets, AMC, Clusters, Members, Payments |
| **ASO** | amc:view, assets:view, clusters:view, members:view, readings:submit/view, water:view | Exec, Water, readings sections, Assets, AMC, Clusters, Members, Payments. (API allows Soft Services fill, but the menu's HK gate omits ASO — see gaps.) |
| **Clubhouse Executive** | amc:view, assets:view, clusters:view, members:view, readings:submit/view, water:view | Exec, Water, readings sections, Assets, AMC, Clusters, Members, Payments |
| **HelpDesk Executive** | same as Clubhouse Executive | same |
| **Project Supervisor** | same as Clubhouse Executive | same |

---

## 5. Staff

| Role | Permission grants | Sections (where) |
|---|---|---|
| **MEP** | assets:view, readings:submit/view, water:view | Water, Electricity, STP, Fire, Gas, Readings, Assets |
| **MEP Supervisor** | assets:view, readings:submit/view, water:view | same as MEP |
| **Plumber** | assets:view, readings:submit/view, water:view | same as MEP |
| **Electrician** | assets:view, readings:submit/view, water:view | same as MEP |
| **Housekeeping** | assets:view, readings:submit/view | Readings, Assets (no Water) |
| **Security** | assets:view, readings:submit/view | Readings, Assets |
| **Garden** | assets:view, readings:submit/view | Readings, Assets |

**Soft Services department routing** (`_DEPT_FOR_ROLE`, for when a role *can* open Soft Services): Housekeeping / HK Supervisor → **HK**; MEP / MEP Supervisor / Plumber / Electrician → **MEP**. Checklist forms are tagged `attrs.department`; the MEP department currently holds **Water Pump — Daily Shift Log**, **STP Motors — Daily Shift Log**, and **Lift Operational Status**.

---

## 6. ⚠ Access gaps to review

These are real mismatches found during this mapping — they block intended work:

1. **MEP team cannot reach its own daily checklists.** The Water Pump, STP Motors and Lift checklists are MEP-department forms under **Soft Services**, but MEP / MEP Supervisor / Plumber / Electrician are **not** in `SOFTSERVICE_FILL_ROLES` (backend `deps.py`) nor `HK_ROLES` (frontend nav). Result: the section is hidden in the menu **and** the API returns 403. **Fix:** add the MEP roles to `SOFTSERVICE_FILL_ROLES`/`SOFTSERVICE_VIEW` and to the nav gate (scoped to their MEP department via `_DEPT_FOR_ROLE`).
2. **Housekeeping staff may not match the HK gate.** The gates use the label `'HK Supervisor'`, but the seeded staff role is `'Housekeeping'`. If a cleaner is assigned the `Housekeeping` role, they fail both the nav HK gate and `SOFTSERVICE_FILL_ROLES`. Confirm the intended HK filler role label and align.
3. **ASO** is allowed to fill Soft Services at the API (`SOFTSERVICE_FILL_ROLES`) but is absent from the nav `HK_ROLES`, so the menu entry never shows. Align frontend/backend.

---

## 7. Daily-ops ownership (as built)

| Form | Section | Department / intended role | Cadence |
|---|---|---|---|
| Electricity (HT + sub-meters, DG, diesel) | Electricity | MEP / Electrician | daily |
| STP inlet/outlet (water received/used) | STP | MEP | daily |
| STP Shift Log (tanks %/KL, backwash+evidence, final-tank dosing/colour/pH/TDS/alum) | STP | STP operator (MEP) | per shift (Morning/Afternoon/Night) |
| Fire alarm block-wise status | Fire | MEP | daily |
| Gas Bank Report (cylinder counts per bank + purchases) | Gas Bank | Gas technician | daily |
| Gas Pressure Log (manifold points + basement) | Gas Bank | Gas technician | every 1–2 hrs (general shift) |
| Water Pump — Daily Shift Log | Soft Services (MEP) | MEP | daily/shift |
| STP Motors — Daily Shift Log | Soft Services (MEP) | MEP Supervisor / Electrician | daily |
| Lift Operational Status | Soft Services (MEP) | MEP | daily |
| HK rounds / consolidated checklist | Soft Services (HK) | HK + AFM/FM verify | daily |
