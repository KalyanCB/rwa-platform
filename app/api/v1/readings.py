"""Dynamic readings — templates + items, submit-a-log (creates readings in one call),
and reading queries. A subject is exactly one of asset/location; corrections supersede."""
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select

from app.auth.deps import require_console
from app.db.session import tenant_session
from app.models import (
    Asset, Location, Reading, ReadingLog, ReadingTemplate, ReadingTemplateItem,
)
from app.schemas.readings import (
    ItemOut, ItemsCreate, ItemUpdate, LogDetail, LogOut, LogSubmit,
    ReadingCreate, ReadingOut, TemplateCreate, TemplateDetail, TemplateOut, TemplateUpdate,
)

router = APIRouter(dependencies=[Depends(require_console)])


def _one_subject(asset_id, location_id):
    if bool(asset_id) == bool(location_id):
        raise HTTPException(status_code=422, detail="exactly one of asset_id / location_id required")


def _subject_maps(db, asset_ids, location_ids):
    a = {}
    if asset_ids:
        for x in db.execute(select(Asset).where(Asset.id.in_(asset_ids))).scalars():
            a[x.id] = x.name or x.identifier or "Asset"
    loc = {}
    if location_ids:
        for x in db.execute(select(Location).where(Location.id.in_(location_ids))).scalars():
            loc[x.id] = x.name or x.code or "Location"
    return a, loc


def _last_value(db, asset_id, location_id, metric):
    subj = Reading.asset_id == asset_id if asset_id else Reading.location_id == location_id
    r = db.scalar(
        select(Reading).where(Reading.metric == metric, Reading.superseded_by.is_(None), subj)
        .order_by(Reading.taken_at.desc()).limit(1)
    )
    return (r.value, r.taken_at) if r else (None, None)


def _item_out(db, it: ReadingTemplateItem, amap, lmap) -> ItemOut:
    last_v, last_t = _last_value(db, it.asset_id, it.location_id, it.metric)
    return ItemOut(
        id=it.id,
        subject_kind="asset" if it.asset_id else "location",
        subject_id=it.asset_id or it.location_id,
        subject_label=(amap.get(it.asset_id) if it.asset_id else lmap.get(it.location_id)) or "—",
        metric=it.metric, unit=it.unit, label=it.label, required=it.required,
        min_value=it.min_value, max_value=it.max_value, display_order=it.display_order,
        last_value=last_v, last_taken_at=last_t,
    )


def _template_out(db, t: ReadingTemplate) -> TemplateOut:
    n = db.scalar(select(func.count()).select_from(ReadingTemplateItem).where(ReadingTemplateItem.template_id == t.id)) or 0
    return TemplateOut(id=t.id, name=t.name, description=t.description, cadence=t.cadence, active=t.active, item_count=n)


# ── Templates ─────────────────────────────────────────────────────────────────
@router.get("/societies/{society_id}/reading-templates", response_model=list[TemplateOut])
def list_templates(society_id: UUID) -> list[TemplateOut]:
    with tenant_session(society_id) as db:
        rows = db.execute(select(ReadingTemplate).order_by(ReadingTemplate.display_order, ReadingTemplate.name)).scalars().all()
        return [_template_out(db, t) for t in rows]


@router.post("/societies/{society_id}/reading-templates", response_model=TemplateOut, status_code=201)
def create_template(society_id: UUID, payload: TemplateCreate) -> TemplateOut:
    with tenant_session(society_id) as db:
        t = ReadingTemplate(society_id=society_id, **payload.model_dump())
        db.add(t)
        db.flush()
        return _template_out(db, t)


@router.get("/societies/{society_id}/reading-templates/{template_id}", response_model=TemplateDetail)
def get_template(society_id: UUID, template_id: UUID) -> TemplateDetail:
    with tenant_session(society_id) as db:
        t = db.get(ReadingTemplate, template_id)
        if t is None:
            raise HTTPException(status_code=404, detail="template not found")
        items = db.execute(
            select(ReadingTemplateItem).where(ReadingTemplateItem.template_id == template_id)
            .order_by(ReadingTemplateItem.display_order)
        ).scalars().all()
        amap, lmap = _subject_maps(db, [i.asset_id for i in items if i.asset_id], [i.location_id for i in items if i.location_id])
        base = _template_out(db, t)
        return TemplateDetail(**base.model_dump(), items=[_item_out(db, i, amap, lmap) for i in items])


@router.patch("/societies/{society_id}/reading-templates/{template_id}", response_model=TemplateOut)
def update_template(society_id: UUID, template_id: UUID, payload: TemplateUpdate) -> TemplateOut:
    with tenant_session(society_id) as db:
        t = db.get(ReadingTemplate, template_id)
        if t is None:
            raise HTTPException(status_code=404, detail="template not found")
        for k, v in payload.model_dump(exclude_unset=True).items():
            setattr(t, k, v)
        db.flush()
        return _template_out(db, t)


@router.delete("/societies/{society_id}/reading-templates/{template_id}", status_code=204)
def delete_template(society_id: UUID, template_id: UUID) -> None:
    with tenant_session(society_id) as db:
        t = db.get(ReadingTemplate, template_id)
        if t is None:
            raise HTTPException(status_code=404, detail="template not found")
        db.delete(t)


# ── Items (bulk add / edit / remove) ──────────────────────────────────────────
@router.post("/societies/{society_id}/reading-templates/{template_id}/items", response_model=TemplateDetail, status_code=201)
def add_items(society_id: UUID, template_id: UUID, payload: ItemsCreate) -> TemplateDetail:
    with tenant_session(society_id) as db:
        t = db.get(ReadingTemplate, template_id)
        if t is None:
            raise HTTPException(status_code=404, detail="template not found")
        n = db.scalar(select(func.count()).select_from(ReadingTemplateItem).where(ReadingTemplateItem.template_id == template_id)) or 0
        for i, item in enumerate(payload.items):
            _one_subject(item.asset_id, item.location_id)
            db.add(ReadingTemplateItem(society_id=society_id, template_id=template_id, display_order=n + i, **item.model_dump()))
        db.flush()
        return _get_detail(db, t)


def _get_detail(db, t: ReadingTemplate) -> TemplateDetail:
    items = db.execute(
        select(ReadingTemplateItem).where(ReadingTemplateItem.template_id == t.id).order_by(ReadingTemplateItem.display_order)
    ).scalars().all()
    amap, lmap = _subject_maps(db, [i.asset_id for i in items if i.asset_id], [i.location_id for i in items if i.location_id])
    base = _template_out(db, t)
    return TemplateDetail(**base.model_dump(), items=[_item_out(db, i, amap, lmap) for i in items])


@router.patch("/societies/{society_id}/reading-template-items/{item_id}", response_model=ItemOut)
def update_item(society_id: UUID, item_id: UUID, payload: ItemUpdate) -> ItemOut:
    with tenant_session(society_id) as db:
        it = db.get(ReadingTemplateItem, item_id)
        if it is None:
            raise HTTPException(status_code=404, detail="item not found")
        for k, v in payload.model_dump(exclude_unset=True).items():
            setattr(it, k, v)
        db.flush()
        amap, lmap = _subject_maps(db, [it.asset_id] if it.asset_id else [], [it.location_id] if it.location_id else [])
        return _item_out(db, it, amap, lmap)


@router.delete("/societies/{society_id}/reading-template-items/{item_id}", status_code=204)
def delete_item(society_id: UUID, item_id: UUID) -> None:
    with tenant_session(society_id) as db:
        it = db.get(ReadingTemplateItem, item_id)
        if it is None:
            raise HTTPException(status_code=404, detail="item not found")
        db.delete(it)


# ── Submit a log (creates the readings) ───────────────────────────────────────
def _reading_out(r: Reading, label: str) -> ReadingOut:
    return ReadingOut(
        id=r.id, log_id=r.log_id, template_item_id=r.template_item_id, asset_id=r.asset_id, location_id=r.location_id,
        subject_label=label, metric=r.metric, unit=r.unit, value=r.value, taken_at=r.taken_at,
        source=r.source, reader=r.reader, superseded_by=r.superseded_by, notes=r.notes,
    )


@router.post("/societies/{society_id}/reading-templates/{template_id}/logs", response_model=LogDetail, status_code=201)
def submit_log(society_id: UUID, template_id: UUID, payload: LogSubmit) -> LogDetail:
    with tenant_session(society_id) as db:
        t = db.get(ReadingTemplate, template_id)
        if t is None:
            raise HTTPException(status_code=404, detail="template not found")
        log = ReadingLog(
            society_id=society_id, template_id=template_id, taken_at=payload.taken_at,
            reader=payload.reader, status=payload.status, notes=payload.notes,
        )
        db.add(log)
        db.flush()
        items = {i.id: i for i in db.execute(
            select(ReadingTemplateItem).where(ReadingTemplateItem.template_id == template_id)
        ).scalars()}
        made = []
        for e in payload.entries:
            it = items.get(e.template_item_id)
            if it is None:
                raise HTTPException(status_code=422, detail=f"item {e.template_item_id} not in template")
            r = Reading(
                society_id=society_id, log_id=log.id, template_item_id=it.id,
                asset_id=it.asset_id, location_id=it.location_id, metric=it.metric, unit=it.unit,
                value=e.value, taken_at=payload.taken_at, source="manual", reader=payload.reader, notes=e.notes,
            )
            db.add(r)
            made.append(r)
        db.flush()
        amap, lmap = _subject_maps(db, [r.asset_id for r in made if r.asset_id], [r.location_id for r in made if r.location_id])
        readings = [_reading_out(r, (amap.get(r.asset_id) if r.asset_id else lmap.get(r.location_id)) or "—") for r in made]
        return LogDetail(
            id=log.id, template_id=template_id, template_name=t.name, taken_at=log.taken_at,
            reader=log.reader, status=log.status, reading_count=len(made), readings=readings,
        )


@router.get("/societies/{society_id}/reading-logs", response_model=list[LogOut])
def list_logs(society_id: UUID, limit: int = 50) -> list[LogOut]:
    with tenant_session(society_id) as db:
        rows = db.execute(select(ReadingLog).order_by(ReadingLog.taken_at.desc()).limit(min(limit, 200))).scalars().all()
        tmap = {t.id: t.name for t in db.execute(select(ReadingTemplate)).scalars()}
        counts = dict(db.execute(select(Reading.log_id, func.count()).where(Reading.log_id.isnot(None)).group_by(Reading.log_id)).all())
        return [
            LogOut(id=lg.id, template_id=lg.template_id, template_name=tmap.get(lg.template_id),
                   taken_at=lg.taken_at, reader=lg.reader, status=lg.status, reading_count=counts.get(lg.id, 0))
            for lg in rows
        ]


@router.get("/societies/{society_id}/reading-logs/{log_id}", response_model=LogDetail)
def get_log(society_id: UUID, log_id: UUID) -> LogDetail:
    with tenant_session(society_id) as db:
        lg = db.get(ReadingLog, log_id)
        if lg is None:
            raise HTTPException(status_code=404, detail="log not found")
        tname = db.scalar(select(ReadingTemplate.name).where(ReadingTemplate.id == lg.template_id)) if lg.template_id else None
        rs = db.execute(select(Reading).where(Reading.log_id == log_id).order_by(Reading.taken_at)).scalars().all()
        amap, lmap = _subject_maps(db, [r.asset_id for r in rs if r.asset_id], [r.location_id for r in rs if r.location_id])
        readings = [_reading_out(r, (amap.get(r.asset_id) if r.asset_id else lmap.get(r.location_id)) or "—") for r in rs]
        return LogDetail(id=lg.id, template_id=lg.template_id, template_name=tname, taken_at=lg.taken_at,
                         reader=lg.reader, status=lg.status, reading_count=len(rs), readings=readings)


# ── Readings — query + standalone create (correction / sensor) ────────────────
@router.get("/societies/{society_id}/readings", response_model=list[ReadingOut])
def list_readings(society_id: UUID, asset_id: UUID | None = None, location_id: UUID | None = None,
                  metric: str | None = None, include_superseded: bool = False, limit: int = 200) -> list[ReadingOut]:
    with tenant_session(society_id) as db:
        stmt = select(Reading)
        if asset_id is not None:
            stmt = stmt.where(Reading.asset_id == asset_id)
        if location_id is not None:
            stmt = stmt.where(Reading.location_id == location_id)
        if metric is not None:
            stmt = stmt.where(Reading.metric == metric)
        if not include_superseded:
            stmt = stmt.where(Reading.superseded_by.is_(None))
        rs = db.execute(stmt.order_by(Reading.taken_at.desc()).limit(min(limit, 1000))).scalars().all()
        amap, lmap = _subject_maps(db, [r.asset_id for r in rs if r.asset_id], [r.location_id for r in rs if r.location_id])
        return [_reading_out(r, (amap.get(r.asset_id) if r.asset_id else lmap.get(r.location_id)) or "—") for r in rs]


@router.post("/societies/{society_id}/readings", response_model=ReadingOut, status_code=201)
def create_reading(society_id: UUID, payload: ReadingCreate) -> ReadingOut:
    """Standalone reading — a correction (set supersedes) or a sensor push."""
    _one_subject(payload.asset_id, payload.location_id)
    with tenant_session(society_id) as db:
        data = payload.model_dump()
        supersedes = data.pop("supersedes")
        r = Reading(society_id=society_id, **data)
        db.add(r)
        db.flush()
        if supersedes is not None:
            old = db.get(Reading, supersedes)
            if old is None:
                raise HTTPException(status_code=422, detail="superseded reading not found")
            old.superseded_by = r.id
            db.flush()
        amap, lmap = _subject_maps(db, [r.asset_id] if r.asset_id else [], [r.location_id] if r.location_id else [])
        return _reading_out(r, (amap.get(r.asset_id) if r.asset_id else lmap.get(r.location_id)) or "—")
