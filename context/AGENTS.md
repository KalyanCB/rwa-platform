# RWA Platform — AI session bootstrap

Read this first. It's the current state of the project in one page. Deeper detail:
`context/development-log.md` (what was built, in order) and `context/architecture.md`
(data model · API · frontend map). Original design docs: `docs/00`–`docs/04`.
Source discovery: `docs/discovery/`.

## What this is
Multi-tenant SaaS for the **operations, asset & reconciliation layer of residential
societies (RWAs)** — system of record for physical structure, assets, checklists,
readings, money reconciliation and compliance. Integrates with resident apps
(MyGate), doesn't compete. **Design partner #1: LEWA (Lansum Etania).**

## Stack (mirrors the pi-pm project)
- **Backend:** Python 3.12 + uv · FastAPI · SQLAlchemy 2.0 + Alembic · psycopg3 ·
  **PostgreSQL with native RLS** for tenancy · PyJWT + bcrypt auth.
- **Frontend:** Expo Router universal (React Native + RN-Web), pnpm + Turborepo.
  Currently only the **web App-Admin console** (`apps/web`) is built.
- **Infra (target):** Docker Compose + Caddy on a VPS; MinIO for evidence; APScheduler
  worker. Deterministic core in Postgres; LLM (Claude) only at the edges (deferred).

## Non-negotiables (see `docs/00`)
Deterministic core, LLM at edges · readings are timestamped events · immutable
append-only log · **config over code** · **multi-tenant from migration 1** (`society_id`
+ RLS on every table, no query bypasses it) · offline-first capture, manual is the
floor · LEWA value before platform features.

## How to run (local dev)
```bash
# DB (+ MinIO) — from repo root
docker compose -f docker/docker-compose.yml up -d db minio
uv run --extra dev alembic upgrade head          # migrate dev DB (rwa)
uv run --extra dev pytest                          # 35 tests (auto-creates rwa_test DB)
uv run python scripts/create_platform_admin.py 9620199899 1211 "Kalyan"   # seed App Admin
uv run python scripts/seed_lewa_spatial.py         # seed LEWA (idempotent full rebuild)
uv run uvicorn app.main:app --host 127.0.0.1 --port 8010 --reload   # API (8000 = pi-pm)
# Frontend
cd frontend && pnpm install
pnpm dev:web                                        # Expo web dev → :8081
# or static: (cd apps/web && CI=1 pnpm exec expo export --platform web) then serve dist
```
- **App Admin login:** mobile `9620199899` / PIN `1211`.
- API base for the web app: `EXPO_PUBLIC_API_BASE_URL` (default `http://localhost:8010/api/v1`).
- Two DB roles: **`rwa`** (superuser — migrations + provisioning, BYPASSES RLS) and
  **`rwa_app`** (non-superuser — the API connects as this, SUBJECT to RLS).

## RLS mechanics that matter (don't relearn these)
- API connects as **non-superuser** `rwa_app`; `admin_session()` (superuser) bypasses RLS
  for provisioning; `tenant_session(society_id)` binds a request to one tenant.
- Tenant binding is `SELECT set_config('app.society_id', :sid, true)` (txn-local) — **not**
  `SET LOCAL` (can't take a bound param). Policies use
  `NULLIF(current_setting('app.society_id', true), '')::uuid` (unset GUC reads back as `''`).
- Tests run against a dedicated **`rwa_test`** DB (created + migrated in `tests/conftest.py`)
  so destructive cleanup never touches dev data.

## Current state (what works today)
- **Auth:** App-Admin mobile+PIN → JWT. (No tenant-admin login yet.)
- **Structure:** the unified **`locations` tree** (a Unit is `location(type=unit)` +
  `unit_detail`; common areas, shafts, amenities, basements are locations too).
  LEWA = **9 clusters** (Towers A–G + Clubhouse + Podium).
- **Console (web):** register societies · drill down society → cluster → floor →
  units/amenities · edit units · manage common-area spaces (shafts/lobby/CSP/parking/
  laundry) · edit **assets** (name + discipline type + identifier) on any location ·
  set **lessees** on leasable spaces · **add clusters / floors-blocks / amenities** from the UI.
- **35 tests pass**; ruff clean.

## Not built yet (roadmap)
Tenant-admin login · MinIO evidence/photos · APScheduler worker · **meter readings**
(starts the event-log spine) · reconciliation (water/elec/diesel/cash) · compliance
calendar · MyGate/Elmeasure/Planet-Smart connectors · LLM edge · mobile field-capture app.

## Working agreement
Kalyan (author of the discovery) works actively and iteratively: propose → get a nod →
build. Verify in the browser before claiming a UI works. The `docs/02` implementation-status
table + `context/development-log.md` are the living record — update them as increments land.

## Known gotchas
- **Restart the API after backend edits** unless running `--reload` (a stale server caused
  a 404 debugging detour once).
- Browser-automation of RN-Web forms (synthetic fill/click) is flaky in the test harness;
  real user interaction works. Verify persistence via the API/network when in doubt.
