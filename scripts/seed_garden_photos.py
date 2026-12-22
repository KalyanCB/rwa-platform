"""Seed garden plant photos for one location. Reads a photo dir (GARDEN_PHOTO_DIR,
default /tmp/garden_photos) containing manifest.json {filename: common_name} plus the
image files, stores each via the app's image storage, and sets GardenPlant.photo_key.
Idempotent: skips any plant that already has a photo_key.

Env:
  GARDEN_PHOTO_LOC  garden location code (e.g. D-E, E-E). REQUIRED.
  GARDEN_PHOTO_DIR  dir with manifest.json + images (default /tmp/garden_photos).

Prod:  docker compose -f rwa.compose.yml cp de_photos rwa-api:/tmp/
       docker compose -f rwa.compose.yml exec -T -e GARDEN_PHOTO_LOC=D-E \
         -e GARDEN_PHOTO_DIR=/tmp/de_photos rwa-api python -  < scripts/seed_garden_photos.py
"""
import json
import os
from pathlib import Path

from sqlalchemy import func, select

from app.db.session import admin_session
from app.models import GardenLocation, GardenPlant, Society
from app.services import storage

SOCIETY = "Lansum Etania"
LOC = os.environ.get("GARDEN_PHOTO_LOC")
PHOTO_DIR = Path(os.environ.get("GARDEN_PHOTO_DIR", "/tmp/garden_photos"))

if not LOC:
    print("  !! GARDEN_PHOTO_LOC not set"); raise SystemExit(1)

manifest = json.loads((PHOTO_DIR / "manifest.json").read_text())

set_c = skip_c = miss_c = 0
with admin_session() as db:
    soc = db.execute(select(Society).where(func.lower(Society.name) == SOCIETY.lower())).scalar_one_or_none()
    if soc is None:
        print(f"  skip: no society {SOCIETY!r}"); raise SystemExit
    sid = soc.id
    gl = db.execute(select(GardenLocation).where(
        GardenLocation.society_id == sid, GardenLocation.code == LOC)).scalar_one_or_none()
    if gl is None:
        print(f"  !! garden location {LOC!r} not found"); raise SystemExit

    plants = {p.common_name: p for p in db.execute(
        select(GardenPlant).where(GardenPlant.location_id == gl.id)).scalars().all()}

    for fname, common in manifest.items():
        p = plants.get(common)
        if p is None:
            print(f"  !! no plant {common!r} in {LOC}"); miss_c += 1; continue
        if p.photo_key:
            skip_c += 1; continue
        raw = (PHOTO_DIR / fname).read_bytes()
        key = storage.save_image(sid, raw, "image/jpeg")
        p.photo_key = key
        set_c += 1
        print(f"  set photo: {common}")
    db.commit()

print(f"done {LOC}. photos set +{set_c} | already-had {skip_c} | missing-plant {miss_c}")
