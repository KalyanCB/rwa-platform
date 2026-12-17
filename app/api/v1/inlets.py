"""Inlet / tanker records — browse past captures and correct them.

The capture + today-dashboard live in readings.py; this router adds the history list
(view = water:view) and the edit-as-correction (FM/AFM/CRM/MC). Readings are append-only,
so an edit creates a NEW reading that supersedes the original — the old row is kept with
`superseded_by` set, preserving the audit trail.
"""
import csv
import io
from datetime import date as date_cls
from datetime import datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import func, select

from app.api.v1.readings import _reading_out, _subject_maps
from app.auth.deps import require_inlet_correct, require_tanker_verify, require_water_view
from app.db.session import tenant_session
from app.models import Reading, ReadingTemplate, ReadingTemplateItem, Society
from app.schemas.readings import InletCorrect, ReadingOut, TankerReceiptOut, TankerVerifyIn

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


def _next_receipt_no(db) -> str:
    """Sequential tanker receipt number per society per IST year: TKR-YYYY-0001."""
    prefix = f"TKR-{datetime.now(_IST).year}-"
    n = db.scalar(
        select(func.count()).select_from(Reading)
        .where(Reading.attrs["receipt_no"].astext.like(f"{prefix}%"))
    ) or 0
    return f"{prefix}{n + 1:04d}"


@router.post("/societies/{society_id}/reading-inlets/{reading_id}/verify", response_model=ReadingOut,
             dependencies=[Depends(require_tanker_verify)])
def verify_tanker(society_id: UUID, reading_id: UUID, payload: TankerVerifyIn) -> ReadingOut:
    """Security Officer / ASO authenticate a tanker delivery and issue its vendor receipt.
    Stamps verified_by / verified_at / receipt_no onto the reading's attrs (metadata only —
    the measured value and audit trail are untouched)."""
    with tenant_session(society_id) as db:
        r = db.get(Reading, reading_id)
        if r is None:
            raise HTTPException(status_code=404, detail="reading not found")
        if r.superseded_by is not None:
            raise HTTPException(status_code=409, detail="this reading was superseded — verify the current one")
        attrs = dict(r.attrs or {})
        if attrs.get("source_type") != "tanker":
            raise HTTPException(status_code=422, detail="not a tanker delivery")
        if attrs.get("verified_at"):
            raise HTTPException(status_code=409, detail="already verified")
        attrs["verified_by"] = payload.verified_by
        attrs["verified_at"] = datetime.now(_IST).isoformat()
        attrs["receipt_no"] = _next_receipt_no(db)
        if payload.note:
            attrs["verify_note"] = payload.note
        r.attrs = attrs
        db.flush()
        amap, lmap = _subject_maps(db, [r.asset_id] if r.asset_id else [],
                                   [r.location_id] if r.location_id else [])
        label = (amap.get(r.asset_id) if r.asset_id else lmap.get(r.location_id)) or "—"
        return _reading_out(r, label)


@router.get("/societies/{society_id}/reading-inlets/{reading_id}/receipt", response_model=TankerReceiptOut,
            dependencies=[Depends(require_water_view)])
def tanker_receipt(society_id: UUID, reading_id: UUID) -> TankerReceiptOut:
    with tenant_session(society_id) as db:
        r = db.get(Reading, reading_id)
        if r is None:
            raise HTTPException(status_code=404, detail="reading not found")
        attrs = r.attrs or {}
        if attrs.get("source_type") != "tanker" or not attrs.get("receipt_no"):
            raise HTTPException(status_code=409, detail="receipt is available only after verification")
        soc = db.scalar(select(Society).where(Society.id == society_id))
        return TankerReceiptOut(
            receipt_no=attrs["receipt_no"], society_name=soc.name if soc else "",
            supplier=attrs.get("supplier"), tanker_no=attrs.get("tanker_no"),
            volume_kl=attrs.get("volume"), received_at=r.taken_at,
            verified_by=attrs.get("verified_by"), verified_at=attrs.get("verified_at"),
        )


@router.get("/societies/{society_id}/reading-inlets/export", dependencies=[Depends(require_water_view)])
def export_inlets(
    society_id: UUID,
    date_from: str | None = Query(None, alias="from"),
    date_to: str | None = Query(None, alias="to"),
    source: str | None = None,
) -> Response:
    """CSV of inlet / tanker records in an IST date range (source filter — e.g. tanker)."""
    with tenant_session(society_id) as db:
        item_ids = _inlet_item_ids(db)
        rows = []
        if item_ids:
            q = select(Reading).where(Reading.template_item_id.in_(item_ids),
                                      Reading.superseded_by.is_(None))
            if date_from:
                q = q.where(Reading.taken_at >= datetime.fromisoformat(date_from).replace(tzinfo=_IST))
            if date_to:
                d = date_cls.fromisoformat(date_to)
                q = q.where(Reading.taken_at < datetime(d.year, d.month, d.day, tzinfo=_IST) + timedelta(days=1))
            rows = db.execute(q.order_by(Reading.taken_at.asc())).scalars().all()
        if source:
            rows = [r for r in rows if (r.attrs or {}).get("source_type") == source.lower()]

    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Receipt No", "Received (IST)", "Source", "Supplier", "Tanker No",
                "Volume (KL)", "TDS", "pH", "Status", "Verified By", "Verified (IST)"])
    for r in rows:
        a = r.attrs or {}
        vat = a.get("verified_at")
        w.writerow([
            a.get("receipt_no", ""), r.taken_at.astimezone(_IST).strftime("%Y-%m-%d %H:%M"),
            a.get("source_type", ""), a.get("supplier", ""), a.get("tanker_no", ""),
            a.get("volume") if a.get("volume") is not None else "", a.get("tds", ""), a.get("ph", ""),
            "Verified" if vat else "Pending", a.get("verified_by", ""),
            datetime.fromisoformat(vat).strftime("%Y-%m-%d %H:%M") if vat else "",
        ])
    span = f"{date_from or 'all'}_{date_to or 'all'}"
    return Response(content=buf.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="tankers_{span}.csv"'})
