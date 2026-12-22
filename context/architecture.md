# Architecture snapshot

Current schema, API surface, and frontend map. History: `context/development-log.md`.

## Backend layout (`app/`)
```
core/       config.py (pydantic-settings), security.py (bcrypt + JWT)
db/         base.py (Base + UUID/Timestamp/SocietyScoped mixins), session.py
            (tenant_session / admin_session / get_db + engines)
auth/       deps.py (require_platform_admin → PlatformAdminPrincipal)
models/     tenancy · platform · spatial · locations · assets · leases
schemas/    admin · auth · spatial · assets   (pydantic request/response)
services/   registration · spatial (generator) · provisioning (common spaces + assets)
            · clubhouse · podium · lewa_seed (orchestrator)
api/v1/     health · auth · admin · assets   (mounted under /api/v1, admin under /admin)
```
Migrations in `migrations/versions/` (`0001`–`0051`). Alembic + provisioning run as the
superuser role (`migration_database_url`); the app runs as `rwa_app` (`database_url`).

## Data model (current tables)

**Tenancy / identity**
- `societies` (tenant root: name, city, timezone, day_boundary, status)
- `persons` (cross-society identity — the only non-society-scoped domain table)
- `memberships` (person × society × tier × department × employer)
- `platform_admins` (App Admin — mobile + PIN hash; cross-tenant, NO RLS, not granted to app role)

**Structural skeleton** (drives generation; kept from the old spine)
- `clusters` (Tower/Clubhouse/Podium: code, name, kind, level_min/max, **basement_count**, template_id)
- `sub_clusters` (Floor/Basement/Block: code, name, kind, level_index)
- `floor_templates` + `floor_template_units` (replicable typical-floor layout)
- `unit_overrides` (per-(level,position): absent | repurpose)

**Locations tree (the unified spine — `0006`)**
- `location_types` (catalog: unit, common_area, electrical/fire/communication_shaft,
  garbage_chute, lobby, lift_lobby, csp_room, visitor_parking, laundry_room, amenity,
  **building** = per-cluster root that anchors cluster-level assets like lifts)
- `locations` (type_id, **parent_id** self-FK, cluster_id, sub_cluster_id, code, name,
  area_sqft, position_index, status, attrs) — units, common areas, shafts, amenities, …
- `unit_detail` (1:1 with `location(type=unit)`: facing, unit_type, category, occupancy, name)

**Assets** (one registry, `0006` + disciplines rework)
- `asset_types` (per-society catalog; now the 4 **disciplines**: electrical, mechanical,
  furniture, plumbing; `default_for_type` auto-provisions e.g. meters onto units)
- `assets` (on ANY location: type_id, name, identifier, quantity, mobility, make, provider,
  status, **significance** (high|standard — `0011`, curatable; hides commodity noise),
  warranty_until/provider (`0008`), installed_on, attrs)

**Leases** (`0007`)
- `leases` (one per leasable location: lessee, status, rent/deposit/dates nullable) — seed of §9.4

**Maintenance** (`0008`) — AMC/warranty/PPM/service log
- `amc_contracts` · `amc_coverage` (contract 1—* asset grouping) · `service_schedules`
  (per-asset PPM, source contract|inhouse) · `service_events` (append-only log, supersede to
  correct). Assets gained `warranty_until` / `warranty_provider`.

**Readings** (`0010`–`0012`) — dynamic reading system
- `reading_templates` (name·cadence·active) · `reading_template_items` (subject asset|location [CHECK
  one] · metric · unit · required · min/max range) · `reading_logs` (a filled round: template · taken_at
  · reader · status) · `readings` (append-only events: subject · metric · unit · value(14,3) · taken_at ·
  source manual|sensor · superseded_by). Consumption/flow are DERIVED deltas at report time.

**Water** (`0009`) — tanks
- `tank_detail` (1:1 with `location(type=tank)`): service (raw|treated|municipal|emergency|
  flushing|fire|drinking|stp) · capacity_kl · calibration (none|linear|chart: full_level / points) ·
  fill_sources[] (board|borewell|tanker|wtp|e1pump) · min_reserve_kl. **Stock is NOT stored** —
  it comes from the readings stream (not yet built). LEWA plant (Basement 2 cluster): DWT = 7
  potable sumps (753 KL); STP = Decant/Pre-UF (stp) + Final (flushing) + 4 supply pumps/panel/2
  blowers; Pump Room = supply pumps + meters. Basement 1 cluster: Amenities + BMS-Spaces rooms.

Every table except `persons`/`platform_admins` carries `society_id` and is under RLS.

**Phase-2 tables** (member app & operations): `memberships` (tier/role/pin on a `person`) ·
`roles` + `role_permissions` (per-society RBAC) · `change_requests` (maker-checker) ·
`reading_templates`/`reading_template_items`/`reading_logs`/`readings` (event spine;
inlet readings carry `attrs.source_type/start/volume/photos`) · `water_consumption_daily`
+ `water_consumption_rollup` (06:30→06:30 IST window) · `checklist_templates`/`sections`/
`tasks`/`submissions`/`entries` (soft services) · `action_items` + `action_item_events`
(tracker + immutable timeline).

**Operations modules (`0040`–`0051`)** — each tenant-scoped under RLS (template
`0043_ppm_service_log` / base mixins):
- **PPM** (`0042` `asset.ppm_class`, `0043` `ppm_service_log`) — 52-week planned preventive
  maintenance riding the asset register + one `ppm_class` field + `app/ppm/taxonomy.py`.
- **Job Cards** (`0041` `job_cards`) — MEP staff work log (start/close, photos in `attrs`).
- **Floor clean sessions** (`0044` `floor_clean_sessions`) — QR/NFC HK clean start/complete.
- **Utilities Book** (`0045`): `utilities_period` · `utilities_meter` (561 registry) ·
  `utilities_source_file` · `utilities_flat_result` · `utilities_manual_reading` ·
  `utilities_computed` (frozen JSONB snapshot at finalize).
- **Issue Tracker** (`0046` `issue_items` + `issue_item_events`; `0049` photos + department +
  New/InProgress/JobDone/Verified lanes).
- **Store & Inventory** (`0047`, 8 tables: items/stock/withdrawals/indents/arrivals/GRN;
  `0048` `subcategory` for the MEP store).
- **Reading submitter** (`0050`) — `reading_logs.submitted_by_*` stamped per round.
- **Garden & Landscaping** (`0051`): `garden_locations` (44 MMR sections under 7 podium
  sub-clusters) + `garden_plants` (step/layer · category · common/botanical · design_qty ·
  length ft in `length_m` · `photo_key`). Drip on `garden_locations.attrs.drip`.
- **Service contracts / config** (`0032`–`0033`) — `service_contracts` (agreed capacity per
  dept, MC-only) under the tenant Configuration area.

## LEWA generation model
Towers A–G: units generated from shared **floor templates** (A=B `[E4085,W4085]`;
C=G `[4×3485]`; D=F `[N2400,N1890,W2185,W2185,E2345]`; E unique 6-unit) over floors G,1–19,
with **overrides** (D/F drop U2 on G & 1; E repurposes U5/U6 on G→Creche/Supermarket,
1→Library/Yoga). Basements B1/B2 have no units. Common areas per floor = 25% of the floor's
unit sqft. Clubhouse/Podium = amenity clusters (no units, no templates). Codes:
`AG01/A0101/A1201` (units), `A-12-ELEC`/`A-B2-LAUN` (common spaces), `CH-G-01`/`POD-N-01` (amenities),
`A-BLDG` (per-cluster building). Each tower/clubhouse building is prepopulated with its **lifts**
(28 total: A/B 2+1, C–G 3+1, CH 1+1; make Toshiba HS/Johnson, Mechanical discipline).

## API surface (all under `/api/v1`; `/admin/*` needs an App-Admin **or** member JWT, then role-gated)
```
GET  /health, /health/db
POST /auth/admin/login              {mobile, pin} → JWT
GET  /auth/admin/me
# member auth (tenant login)
POST /auth/member/login             {mobile, pin} → JWT (kind=member; claims tier/role/sid)
GET  /auth/me                       unified Me (kind, tier, role, permissions, is_superuser)
POST /auth/member/change-pin        {current_pin, new_pin} → 204 (self-service)
# societies
POST /admin/societies               register society + first admin
GET  /admin/societies               list
GET  /admin/societies/{sid}
# drill-down (tenant_session — RLS read/write path)
GET  /admin/societies/{sid}/clusters                      (counts: units/living/amenity/amenity_space)
GET  /admin/societies/{sid}/clusters/{cid}/floors         (units + amenities per floor)
GET  /admin/societies/{sid}/clusters/{cid}/building        cluster root location (get-or-create) for cluster-level assets
GET  /admin/societies/{sid}/sub-clusters/{scid}/building    floor equipment anchor (get-or-create) for floor-level assets
GET  /admin/societies/{sid}/locations/{lid}                 one location + attrs/children/asset_count (unit → `unit` attrs; space → `children`)
PATCH/admin/societies/{sid}/units/{location_id}           edit unit_detail + area
GET  /admin/societies/{sid}/location-types
GET  /admin/societies/{sid}/floors/{sub_id}/common        common area + children (+lessee)
PATCH/admin/societies/{sid}/locations/{lid}               edit space area/name
POST /admin/societies/{sid}/floors/{sub_id}/spaces        add shaft/amenity under common area
DELETE …/locations/{lid}
PUT  /admin/societies/{sid}/locations/{lid}/lease         upsert lessee
# assets (any location)
GET/POST /admin/societies/{sid}/asset-types
GET/POST /admin/societies/{sid}/locations/{lid}/assets
PATCH/DELETE …/locations/{lid}/assets/{aid}
# maintenance — AMC / warranty / PPM / service log
GET  /admin/societies/{sid}/assets[?q=&cluster_id=&sub_cluster_id=]  asset register — scoped to a cluster/sub-cluster
                                                                   (all child locations, via denormalised ids); powers the
                                                                   Manage-Assets rollup table + AMC coverage picker
GET/POST /admin/societies/{sid}/amc-contracts                     first-class AMC contracts (society-wide)
GET/PATCH/DELETE …/amc-contracts/{cid}                            contract + covered assets
POST …/amc-contracts/{cid}/assets   {asset_ids:[…]}               group many assets (idempotent)
DELETE …/amc-contracts/{cid}/assets/{aid}                         un-cover one asset
GET/PATCH /admin/societies/{sid}/assets/{aid}                     asset detail (AMC+warranty+schedules+recent log) / rich edit
POST/PATCH/DELETE …/assets/{aid}/schedules[/{schid}]              per-asset PPM plan (source=contract|inhouse); next-due derived
GET/POST …/assets/{aid}/service-events                            append-only log (POST supersedes=… to correct)
# water — tanks
GET  /admin/societies/{sid}/tanks[?sub_cluster_id=…]              list tanks (society-wide or by sub-cluster)
GET  /admin/societies/{sid}/tanks/{location_id}                   tank detail
POST /admin/societies/{sid}/sub-clusters/{scid}/tanks             create a tank under a sub-cluster
PATCH /admin/societies/{sid}/tanks/{location_id}                  edit service/capacity/calibration/fill-sources
# readings — dynamic templates → logs → readings
GET/POST /admin/societies/{sid}/reading-templates                 templates (list/create)
GET/PATCH/DELETE …/reading-templates/{tid}                        template + items (each with last_value prefill)
POST …/reading-templates/{tid}/items   {items:[…]}                bulk-add reading points (asset|location · metric · unit · min/max)
PATCH/DELETE …/reading-template-items/{iid}                       edit/remove a point
POST …/reading-templates/{tid}/logs    {taken_at,entries:[…]}     submit a round → creates one log + N readings
GET  …/reading-logs[/{lid}]                                       logs list / detail
GET  …/readings[?asset_id=&location_id=&metric=&include_superseded]  reading history (report + prefill)
POST …/readings   {subject,metric,value,supersedes?}             standalone reading — correction or sensor push
# structure CRUD
POST/PATCH/DELETE /admin/societies/{sid}/clusters[/{cid}]     PATCH: rename/re-code/re-kind (dup code → 409)
POST /admin/societies/{sid}/clusters/{cid}/sub-clusters
PATCH/DELETE /admin/societies/{sid}/sub-clusters/{scid}        PATCH: rename/re-code/re-order (dup code in cluster → 409)
POST /admin/societies/{sid}/sub-clusters/{scid}/amenities
# water consumption (window 06:30→06:30 IST; view=water:view, close=AFM+)
GET  /admin/societies/{sid}/water/today                           live consumption (opening+inflow−current)
POST /admin/societies/{sid}/water/close-day                       finalize the 06:30 round (once/day, AFM+)
GET  /admin/societies/{sid}/water/daily[…] , /water/stock , /water/report   persisted daily rows / rollups
# inlets — tanker/manjeera/borewell readings + corrections
GET  /admin/societies/{sid}/reading-inlets/today|history         inflow readings (filter source/date)
POST /admin/societies/{sid}/reading-inlets/{rid}/correct         superseding correction (FM/AFM/CRM/MC)
# executive dashboard
GET  /admin/societies/{sid}/exec-dashboard                       water+actions rollup + health (App-Admin/committee/management)
# members directory + RBAC
GET/POST /admin/societies/{sid}/members[/{mid}]                  Person+Membership (tier/role/pin)
GET  /admin/societies/{sid}/roles                                catalog + each role's grants (lazy-seeds)
PUT  …/roles/{rid}/permissions                                   MC tunes management/staff grants
# maker-checker
GET  /admin/societies/{sid}/change-requests , POST …/approve     second-committee approval
# soft services (fill=HK-Sup+, verify=AFM+)
GET/POST …/checklist-templates[…] , …/submissions[…] , …/submissions/{id}/verify
# action tracker (view/edit=AFM/FM/CRM/MC +committee; delete=CRM+)
GET/POST …/action-items[/{id}]  , …/action-items/{id}/events     Kanban + immutable timeline
# uploads (photos/evidence)
POST /admin/societies/{sid}/uploads
# issue tracker (standalone; require_issue_view/raise/edit/manage)  app/api/v1/issue_tracker.py
GET/POST …/issue-items[/{id}] , …/issue-items/{id}/events
# store & inventory (HK + MEP; 7 gates)                        app/api/v1/inventory.py
GET/POST …/inventory/{items,stock,withdrawals,indents,arrivals} (+approve→debit/credit)
# monthly utilities book (4 RBAC gates; finalize=MC)           app/api/v1/utilities.py
POST …/utilities/periods , …/{id}/{files,readings,inputs,remarks} , GET …/{id}/preview ,
POST …/{id}/finalize , GET …/{id}/export.xlsx
# garden & landscaping (require_garden_view/manage)            app/api/v1/garden.py
GET …/garden-locations[/{id}] , GET/POST/PATCH …/plants
# MEP day-plan + per-discipline (electricity/stp/fire/gas/lifts) + job cards
…/mep/* , …/electricity/* , …/stp/* , …/fire/* , …/gas/* , …/lifts/* , …/mep/job-cards
# at-a-glance exec report                                      app/api/v1/glance.py
GET …/glance
# service contracts (agreed capacity; MC-only)                 under /config
GET/POST …/service-contracts
```

## Frontend map (`frontend/apps/web`)
Drill-down IA, every page with Back + breadcrumb; all destructive deletes go through a
confirmation popup (`ConfirmDeleteButton`, rendered via RN `Modal` so it centers over the
whole viewport regardless of scroll nesting).
```
app/_layout.tsx          auth gate (gates screens on hydration), top bar
app/login.tsx            mobile + PIN
app/index.tsx            Society Tenants list + register
app/register.tsx         register society
app/society/[id]/index.tsx                       Tenant View — mgmt menu (Manage Clusters · Manage AMC ·
                                                 Water · Manage Assets; Members/Leases/Compliance = soon)
app/society/[id]/assets.tsx                       Manage Assets (society-wide) — AssetTable scope={} →
                                                 tree grouped by cluster → sub-cluster → location (1700+ rows)
app/society/[id]/readings/index.tsx               Readings hub — templates + recent logs
app/society/[id]/readings/template/[tid].tsx      Template builder — items (+All tanks / +Assets) · edit · min/max
app/society/[id]/readings/capture/[tid].tsx       Take reading — prefilled round → submit (creates log+readings)
app/society/[id]/readings/log/[lid].tsx           Log detail — the captured readings
app/society/[id]/clusters/index.tsx              Clusters View — cluster cards, Edit(form)/Delete each
app/society/[id]/clusters/[cid]/index.tsx        Cluster hub — Manage Sub-clusters · Manage Assets;
                                                 Edit/Delete cluster
app/society/[id]/clusters/[cid]/assets.tsx       Cluster Assets — building AssetList (lifts)
app/society/[id]/clusters/[cid]/sub/index.tsx    Sub-clusters View — cards; ✎/🗑 icons top-right
app/society/[id]/clusters/[cid]/sub/[scid]/index.tsx        Sub-cluster hub — Manage Units/Spaces ·
                                                 Manage Assets; Edit/Delete sub-cluster (mirrors cluster hub)
app/society/[id]/clusters/[cid]/sub/[scid]/assets.tsx      Sub-cluster Assets — floor equipment anchor
app/society/[id]/clusters/[cid]/sub/[scid]/items/index.tsx Units/Spaces View — unit/amenity/common cards
app/society/[id]/clusters/[cid]/sub/[scid]/items/[lid].tsx Unit/Space DETAIL page (not a popup) — unit →
                                                 unit attrs+assets; space → name/area/lease + child-space
                                                 cards (recursive) + assets
app/society/[id]/asset/[aid].tsx                 Asset DETAIL — Identity · Warranty · AMC (assign picker)
                                                 · Service schedule (PPM, derived next-due) · Service log
                                                 (full log form). Reached from any AssetList row's "Open ↗".
app/society/[id]/contracts/index.tsx             Manage AMC — contract cards (🗑), + Add; tap → detail
app/society/[id]/contracts/[coid].tsx            Contract detail — terms edit · covered assets (remove)
                                                 · coverage picker (search + Add / Add all N)  ← bulk-group lifts
app/society/[id]/water/index.tsx                 Water · Tanks list (service badge · capacity · fill · calib), + Add
app/society/[id]/water/[lid].tsx                 Tank detail — service · capacity · fill-sources · calibration · notes
app/society/[id]/exec-dashboard.tsx              Executive dashboard (MC/mgmt default home) + staff deployment
app/society/[id]/mep/{water,stp,electricity,fire,lift}.tsx   MEP discipline tabs (day-plan engine) + mep/job-cards
app/society/[id]/{electricity,stp,fire,gas}/     discipline dashboards · logs · capture · Equipment checklists
app/society/[id]/softservices/                   HK checklist engine (build · start · consolidated tower review)
app/society/[id]/staff/                          Staff Deployment tile (today headcount + history)
app/society/[id]/action-tracker/ , issue-tracker/  Kanban trackers (action + standalone issue)
app/society/[id]/inventory/                      Store & Inventory (HK/MEP toggle · withdraw · indent · GRN)
app/society/[id]/utilities/{index,new/[month]}.tsx  Monthly Utilities Book list + 12-step wizard
app/society/[id]/garden/                         Garden & Landscaping — locations + per-bed plant registry
app/society/[id]/config/ , contracts/            Configuration hub + service contracts (agreed capacity)
app/society/[id]/{members,access,approvals,payments}/  directory · role access · maker-checker · finance
app/s/[code].tsx                                 QR/NFC floor-tag role landing (login ?next=)
src/  api.ts · store.ts (zustand + AsyncStorage auth) · components.tsx (Button/Field/SelectField/Card/
      IconButton) · AssetList.tsx (inline batch editor, on location detail) · AssetTable.tsx (Manage-Assets
      rollup — every asset in a cluster/sub-cluster incl. child locations; **Tree** view (sub-cluster →
      location → child location → assets, collapsible) or **Flat** table; search; row → popup
      edit/full-details/delete) · LeaseField.tsx · FormModal.tsx (RN Modal) · Breadcrumb.tsx
      · ConfirmDeleteButton.tsx (button|icon, RN-Modal popup) · theme.ts
packages/api/src/  client.ts (fetch + JWT + get/post/patch/put/del) · createApi.ts (RwaApi)
      · types.ts · errors.ts · index.ts
```
`nativeID` is set on key buttons (`unit-save`, `assets-save`, `lease-save`, `form-submit`, …)
so the preview harness can target them.

## Running services in dev (typical)
Postgres + MinIO (Docker) · API `uvicorn … :8010 --reload` · web static served on `:3000`
or `pnpm dev:web` on `:8081`. App Admin: `9620199899` / `1211`. LEWA society exists in the
dev `rwa` DB after `seed_lewa_spatial`.
