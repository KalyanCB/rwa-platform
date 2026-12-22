# Development log

What was built, in order. Each migration = a slice with models + tests. Newest last.
For the current schema/API/frontend snapshot see `context/architecture.md`.

## Phase 0 — Planning (no code)
Read the LEWA discovery (`docs/discovery/`). Wrote the plan: `docs/00` architecture &
principles, `docs/01` domain map, `docs/02` data model (now the living implementation
log), `docs/03` Phase-1 pilot, `docs/04` tech stack (chosen to **mirror the pi-pm stack**
— FastAPI + Postgres + Expo + Docker/VPS; Supabase from the discovery was dropped, so we
build RLS/auth/storage/compute ourselves).

## `0001` — Tenancy + RLS foundation
`societies`, `persons` (cross-society identity), `memberships`. Stood up the RLS model:
non-superuser app role, `ENABLE`+`FORCE` RLS, policies keyed on `app.society_id`,
cross-society person-visibility. Two engines: `tenant_session` vs `admin_session`.
Proven by `tests/test_rls_isolation.py` (isolation, default-deny, WITH CHECK block).

## `0002` / `0003` — App Admin + auth
`platform_admins` (cross-tenant, no RLS). JWT auth (PyJWT + bcrypt). `0003` switched
App-Admin login to **mobile + PIN**. Tenant-registration API (register a society + its
first management membership). This is Stage-1 onboarding. First tenant seeded: LEWA.

## Frontend — the App Admin console (Expo web)
Scaffolded `frontend/` (pnpm + Turborepo, mirrors pi-pm; needs `node-linker=hoisted`).
`apps/web` (Expo Router) + `packages/api` (fetch client + JWT). Screens: login, societies
list, register society. Verified in-browser end-to-end (login → register → list).

## `0004`/`0005` → **superseded by `0006`**
`0004` spatial spine (clusters→sub_clusters→**units**, floor templates + overrides);
`0005` per-unit assets (electricity/gas meters). Units generated from shared floor
templates (A=B, C=G, D=F; E unique) with overrides (D/F drop U2 on G & 1; E repurposes
U5/U6 → Creche/Supermarket/Library/Yoga). Numbering `‹Tower›‹Floor2›‹Unit2›`, ground = `G`
(AG01, A0101, A1201). 556 units. Then made units + their meters editable in the console.

## `0006` — **Unified locations model (Direction B)** — the big refactor
Decided (A vs B discussion) that a Unit is just one *kind* of location. Replaced the
units-island with one **`locations` tree** + `location_types` catalog + `unit_detail`
(1:1 unit extension) + one **`assets`** registry (on any location) + `asset_types`. Kept
the structural skeleton (`clusters`, `sub_clusters`, `floor_templates`, `unit_overrides`).
Clean cutover (all LEWA data regenerates from seed). Rewrote generator, provisioning,
API, and frontend. Added **common areas** (25% of each floor's unit sqft) + **service
shafts** + **ground lobbies** (Sofa Set 3+1+1 + Tea Table). Console gained the
common-area/shaft/amenity drill-down + unified asset CRUD.

### Assets = disciplines
Reworked asset **types** to editable **disciplines**: Electrical / Mechanical / Furniture
/ Plumbing. Each asset has an editable **name + type** (+ optional identifier). Defaults:
Electricity Meter (Electrical) + Gas Meter (Plumbing) per unit; lobby Sofa/Tea (Furniture).

## `0007` — Basements, Clubhouse, Leases
- `clusters.basement_count` → each tower gets **B1 + B2** (no units).
- **Garbage Chute** added to every floor's common area.
- **B1** → CSP Room + 2 Visitor Parking. **B2** → a **leasable Laundry Room**.
- **`leases`** table (one per leasable location) — seed of the lease register (§9.4).
  Each tower's laundry has a **separate lessee**; Supermarket leased too.
- **Clubhouse** cluster (`kind=clubhouse`, floors B2·B1·G·1–7, no units) with 18 amenities
  (Restaurant, Gym, Pool, Theater, Banquet, Clinic, Salon, Co-working, CRM/MC rooms,
  Badminton, …); Restaurant/Clinic/Salon/Co-working carry leases.

## Frontend pass — amenities + leases visible
Floors endpoint returns `amenities` (non-unit direct floor children) → **Clubhouse renders
its amenity chips per floor**; society grid shows amenity counts for amenity clusters.
Amenity modal = name · lease (lessee) · assets. Leasable spaces (Laundry) show lessee inline.

## Podium + structure CRUD + logout fix (latest)
- **Podium** cluster (`kind=podium`) with directional **blocks N/E/W/S** and open amenities
  (Basketball ×2, Tennis, Cricket Nets, Central Park, Children Play Area, HT Yard, HT Panel
  Room, Temple). `app/services/podium.py`.
- **Structure CRUD from the UI:** `POST/DELETE clusters`, `POST/DELETE sub-clusters`,
  `POST amenities`. Console buttons: **+ Add cluster**, **+ Add floor/block**, **+ Amenity**,
  amenity **Delete**.
- **Fixed the refresh-logout race** — `_layout` no longer mounts screens until auth is
  hydrated, so reload keeps you signed in (verified).

## Edit + Delete for structure (latest)
- **Delete** anywhere: two-tap `DangerButton` (src/DangerButton.tsx — tap arms → "Confirm
  delete", second tap runs). Wired on cluster (header), floor/block (row), unit (modal),
  amenity (modal). Common-area spaces keep the inline ✕.
- **Edit** for cluster + floor/block (units/amenities were already editable):
  `PATCH /clusters/{cid}` (rename/re-code/re-kind; dup code → 409) and
  `PATCH /sub-clusters/{scid}` (rename/re-code/re-order; dup code in cluster → 409).
  Console: **Edit cluster** in the tower header (also now shows the cluster name) and a
  per-floor **✎ Edit** → prefilled `FormModal` (submitLabel "Save changes"). Schemas
  `ClusterUpdate`/`SubClusterUpdate`; api `updateCluster`/`updateSubCluster`.
- `test_structure_crud` extended to cover both PATCHes + the 409 dup-code path. Verified
  live: no-op `PATCH cluster A` → 200 "Tower A"; edit-floor modal opens prefilled.

## Dynamic readings — schema + endpoints (latest, steps 1–2)
- **Schema (`0010`–`0012`):** `reading_templates` → `reading_template_items` (subject asset|location,
  CHECK exactly-one; metric·unit free strings; required; **min/max** range) → `reading_logs` (a filled
  round) → `readings` (append-only; value Numeric(14,3); source manual|sensor; `superseded_by`).
  Consumption/flow DERIVED at report time. RLS + hot-path indexes.
- **Endpoints (`api/v1/readings.py`):** template CRUD · **bulk-add items** · submit-a-log (one call →
  log + N readings, taken_at flows onto each) · template detail with **last_value prefill** per item ·
  logs list/detail · readings query (by subject/metric, include_superseded) · standalone reading POST
  (correction via `supersedes`, or sensor push). **35 tests pass** (full lifecycle: template → items →
  log → prefill → correction/supersede).
- **Step 3 DONE — Readings UI.** Tenant card **Readings** → `readings/index.tsx` (templates +
  recent logs) → `readings/template/[tid].tsx` (builder: items table, **+ All tanks** bulk, **+ Assets**
  search-multiselect-with-metric/unit, per-item edit/delete, min/max) → `readings/capture/[tid].tsx`
  (round: last-value **prefilled** input per point, out-of-range warn, Taken-at/Reader → submit) →
  `readings/log/[lid].tsx` (readings table, superseded dimmed). Verified live: Daily Water Reading +
  25 tank points + a 6-reading log. Screens use RN `Modal` popups; **35 tests pass** (backend
  unchanged this step).
- **NEXT:** step 4 — Reports (stock/flow/STP-recovery/balance + min/max & fire-readiness exceptions).

## Asset significance filter
- `assets.significance` (high|standard, `0011`, curatable) + backfill (equipment→high; lights/
  unit-meters/furniture→standard: 98 high vs 1617 standard for LEWA). AssetTable gains a **★ High
  value** toggle (auto-on when a scope has >150 rows) + **discipline** filter chips + clear;
  editable per asset in the row popup. Society-wide Manage Assets now defaults to the 98 real
  assets (lifts/pumps/panels/blowers/DGs/plant-meters), noise hidden. `GET /assets` returns
  `significance`; on AssetOut/AssetBrief/AssetUpdate too.

## Manage-Assets rollup table
- **Manage Assets** (cluster + sub-cluster pages) now shows a **table of every asset in the
  scope — the anchor plus all child locations and their children** (unit meters, common-area
  lights, lobby furniture, tanks…), not just the anchor's own assets. Backend: `GET /assets`
  gained `cluster_id` / `sub_cluster_id` scoping (recursion is free — those ids are denormalised
  onto every location). New `src/AssetTable.tsx` (columns Name·Discipline·Identifier·Location·
  Status + search); **row → popup** with edit (name/discipline/identifier/make/status) · **Full
  details ↗** (→ asset page) · Delete (confirm). `AssetList` (inline batch editor) stays on
  single-location detail pages. Verified: Pump Room 13 · Eldora-Ground 36 (meters+lights+sofa).
- **Tree/Flat toggle** (tree default): the table groups by **sub-cluster → location → child
  location → assets** (collapsible, per-node counts), built client-side from `GET /assets` now
  enriched with `sub_cluster_id/name`, `location_parent_id`, `location_code`. Flat = plain table
  with a Location column. Verified on Tower Areva (89 assets: Ground › Lobby/AG01/AG02, Floor 4 › …).
- **Society-wide Manage Assets** (Tenant card → `app/society/[id]/assets.tsx`, `scope={}`): tree gains a
  **cluster** top level (a cluster/sub level with ≤1 distinct value is skipped, so single-cluster/sub
  scopes stay clean); big trees (>150 rows) start collapsed. `GET /assets` now also returns `cluster_id/
  name`; default limit raised to 2000. Verified: LEWA-wide **1,715 assets** grouped by cluster.

## Water topology + tank layer
Phase-1 water begins. Modelled LEWA's central plant in the location tree + a tank layer.
- **Topology (data):** new **"Basement 2" plant cluster** (kind=plant) with sub-clusters
  **Pump Room** + **Domestic Water Tanks**. Pump Room holds 13 assets: 4 Domestic + 3 Kitchen
  supply pumps + **E1 Pump** (Mechanical), 2 motor panels (Electrical), and Borewell/Tanker/Board
  **inflow meters** (Plumbing). WTP deferred; pneumatic 8-bar left as a spec, not modelled.
  Every tower's basements renamed tower-specific (`{A–G}-Basement 1/2`) to disambiguate.
- **Tank layer (`0009`):** `tank = location(type=tank) + tank_detail` (mirrors unit_detail) —
  service · capacity_kl · calibration (none|linear|chart) · fill_sources[] · min_reserve_kl.
  **Stock is NOT stored** — it's the readings stream (next). Seeded the **7 sumps** (R1/R2/M2
  raw, T1/T2 treated, M1 municipal, E1 emergency; 753 KL) with fill-sources.
- **Feed model (LEWA):** Board fills all; Borewell/Tanker fill Raw only; WTP = raw→treated
  transfer; E1-pump = emergency municipal → T1/T2/M1; Domestic pumps draw T1, Kitchen pumps
  draw M1; **direct 8-bar pneumatic, no OHTs** so these 7 are the whole potable set. Fire/flushing
  separate. Calibration deferred (drop dip chart in later → levels become volumes retroactively).
- **Endpoints** (`api/v1/water.py`): list/get/create/update tanks + validation.
- **UI:** Tenant card **Water** → `water/index.tsx` (7-tank list, service badges, + Add) →
  `water/[lid].tsx` (edit service/capacity/fill-sources/calibration). **34 tests pass**
  (added tank CRUD). Scripts: `seed_water_tanks.py`, `seed_e_block_lights.py`.
- **NEXT:** the **readings** event stream (daily round + Smart-App feed) — stock/consumption/
  balance; then WTP, tanker workflow, STP + fire (separate systems).

## Maintenance model: AMC + warranty + PPM + service log (backend)
Migration `0008` + `app/models/maintenance.py` + `app/api/v1/maintenance.py`.
- **`amc_contracts`** — first-class, society-wide AMC. **`amc_coverage`** join expresses
  grouping (one contract → many assets; 20 lifts share one contract, RO plant is a 1-row
  contract). Renewal = new contract + coverage, old expires (history kept).
- **`service_schedules`** — per-asset PPM plan, one row per **source** (`contract`|`inhouse`);
  "both" = two rows. **next-due is DERIVED** at read time (last matching PPM event + cadence:
  monthly30/quarterly91/half_yearly182/annual365/custom) — never stored.
- **`service_events`** — append-only log (`ppm|breakdown|inspection|install|replacement`,
  `performed_by vendor|inhouse`, reported→responded→restored, downtime, severity). Corrections
  **supersede** via `superseded_by` (POST with `supersedes=<id>`); never edited in place.
- **Assets** gained `warranty_until` / `warranty_provider` (warranty is per-asset).
- Endpoints: contracts CRUD, coverage add(bulk)/remove, `GET/PATCH assets/{aid}` (stitched
  detail: AMC+warranty+schedules+recent log / rich edit incl. warranty), schedules CRUD,
  service-events list/append. All society-scoped + RLS. **32 tests pass** (full AMC lifecycle:
  group → schedule → PPM event → derived quarterly next-due → breakdown → supersede).
- **Step 3 DONE (frontend):** Asset Detail page `app/society/[id]/asset/[aid].tsx` —
  Identity · Warranty (one Save via `PATCH /assets/{aid}`) · AMC (covering contracts + assign
  picker + remove coverage) · Service schedule (add contract/inhouse, delete, **derived
  next-due shown**) · Service log (recent events + full "Log service" modal). Reached from any
  location's `AssetList` via a new **"Open ↗"** per saved row (register stays a quick batch
  editor). Verified live: quarterly PPM on 2026-05-15 → next-due 2026-08-14; in-house schedule
  stays "—" until an in-house event.
- **Step 4 DONE (frontend + backend):** Manage AMC at the Tenant level. New society-wide asset
  register `GET /societies/{sid}/assets?q=…` (search name/identifier/make) powers the coverage
  picker. Tenant View card **Manage AMC** → `contracts/index.tsx` (contract cards, +Add, delete) →
  `contracts/[coid].tsx` (terms edit with selects · covered-assets list with remove · **search
  picker with "+ Add" / "Add all N"** to bulk-group). Verified live: one "Toshiba Elevators"
  contract grouped all **19 Toshiba lifts** in one action; the lift's Asset-Detail AMC section
  now shows it; assign/remove works from either side. **33 tests pass** (added asset-search).
  The AMC build (steps 1–4) is complete.

## Fully-recursive drill-down: sub-cluster hub + Unit/Space pages
- **Sub-cluster is now a hub** like a cluster: card tap → `sub/[scid]` hub with **Manage
  Units/Spaces**, **Manage Assets**, and Edit/Delete sub-cluster.
- **Manage Assets at floor level** — `GET /sub-clusters/{scid}/building` lazily creates a
  floor **equipment anchor** (type=building, scoped to the sub-cluster) for floor-level assets
  (corridor lights, hose reels, detectors). `ensure_subcluster_building` in provisioning.py;
  fixed `ensure_cluster_building` to also require `sub_cluster_id IS NULL` so the two don't
  collide. The anchor never leaks into the floor's unit/amenity listing.
- **Units/Spaces View** (`items/index.tsx`) — unit + amenity + common-area cards, 🗑 icon
  top-right, tap → detail.
- **Unit/Space DETAIL is a full page, not a popup** (`items/[lid].tsx`), powered by new
  `GET /locations/{lid}` → `LocationDetail` (unit → `unit` attrs; space → `children`):
  - **Unit** → category (incl. common_space) · unit type · area · facing · occupancy + assets.
  - **Space** → name · area · lease (if leasable) · **child-space cards (recursive** — a shaft
    opens its own detail) + assets.
- **Edit/Delete as icons top-right** of the Clusters and Sub-clusters cards (absolute-positioned
  over the card; tap still opens the hub).
- Backend: `ALLOWED_CATEGORY` gains `common_space`. Old `spatial.tsx` (modals) removed — the
  detail is a page now. **31 tests pass** (added location-detail, floor-anchor, common_space).

## Icons + Common-Space unification
- **Edit/Delete as icons** (not text buttons) on the Clusters and Sub-clusters card grids:
  `✎` (`IconButton` in components.tsx) + `🗑` (new `icon` mode on `ConfirmDeleteButton`, still
  opens the confirm popup).
- **Common Area is now a sub-cluster child, not a header button** — rendered as a blue
  **"Common Space"** chip (`SpaceChip` in spatial.tsx) in the unit/amenity grid; tap → the
  existing common-area manager (area %, shafts, add/remove spaces with confirm ✕). The
  sub-cluster page is reframed as **"Units / Spaces"**. Common Area is fetched separately
  (404s for clusters without one → chip simply hidden).
- **New unit category `common_space`** added to the category selector, so a unit/space can be
  categorised as Common Space.
- **PARKED (future):** tenant-configurable Location-level names — let a tenant rename the
  location-type vocabulary (e.g. "Floor"→"Level", "Common Area"→"Shared Area") per society.
  `location_types` already per-society; needs a settings UI + label overrides. Not built yet.

## Drill-down IA + confirm-delete + breadcrumbs
Restructured the console from two flat screens into a proper hierarchy, each page with
Back + breadcrumb:
`Society Tenants → Tenant View (Manage Clusters ·first; Members/Leases/Compliance coming-soon)
→ Clusters View (cards, Edit/Delete each) → Cluster hub (Manage Sub-clusters · Manage Assets;
Edit/Delete cluster) → Sub-clusters View (cards like clusters, Edit/Delete each) →
Sub-cluster detail (units/amenities/common)`; Assets View hangs off the Cluster hub.
- **Confirm-delete popup** everywhere (`src/ConfirmDeleteButton.tsx`) — replaces the old
  two-tap `DangerButton` (removed). Tap Delete → centered modal "Delete X? …" → Cancel /
  Delete; the action runs only on confirm.
- **RN `Modal` for overlays** — `ConfirmDeleteButton` + `FormModal` now render through
  react-native `Modal` so the dialog centers over the whole viewport even when the trigger
  is nested inside a `ScrollView` (whose transform otherwise traps `position:fixed`).
- **`src/Breadcrumb.tsx`** (Back + clickable trail) and **`src/spatial.tsx`** (extracted
  UnitChip/AmenityChip + Unit/CommonArea/Amenity modals, shared across pages).
- Card tap → hub/detail; **Edit** button → prefilled form; **Delete** → confirm popup.
- Old `app/society/[id]/tower/[cid].tsx` removed; asset-row ✕ inside `AssetList` stays a
  staged edit (applied on Save), not an immediate delete.

## Cluster-level assets + lifts
- New location type **`building`** (category `building`): a per-cluster root location that
  anchors cluster-level equipment (lifts, DGs, transformers). `ensure_cluster_building()` in
  provisioning.py get-or-creates it (`{code}-BLDG`), so any cluster — including user-created —
  can hold building assets. It's not a unit and not category `amenity`, so it never pollutes
  the floor/amenity counts or the floors view.
- **Lifts prepopulated** (`provision_lewa_lifts`, idempotent by name) — LEWA's real 28-lift
  register: A/B = 2 Toshiba passenger + 1 Johnson service; C–G = 3 + 1; Clubhouse = 1 + 1
  (all Johnson). Mechanical discipline; `make` = manufacturer, `provider` = AMC vendor,
  `attrs.lift_class` = passenger|service, identifier `{code}-P1`/`{code}-S1`.
- **API** `GET /clusters/{cid}/building` returns `{id, code, name, asset_count}`; the existing
  `/locations/{lid}/assets` CRUD then adds/edits/deletes on it.
- **Console**: tower header button **🛗 Lifts & equipment** → modal with the standard
  `AssetList` on the building location (prefilled with the lifts; + Add / edit / delete).

## LEWA seed today (`seed_lewa_spatial`, idempotent)
`{clusters: 9, units: 556, common_areas: 154, service_spaces: 616, lobbies: 7,
csp_rooms: 7, visitor_parkings: 14, laundry_rooms: 7, unit_assets: 1112,
clubhouse_amenities: 18, clubhouse_leases: 4, podium_blocks: 4, podium_amenities: 9,
lifts: 28}`
→ **12 leases** total. **29 tests pass.**

## Bugs found & fixed during UI verification
1. Stale live API served old code after a backend change → run `uvicorn --reload`.
2. Modal `useState` didn't reset when opening a different item without closing → `key={id}`.
3. RN-Web modal body clipped content (shafts invisible) → `position:fixed` overlay +
   `flexShrink:1` body so it scrolls the real viewport.
4. Refresh-logout race (fetch beat token hydration → 401 → cleared token) → gate screens
   on auth hydration + only clear on 401 when a token exists.

## Standing caveat
Browser-automation of RN-Web forms (synthetic fill/click) is unreliable in the harness and
caused repeated "did it persist?" detours. All endpoints are backend-tested; real
single-user interaction works. Prefer verifying persistence via the API/network trace.

---

# Phase 2 — member app, water engine & operations (updated 2026-12-16)

Everything below landed after the spatial/asset/readings foundation above. The console
stopped being App-Admin-only: office bearers, management and staff now log in and get a
role-scoped workspace. First live tenant in production: **Lansum Etania (LEWA)**.

## Member identity & auth (tenant login)
- A **Person** (cross-society `display_name`/`phone`/`email`) + **Membership**
  (`society_id`, `person_id`, `tier`, `role`, `auth_kind="pin"`, `status`, `pin_hash`,
  `pin_set_at`, `employer`). Three tiers: **committee** (the MC — office bearers),
  **management** (FM/CRM/AFM/execs), **staff**.
- `POST /auth/member/login` — mobile matches `Person.phone`; returns a JWT with
  `kind="member"`, `mid` (membership), `sub` (person), `sid` (society), `tier`,
  `member_role`. `GET /auth/me` returns the unified **`Me`** (`kind`, `person_id`,
  `membership_id`, `society_id`, `name`, `mobile`, `tier`, `role`, `is_superuser` =
  committee, `permissions`).
- `POST /auth/member/change-pin` (204) — **self-service PIN change**: requires the
  current PIN (rejects wrong current → 401, new==current → 422). Admin/MC can reset a
  member's PIN directly (hash in DB). Initial PIN convention = last 4 digits of mobile.

## RBAC & role access (`access.py`, `core/permissions.py`)
- Fixed permission catalog: resources `clusters/assets/members/amc/readings/water/access`
  × actions. **Role** + **RolePermission** tables, per society. `_seed_roles()` lazily
  creates the standard catalog on first access to the Role Access screen:
  **committee roles** = superuser (all perms, non-editable), **management/staff** =
  scoped, seeded with `DEFAULT_MANAGEMENT` / `DEFAULT_STAFF` grants the MC then tunes.
- `require_console` enforces it: App-Admin = absolute; committee tier = App-Admin-equiv
  (scoped to their society; cluster mutations still go through maker-checker); management/
  staff = `resource:action` derived from the request path + method, checked against their
  role's grants. Role lists live in `core/permissions.py` (COMMITTEE/MANAGEMENT/STAFF).
- **Maker-checker** (`approvals.py`): committee-sensitive cluster changes need a second
  committee approval (ChangeRequest).

## Water consumption engine (`water.py`, `inlets.py`, `readings.py`)
- Readings are the append-only event spine. **Inlet readings** (`attrs.kind=="inlet"`
  templates) carry `value` (end meter), `attrs.start` (prev meter), `attrs.volume`
  (=value−start), `attrs.source_type` (manjeera/borewell/tanker) — tanker also
  supplier/tds/ph/tanker_no — and `attrs.photos`.
- **Consumption = opening + inflow − current**, over a day **window 06:30→06:30 IST**
  (`WATER_DAY_BOUNDARY=time(6,30)`, `Asia/Kolkata`). Helpers: `_window`, `_today_live`
  (live, mid-day), `_compute_day` (persists the daily row), `_inflows` (by source),
  `_stock_summary`, `_levels_at`, `_last_completed_day`. `CONSUMPTION_SERVICES =
  (municipal, raw, treated, emergency)`; fire is excluded. Persisted:
  **WaterConsumptionDaily** + **WaterConsumptionRollup**.
- **Close-day** (`require_close_day`, AFM+) finalizes the 06:30 round once per day.
- **Records + corrections** (`inlets.py`): `GET …/reading-inlets/history` (water:view,
  filterable by source/date) and `POST …/reading-inlets/{id}/correct`
  (`require_inlet_correct` = FM/AFM/CRM/MC) — corrections **supersede** (new reading,
  old gets `superseded_by`); volume recomputed, tanker fields re-validated.
- Bug fixed: a first-ever meter reading had null volume (no prior start) and dropped from
  inflow → `_inflows` rewritten null-safe (reconstructs from `LAG(value)` or `attrs.start`).

## Soft Services (`softservices.py`) — housekeeping checklists
- ChecklistTemplate → Section → Task; a **ChecklistSubmission** is a filled round, **live
  until an FM/AFM verifies it** (mirrors the readings engine). Gates: fill =
  HK-Supervisor+, verify/edit-templates = AFM+. Photo uploads on fills.

## Action Tracker (`action_tracker.py`)
- **ActionItem** + **ActionItemEvent** (immutable timeline). Status columns
  (not_started → in_progress → awaiting_mc_approval → completed), `owner_role`
  (AFM<FM<CRM<MC), `assignee_person_id`, aging (`status_since` → ≤2d/3-4/5-7/>7 bands).
  Flat perms: any AFM/FM/CRM/MC (+committee) view/create/move/reassign/comment; delete =
  CRM+. Board (Kanban) + My Inbox views.
- **Filters are collapsed facet dropdowns** (Assignee / Aging / Category) — single-open,
  show the active selection, with Clear (shopping-site style), replacing the old chip wall.

## Executive Dashboard (`dashboard.py`) — MC home
- `GET …/exec-dashboard` (`require_exec_view` = App-Admin / committee / management).
  Aggregates **water** (today's use, main stock %, days-of-cover, 7-day trend, received
  by source, tanker TDS/pH, per-service/per-tank stock) + **action tracker** (status
  counts, age bands, awaiting-MC list, recent completed) + an **auto health chip**
  (green/amber/red) from thresholds (days-cover, overdue, awaiting-MC, missing round).
- Frontend `app/society/[id]/exec-dashboard.tsx`: **desktop** 2-column; **mobile**
  collapsible cards that expand in-place to the full water dashboard and collapse.
- **Default home**: `app/index.tsx` routes committee/management to the dashboard after the
  tenant resolves; others get the console (which gained an Exec Dashboard tile).
  Gotcha fixed: `me` can still be loading right after login (setToken→loadMe races the
  tenant resolve) — the resolver now force-loads `me` before deciding, else it always fell
  through to the tiles.

## Security Officer role (2026-12-16)
- A **management** role that behaves exactly like **AFM**: added to `MANAGEMENT_ROLES`
  (self-seeds with AFM-identical RBAC grants) and to every AFM role-gate (close-day,
  inlet-correct, soft-services fill/verify, action tracker) on backend **and** frontend,
  plus the member role picker. Verified seeded perms match AFM byte-for-byte.

## Mobile/UX fixes
- Tanker/soft-service photo pickers accepted camera only on mobile → removed
  `capture='environment'` so upload-from-gallery works.
- Top-bar **Change PIN** modal for members (current/new/confirm), with "contact MC/admin
  to reset" hint.

## Production deployment (VPS, co-tenant)
- RWA runs **co-tenant** with the pi-pm project on the Hostinger VPS (ssh alias
  `pipm-vps`) in an **isolated `/opt/rwa/` stack** — **port 8090**, its own
  `rwa.compose.yml` (containers `rwa-rwa-db-1` / `rwa-rwa-api-1` / `rwa-rwa-caddy-1`),
  `rwa_*` Docker objects, secrets in `/opt/rwa/.env` (not in git). **Never** touch pi-pm
  (port 80) or the shared Caddy/cert setup.
- HTTPS: **`bms.sribruhan.org`** (all-tenant admin) + per-tenant subdomains, e.g.
  **`le.bms.sribruhan.org`** = Lansum Etania (`society_id c450fe56-…f55c57`). Subdomain →
  slug via `src/tenant.ts` (`?tenant=<slug>` override for local testing).
- **Backend deploy:** `git archive main app migrations | ssh pipm-vps 'tar -x -C
  /opt/rwa/src'` (back up `src` first), then `cd /opt/rwa && docker compose -f
  rwa.compose.yml build rwa-api && up -d rwa-api` (entrypoint auto-runs alembic).
- **Frontend deploy:** build `EXPO_PUBLIC_API_BASE_URL=/api/v1 npx expo export -p web -c`
  (relative base; Caddy proxies `/api/*`), ship **in-place** (`find /opt/rwa/dist
  -mindepth 1 -delete` then extract — keep the dir inode). Use `COPYFILE_DISABLE=1 tar
  --no-xattrs` on macOS.
- Gotcha: `docker exec`/`compose exec -T` consume stdin unreliably — ship scripts as files
  + `docker cp`, or base64-pipe inside a remote `sh -c`, then run; don't pipe via ssh stdin.

## STP Operator access fix + STP Shift Log tanks (2026-12-18, data-only)
- **STP Operators couldn't reach the STP tile / Shift Log** (tank levels, pH, TDS). Root cause: a
  new role added to `STAFF_ROLES` in code does NOT retroactively create `Role` rows for existing
  societies — `_seed_roles` runs lazily (Role Access screen load), so STP/Gas/Fire Operator + HK
  Supervisor had NO `Role` row → `_member_permissions` returned ∅ → missing `readings:view`
  (STP/Electricity/Fire/Gas tiles) + `readings:submit`. Fix: ran `_seed_roles(db, SID)` on prod →
  created the 4 roles with DEFAULT_STAFF (assets:view, readings:view, readings:submit). The whole
  readings router is `require_console` → staff need `readings:<view|submit>` (matched to path).
  **Gotcha for future roles**: after adding to STAFF_ROLES, run `_seed_roles` for each live society.
- **STP Shift Log tanks**: renamed the single aeration tank into **Aeration Tank 1 / Aeration
  Tank 2** (ids 98b610c2…, e7724370…) AND kept a separate **Equalization tank** (re-added as new
  item 511fe485… at order 1). Final tank-level order: Raw/Collection sump · Equalization · Aeration
  Tank 1 · Aeration Tank 2 · Clarifier/Settling · Filter feed · Treated/Final. Readings engine,
  data-only, no migration.

## Operator roles + maker-checker policy + STP operator logins (2026-12-18, commit 949a407)
- **New staff roles**: `STP Operator`, `Gas Operator`, `Fire Operator` (+ `HK Supervisor`, which
  was already used as a role string but missing from the catalog) added to
  `permissions.STAFF_ROLES`. Operators are MEP-department staff (no separate dept).
- **Policy — enter vs verify** (per user): field + supervisor staff ENTER checklists AND
  deployments; **FM/AFM and above VERIFY**. Wiring:
  - Checklists: `SOFTSERVICE_FILL_ROLES` += the 3 operators; `SOFTSERVICE_VERIFY_ROLES` = {AFM, FM}
    (was {AFM, Security Officer, FM}).
  - Deployments (CORRECTED, commit d57ce42): entered by **ops leads only** —
    `STAFF_ASSIGN_ROLES` = `STAFF_SUBMIT_ROLES` = {AFM, FM, Security Officer, CRM};
    `STAFF_VERIFY_ROLES` = {AFM, FM}. Field staff do NOT touch deployments (unlike checklists).
    Committee/app-admin still pass via tier/kind.
  - Frontend: `nav.MEP_ROLES` + `MepRoutines.ASSIGN_ROLES` += operators; staff sheet
    `canSubmit` (field+supervisor) / `canVerify` (FM/AFM) updated.
- **STP operator logins created on prod** (role `STP Operator`, dept MEP, tier staff): Jayadev
  6295741369, Sudeep 8509109278, Arisoren 6294679449. PIN = last 4 of phone (user-directed; weak,
  advise change). `create_member` → `set_member_pin` (both admin endpoints).

## Capture labels, MEP breadcrumbs, opening-reading seed, per-tower fire pump (2026-12-18)
- **Capture popup showed generic names** (every row "Electrical Metering" / `energy_kwh`):
  `CaptureModal` rendered `subject_label` (the shared generic location) + raw metric. Fixed to
  show each item's own `label` ("HT Main — Energy (kWh)", "DG-1 kWh meter") + attrs `section`
  as sub-tag (f27988b).
- **Breadcrumb scheme** = `Tenants / Society / Area / [Sub-area] / Form`. MEP checklists opened
  via `softservices/fill` now read **MEP / <discipline>** (derived from `attrs.department==MEP`
  + `attrs.group`) instead of "Soft Services"; HK stays under Soft Services. Fixed gas/capture
  error crumb that dropped the society. All custom reading forms already matched (f27988b).
- **Opening-reading seed on first-ever meter capture** (7eef2cc): `EntryIn.start` (optional);
  `submit_log` seeds an OPENING `Reading` dated at start-of-IST-day (attrs `opening_seed`,
  note "Opening baseline") when `start` given AND no prior reading for that subject+metric, so
  day-1 consumption (closing − opening) is available and chains after. Capture UI shows an
  "opening" input ONLY on first capture of an `is_diff==True` meter (no `last_value`). Verified
  end-to-end on prod (consumption 50 from 1000→1050), test log cleaned up.
- **Fire Pump Room per tower**: flipped `Fire Pump Room — Daily Checklist` to `area='tower'`
  (prod data) → fans out over the 7 high-rise towers in the MEP Fire day plan; `MepRoutines`
  passes `cluster_id`/`loc` to the fill screen so each tower's round records against its tower.
  ⚠ Clubhouse (kind=clubhouse, has CH fire-pump panel) is NOT a high_rise cluster so it's not
  yet covered by the per-tower fan-out.

## MEP / STP / Fire / Gas daily-ops forms + iOS tiles (2026-12-17 → 18)
- **Electricity** section + animated/now-iOS tile; fixed staff-menu visibility (MEP/Electrician
  couldn't see Electricity — added to `memberItems`, commit 4cf6ce0).
- **STP** section (Readings engine, group `STP Readings`): dashboard (inlet/outlet RL →
  water received/used, day-bounded), consumption capture, records. Later added **STP Shift
  Log** — a bespoke mixed-field capture (`attrs.form='shift_log'`, rendered by
  `StpShiftLogForm`): shift picker (Morning/Afternoon/Night), 6 tank levels with **%/KL**
  toggle, sand/carbon **filter backwash** (Done/Not-done + required evidence photo), final-tank
  **chlorine (L)**, **colour evidence** photo+note, **pH**, **TDS**, **alum** added. Shift is
  carried on every entry's `attrs` + the log `notes`.
- **Fire** section: block-wise daily alarm status; activated → floor/flat captured.
- **Gas Bank** section (NEW, own tile/dashboard/forms/records; `app/api/v1/gas.py`,
  `schemas/gas.py`, group `Gas Readings`): **Gas Bank Report** (daily cylinder counts
  Active/Standby/Full/Empty per bank A,B&C · D&E · F&G, **total = sum**, + cylinders
  purchased; `GasBankForm` grid with live per-bank total) and **Gas Pressure Log** (manifold
  pressure at ABC/DE/FG × Front/Second + basement supply-pipes OK/Issue, every 1–2 hrs;
  `GasPressureForm`). Dashboard rolls up per-bank + grand totals + latest pressure round.
- **MEP checklists** (Checklist engine, dept MEP, mirror the Water Pump shift log):
  **Lift Operational Status** (passenger of 20 / service of 8) and **STP Motors — Daily Shift
  Log** (per-motor sections × the same 7 checks as the Domestic/Kitchen pump sections).
- **Home tiles**: replaced the animated tiles with **iOS-style glossy squircle app icons**
  (`AppIconTile` + `react-native-svg` gradient; one vivid gradient per section). Old animated
  components parked in `frontend/_animated_tiles_backup/`.
- **Pending (flagged, not built):** Power-Failure (outage windows) + Diesel-Receipts (printable
  slip) forms; short-video evidence pipeline (storage is image-only today).
- See **role-access-matrix.md** for the full per-role × capability × location map and the
  access gaps it surfaced (notably: MEP can't currently reach its own Soft Services checklists).

## Power Failure + Diesel Receipts (2026-12-18)
- Two new **Electricity** forms (ElectricityTabs already routed 'Power/DG' + 'Diesel In'):
  - **Power Failure & DG Running** (`form=power_failure`, item ele_role `power_outage`, min):
    repeater — one row per cut, power-off → power-restored only (DG runs that window; DG units
    stay on the DG Units form). Dashboard summarises outage count + total + each window
    (`_day_outages`).
  - **Diesel Receipts** (`form=diesel_receipt`, item ele_role `diesel_received`, L): one receipt
    per submit via dedicated `POST /electricity/diesel-receipts` (`app/api/v1/diesel.py`) that
    stamps a sequential `DSL-YYYY-0001` + verified-by/on and returns a printable slip at
    `/electricity/receipt/[rid]` (mirrors the water tanker Delivery Receipt). Feeds the
    dashboard's **Received** (= Σ the day's receipts, `_sum_day`); consumed = opening + received
    − closing. Gate: POST require_console, slip GET require_electricity_view.
- Round-trip prod-smoked (DSL-2026-0001; received=500 L; 1 outage / 90 min) then cleaned.

## "At a Glance" consolidated report (2026-12-18)
- Auto-compiles the FM's daily "Yesterday at a Glance" sheet from every form we capture, so it
  no longer has to be typed by hand. New tabs on the **Executive Dashboard**: Overview + **Today
  / Yesterday / This Week / This Month**.
- Backend `app/api/v1/glance.py` (+ `schemas/glance.py`): `GET /glance?period=&date=`. Reuses the
  per-day Electricity/STP/Fire dashboard functions (summed over the range), the Water engine's
  `_scope_rows`/`_levels_at`/`_inflows`/`_window` (computed once over the range), and direct reads
  for per-DG diesel (DG Diesel Availability), fire-tank levels, and lift status (Lift checklist
  entries). **Aggregation:** flows summed, stocks latest, kVA peak, fire-alarm = per-block count
  of activation days. `date` param lets any day anchor the period (used for validation).
- Sections mirror the FM sheet: EB · Power/DG · Diesel (incl. per-DG + barrels) · Water · Fire
  tanks · Fire alarm · Lifts · STP. Frontend `GlanceReport` + exec-dashboard tab bar.
- **Validated** against the real 16-Dec report: Water (prev 316 / Manjeera 173 / tanker 79 /
  present 231 / consumption 337) + fire tanks/alarm matched exactly; a synthetic 2-day feed
  reproduced EB 10820/4485/6335 and STP 196/134. EB/STP read blank today only because those
  forms aren't being filled yet — they populate automatically once they are.

## Water area tab restructure — popup capture + Equipment (2026-12-18)
- Collapsed the Water tab strip to **Dashboard · Consumption Logs · Inlet Logs · Equipment · Tanks**.
- **Consumption Logs** (`water/logs.tsx`): merges the old Daily/Hourly/Logs tabs. Section 1 "Take a
  reading" = Daily/Hourly cards → `CaptureModal` popup (same reading form, submit saves + refreshes
  in place, no nav); Section 2 = the rounds list. Cards share one row on mobile.
- **Inlet Logs** (`water/inlets.tsx`): merges Inlets + Records. Section 1 "Record an inlet" = today
  totals + per-inlet entry points → `InletCaptureModal` popup (meter end, photos, supplier chips,
  TDS/pH, receiving window); Section 2 "Records" = `InletRecords` (extracted history table + filters
  + CSV + correct/verify modal). Old `water/records` route redirects to `water/inlets`.
- **Equipment** (`water/equipment.tsx`): surfaces MEP equipment checklists filtered to
  attrs.department=MEP & group in (water, stp) — Water Pump Daily/Monthly/Quarterly + STP Motors
  Daily Shift Log — grouped by equipment, each opens the existing Soft Services fill flow
  (`/softservices/fill/{tid}`). MEP can fill here or from Soft Services. Tab gated to MEP +
  soft-service roles + privileged.
- New shared components: `src/CaptureModal.tsx`, `src/InletCaptureModal.tsx`, `src/InletRecords.tsx`.
- All frontend-only (reuse existing reading/checklist APIs). Follows the standing rule: every
  surfaced form gets a nav path + access. See context/role-access-matrix.md.

## 2026-12-18 — Electricity consolidated into EB / DG / Diesel tabs (ad14249)
Mirrored the Water restructure for Electricity. Replaced the per-template tab strip
(Consumption · DG Units · DG Diesel · Power/DG · Diesel In · Records) with three grouped
tabs, each = capture entries on top + captured rounds below:
- **EB Consumption** — Daily Electricity Reading (popup)
- **DG Consumption** — DG Unit Generation (popup) + Power Failure & DG Running (full-page form)
- **Diesel Logs** — DG Diesel Availability (popup) + Diesel Receipts (full-page form)
New: `src/ReadingGroupBody.tsx` (capture cards: popup for numeric `submit_log` rounds / navigate
for `attrs.form` custom forms; rounds list filtered client-side by `template_id` + date-range
picker), `src/ElectricityGroupScreen.tsx` wrapper, routes `electricity/{eb,dg,diesel}.tsx`.
`ElectricityTabs` rewritten to 3 static tabs; `electricity/records` → redirect to `eb`.
All capture paths set `template_id` (submit_log / createDieselReceipt) so rounds surface in logs.
Nav = the tabs; access = ElectricityTabs `readings:view` gate (unchanged). Prod electricity logs
are currently empty (no rounds captured yet); verified display e2e with a throwaway local log.

## 2026-12-18 — STP consolidated into one Logs tab (a0c5233)
Same restructure for STP. Replaced the per-template strip (Reading · Shift Log · Records) with a
single **Logs** tab = capture entries on top + captured rounds below (reused `ReadingGroupBody`):
STP Water Consumption (popup) + STP Shift Log (full-page `shift_log` form). Final STP strip =
**Dashboard · Logs · Equipment** (Equipment = STP-motor MEP checklists, split earlier). New
`src/StpGroupScreen.tsx` + `stp/logs.tsx`; `StpTabs` → 3 static tabs (Logs stays active on the
capture route); `stp/records` → redirect to `stp/logs`. Added shift-log (📋) / water (💧) icons to
ReadingGroupBody. Both capture paths set `template_id` (submitReadingLog). Nav = tabs, access =
`readings:view` (Equipment = EQUIP_ROLES). Verified display e2e with a throwaway local STP log.

## 2026-12-18 — MEP Equipment tabs + Gas/Fire consolidation (71a4843, 7ff0695, 69753b2)
Extended the "capture + rounds" + Equipment pattern across the remaining MEP areas:
- **Electricity → Equipment tab** (Dashboard · EB · DG · Diesel · Equipment, EQUIP_ROLES-gated).
  First group **DG Sets** → seeded MEP daily checklist `DG Sets — Daily Checklist` (4 sections
  DG-1..DG-4 × 8 checks). Reuses EquipmentChecklists; attrs.group='dg_set'.
- **Gas** consolidated → Dashboard · Logs (Gas Bank Report + Gas Pressure Log, both full-page
  forms, as capture entries + rounds below). GasGroupScreen + gas/logs; gas/records redirects.
- **Fire** → Dashboard · Logs · Equipment. Logs = Fire Alarm System Status (bespoke block-status
  form; ReadingGroupBody gained `alwaysNavigate` so it opens the form, not a numeric popup).
  Equipment seeded 3 MEP fire-safety checklists: Fire Pump Room (daily), Fire Extinguishers
  (monthly), Hydrant & Sprinkler System (monthly) — groups fire_pump/fire_extinguisher/fire_hydrant.
All new checklists: department=MEP → require_softservice_fill (Electrician/MEP/MEP Sup etc.); nav =
Equipment tab (EQUIP_ROLES). Rounds filtered client-side by template_id. Verified e2e locally
(DG/Gas via throwaway logs; Fire alarm navigates to block form); prod checklists confirmed via API.

## 2026-12-18 — Dedicated MEP area; MEP removed from Soft Services (e6add6e)
MEP checklists now live under their own **MEP** tile instead of Soft Services. New
`/society/{id}/mep` with a tab per discipline — **Water · STP · Electricity · Fire · Lifts** — each
running the full MEP daily-routines engine (assign to MEP Sup/Plumber/Electrician · Planned for
Today · freeze · tap-to-fill), reused from the dept='MEP' day plan (`_build_day_plan`) and filtered
client-side by ChecklistTemplate `attrs.group`. Files: `src/MepTabs.tsx` (MEP_DISCIPLINES group map +
MEP_ROLES gate), `src/MepRoutines.tsx` (the engine), `src/MepDisciplineScreen.tsx`, routes
`mep/{water,stp,electricity,fire,lift}.tsx` + `mep/index.tsx`→water. Two-way access preserved: the
per-area Equipment tabs (Water/STP/Electricity/Fire) still open the same shared fill flow.
Soft Services: MEP dropped from `HK_ROLES` (nav), the department picker and `DEPT_FOR_ROLE` — it is
Housekeeping-only there now; MEP templates untouched. Lift Operational Status tagged
`attrs.group='lift'`. Verified on prod: MEP day plan = 9 items (Water 3 / STP 1 / Electricity 1 /
Fire 3 / Lifts 1), each landing in the right tab. MEP tile gated by MEP_ROLES; fill still enforced
by require_softservice_fill.

## 2026-12-18 — MEP Job Card work log
New MEP → **Job Card** tab. Any MEP staff opens a job card describing what they're doing (free
text — HelpDesk ticket, flat issue, checklist) with a start time, then closes it when done
(optional note). FM/management read all open cards as a live workload board (who/what/elapsed)
plus what closed today; staff see only their own open cards.

- `job_cards` table, migration **0041**, society-scoped RLS. `models/jobcards.JobCard`
  (opened_by snapshot name/role, title, details, status, started_at, closed_at, close_notes).
- `api/v1/jobcards.py` under `/admin/societies/{id}/mep/job-cards`: POST open, GET list
  (`?status=`, `?mine_membership_id=`), POST `/{id}/close`. Open/close → require_softservice_fill;
  list → require_softservice_view. duration_mins derived server-side.
- Frontend: `MepTabs` "Job Card" tab (clipboard) + `MepJobCardScreen.tsx` + `mep/job-cards.tsx`.
  Fixed `MepTabs.MEP_ROLES` (its own copy) to include STP/Gas/Fire Operator — they could see the
  MEP tile but the tab strip was hiding.
- Deployed: commit eb821d9, migration 0041 applied on prod, smoke-tested open/list/close/duration.

### Job card photos (same day)
Start photos on open + completion photos on close (≤5 each). Reuses the `reading-uploads`
endpoint/store (resource readings:submit — all MEP openers have it); keys stored in
`job_cards.attrs.open_photos` / `close_photos` (no migration). `JobCardCreate.open_photos`,
`JobCardClose.close_photos`, `JobCardOut.open_photos/close_photos`. Frontend uses the shared
pickFiles→uploadReadingPhoto flow and PhotoThumb to render both sets on open & closed cards.
Commit d009b04.

## 2026-12-19 — Electricity accuracy pass + Staff Deployment in exec views
- **Exec dashboard — Staff Deployment:** added a Staff Deployment section to both executive
  views (f442cef); shift-aware shortfall counts only filled shifts (e736e52); cross-dept
  attribution derives STP/Gas/Accounts headcount from parent sheets (af6bf08); per-shift
  expected role breakdown (SO/ASO/Guard) shown in the deployment shift chips (71e7e21).
- **Electricity meter maths made correct:** HT CT/PT multiplier applied to the Apparent (kVAh)
  line (127ffd6); honor each meter's own multiplier for Total EB + sub-meters (9b619f4);
  Total EB consumption = HT kVAh differential × CT ratio (3d71a83); PF-convert sub-meters to
  kVAh + add week/month periods (8b47664); max demand = the peak reading recorded in the day
  ×mf, not the latest (d3c311f); show Common/Flats/%Common as "—" (not 0) when any sub-meter
  reading is unknown (549cc44, nullable `common_kwh` in schema+types d1c5000).
- **Readings/water:** `_last_value` now ignores blank (value IS NULL) rows (eefa7c3);
  carry-forward netting for the hourly trend + HT max-demand multiplier (72582a5).

## 2026-12-20 — Utilities Book · At-a-Glance beautify · QR/NFC tags · Staff tile
- **Monthly Utilities Book (flagship, migration `0045`).** Deterministic, code-only engine
  that reproduces the FM's 12-sheet "Revised Utilities Computation" book to the penny from
  4 monthly exports (EB/DG/Balance/Recharge-PDF) + a small manual-input surface — parsers
  (`parse_exports`/`parse_recharge`), per-sheet compute `engine.py`, `openpyxl` exact-template
  `book_writer.py`, golden-master test (8/8 to ±0.01). 12-step web wizard
  `/society/{id}/utilities` (upload→recharges→EB/DG→balances→recon→solar→common→vendor→
  overall→water→charges→finalize), in-progress download + resume, MC finalize→locked, XLSX
  with live formulas + carry-forward opening. 6 tables, router + 4 RBAC gates. Engine +
  golden (136acfa), persistence/API/RBAC + wizard (a8ac7ff), local-env gitignore (83ae23d).
- **At-a-Glance report beautified:** branded A4 + WhatsApp HTML (`src/glanceReportHtml.ts`,
  9c917ca), Share-as-image to WhatsApp (a9385e7), fire-alarm location note (e432a69), Gas Bank
  metrics (ce3063e), Housekeeping coverage per-tower + supervision (21f6f6d), needs-attention
  strip + HK section (dda36b4), single-row header (36fa051).
- **QR/NFC floor tags (migration `0044`).** Scan-to-role deep-link `/s/<block>-<floor>`:
  branded login (?next=) → role landing (HK Super→floor checklist, Housekeeping→Start/Complete
  clean via `FloorCleanSession`, <120s discarded; FM/MC→floor status; resident→info). Printable
  A4 tag generator for E Block (8fc4ede).
- **Staff Deployment → own top-level tile + menu** (route `staff/`, 6f09b46); layout-building
  stays under Soft Services → Build Forms.
- **Diesel-receipt gate fix:** was `require_console` (403'd FM/CRM/MEP), now FM/CRM/MC only
  (c7b705a).
- **Electricity:** all periods use day-boundary diff + capture input-remount/must-advance
  guards (3496844); DG running-cost tile (₹/unit + L/kWh + suspect flag, fb72291); diesel
  refill guard flags only when TOTAL stock rises (5c2bdd6). Consolidated into EB/DG/Diesel tabs.

## 2026-12-21 — Brand theme · Store & Inventory · Issue Tracker · HK round consolidation
- **Brand theme flip:** app went dark-console → warm **clay + cream** Lansum brand (global
  `theme.ts` palette, 4091619); checklist print report rebranded to match (2dcdf6f). Theme is
  global, not per-tenant.
- **Store & Inventory (migration `0047`, 8 tables, 7 gates).** Dept-generic store: withdrawals
  (approve→debit), procurement indents that tag along the finance `material` flow, arrivals/GRN
  (MC approve→credit). HK first with 57-item seed (5cf75f6). **MEP store** added same day
  (migration `0048` subcategory): 83 MEP items from the master xlsx (category + derived
  subcategory, category-prefixed codes), HK/MEP department toggle (cf08296, f475cf3); burn-rate
  insights + stock filters + MEP withdraw button (125db7f).
- **Issue Tracker (migration `0046`).** Standalone top-level module cloned from Action Tracker
  (`issue_items` Kanban, gates `require_issue_*`), raised from a round tagged Rounds/Checklist
  (2ae0e9a, 49fa655). **Rework (migration `0049`, 90aadc9 + fix aff569d):** statuses →
  New/InProgress/JobDone/Verified, raise form takes photos + department (Fire/MEP/Security/
  Admin), assignee list scoped to operational staff + FM/AFM. (`status_from/to` live on
  `issue_item_events`.)
- **HK rounds consolidation (checklist engine):** consolidated tower review + simpler floor
  fill (8ba387a), floor-level verify on the tower review (4764674), common-area round chips +
  photo lightbox + tower print/share + consistent Camera/Gallery + remove-photo (b295520,
  c20cbc1); template-pick fixes (c047583, 5266006). A new round on an already-verified floor
  no longer wipes the old round from the board — all rounds kept per floor, earlier verified
  round preserved + flagged "re-cleaned" (part of 90aadc9).
- **Fire Incidents rework (90aadc9):** per-activation capture of alarm type (false alarm /
  sensor detected / drill) + resident impact (none / evacuation / disruption + note), stored
  in reading attrs, surfaced as badges on the Fire dashboard.
- **Reading submitter stamping (migration `0050`, ee3e02f).** Every reading round now stamps
  the authenticated account (submitted_by name + login mobile) and defaults a blank "Checked
  by" to the account name; shown as "📝 submitted by X" on the logs list + round detail.
- **Utilities:** cash-recharge confirm + tiered EB/DG exceptions + flat-table scroll fix
  (79a3ce6); xG meters (AG/BG/…/GG) are resident flats, not tower commons (e51e9ea).

## 2026-12-22 — Garden & Landscaping module (Phase 1, migration `0051`)
New flagship module. **Location structure = the 44 MMR garden form sections** (7 towers A–G,
each Podium sub-cluster + N/E/W/S = 28, + 16 common/amenity areas attached to the POD cluster);
seeded 7 podiums + 44 `garden_locations`. **Models** `GardenLocation` + `GardenPlant`
(`app/models/garden.py`) — a plant carries step/layer + category + common/botanical names +
design_qty + length (feet, in `length_m`) + `photo_key`. **API** `/garden-locations` + `/plants`
gated `require_garden_view`/`require_garden_manage`; **nav** tile (leaf icon) + route
`society/{id}/garden` with plant-inventory add/edit UI. Shipped with the issue photo-gate +
inventory consumption report (b419f13).

- **E-Block inventory fed bed-by-bed** via a single committed idempotent loader
  `scripts/seed_garden_inventory.py` (upserts plants + drip + fixtures→Assets by name; per-bed
  `remove` list for renames; `done.` totals line). All **4 faces N/W/S/E** loaded on prod —
  Steps 1–5 + creepers, 4 lawns, drip on 3 faces, 7 E-N bollard lights (→ Assets module).
- **Step layers extended 3→5 + climber** (frontend-only: `layer` is a free-text column, no
  backend enforcement) — Step 1 Front/low · 2 Mid · 3 Back/tall · 4 Rear · 5 Backdrop · Creeper
  · Planter box (52de3cb order fix, layers in 3cc40ef).
- **E-E plant photos seeded** (`scripts/seed_ee_photos.py`): reads a dir + manifest.json, stores
  each via the app image store (`storage.save_image`), sets `GardenPlant.photo_key` (idempotent).
  N/W/S photos the FM attached via the app UI (4ca44e0). Phase 2+ (schedule, daily checklist,
  MMR report) still to come.
