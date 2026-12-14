# 02 — Core Data Model (the Spine)

Status: draft v0.1 · Companion to `00-architecture-and-principles.md`, `01-domain-map.md`

This is where most of the design risk lives (P-4: *the data model is the product*). This doc is the **living spec**: sections below are design-level (indicative columns) until a migration lands them, at which point the migration becomes the source of truth and this doc is amended to match. Every table below carries `society_id` and is under RLS (P-6) unless marked **[GLOBAL]**.

### Architecture: unified locations model (Direction B, landed)

Everything physical below the structural skeleton is one **`locations` tree**. A **Unit is `location(type=unit)` + `unit_detail`**; common areas, service shafts and amenities are locations too; **assets are one registry** (`assets.location_id`) attaching to *any* location. The skeleton (`clusters`, `sub_clusters`, `floor_templates`, `unit_overrides`) stays and drives generation. This replaced the earlier units-island (`units` / `unit_assets` / `unit_asset_types`) — a clean cutover, since all LEWA data regenerates from seed scripts.

- `location_types` — catalog (unit, common_area, electrical/fire/communication_shaft, lobby, …), config-extensible.
- `locations` — tree (`parent_id` self-FK; anchors `cluster_id`/`sub_cluster_id`); `area_sqft`, `attrs`.
- `unit_detail` — 1:1 with a unit-location (facing, unit_type, category, occupancy, name).
- `asset_types` — the asset's **type is a discipline**: Electrical / Mechanical / Furniture / Plumbing (editable per asset). Extensible via the catalog.
- `assets` — instances on any location; **name + type are editable** (plus optional identifier, `quantity`, `mobility`, `attrs`). Defaults per unit: Electricity Meter (Electrical) + Gas Meter (Plumbing); ground Lobby: Sofa Set `3+1+1` + Tea Table (Furniture).

**Basements, Clubhouse & leases (migration `0007`):** `clusters.basement_count` gives each tower **B1 + B2** (no units); a **Garbage Chute** joins the service spaces on every floor's common area; **B1** adds a CSP Room + 2 Visitor Parking; **B2** adds a **leasable Laundry Room**. A new **`leases`** table (one lease per leasable location — seed of the register §9.4) holds the lessee; each tower's laundry has a **separate lessee**. A **Clubhouse** cluster (`kind=clubhouse`, floors B2·B1·G·1–7, no units) carries its amenities (Restaurant, Gym, Pool, Theater, Banquet, …) as direct floor-child locations, with leases on the leased-revenue ones. `app/services/clubhouse.py`. Verified by `tests/test_spatial.py` (basements, per-tower laundry lessees, clubhouse amenities) — **24 tests**.

LEWA seed now yields: **8 clusters** (7 towers + Clubhouse) · **556 unit-locations** · **154 common areas** (22/tower incl. basements) · **616 service spaces** (3 shafts + garbage chute × 154) · 7 lobbies · 7 CSP rooms · 14 visitor parkings · **7 leasable laundries** · **18 clubhouse amenities** · **12 leases** · 1112 unit meters. (Earlier: 25% common areas, 3 shafts, ground lobbies with Sofa Set 3+1+1 + Tea Table.) Common-area/shaft/amenity management + unified asset CRUD verified in the console (added an Electrical Panel to a shaft live). API is all tenant-scoped (RLS). Tests: `test_spatial.py` + `test_api.py` (20 total).

### Implementation status (migrations landed)

| Migration | Lands | Proven by | Status |
|---|---|---|---|
| `0001_tenancy_and_rls` | `societies`, `persons`, `memberships` + the RLS foundation (non-superuser app role, `ENABLE`+`FORCE` RLS, policies keyed on `app.society_id`, cross-society person-visibility) | `tests/test_rls_isolation.py` (5 tests: tenant isolation, default-deny with no context, society scoping, person-visibility-follows-membership, WITH CHECK blocks cross-tenant insert) | ✅ landed |
| `0002_platform_admins` | `platform_admins` (App Admin / IC identity — cross-tenant, no RLS, not granted to the app role) + JWT auth + tenant-registration API (`POST /auth/admin/login`, `POST /admin/societies`, `GET /admin/societies`) | `tests/test_admin_registration.py` (5 tests: bad-PIN 401, register creates society+management membership, listing, auth required on register & list) + live HTTP smoke | ✅ landed |
| `0003_platform_admin_mobile_pin` | App Admin login switched to **mobile + PIN** (`mobile` unique, `email` now optional; PIN hashed in `password_hash`) | same suite (mobile+PIN) + browser E2E (login 9620199899/1211 → register → list) | ✅ landed |

| `0004_spatial_spine` | `clusters` (Tower/Sector) → `sub_clusters` (Floor/Avenue) → `units`, plus `floor_templates` + `floor_template_units` (replicable typical-floor layout) and `unit_overrides` (per-level absent/repurpose). Generator in `app/services/spatial.py`; LEWA config in `app/services/lewa_seed.py`. All 6 tables society-scoped + RLS. | `tests/test_spatial.py` (14 total in suite): LEWA generates **556 units** (A/B 40, C/G 80, D/F 98, E 120 = 116 living + 4 amenity), D/F miss `DG02`/`D0102`, E repurposes EG05=Creche/EG06=Supermarket/E0105=Library/E0106=Yoga, A1201=4085 East, units tenant-isolated | ✅ landed |

> **Unit numbering:** `‹Tower›‹Floor(2)›‹Unit(2)›`; Ground uses a `G` prefix → `AG01` (ground), `A0101` (floor 1), `A1201` (floor 12).

> ⚠️ **`0004`–`0005` (the `units`/`unit_assets` tables described below) are SUPERSEDED by `0006_locations_model`** — units became `location(type=unit)` + `unit_detail`, and `unit_assets` folded into the one `assets` registry. See the *unified locations model* section above. The generator, overrides, numbering, and counts carried over unchanged; the rows below are kept for history.

> **Spatial model note:** the earlier sketch's `structures`/`locations` are superseded by the generic **cluster → sub_cluster → unit** hierarchy (high-rise Tower/Floor or villa Sector/Avenue via `kind`). Units are materialized rows (first-class, per §12.7) generated from a shared **floor template** + per-`(level, position)` **overrides** — the "replicate or configure at each level" requirement. Functional/amenity *locations* (pump rooms, clubhouse spaces) will attach to this same spine in a later increment.

**Spatial drill-down + edit API + UI** (no migration — endpoints + console screens): `GET /admin/societies/{id}` · `GET …/clusters` (with unit/living/amenity counts) · `GET …/clusters/{cid}/floors` (floors → units) · **`PATCH …/units/{unit_id}`** (edit area/facing/category/unit_type/name/occupancy/status). All go through **`tenant_session(society_id)`** — the tenant-scoped **RLS read *and write* path exercised through the UI**; a unit id from another society under the wrong path → 404 (RLS). Console: society-detail (towers grid) + tower (floors → unit chips, amenities flagged, **tap to edit** in a modal). Verified by `tests/test_spatial_api.py` (6: drilldown, update, enum-validation, cross-tenant-404) + in-browser drill-down & edit (E1906 area edit, facing preserved). Suite total: **20 tests**.

| `0005_unit_assets` | `unit_asset_types` (per-society catalog — seeded `electricity_meter`, `gas_meter`, `default_per_unit=true`) + `unit_assets` (instances on a unit: type, `identifier`/meter no., make, provider, status, `installed_on`, `attrs` jsonb). Both RLS. Provisioner in `app/services/unit_assets.py` (idempotent — only adds missing defaults). CRUD API in `app/api/v1/assets.py` (types list/create; unit assets list/add/edit/delete) via `tenant_session`. | `tests/test_unit_assets.py` (5): idempotent provisioning (556×2 = 1112), listing, edit meter identifier, **add Water Meter type + attach** (extensibility), delete. LEWA provisioned live; meter number edited + persisted through the console. Suite total: **25 tests**. | ✅ landed |

> **Unit-assets UI:** the unit edit modal now has an **Association assets** section — lists each asset (Electricity/Gas meter) with an editable meter-number field, per-asset delete (✕), and `+ ‹type›` add chips; all changes batch into the unit Save. Extensible: a new type added via the catalog appears as a new add chip.

> **Bugs found & fixed during UI verification:** (1) live API served stale code after a backend change → dev API now runs `uvicorn --reload`. (2) `EditOverlay` `useState` didn't re-init when opening a different unit without closing (React reused the instance) → fixed with `key={unit.id}`. (3) modal body clipped its content (Common-Area *Spaces* / shafts weren't visible) — RN-Web `ScrollView` with `flexGrow:0` and no bounded height collapsed to ~146px → fixed by giving the modal a viewport-based height (`useWindowDimensions`) and the body `flex:1` so it fills + scrolls.
> **Amenity + lease UI:** the drill-down floors endpoint now returns `amenities` (non-unit direct floor children), so the **Clubhouse renders its amenity chips per floor** (verified in-browser — 18 amenities, floors 7→B2) and the society grid shows its amenity count. Tapping an amenity opens a modal with **name · lease (lessee) · assets**; leasable common-area spaces (Laundry) show the lessee inline. `PUT …/locations/{id}/lease` upserts the lessee (verified by `test_clubhouse_amenities_and_lease`). Suite: **26 tests**.

> **Podium + structure CRUD + logout fix:** added a **Podium** cluster (`kind=podium`) with directional **blocks** (N/E/W/S) and open amenities (Basketball ×2, Tennis, Cricket Nets, Central Park, Play Area, HT Yard, HT Panel Room, Temple) — `app/services/podium.py`, verified in-browser. New endpoints let the UI build structure: `POST /clusters`, `DELETE /clusters/{id}`, `POST /clusters/{id}/sub-clusters`, `DELETE /sub-clusters/{id}`, `POST /sub-clusters/{id}/amenities` (`test_structure_crud`, `test_podium_blocks_and_amenities`; **28 tests**). Console: **+ Add cluster** (society), **+ Add floor/block** and **+ Amenity** (cluster screen), amenity **Delete**. **Fixed the refresh-logout race** — the layout no longer mounts screens until auth is hydrated, so reload keeps you signed in (verified).

> **~~Known issue~~ (FIXED):** hard-refreshing a protected route logged you out — a screen's fetch races ahead of token hydration, 401s, and `onUnauthorized` clears the stored token. This also causes navigation "drift" (stacked modals) that makes browser-automation of the modals flaky, though real single-user interaction works. Fix: gate fetches on `status==='authenticated'` and only clear on 401 when a token exists — **worth doing before more UI, it's now the main testing friction.**

> **Test isolation:** the suite runs against a dedicated `rwa_test` database (created + migrated in `tests/conftest.py`), so destructive per-test cleanup never touches dev/demo data in `rwa`. The App Admin console (Expo web) is verified in-browser against the live API.

RLS mechanics that turned out to matter (recorded so we don't relearn them):
- App connects as a **non-superuser** role; the owner/superuser that runs migrations & provisioning **bypasses** RLS by design (two engines: `tenant_session` vs `admin_session`).
- Tenant binding is `SELECT set_config('app.society_id', :sid, true)` (txn-local), **not** `SET LOCAL` (which can't take a bound parameter).
- Policies use `NULLIF(current_setting('app.society_id', true), '')::uuid` — an unset custom GUC reads back as **empty string**, not NULL, so the `NULLIF` is what makes "no tenant set → zero rows" instead of a cast error.


Conventions used here:
- `id` = uuid primary key (implicit on every table).
- `society_id` = tenant FK (implicit on every non-global table; the RLS boundary).
- Timestamps are `timestamptz`; the operational-day boundary is applied in derivation, not storage (P-2).
- **[GLOBAL]** = product-level catalog, no `society_id`, seeded once, cloned per tenant.

---

## Layer 0 — Tenancy & Identity

```
societies            id, name, city, timezone, day_boundary (default 06:00), status, created_at
agencies             id, name, type (facilities|security|garden|other)         [cross-society]
society_agencies     society_id, agency_id, role_in_society, contract_ref       [M:N]
persons              id, display_name, phone, ...                               [cross-society, no society_id*]
memberships          person_id, society_id, tier (governance|management|supervisor|field),
                     department (mep|hk|garden|security|stp|fire|admin|...),
                     employer (association|facilities_agency|security_agency|garden_agency),
                     auth_kind (password|otp|pin), active_from, active_to
```

*`persons` is the one deliberately cross-society table (the agency go-to-market wedge, C10). RLS on `memberships` controls what a person can see per society. This pairing needs careful RLS design — see "RLS & cross-tenant identity" below.*

## Layer 1 — Spatial spine & assets

```
structures           society_id, kind (tower|clubhouse|external), code (A..G|CH), name
locations            society_id, structure_id, level (G|B1|B2|1..19|...), space_type
                     (flat|lobby|pump_room|lt_yard|stp|amenity|corridor|...), code, name
zones                society_id, name, kind (tower_adjacent|named_common),
                     irrigation_source (stp|fresh|none), irrigation_method (drip|sprinkler|hose|none),
                     planting_type, frequency_class, attrs jsonb
units                society_id, structure_id, location_id, unit_no, type (2bhk|3bhk|4bhk|...),
                     area_builtup, area_carpet, occupancy (owner|tenant|vacant), attrs jsonb

asset_categories     kind, discipline (electrical|mechanical|furniture|...), mobility (movable|immovable)   [GLOBAL]
assets               society_id, category_id (→ global), location_id|zone_id, parent_asset_id,
                     make, model, serial, install_date, status (active|degraded|decommissioned),
                     qr_tag, attrs jsonb
asset_clusters       society_id, name, min_required (redundancy floor), kind
asset_cluster_members cluster_id, asset_id                                        [M:N]
```

Notes:
- **Redundancy lives at the cluster** (`min_required`); severity is derived: 1-of-4 down = degraded, breach of floor = urgent (C4).
- **Meters and tanks are assets** but get their own typed tables (below) because they carry domain structure (tree / capacity curve).
- `attrs jsonb` is the escape hatch for per-society/per-category fields that don't earn a column. Keep the *indexed, reconciled* fields as real columns; jsonb for the long tail.

## Layer 2 — Domain topology (tenant-scoped configuration, P-4)

```
tanks                society_id, code (M1|T1|R1|E1|A..G-fire|...), class
                     (drinking|main|reserve|reserve_emergency|fire), capacity_l,
                     level_curve (level→volume mapping), sensor (planet_smart|none), attrs
tank_fill_rules      society_id, priority_order int, tank_id, source (board|tanker|transfer)
                     -- encodes "Fire → M1 → T1 → T2 → R1 → R2 → M2 → E1"
meters               society_id, kind (water|electricity|diesel|gas), utility_role
                     (inlet_board|inlet_tanker|ht|pcc|csp|facility_sub|flat|stp_inlet|stp_outlet|...),
                     parent_meter_id, unit_id?, cumulative (bool), sensor?, attrs
                     -- meter tree: every meter has parent_meter_id → hierarchical reconciliation
```

The **meter tree** (`parent_meter_id`) is the backbone of P-5 conservation checks. `tank_fill_rules` and the STP process-tank list are pure config rows — a society with a different topology is *rows, not schema*.

## Layer 3 — The event log (immutable, append-only — P-2, P-3)

The truth. Everything derived is recomputable from here.

```
reading_schedules    society_id, name, department, rounds (times[] ~06/10/14/18/20/23),
                     scope (which meters/tanks/points per round), active_from
readings             society_id, meter_id|tank_id, taken_at timestamptz, value numeric,
                     unit, taken_by (membership_id), round_ref, source (manual|planet_smart|elmeasure),
                     supersedes_id?, note, photo_ref?
                     -- NEVER updated; a correction is a new row with supersedes_id
transfers            society_id, source_tank_id, dest_tank_id, via (wtp|direct),
                     reason (routine|shortage_balancing|fire_refill), operator_id,
                     started_at, ended_at, volume_l?

checklist_templates  society_id?, library_ref (→ global template), name, department,
                     frequency (daily|weekly|monthly|annual|adhoc), owner_role,
                     asset_scope, version int, published_at
                     -- society_id NULL + library_ref set = global library row; cloned per tenant
template_items       template_id, seq, prompt, field_type (yesno|numeric|photo|select|signature|text),
                     unit?, min_band?, max_band?, required, asset_ref?, attrs
submissions          society_id, template_id, template_version, filled_by (membership_id),
                     location_id|zone_id|asset_id, started_at, submitted_at, round_ref,
                     status (draft|submitted|reviewed|flagged), reviewed_by?
submission_entries   submission_id, item_id, value, unit?, photo_ref?, band_ok bool?, note
```

Design decisions to confirm:
- **Readings and submissions are separate event streams** (numeric meter/tank reads vs. structured checklist fills). They share the "immutable event, superseded not edited" discipline. A reading *could* be modeled as a degenerate submission — we deliberately keep them separate for query performance and validation clarity.
- `template_version` is copied onto the submission so it survives template edits (versioned templates, C6).
- **Correction chains** via `supersedes_id`: the "current" value is the head of the chain; history is the whole chain.

## Layer 4 — Domain workflows (stateful, but built on events)

```
suppliers            society_id, name, kind (tanker|diesel|hypo|amc|agency|...), scorecard attrs
tanker_deliveries    society_id, supplier_id, vehicle, arrived_at, start_reading, tds_in,
                     completed_at, end_reading, volume_l (derived), order_trigger
                     (shortage_advisor|scheduled|manual), receipt_ref, status (arrived|completed)
                     -- two-step stateful event (arrival → completion → generated receipt)
fuel_events          society_id, kind (fill|reading), asset_id (day_tank|barrel|dg), qty_l?,
                     level_l?, rate?, supplier_id?, invoice_ref?, at
dg_run_events        society_id, dg_asset_id, trigger (eb_fail|test|manual), started_at,
                     ended_at, load_kw?, kwh?, note
compliance_calendar  society_id, item_type (→ global), asset_id?, due_date, lead_days,
                     status, evidence_refs[], renewed_at
compliance_item_types kind (lift_license|cfo|fire_noc|electrical_inspectorate|...), cadence   [GLOBAL]

issues               society_id, title, department, asset_id?|location_id?|zone_id?,
                     origin (mygate_ticket|staff_spotted|checklist_flag|alarm),
                     mygate_ticket_ref?, severity, status (open|assigned|in_progress|resolved|closed),
                     raised_by, assigned_to, evidence_refs[]
```

## Layer 5 — Financial governance (C8)

```
utility_bills        society_id, provider (hmwssb|discom_ht|...), meter_id, cycle_start, cycle_end,
                     units, amount, predicted_amount?, verified bool, doc_ref
supplier_invoices    society_id, supplier_id, kind (tanker|agency|amc|utility|laundry|consumables),
                     period, amount, lines jsonb, reconciliation_ref, status
                     (received|reconciled|approved|paid)
repair_orders        society_id, issue_id?, asset_id?, stream (recurring|adhoc|preapproved),
                     state (raised|quotes|mc_approved|executed|verified|invoiced|
                     invoice_approved|cheque_signed|wo_issued|closed), amount, quotes jsonb,
                     approvals jsonb, cheque_no?, wo_ref?, evidence_refs[]
approval_thresholds  society_id, rule (e.g. spend>1000 → mc_approval), quorum, effective_from
petty_cash           society_id, entry_date, vendor, purpose, amount, receipt_ref,
                     issue_id?|asset_id?, approved_by?, reconciled_period?
leases               society_id, unit_id, tenant, rent, escalation_terms, renewal_date,
                     deposit, submeter_id?, status
charge_components    kind (cam|sinking_fund|water|electricity_rebill|penalty|...), basis      [GLOBAL]
unit_charge_config   society_id, component (→ global), basis (per_sqft|per_flat|slab_by_type),
                     rate, vacancy_treatment, effective_from, effective_to
```

Notes:
- `repair_orders.state` is a **workflow definition** — the state machine is global config (P-6), the instances are tenant rows. Three streams share the table; `stream` picks the path (recurring skips quotes; pre-approved is after-the-fact integrity).
- `approval_thresholds` + `unit_charge_config` are **versioned with effective dates** so historical invoices/approvals reproduce (governance continuity; MCs change annually).

## Layer 6 — Config & derivation support

```
metric_catalog       kind, unit, direction (higher_better|lower_better), definition             [GLOBAL]
thresholds           society_id, metric (→ catalog), scope (asset|meter|zone|global),
                     comparator, value, band, severity, alert_channel, effective_from
kpi_definitions      kind, formula_spec, facing (mc|gb|ops)                                      [GLOBAL]
audit_log            society_id, actor (membership_id), action, entity, entity_id, before, after, at
```

- **New metric = a `metric_catalog` row, not a schema change** (§6.3). Same for KPIs.
- `audit_log` is the settings-change trail (threshold edits, charge-config revisions, rate changes) — distinct from the readings/submissions event log, which is the *operational* trail.

---

## RLS & cross-tenant identity (the one genuinely hard part)

- Every tenant table: RLS policy `society_id = <current tenant>` derived from the authenticated membership. No exceptions (P-6).
- `persons` is cross-society by design. A person's *existence* is shared; their *visibility into a society* is gated by an active `membership`. RLS on `memberships` and everything downstream is what enforces isolation — `persons` itself exposes only minimal identity.
- **Agency portfolio views** (C10) read across societies *for that agency's memberships only* — a deliberate, explicit cross-tenant read path, implemented as a security-definer function with its own audit, not a hole in RLS.
- **DPDP:** per-tenant export and deletion must be expressible as "everything where `society_id = X`" plus the person-membership records scoped to X. This is a design constraint on every table now, not a later feature (P-6, Open Risk §16).

---

## Reconciliation identity in the model (P-5)

The conservation checks are **derived queries over the event log + tree structure**, not stored balances:

| Domain | Identity | Tables involved |
|---|---|---|
| Electricity | `Σ flat (Elmeasure) + Σ common (rounds) + losses = HT purchased` | `meters` (tree) + `readings` + `utility_bills` |
| Water (tanker) | `challan = metered volume = Δ(R1+R2+M2) level` | `tanker_deliveries` + `readings` (tank levels) |
| Diesel | `purchased = burned (dg_run × curve) + Δ(day tanks + barrels)` | `fuel_events` + `dg_run_events` + `assets` |
| Petty cash | `entries + cash-in-hand = replenishment` | `petty_cash` |
| Meter tree (any level) | `parent = Σ children + residual` | `meters` + `readings` |

The **residual/loss term is a first-class monitored quantity**, surfaced as a KPI, never swept under the rug.

---

## Open modeling questions (to resolve with Kalyan before SQL)

1. **Readings vs submissions unification** — keep separate (current proposal) or one polymorphic event stream? Trade-off: validation/query clarity vs. fewer tables.
2. **Derived-view strategy** — materialized views, an incremental aggregation service, or on-read compute per KPI? (Volume is modest; likely per-KPI choice.)
3. **`attrs jsonb` discipline** — where exactly is the line between "earns a column" (indexed/reconciled) and "jsonb" (long tail)? Propose a rule.
4. **Global-library cloning mechanics** — copy rows at onboarding (snapshot, drift-safe) vs. reference global with per-tenant overrides (DRY, but global edits leak)? Leaning **snapshot-on-clone** for templates; TBD for catalogs.
5. **Tank capacity curves** — level→volume is nonlinear for real tanks; store as a calibration table per tank (open item for FM anyway).
6. **Photo/evidence storage** — one `evidence` table with polymorphic refs, or `*_ref` columns per owner? Retention + DPDP deletion argue for a central `evidence` table.
