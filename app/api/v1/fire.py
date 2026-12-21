"""Fire alarm dashboard — block-wise daily fire-alarm status.

Rides the Readings engine: templates with attrs.group=='Fire Readings' whose items each
represent a block/tower (attrs.block). Each day's capture records value 0 (Normal) or 1
(Activated) per block; when activated the floor/flat is kept on the reading's notes."""
from __future__ import annotations

from datetime import date as date_cls
from datetime import datetime, time, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from sqlalchemy import select

from app.auth.deps import require_electricity_view
from app.db.session import tenant_session
from app.models import Reading, ReadingTemplate, ReadingTemplateItem
from app.schemas.fire import FireBlockOut, FireDashboardOut

router = APIRouter()
IST = ZoneInfo("Asia/Kolkata")
GROUP = "Fire Readings"


@router.get("/societies/{society_id}/fire/dashboard", response_model=FireDashboardOut,
            dependencies=[Depends(require_electricity_view)])
def dashboard(society_id: UUID, date: str | None = None) -> FireDashboardOut:
    d = date_cls.fromisoformat(date) if date else datetime.now(IST).date()
    frm = datetime.combine(d, time.min, tzinfo=IST).astimezone(timezone.utc)
    upto = datetime.combine(d, time.max, tzinfo=IST).astimezone(timezone.utc)

    with tenant_session(society_id) as db:
        tpl_ids = db.execute(select(ReadingTemplate.id).where(
            ReadingTemplate.society_id == society_id,
            ReadingTemplate.attrs["group"].astext == GROUP)).scalars().all()
        if not tpl_ids:
            return FireDashboardOut(date=d.isoformat(), configured=False, any_activated=False,
                                    activated_count=0, blocks=[], taken_at=None)
        items = db.execute(select(ReadingTemplateItem).where(
            ReadingTemplateItem.template_id.in_(tpl_ids)).order_by(ReadingTemplateItem.display_order)).scalars().all()

        blocks: list[FireBlockOut] = []
        latest_ts: datetime | None = None
        activated = 0
        for it in items:
            attrs = it.attrs or {}
            code = str(attrs.get("block") or it.label)
            name = str(attrs.get("block_name") or it.label)
            row = db.execute(
                select(Reading.value, Reading.notes, Reading.taken_at, Reading.attrs).where(
                    Reading.template_item_id == it.id, Reading.superseded_by.is_(None),
                    Reading.taken_at >= frm, Reading.taken_at <= upto, Reading.value.isnot(None),
                ).order_by(Reading.taken_at.desc()).limit(1)
            ).first()
            if row is None:
                blocks.append(FireBlockOut(block=code, name=name, status="unknown", note=None, taken_at=None))
                continue
            val, notes, ts, r_attrs = float(row[0]), row[1], row[2], (row[3] or {})
            is_on = val >= 1
            if is_on:
                activated += 1
            if ts and (latest_ts is None or ts > latest_ts):
                latest_ts = ts
            blocks.append(FireBlockOut(
                block=code, name=name, status="activated" if is_on else "normal",
                note=(notes or None) if is_on else None,
                alarm_type=r_attrs.get("alarm_type") if is_on else None,
                impact=r_attrs.get("impact") if is_on else None,
                impact_note=r_attrs.get("impact_note") if is_on else None,
                taken_at=ts.isoformat() if ts else None))

        return FireDashboardOut(
            date=d.isoformat(), configured=True, any_activated=activated > 0,
            activated_count=activated, blocks=blocks,
            taken_at=latest_ts.isoformat() if latest_ts else None)
