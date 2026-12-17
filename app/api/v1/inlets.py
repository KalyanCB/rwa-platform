"""Inlet / tanker records — browse past captures and correct them.

The capture + today-dashboard live in readings.py; this router adds the history list
(view = water:view) and the edit-as-correction (FM/AFM/CRM/MC). Readings are append-only,
so an edit creates a NEW reading that supersedes the original — the old row is kept with
`superseded_by` set, preserving the audit trail.
"""
from datetime import date as date_cls
from datetime import datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select

from app.api.v1.readings import _reading_out, _subject_maps
from app.auth.deps import require_inlet_correct, require_water_view
from app.db.session import tenant_session
from app.models import Reading, ReadingTemplate, ReadingTemplateItem
from app.schemas.readings import InletCorrect, ReadingOut

router = APIRouter()
_IST = ZoneInfo("Asia/Kolkata")


def _inlet_item_ids(db) -> set[UUID]:
    """Template-item ids that belong to inlet templates (attrs.kind == 'inlet')."""
    tids = db.execute(
        select(ReadingTemplate.id).where(ReadingTemplate.attrs["kind"].astext == "inlet")
    ).scalars().all()
    if not tids:
        return set()
    return set(db.execute(
        select(ReadingTemplateItem.id).where(ReadingTemplateItem.template_id.in_(tids))
    ).scalars().all())


@router.get("/societies/{society_id}/reading-inlets/history", response_model=list[ReadingOut],
            dependencies=[Depends(require_water_view)])
def inlet_history(
    society_id: UUID,
    date_from: str | None = Query(None, alias="from"),
    date_to: str | None = Query(None, alias="to"),
    source: str | None = None,                       # manjeera | borewell | tanker
    include_superseded: bool = False,
    limit: int = 500,
) -> list[ReadingOut]:
    """Past inlet & tanker records, newest-first. Optional IST date range [from, to] and
    source filter. Each record carries value, volume, source, supplier, TDS/pH and photos
    in its attrs (see ReadingOut)."""
    with tenant_session(society_id) as db:
        item_ids = _inlet_item_ids(db)
        if not item_ids:
            return []
        q = select(Reading).where(Reading.template_item_id.in_(item_ids))
        if not include_superseded:
            q = q.where(Reading.superseded_by.is_(None))
        if date_from:
            t0 = datetime.fromisoformat(date_from).replace(tzinfo=_IST)
            q = q.where(Reading.taken_at >= t0)
        if date_to:
            d = date_cls.fromisoformat(date_to)
            t1 = datetime(d.year, d.month, d.day, tzinfo=_IST) + timedelta(days=1)
            q = q.where(Reading.taken_at < t1)
        rows = db.execute(
            q.order_by(Reading.taken_at.desc()).limit(min(max(limit, 1), 1000))
        ).scalars().all()
        if source:
            src = source.lower()
            rows = [r for r in rows if (r.attrs or {}).get("source_type") == src]
        amap, lmap = _subject_maps(db, [r.asset_id for r in rows if r.asset_id],
                                   [r.location_id for r in rows if r.location_id])
        return [_reading_out(r, (amap.get(r.asset_id) if r.asset_id else lmap.get(r.location_id)) or "—")
                for r in rows]


@router.post("/societies/{society_id}/reading-inlets/{reading_id}/correct", response_model=ReadingOut,
             dependencies=[Depends(require_inlet_correct)])
def correct_inlet(society_id: UUID, reading_id: UUID, payload: InletCorrect) -> ReadingOut:
    """Correct a captured inlet/tanker reading. Creates a new reading (source='correction')
    that supersedes the original; volume is recomputed from the carried-forward start meter."""
    with tenant_session(society_id) as db:
        old = db.get(Reading, reading_id)
        if old is None:
            raise HTTPException(status_code=404, detail="reading not found")
        if old.superseded_by is not None:
            raise HTTPException(status_code=409, detail="this reading was already superseded")
        old_attrs = dict(old.attrs or {})
        if "source_type" not in old_attrs:
            raise HTTPException(status_code=422, detail="not an inlet/tanker reading")

        attrs = dict(old_attrs)
        if payload.supplier is not None:
            attrs["supplier"] = payload.supplier
        if payload.tds is not None:
            attrs["tds"] = payload.tds
        if payload.ph is not None:
            attrs["ph"] = payload.ph
        if payload.tanker_no is not None:
            attrs["tanker_no"] = payload.tanker_no
        def _ist_iso(dt: datetime) -> str:
            return (dt if dt.tzinfo else dt.replace(tzinfo=_IST)).astimezone(_IST).isoformat()
        if payload.recv_start is not None:
            attrs["recv_start"] = _ist_iso(payload.recv_start)
        if payload.recv_end is not None:
            attrs["recv_end"] = _ist_iso(payload.recv_end)
        rs, re = attrs.get("recv_start"), attrs.get("recv_end")
        if rs and re and datetime.fromisoformat(re) <= datetime.fromisoformat(rs):
            raise HTTPException(status_code=422, detail="recv_end must be after recv_start")

        value = payload.value if payload.value is not None else old.value
        start = attrs.get("start")
        attrs["volume"] = (float(value) - float(start)) if (value is not None and start is not None) else None

        if attrs.get("source_type") == "tanker":
            if not attrs.get("supplier") or attrs.get("tds") is None or attrs.get("ph") is None:
                raise HTTPException(status_code=422, detail="tanker record needs supplier, TDS and pH")

        new = Reading(
            society_id=society_id, log_id=old.log_id, template_item_id=old.template_item_id,
            asset_id=old.asset_id, location_id=old.location_id, metric=old.metric, unit=old.unit,
            value=value, taken_at=payload.taken_at or old.taken_at, source="correction",
            reader=payload.reader if payload.reader is not None else old.reader,
            notes=payload.reason or old.notes, attrs=attrs,
        )
        db.add(new)
        db.flush()
        old.superseded_by = new.id
        db.flush()
        amap, lmap = _subject_maps(db, [new.asset_id] if new.asset_id else [],
                                   [new.location_id] if new.location_id else [])
        label = (amap.get(new.asset_id) if new.asset_id else lmap.get(new.location_id)) or "—"
        return _reading_out(new, label)
