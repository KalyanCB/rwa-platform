# 00 — Architecture & Principles

Status: draft v0.1 · Derived from LEWA Discovery v0.3 (`docs/discovery/`) · Design partner: LEWA (Lansum Etania)

This document captures the **load-bearing decisions**. If a later design choice contradicts one of these, we either change the choice or amend this doc — we don't silently drift.

---

## What we are building (one sentence)

A **multi-tenant SaaS for the operations, asset, and reconciliation layer of residential societies (RWAs)** — the system of record for physical systems, field checklists, meter readings, money reconciliation, and compliance evidence — that *integrates with* resident-facing apps (MyGate/NoBrokerHood) rather than competing with them.

## What we are explicitly NOT building

- Not a resident app. Visitors, payments, amenity **booking collection**, and complaint **ticket intake** stay in MyGate. We own everything *behind* the ticket. (See boundary in `01-domain-map.md`.)
- Not a general BMS/SCADA. We are the operational and financial system of record; live sensor control stays with the building's own systems. We *ingest* from sensors where a connector exists.
- Not (yet) a self-serve platform. Multi-tenancy is in the schema from migration 1, but customer-facing platform surfaces (self-serve onboarding, agency portfolio dashboards, connector marketplace) wait until LEWA delivers value. See **P-10**.

---

## The load-bearing principles

Each is a decision record: **the principle**, **why**, and **what it forbids**.

### P-1 — Deterministic core, LLM only at the edges
Every number, threshold, alert, and reconciliation is computed **deterministically** in code/SQL. LLMs appear *only* for (a) narrative summaries of already-computed numbers and (b) natural-language queries that resolve to deterministic queries.
**Why:** these numbers drive money decisions and compliance evidence; they must be reproducible and auditable.
**Forbids:** an LLM ever *producing* a KPI, a reconciliation result, or an alert threshold.

### P-2 — Readings are timestamped events, not daily values
Consumption is the **delta between any two readings**, normalized per 24h. Reading rounds run at dynamic intervals (~6 AM–11 PM). The operational-day boundary is **6 AM, configurable per society**.
**Why:** rounds don't happen on clean daily boundaries; forcing "daily values" corrupts every downstream number.
**Forbids:** storing a "daily consumption" as a primitive. It is always derived from two events.

### P-3 — Immutable, append-only event log; corrections supersede
Readings and submissions are **never edited in place**. A correction is a new event that supersedes the prior one, with reason and author retained.
**Why:** this is the tamper-evident audit trail that STP/CFO, fire readiness, and financial reconciliation require. It also makes every derived view recomputable.
**Forbids:** `UPDATE`/`DELETE` on event rows in normal operation. Corrections are inserts.

### P-4 — Configuration over code
Shift patterns, reading schedules, fill priorities, thresholds, tolerance bands, metric types, zones, posts, checklist templates, approval thresholds, and charge components are **data, not code**.
**Why:** the discovery's central finding — *nearly every LEWA-specific fact is configuration, not code*. This is what makes society #2 a row-set instead of a rewrite.
**Forbids:** hardcoding a society-specific fact (a threshold, a tank order, a shift count) into application logic.

### P-5 — The reconciliation identity is the core pattern
Two recurring shapes, applied to water, electricity, diesel, and cash:
- **Flow chain:** `physical flow → operational record → invoice → verified payment`
- **Conservation:** `Σ children + residual/losses = parent` (Σ flats + Σ common + losses = HT purchased; purchased diesel = burned + Δlevel; petty-cash entries + cash-in-hand = replenishment; tanker challan = metered volume = tank-level rise)
**Why:** this is the product's differentiating value ("a number most societies have never computed"). The residual/loss term is itself a monitored, costed quantity.
**Forbids:** treating any of these four domains as a special case. They share machinery.

### P-6 — Multi-tenant from migration 1; global vs tenant catalog split
`society_id` on **every** table, enforced by Postgres **Row-Level Security** — no query path bypasses RLS. Two catalog layers:
- **Global (product-level):** asset categories, metric catalog, fixture types, checklist-template library, KPI definitions, compliance-item types, workflow definitions (repair-order state machine, tanker two-step).
- **Tenant-scoped:** structures/locations, tank topology + source rules, meter tree, zones, posts, suppliers, leases, people, thresholds, schedules, deployment templates.
Societies **clone-and-customize** from global libraries; LEWA's config seeds the library; every onboarding enriches it.
**Why:** RLS-from-day-1 avoids a catastrophic retrofit; the catalog split is the mechanism that makes onboarding "pick from a shelf."
**Forbids:** a table without `society_id`; a query that could read across tenants; baking a global concept (e.g. "lift license" compliance type) into tenant data.

### P-7 — Offline-first capture; manual is the guaranteed floor
Capture is a **React Native app** (Expo) with local persistence (`expo-sqlite`) + an append-only sync queue; the same Expo codebase's web target serves supervisor/MC dashboards. Field rounds pass through basements/pump-rooms/STP with no signal. Connectors (Planet Smart sensors, Elmeasure meters, MyGate) are **accelerators, never prerequisites** — every value must have a manual capture path.
**Why:** six rounds/day underground makes offline non-negotiable; connector availability varies per society and per subscription tier.
**Forbids:** a feature that only works when a sensor/connector is present. Manual first, connector as an overlay.

### P-8 — Mirror existing formats in Phase 1; improve in Phase 2
Digitize the checklists staff already know, in their current shape, before improving content. The habit moves first; the content improves once the tool is trusted.
**Why:** capture fatigue and change management (three agencies, lowest-tier staff) are the top adoption risks.
**Forbids:** "improving" a checklist during initial onboarding before the format has moved to the app.

### P-9 — Verify, don't assume; every "should be fine" is a logged check
Fire tanks verified full, dewatering pumps test-run, EB changeover exercised, DG sync-panel in auto-mode, DG batteries trended. "Auto is not exercise" — a diesel pump that never runs develops the failures that stop it starting.
**Why:** silent-failure assets are where societies get hurt; the platform's job is to convert assumptions into logged evidence.
**Forbids:** a readiness claim (fire, DG, dewatering) with no underlying logged check event.

### P-10 — LEWA value before platform features
Multi-tenant *schema* on day 1 (P-6), but **no platform product surfaces** (self-serve onboarding wizard, agency portfolio views, connector marketplace, billing tiers) until LEWA is delivering value. Society #2 is the configurability test, not a speculative build.
**Why:** premature generalization is the classic SaaS trap; the discovery explicitly warns against it (Open Risk: SaaS scope discipline).
**Forbids:** building a "platform feature" whose only user today is a hypothetical future society.

---

## Technology direction — **mirror the pi-pm stack**

Decision: the platform uses the same toolchain and deploy story as pi-pm (one team, one infra). This **supersedes the Supabase direction** in discovery §11; the principles above are unchanged, only the mechanisms differ. Full detail and the "what Supabase gave for free that we now build" mapping are in [`04-tech-stack.md`](04-tech-stack.md).

| Layer | Choice | Notes |
|---|---|---|
| Capture | **Expo Router universal** — React Native mobile (offline-first via `expo-sqlite` + append-only queue) + RN-Web dashboard, one codebase | photo/QR evidence via `expo-camera`, PIN-light field auth, department-scoped views |
| Backend | **FastAPI + SQLAlchemy 2.0 + Alembic + psycopg3** on **PostgreSQL** | self-hosted; RLS is the tenancy boundary |
| Tenancy | **Postgres native RLS** + request-scoped `SET LOCAL app.society_id` from JWT; app runs as non-superuser | the biggest net-new build vs Supabase (see 04) |
| Auth | **FastAPI + PyJWT + bcrypt** (+ pyotp OTP) | field PIN → short-lived device-bound JWT |
| Compute | Postgres-first deterministic core (views/functions) + **APScheduler worker** for jobs | threshold eval, reconciliation, alerts |
| Storage | **MinIO** (S3-compatible) container | evidence photos + generated receipts |
| Infra | **Docker Compose + Caddy on a VPS**, same-origin `/api/*` + web static | only Caddy public |
| Data spine | Immutable readings/submissions event log | derived views recomputable (P-2, P-3) |
| Insight | RN-Web MC dashboard, threshold alerts (WhatsApp/email out), auto-generated monthly GB report | |
| LLM edge | Claude via `httpx`, narrative + NL query (deferred past Phase 1) | every number from the deterministic layer (P-1) |

Open technical decisions to settle before implementation (see 04 for recommended defaults):
- Derived-view strategy: materialized views vs. incremental aggregation vs. on-read (volume is modest — 6 rounds × ~20 points × N societies).
- Where threshold evaluation runs (worker on schedule vs. on-write trigger vs. both).
- Object storage: in-compose MinIO vs. external S3/R2/B2.
- Domain + Caddy auto-HTTPS before any real tenant data (DPDP posture).
- Photo/evidence storage lifecycle and retention (compliance + DPDP).

---

## Cross-cutting non-negotiables (from Open Risks §16)

- **Capture fatigue:** target < 2 min/round; previous-value prefill, big keypad, tap-to-confirm-unchanged; supervisor review loop is the adoption lever.
- **Scope discipline:** Phase 1 = 4 checklists + water readings (see `03-phase-1-pilot.md`). Everything else lands later as configuration.
- **Sensor/API independence:** manual path works from day one (P-7).
- **Three-agency change management:** supervisor-tier buy-in per agency is the adoption path; field tier gets zero-friction PIN auth and department-scoped views.
- **Data protection (DPDP Act):** per-tenant export/deletion and audit trails are **launch features, not retrofits**. Agency staff span societies → RLS rigor on the person/membership model (see `02-data-model.md`).

---

## How to read the rest of the plan

- `01-domain-map.md` — the bounded contexts, what each owns, and the MyGate boundary drawn explicitly.
- `02-data-model.md` — the event-log spine, the global/tenant catalog split, and the core tables.
- `03-phase-1-pilot.md` — exactly what ships first and the success gate.
