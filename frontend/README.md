# RWA Frontend

Expo Router universal app (mirrors pi-pm). pnpm + Turborepo monorepo.

```
frontend/
  apps/web/            # Expo Router app — App Admin console (web target)
    app/               # file-based routes: _layout, login, index (societies), register
    src/               # api instance, auth store (zustand + AsyncStorage), theme, components
  packages/api/        # @rwa/api — fetch client + JWT + typed endpoints (auth, admin)
```

Requires `node-linker=hoisted` (`.npmrc`) — Metro/Expo don't work with pnpm's default strict layout.

## Run (dev)

The RWA API must be running first (see repo root README). pi-pm's API occupies :8000, so the RWA API is on **:8010** in dev; the console reads `EXPO_PUBLIC_API_BASE_URL` (defaults to `http://localhost:8010/api/v1`).

```bash
cd frontend
pnpm install
pnpm dev:web            # expo start --web  (http://localhost:8081)
# or a static build:
pnpm build:web          # -> apps/web/dist
pnpm --filter @rwa/web preview:serve   # serve dist on :3000
```

## What's built (Increment 2b)

- **App Admin login** (`/login`) → JWT stored via `@rwa/api` client + zustand/AsyncStorage.
- **Society tenants list** (`/`) → `GET /admin/societies`.
- **Register a society** (`/register`) → `POST /admin/societies` (society + first management admin).
- Auth gate in `_layout.tsx` redirects unauthenticated → `/login`.

Later: this shell branches into App-Admin vs Tenant-Admin views; mobile field-capture app is a separate `apps/mobile` on the same packages.
