# RWA Platform (working title)

A multi-tenant SaaS for the **operations, asset, and reconciliation layer of residential societies (RWAs)** — the system of record for physical systems, field checklists, meter readings, money reconciliation, and compliance evidence. It **integrates with** resident-facing apps (MyGate/NoBrokerHood) rather than competing with them.

**Design partner #1:** LEWA (Lansum Etania) — 7 towers + clubhouse, fully outsourced across three agencies. LEWA's configuration seeds the product's global library.

> Status: **planning**. No implementation yet. We are designing the spine before writing code.

## Documents

Read in order:

1. [`docs/00-architecture-and-principles.md`](docs/00-architecture-and-principles.md) — load-bearing decisions (P-1…P-10), tech direction, non-negotiables.
2. [`docs/01-domain-map.md`](docs/01-domain-map.md) — bounded contexts, the MyGate boundary, roles → permission tiers.
3. [`docs/02-data-model.md`](docs/02-data-model.md) — the event-log spine, global/tenant catalog split, core tables, RLS, open modeling questions.
4. [`docs/03-phase-1-pilot.md`](docs/03-phase-1-pilot.md) — exactly what ships first and the success gate.
5. [`docs/04-tech-stack.md`](docs/04-tech-stack.md) — the concrete stack (mirrors pi-pm) and the four Supabase concerns we now build ourselves.

Source discovery (LEWA, v0.3) is archived in [`docs/discovery/`](docs/discovery/).

## The one-paragraph thesis

Nearly every society-specific fact is **configuration, not code** — tank topologies, fill priorities, shift patterns, zones, posts, thresholds, templates, approval rules. So the **data model is the product**. Get the spine right and a new society is a row-set; get it wrong and society #2 is a rewrite. The differentiating value is the **reconciliation identity** applied across water, electricity, diesel, and cash — computing losses/margins most societies have never measured.

## Tech direction (mirrors pi-pm)

Expo Router universal app — React Native mobile (offline-first, `expo-sqlite`) + RN-Web dashboard, one codebase · FastAPI + SQLAlchemy 2.0 + Alembic + PostgreSQL · Postgres native RLS for tenancy · FastAPI JWT auth (PIN for field tier) · MinIO for evidence storage · Docker Compose + Caddy on a VPS · deterministic core (Postgres views/functions), LLM (Claude) only at the edges. See [`docs/04-tech-stack.md`](docs/04-tech-stack.md).
