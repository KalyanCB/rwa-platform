# Role Access Matrix — who can do what, and where

_Snapshot: 2026-12-22 · Society: Lansum Etania (`c450fe56-…f55c57`)._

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
| Soft Services | `/softservices` | role ∈ **HK_ROLES** = {Housekeeping, HK Supervisor, AFM, ASO, Security Officer, FM, CRM, MC, MEP, MEP Supervisor, Plumber, Electrician} — one-department staff are pinned to their own dept's forms via `DEPT_FOR_ROLE` |
| Action Board | `/action-tracker` | role ∈ **ACTION_ROLES** = {AFM, Security Officer, FM, CRM, MC} |
| Issue Tracker | `/issue-tracker` | `require_issue_view` (operational staff + FM/AFM + committee); `_raise`/`_edit`/`_manage` |
| MEP (disciplines + Job Cards) | `/mep` | role ∈ **MEP_ROLES** (MEP/Sup/Plumber/Electrician/STP·Gas·Fire Operator + FM/AFM/MC); Job Cards fill=`require_softservice_fill` |
| Staff Deployment | `/staff` | role ∈ {FM, AFM, SO, CRM, MC} |
| Store & Inventory | `/inventory` | `require_inventory_view`; withdraw/indent/receipt/approve = 7 `require_inventory_*` gates (MC approves GRN credit) |
| Monthly Utilities Book | `/utilities` | `require_utilities_view`/`_fill` (FM+mgmt+committee) · `_charges` (Accountant+MC) · `_signoff` (MC) |
| Garden & Landscaping | `/garden` | `require_garden_view` / `require_garden_manage` (FM/AFM/SO/CRM/MC) |
| At-a-Glance report | `/glance` | tier `management` (or privileged) |
| Configuration · Service Contracts | `/config` | privileged / MC-only (agreed capacity) |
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
| **MEP** | assets:view, readings:submit/view, water:view | Water, Electricity, STP, Fire, Gas, Readings, Assets, **Soft Services** (MEP dept only — Water Pump / STP Motors / Lift) |
| **MEP Supervisor** | assets:view, readings:submit/view, water:view | same as MEP |
| **Plumber** | assets:view, readings:submit/view, water:view | same as MEP |
| **Electrician** | assets:view, readings:submit/view, water:view | same as MEP |
| **Housekeeping** | assets:view, readings:submit/view | Readings, Assets, **Soft Services** (HK dept) — no Water |
| **Security** | assets:view, readings:submit/view | Readings, Assets |
| **Garden** | assets:view, readings:submit/view | Readings, Assets |

**Soft Services department routing** (`_DEPT_FOR_ROLE`, for when a role *can* open Soft Services): Housekeeping / HK Supervisor → **HK**; MEP / MEP Supervisor / Plumber / Electrician → **MEP**. Checklist forms are tagged `attrs.department`; the MEP department currently holds **Water Pump — Daily Shift Log**, **STP Motors — Daily Shift Log**, and **Lift Operational Status**.

---

## 6. Access gaps — FIXED 2026-12-18 (commit b6376dd)

All three were resolved; `HK_ROLES` (nav) now mirrors `SOFTSERVICE_FILL_ROLES` (backend):

1. ✅ **MEP team can now reach its own daily checklists.** MEP / MEP Supervisor / Plumber / Electrician added to `SOFTSERVICE_FILL_ROLES` (`deps.py`, which backs both view + fill) and `HK_ROLES` (nav). The UI pins one-department staff to their MEP department via `DEPT_FOR_ROLE`, so they see only Water Pump / STP Motors / Lift — not HK forms. Verify stays AFM-and-above (MEP can fill but not verify). Verified live on prod.
2. ✅ **Housekeeping** added to both sets (previously only `'HK Supervisor'` matched).
3. ✅ **ASO** added to nav `HK_ROLES` (it was already in the backend fill set).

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

---

## 8. RBAC changes since 2026-12-18

- **New operational staff roles:** **STP Operator · Gas Operator · Fire Operator** (MEP dept),
  admitted to `MepTabs.MEP_ROLES`. STP operator logins created (PIN = last 4 of phone).
- **Maker-checker policy (949a407):** field + supervisor staff **enter** checklists & deployments;
  FM/AFM+ **verify**.
- **Diesel-receipt gate fixed (c7b705a):** was `require_console` (403'd FM/CRM/MEP, only admin
  worked); now **`require_diesel_receipt` = FM/CRM/MC** (MEP excluded by owner). Lesson: custom
  `/electricity` paths can't use `require_console` for non-committee writers.
- **New gates (migrations 0045–0051):** `require_utilities_*` ×4, `require_inventory_*` ×7,
  `require_issue_*` ×4, `require_garden_view`/`_manage`. All follow the standing rule — nav gate
  (`nav.ts` role list) + backend `require_*` shipped together.
- **Standing rule (reaffirmed):** every new reading-template / form / checklist / module ships
  with BOTH its navigation path AND its RBAC wired (backend `require_*` + frontend nav gate).
