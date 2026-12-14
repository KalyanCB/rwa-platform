# 04 — Tech Stack

Status: draft v0.1 · Decision: **mirror the pi-pm stack** (one toolchain, one deploy story, infra already operated)

This supersedes the Supabase direction sketched in the LEWA discovery §11. The **principles** in `00-architecture-and-principles.md` are unchanged; only the *mechanisms* differ. Where the discovery assumed a Supabase primitive, this doc names what we build instead.

---

## The stack at a glance

| Layer | Choice | Mirrors pi-pm |
|---|---|---|
| Language (backend) | **Python 3.12 + uv** | ✓ |
| API | **FastAPI + uvicorn**, versioned at `/api/v1` | ✓ |
| ORM / migrations | **SQLAlchemy 2.0 + Alembic** | ✓ |
| DB driver | **psycopg3** (`postgresql+psycopg://`) | ✓ |
| Validation/config | **Pydantic v2 + pydantic-settings** | ✓ |
| Auth | **PyJWT + bcrypt** (+ pyotp for OTP) | ✓ |
| Lint/test | **ruff + pytest** | ✓ |
| Database | **PostgreSQL** (self-hosted, with RLS) | ✓ |
| Frontend | **Expo Router universal** — `apps/mobile` (RN) + `apps/web` (RN-Web SPA), one codebase | ✓ |
| Monorepo (FE) | **pnpm@9 + Turborepo**; shared `packages/{api,hooks,navigation,theme,types,ui}` | ✓ |
| Frontend lint | **ESLint + Prettier + TypeScript** | ✓ |
| Reverse proxy | **Caddy** — `/api/*` → FastAPI, `/*` → web static; same-origin (no CORS) | ✓ |
| Packaging/deploy | **Docker Compose on a VPS** (Hostinger KVM), env-driven releases | ✓ |
| Object storage | **MinIO** (S3-compatible) container — evidence photos & generated receipts | **new** (Supabase Storage replacement) |
| Scheduled jobs | **APScheduler worker container** (or cron) — reconciliation, thresholds, alerts | **new** (edge-function replacement) |
| Offline (field) | **expo-sqlite** local cache + **append-only mutation queue** + NetInfo sync | **new** (IndexedDB/PWA replacement) |
| Camera/QR | **expo-camera** — hydrant boxes, patrol checkpoints, washroom & asset QR tags | native win |
| LLM edge (deferred) | **Anthropic Claude** via `httpx` (reuse pi-pm's LLM patterns) | ✓ |

Backend module layout mirrors pi-pm: `app/{api,auth,db,models,schemas,core,services,workers}`, `migrations/` (Alembic), `docker/`, `deploy/` (Caddyfile + env examples), `scripts/`.

---

## Compose topology (target)

Same shape as pi-pm's `docker-compose.prod.yml`, plus two services (storage, worker):

```
caddy      :80 public  → /api/* → api:8000 ; /* → web static (SPA fallback)
api        FastAPI (uvicorn)         [not published; Caddy-only]
worker     APScheduler jobs          [not published]
db         PostgreSQL                [not published; intra-network]
minio      S3-compatible storage     [not published; api presigns; console optional]
```

Security model carried over from pi-pm: only Caddy publishes `:80`; DB, API, worker, MinIO are intra-network only. UFW allows 22 + 80 (+443 once we attach a domain and turn on Caddy auto-HTTPS).

---

## The four re-homed Supabase concerns

### 1. Multi-tenancy — Postgres RLS + request-scoped tenant (the crux)

Supabase gave RLS automatically from the JWT. We reproduce it deterministically:

- The app connects as a **non-superuser** Postgres role (superusers bypass RLS).
- Every tenant table has RLS enabled with policies like
  `USING (society_id = current_setting('app.society_id')::uuid)`.
- A FastAPI dependency opens the request transaction and issues
  `SET LOCAL app.society_id = :sid; SET LOCAL app.membership_id = :mid; SET LOCAL app.tier = :tier;`
  from the authenticated membership (txn-scoped, so it can't leak across requests).
- **Defense in depth:** SQLAlchemy base queries also filter by `society_id`; RLS is the guarantee, app-layer scoping is the seatbelt.
- **Agency portfolio views** (cross-society, C10) are the *only* sanctioned cross-tenant path — a `SECURITY DEFINER` function scoped to that agency's memberships, with its own audit entry. Never a general RLS hole.

This is the single largest piece of engineering that Supabase would have handed us for free. It is standard Postgres and fully testable (an RLS isolation test is Migration-0's acceptance gate — see `03-phase-1-pilot.md`).

### 2. Auth — FastAPI-issued JWTs, two ceremonies

- **Management / Governance tiers:** email + password (bcrypt) and/or OTP (pyotp) → standard JWT with membership claims.
- **Field tier:** supervisor-issued **PIN**, no password ceremony (§4). Because we mint our own tokens, this is straightforward: supervisor provisions a device/person, the field user enters a PIN, the API issues a **short-lived, device-bound JWT**. Accountability comes from the immutable log (P-3), not a heavy login.
- JWT claims carry `person_id` and the active `(society_id, tier, department, employer)` membership that drives RLS above.

### 3. Storage — MinIO (self-hosted) for evidence

- Evidence photos (checklists, tanker receipts, service reports, census) and generated PDFs live in **MinIO**, S3-API compatible, as a compose service.
- The API issues **presigned URLs** so the app uploads/downloads directly; the DB stores only object keys (`evidence` table with polymorphic owner refs — see `02-data-model.md` open question #6).
- **DPDP deletion/export** = enumerate + delete/copy objects by `society_id/...` key prefix, mirroring the row-level tenant deletion. Retention config per NVR/compliance context lives in DB.
- Alternative if we'd rather not self-host storage: external **S3 / Cloudflare R2 / Backblaze B2** behind the same S3 client. MinIO keeps parity with the self-hosted posture; swappable via config.

### 4. Deterministic core — Postgres-first + a scheduled worker

- All **numbers** (consumption deltas, recovery ratio, reconciliation identities, KPIs) are **SQL views/functions over the event log** — literally the deterministic layer (P-1).
- FastAPI serves those views; it does not recompute them in Python (avoids two sources of truth).
- A **worker** service (APScheduler in its own container, or system cron invoking a CLI) runs the periodic work: threshold evaluation → alerts, reconciliation snapshots, compliance-calendar due checks, monthly report generation.
- **Side effects** (generate receipt PDF, send WhatsApp/email) live in FastAPI/worker code, never in the number layer.

---

## Offline-first in React Native (P-7)

Native is a genuine upgrade over the PWA plan for six-rounds-a-day-underground:

- **Local store:** `expo-sqlite` holds (a) today's round scope + checklist templates + previous values for prefill, (b) recent own-history, (c) an **outbound mutation queue** of append-only events with client-generated UUIDs (idempotent on server → safe retries).
- **Sync:** `@react-native-community/netinfo` detects connectivity; a sync module flushes the queue and refreshes the day's config snapshot on reconnect / app-foreground; optional `expo-background-task` for opportunistic background flush.
- **No conflict resolution needed on writes** — the event log is append-only (P-3); corrections are new events, not edits.
- **Web target** (Expo web) is where supervisors/MC review and dashboards live — online is fine there; field capture is the native app.

---

## What stays exactly as the discovery said

- Deterministic core, LLM only at the edges (P-1) — now Postgres/FastAPI instead of edge functions.
- Immutable append-only event log (P-3) — unchanged; it's a Postgres design, not a Supabase one.
- Config over code (P-4), multi-tenant from migration 1 (P-6), offline-first + manual floor (P-7) — all intact, mechanisms named above.

## Decisions

1. **Object storage → MinIO in-compose.** Full self-hosted parity with the VPS posture; API presigns, DB stores object keys, DPDP deletion by `society_id/…` key prefix. Swappable to external S3/R2/B2 behind the same S3 client if ever needed.
2. **Scheduler → APScheduler worker container.** Job logic stays in Python next to the FastAPI code (shared models/services), is unit-testable, and runs as its own compose service so a stuck job can't block API requests. (Chosen over `pg_cron`/system cron, which split the logic out of the app.)
3. **RN local store → expo-sqlite + hand-rolled append queue.** Append-only writes with client-generated UUIDs are idempotent on the server → no write conflicts, so a sync framework (WatermelonDB) is weight we wouldn't use. A small queue + `NetInfo` reconnect flush is less code and fully in our control.

## Still open (decide later, not blocking)

4. **Domain/TLS.** IP + HTTP to start (like pi-pm today), or attach a domain now so Caddy auto-HTTPS is on from day one. DPDP/credentials argue for **a domain + HTTPS before any real tenant data** — but not a blocker for early build.
5. **Notifications.** WhatsApp BSP choice (Meta Cloud API direct vs India BSP like Gupshup/AiSensy) + email (**Resend** or SMTP) — decidable when we build the tanker-receipt / alert flow.
