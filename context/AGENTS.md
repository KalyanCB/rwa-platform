# RWA Platform — AI session bootstrap

Read this first. It's the current state of the project in one page. Deeper detail:
`context/development-log.md` (what was built, in order), `context/architecture.md`
(data model · API · frontend map), and `context/role-access-matrix.md` (every role →
what it can do → which sections, plus access gaps). Original design docs: `docs/00`–`docs/04`.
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
  `apps/web` is now the full **member + App-Admin console** (login, role-scoped workspace,
  water, soft services, action tracker, executive dashboard).
- **Infra:** Docker Compose + Caddy on a VPS — **live in production** (see below).
  MinIO for evidence; APScheduler worker still deferred. Deterministic core in Postgres;
  LLM (Claude) only at the edges (deferred).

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

## Current state (what works today) — Phase 2, live in production
- **Auth:** App-Admin **and members** log in by mobile+PIN → JWT. Members are
  **Person + Membership** in three tiers: **committee** (MC/office bearers, = superuser),
  **management** (FM/CRM/AFM/**Security Officer**/execs), **staff**. Self-service Change-PIN;
  admin PIN reset. `GET /auth/me` → unified `Me` (tier/role/permissions).
- **RBAC:** fixed permission catalog × **Role/RolePermission** per society (`access.py`);
  committee = absolute, management/staff = scoped grants the MC tunes on the Role Access
  screen. `require_console` enforces `resource:action` from path+method. **Maker-checker**
  for committee-sensitive cluster changes.
- **Structure:** unified **`locations` tree** (Unit = `location(type=unit)` + `unit_detail`;
  common areas, shafts, amenities, basements too). LEWA = **9 clusters** (Towers A–G +
  Clubhouse + Podium); assets/leases/lifts seeded.
- **Water engine:** inlet/tank readings (append-only; corrections **supersede**),
  consumption = opening+inflow−current over a **06:30→06:30 IST** window, live + persisted
  daily rows/rollups, close-day (AFM+), Records view + inlet corrections.
- **Soft Services:** housekeeping checklist templates → submissions (live until FM/AFM
  verifies). **Action Tracker:** Kanban + timeline, aging bands, facet-dropdown filters.
- **Executive Dashboard:** MC/management **default home** — water + action rollups with an
  auto health chip; desktop 2-col, mobile expand-in-place cards.
- **Console:** register societies · drill society → cluster → floor → units/amenities ·
  edit units/assets/lessees · add clusters/floors/amenities · members directory · role access.

## Not built yet (roadmap)
MinIO evidence store (photos currently via `uploads.py`) · APScheduler worker ·
reconciliation (elec/diesel/cash — water done) · compliance calendar ·
MyGate/Elmeasure/Planet-Smart connectors · LLM edge · native mobile field-capture app.

## Production (live)
- **Co-tenant** with pi-pm on the Hostinger VPS (ssh `pipm-vps`), **isolated `/opt/rwa/`
  stack, port 8090**, own `rwa.compose.yml` (`rwa-rwa-db-1`/`rwa-rwa-api-1`/`rwa-rwa-caddy-1`),
  secrets in `/opt/rwa/.env` (not in git). **Don't** touch pi-pm (port 80) or shared Caddy.
- URLs: **`bms.sribruhan.org`** (all-tenant admin) + **`le.bms.sribruhan.org`** = Lansum
  Etania (`society_id c450fe56-…f55c57`). Deploy recipe + gotchas: see `development-log.md`
  "Production deployment". **Never enter member/admin PINs on the production hosts** — the
  "test on localhost" exception is local dev only; leave prod login to the user.

## Working agreement
Kalyan (author of the discovery) works actively and iteratively: propose → get a nod →
build. Verify in the browser before claiming a UI works. The `docs/02` implementation-status
table + `context/development-log.md` are the living record — update them as increments land.

## Known gotchas
- **Restart the API after backend edits** unless running `--reload` (a stale server caused
  a 404 debugging detour once).
- Browser-automation of RN-Web forms (synthetic fill/click) is flaky in the test harness;
  real user interaction works. Verify persistence via the API/network when in doubt.
