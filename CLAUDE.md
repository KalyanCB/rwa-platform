# RWA Platform — AI session bootstrap

Multi-tenant SaaS for the operations/asset/reconciliation layer of residential societies (RWAs). Design partner #1: LEWA. **Status: in active development** (App-Admin console + full spatial/asset/lease model for LEWA; 35 tests passing).

## Start here
1. **`context/AGENTS.md`** — current state in one page (stack, how to run, what works, RLS mechanics, known gotchas). **Read this first.**
2. `context/development-log.md` — what was built, in order (migrations `0001`–`0007`).
3. `context/architecture.md` — current schema · API surface · frontend map.

Then the original design docs (still the "why"):
- `docs/00-architecture-and-principles.md` — load-bearing decisions (P-1…P-10); these OVERRIDE convenience.
- `docs/01-domain-map.md` · `docs/02-data-model.md` (living implementation log) · `docs/03-phase-1-pilot.md` · `docs/04-tech-stack.md`.

Source discovery: `docs/discovery/`.

## Stack (mirrors pi-pm)
Backend: Python 3.12 + uv · FastAPI + SQLAlchemy 2.0 + Alembic + psycopg3 · PostgreSQL (native RLS for tenancy) · PyJWT + bcrypt auth · APScheduler worker · MinIO (evidence). Frontend: Expo Router universal (React Native mobile + RN-Web), pnpm + Turborepo. Infra: Docker Compose + Caddy on a VPS. Deterministic core = Postgres views/functions; LLM (Claude) at the edges only. Detail + rationale in `docs/04-tech-stack.md`.

## Non-negotiables (see P-1…P-10 for full text)
- Deterministic core; LLM only at the edges (narrative + NL query over computed numbers).
- Readings are timestamped events; consumption is a delta. Never store "daily values."
- Immutable append-only event log; corrections supersede, never edit in place.
- Configuration over code — society-specific facts are data.
- Multi-tenant from migration 1: `society_id` on every table + Postgres RLS; no query bypasses it.
- Offline-first native app (Expo/React Native); manual capture is the guaranteed floor; connectors are accelerators.
- Phase 1 = water round + STP log + tanker workflow + fire pump-room check. Nothing else. Scope creep is the top delivery risk.
- LEWA value before platform features.

## Working agreement
Plan-and-discuss before implementing. The user (Kalyan, author of the discovery) works actively and iteratively — propose, get a nod, then build. Don't rush.
