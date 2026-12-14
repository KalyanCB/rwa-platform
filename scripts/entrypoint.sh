#!/bin/sh
set -e

echo "[entrypoint] running migrations (as owner/superuser role)..."
alembic upgrade head

echo "[entrypoint] starting API..."
exec uvicorn app.main:app --host 0.0.0.0 --port 8000
