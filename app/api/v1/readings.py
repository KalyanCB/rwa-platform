"""Dynamic readings — templates + items, submit-a-log (creates readings in one call),
and reading queries. A subject is exactly one of asset/location; corrections supersede."""
import uuid as _uuid
from datetime import date as date_cls
from datetime import datetime, time, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select

from app.auth.deps import Principal, require_console, require_softservice_fill
from app.db.session import tenant_session
from app.models import (
    Asset, Location, Person, Reading, ReadingLog, ReadingTemplate, ReadingTemplateItem,
)
from app.services import storage
from app.schemas.readings import (
    InletTodayItem, InletTodayOut, InletTodayTemplate, ItemOut, ItemsCreate, ItemUpdate,
    LogDetail, LogOut, LogSubmit, ReadingCorrect, ReadingCreate, ReadingOut, SupplierIn,
    TemplateCreate, TemplateDetail, TemplateOut, TemplateUpdate,
)

_IST = ZoneInfo("Asia/Kolkata")

router = APIRouter(dependencies=[Depends(require_console)])


def _submitter(db, principal: Principal) -> tuple[UUID | None, str | None, str | None]:
    """The authenticated account filing a round → (person_id, display name, login mobile).
    Platform admin has no person; members resolve their name + login phone from Person."""
    if principal.kind == "platform_admin":
        return None, "App Admin", None
    name = principal.role
    login = None
    if principal.person_id:
        p = db.get(Person, principal.person_id)
        if p is not None:
            name = p.display_name or name
            login = p.phone
    return principal.person_id, name, login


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


def _last_value(db, asset_id, location_id, metric, item_id=None, before=None):
    """Most-recent non-superseded reading for a specific meter.

    Keyed by `template_item_id` when known, so meters that share ONE asset/location
    (every electricity sub-meter hangs off the same 'Electrical Metering' subject) do
    NOT collapse to a single value. Only legacy rows with no item link fall back to the
    subject+metric match (and only against other link-less rows, never a sibling meter).
    `before` restricts to readings strictly before that instant (for consumption deltas).
    Blank rows (value IS NULL — e.g. a partially-filled or skipped round) are ignored, so an
    empty round never masquerades as the 'last reading' and block a diff."""
    base = select(Reading).where(Reading.superseded_by.is_(None), Reading.value.isnot(None))
    if before is not None:
        base = base.where(Reading.taken_at < before)
    if item_id is not None:
        r = db.scalar(base.where(Reading.template_item_id == item_id)
                      .order_by(Reading.taken_at.desc()).limit(1))
        if r is not None:
            return (r.value, r.taken_at)
        subj = Reading.asset_id == asset_id if asset_id else Reading.location_id == location_id
        r = db.scalar(base.where(Reading.metric == metric, subj, Reading.template_item_id.is_(None))
                      .order_by(Reading.taken_at.desc()).limit(1))
        return (r.value, r.taken_at) if r else (None, None)
    subj = Reading.asset_id == asset_id if asset_id else Reading.location_id == location_id
    r = db.scalar(base.where(Reading.metric == metric, subj)
                  .order_by(Reading.taken_at.desc()).limit(1))
    return (r.value, r.taken_at) if r else (None, None)


def _item_out(db, it: ReadingTemplateItem, amap, lmap) -> ItemOut:
    last_v, last_t = _last_value(db, it.asset_id, it.location_id, it.metric, item_id=it.id)
    return ItemOut(
        id=it.id,
        subject_kind="asset" if it.asset_id else "location",
        subject_id=it.asset_id or it.location_id,
        subject_label=(amap.get(it.asset_id) if it.asset_id else lmap.get(it.location_id)) or "—",
        metric=it.metric, unit=it.unit, label=it.label, required=it.required,
        min_value=it.min_value, max_value=it.max_value, display_order=it.display_order,
        last_value=last_v, last_taken_at=last_t, attrs=it.attrs or {},
    )


def _template_out(db, t: ReadingTemplate) -> TemplateOut:
    n = db.scalar(select(func.count()).select_from(ReadingTemplateItem).where(ReadingTemplateItem.template_id == t.id)) or 0
    return TemplateOut(id=t.id, name=t.name, description=t.description, cadence=t.cadence,
                       active=t.active, item_count=n, attrs=t.attrs or {})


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
def _reading_out(r: Reading, label: str, consumption=None) -> ReadingOut:
    attrs = r.attrs or {}
    return ReadingOut(
        id=r.id, log_id=r.log_id, template_item_id=r.template_item_id, asset_id=r.asset_id, location_id=r.location_id,
        subject_label=label, metric=r.metric, unit=r.unit, value=r.value, consumption=consumption,
        taken_at=r.taken_at, source=r.source, reader=r.reader, superseded_by=r.superseded_by, notes=r.notes,
        photos=attrs.get("photos", []), attrs=attrs,
    )


def _consumption_map(db, rs: list[Reading]) -> dict:
    """Usage per reading = value − the meter's previous non-superseded reading, for cumulative
    ('is_diff') meters only. Non-cumulative metrics (max demand, pH, pressure snapshots) have no
    meaningful delta, so they are left blank. A negative delta (meter reset/rollover) → None."""
    if not rs:
        return {}
    item_ids = {r.template_item_id for r in rs if r.template_item_id}
    diff: dict = {}
    if item_ids:
        for it in db.execute(select(ReadingTemplateItem).where(ReadingTemplateItem.id.in_(item_ids))).scalars():
            diff[it.id] = bool((it.attrs or {}).get("is_diff"))
    out: dict = {}
    for r in rs:
        if r.value is None or r.superseded_by is not None or not diff.get(r.template_item_id):
            continue
        prior, _ = _last_value(db, r.asset_id, r.location_id, r.metric, item_id=r.template_item_id, before=r.taken_at)
        if prior is None:
            continue
        delta = r.value - prior
        out[r.id] = delta if delta >= 0 else None
    return out


def _item_label_map(db, item_ids) -> dict:
    """template_item_id -> its label. The item label is the meter's real name (e.g. 'Tower F CSP',
    'HT Main — Energy'); the asset/location may be a single shared subject, so prefer this."""
    ids = {i for i in item_ids if i}
    if not ids:
        return {}
    rows = db.execute(select(ReadingTemplateItem.id, ReadingTemplateItem.label)
                      .where(ReadingTemplateItem.id.in_(ids))).all()
    return {i: lab for i, lab in rows if lab}


def _reading_label(r: Reading, amap: dict, lmap: dict, imap: dict) -> str:
    return (imap.get(r.template_item_id)
            or (amap.get(r.asset_id) if r.asset_id else lmap.get(r.location_id)) or "—")


def _inlet_entry_attrs(db, it: ReadingTemplateItem, e, photos: list[str], r_attrs: dict) -> dict:
    """Inlet capture rules + carry-forward. Evidence: 1-3 photos. Tanker: supplier + TDS + pH.
    `start` carries from the last reading for this meter; `volume = end - start`."""
    if not (1 <= len(photos) <= 3):
        raise HTTPException(status_code=422, detail=f"inlet reading needs 1-3 evidence photos (got {len(photos)})")
    for k in photos:
        if not storage.is_valid_key(k):
            raise HTTPException(status_code=422, detail=f"invalid photo key: {k}")
    source_type = (it.attrs or {}).get("source_type")
    if source_type == "tanker":
        if not r_attrs.get("supplier"):
            raise HTTPException(status_code=422, detail="tanker delivery requires a supplier")
        if r_attrs.get("tds") is None or r_attrs.get("ph") is None:
            raise HTTPException(status_code=422, detail="tanker delivery requires TDS and pH")
    start, _ = _last_value(db, it.asset_id, it.location_id, it.metric, item_id=it.id)
    r_attrs["source_type"] = source_type
    r_attrs["start"] = float(start) if start is not None else None
    r_attrs["volume"] = float(e.value - start) if (e.value is not None and start is not None) else None
    # optional long-fill window (apportions inflow over the span); passed through from the entry
    rs, re = r_attrs.get("recv_start"), r_attrs.get("recv_end")
    if rs and re:
        try:
            if datetime.fromisoformat(re) <= datetime.fromisoformat(rs):
                raise HTTPException(status_code=422, detail="recv_end must be after recv_start")
        except ValueError:
            raise HTTPException(status_code=422, detail="recv_start/recv_end must be ISO-8601 datetimes")
    return r_attrs


@router.post("/societies/{society_id}/reading-templates/{template_id}/logs", response_model=LogDetail, status_code=201)
def submit_log(society_id: UUID, template_id: UUID, payload: LogSubmit,
               principal: Principal = Depends(require_console)) -> LogDetail:
    with tenant_session(society_id) as db:
        t = db.get(ReadingTemplate, template_id)
        if t is None:
            raise HTTPException(status_code=404, detail="template not found")
        sub_pid, sub_name, sub_login = _submitter(db, principal)
        # No round is ever anonymous: if "Checked by" is left blank, fall back to the account.
        eff_reader = (payload.reader or "").strip() or sub_name
        log = ReadingLog(
            society_id=society_id, template_id=template_id, taken_at=payload.taken_at,
            reader=eff_reader, status=payload.status, notes=payload.notes,
            submitted_by_person_id=sub_pid, submitted_by=sub_name, submitted_by_login=sub_login,
        )
        db.add(log)
        db.flush()
        items = {i.id: i for i in db.execute(
            select(ReadingTemplateItem).where(ReadingTemplateItem.template_id == template_id)
        ).scalars()}
        is_inlet = (t.attrs or {}).get("kind") == "inlet"
        made = []
        for e in payload.entries:
            it = items.get(e.template_item_id)
            if it is None:
                raise HTTPException(status_code=422, detail=f"item {e.template_item_id} not in template")
            r_attrs = dict(e.attrs or {})
            photos = list(e.photos or [])
            if is_inlet:
                r_attrs = _inlet_entry_attrs(db, it, e, photos, r_attrs)
            if photos:
                r_attrs["photos"] = photos
            # First-ever capture of a cumulative meter: seed the OPENING reading so day-1
            # consumption (closing − opening) is available immediately. Only when the caller
            # sends a start value AND no prior reading exists for this subject+metric.
            if e.start is not None:
                prior, _ = _last_value(db, it.asset_id, it.location_id, it.metric, item_id=it.id)
                if prior is None:
                    opening_at = datetime.combine(
                        payload.taken_at.astimezone(_IST).date(), time.min, tzinfo=_IST
                    ).astimezone(timezone.utc)
                    if opening_at >= payload.taken_at:            # reading taken at/around midnight
                        opening_at = payload.taken_at - timedelta(minutes=1)
                    db.add(Reading(
                        society_id=society_id, log_id=log.id, template_item_id=it.id,
                        asset_id=it.asset_id, location_id=it.location_id, metric=it.metric, unit=it.unit,
                        value=e.start, taken_at=opening_at, source="manual", reader=eff_reader,
                        notes="Opening baseline", attrs={"opening_seed": True},
                    ))
            r = Reading(
                society_id=society_id, log_id=log.id, template_item_id=it.id,
                asset_id=it.asset_id, location_id=it.location_id, metric=it.metric, unit=it.unit,
                value=e.value, taken_at=payload.taken_at, source="manual", reader=eff_reader,
                notes=e.notes, attrs=r_attrs,
            )
            db.add(r)
            made.append(r)
        db.flush()
        amap, lmap = _subject_maps(db, [r.asset_id for r in made if r.asset_id], [r.location_id for r in made if r.location_id])
        imap = _item_label_map(db, [r.template_item_id for r in made])
        cmap = _consumption_map(db, made)
        readings = [_reading_out(r, _reading_label(r, amap, lmap, imap), cmap.get(r.id)) for r in made]
        return LogDetail(
            id=log.id, template_id=template_id, template_name=t.name, taken_at=log.taken_at,
            reader=log.reader, status=log.status, reading_count=len(made), readings=readings,
            submitted_by=log.submitted_by, submitted_by_person_id=log.submitted_by_person_id,
            submitted_by_login=log.submitted_by_login,
        )


@router.get("/societies/{society_id}/reading-logs", response_model=list[LogOut])
def list_logs(
    society_id: UUID,
    limit: int = 50,
    since: datetime | None = None,
    from_: date_cls | None = Query(None, alias="from"),
    to: date_cls | None = Query(None, alias="to"),
    template_id: UUID | None = None,
) -> list[LogOut]:
    with tenant_session(society_id) as db:
        q = select(ReadingLog)
        if template_id is not None:
            q = q.where(ReadingLog.template_id == template_id)
        if since is not None:
            q = q.where(ReadingLog.taken_at >= since)
        if from_ is not None:
            q = q.where(ReadingLog.taken_at >= datetime.combine(from_, time.min, tzinfo=_IST))
        if to is not None:
            q = q.where(ReadingLog.taken_at < datetime.combine(to + timedelta(days=1), time.min, tzinfo=_IST))
        rows = db.execute(q.order_by(ReadingLog.taken_at.desc()).limit(min(limit, 500))).scalars().all()
        tmap = {t.id: t.name for t in db.execute(select(ReadingTemplate)).scalars()}
        counts = dict(db.execute(select(Reading.log_id, func.count()).where(Reading.log_id.isnot(None)).group_by(Reading.log_id)).all())
        return [
            LogOut(id=lg.id, template_id=lg.template_id, template_name=tmap.get(lg.template_id),
                   taken_at=lg.taken_at, reader=lg.reader, status=lg.status, reading_count=counts.get(lg.id, 0),
                   submitted_by=lg.submitted_by, submitted_by_person_id=lg.submitted_by_person_id,
                   submitted_by_login=lg.submitted_by_login)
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
        imap = _item_label_map(db, [r.template_item_id for r in rs])
        cmap = _consumption_map(db, rs)
        readings = [_reading_out(r, _reading_label(r, amap, lmap, imap), cmap.get(r.id)) for r in rs]
        return LogDetail(id=lg.id, template_id=lg.template_id, template_name=tname, taken_at=lg.taken_at,
                         reader=lg.reader, status=lg.status, reading_count=len(rs), readings=readings,
                         submitted_by=lg.submitted_by, submitted_by_person_id=lg.submitted_by_person_id,
                         submitted_by_login=lg.submitted_by_login)


@router.post("/societies/{society_id}/reading-logs/{log_id}/readings/{reading_id}/correct",
             response_model=ReadingOut)
def correct_reading(society_id: UUID, log_id: UUID, reading_id: UUID, payload: ReadingCorrect,
                    principal: Principal = Depends(require_softservice_fill)) -> ReadingOut:
    """Correct a submitted reading (Readers + FM/AFM). Non-destructive: the original is kept and
    marked superseded; a new reading with the corrected value (and optional timestamp) takes over."""
    with tenant_session(society_id) as db:
        old = db.get(Reading, reading_id)
        if old is None or old.log_id != log_id:
            raise HTTPException(status_code=404, detail="reading not found in this log")
        if old.superseded_by is not None:
            raise HTTPException(status_code=409, detail="reading already superseded")
        who = principal.role or ("committee" if principal.tier == "committee" else None)
        new = Reading(
            society_id=society_id, log_id=old.log_id, template_item_id=old.template_item_id,
            asset_id=old.asset_id, location_id=old.location_id, metric=old.metric, unit=old.unit,
            value=payload.value, taken_at=payload.taken_at or old.taken_at, source="manual",
            reader=old.reader, notes=payload.notes if payload.notes is not None else old.notes,
            attrs={**(old.attrs or {}), "corrected_from": str(old.id), "corrected_by": who},
        )
        db.add(new)
        db.flush()
        old.superseded_by = new.id
        db.flush()
        amap, lmap = _subject_maps(db, [new.asset_id] if new.asset_id else [], [new.location_id] if new.location_id else [])
        imap = _item_label_map(db, [new.template_item_id])
        cmap = _consumption_map(db, [new])
        return _reading_out(new, _reading_label(new, amap, lmap, imap), cmap.get(new.id))


# ── Inlets — today dashboard + supplier add-new ───────────────────────────────
@router.get("/societies/{society_id}/reading-inlets/today", response_model=InletTodayOut)
def inlets_today(society_id: UUID, date: str | None = None) -> InletTodayOut:
    """Per-inlet status for a day (IST): daily sources captured-vs-pending, tanker
    deliveries list, and today's volume per source. `date` = YYYY-MM-DD (default today)."""
    day = date_cls.fromisoformat(date) if date else datetime.now(_IST).date()
    start = datetime(day.year, day.month, day.day, tzinfo=_IST)
    end = start + timedelta(days=1)
    with tenant_session(society_id) as db:
        templates = db.execute(
            select(ReadingTemplate)
            .where(ReadingTemplate.attrs["kind"].astext == "inlet", ReadingTemplate.active.is_(True))
            .order_by(ReadingTemplate.display_order, ReadingTemplate.name)
        ).scalars().all()
        by_source: dict[str, float] = {}
        inlets = []
        for t in templates:
            items = db.execute(
                select(ReadingTemplateItem).where(ReadingTemplateItem.template_id == t.id)
                .order_by(ReadingTemplateItem.display_order)
            ).scalars().all()
            amap, lmap = _subject_maps(db, [i.asset_id for i in items if i.asset_id],
                                       [i.location_id for i in items if i.location_id])
            out_items = []
            for it in items:
                last_v, last_t = _last_value(db, it.asset_id, it.location_id, it.metric, item_id=it.id)
                todays = db.execute(
                    select(Reading).where(
                        Reading.template_item_id == it.id, Reading.superseded_by.is_(None),
                        Reading.taken_at >= start, Reading.taken_at < end,
                    ).order_by(Reading.taken_at)
                ).scalars().all()
                src = (it.attrs or {}).get("source_type")
                vol = sum((r.attrs or {}).get("volume") or 0 for r in todays)
                if src and todays:
                    by_source[src] = by_source.get(src, 0.0) + float(vol)
                label = (amap.get(it.asset_id) if it.asset_id else lmap.get(it.location_id)) or "—"
                out_items.append(InletTodayItem(
                    item_id=it.id, label=it.label, subject_label=label, source_type=src, unit=it.unit,
                    last_value=last_v, last_taken_at=last_t, captured_today=bool(todays),
                    today_count=len(todays), today_volume=float(vol) if todays else None,
                    today_readings=[_reading_out(r, label) for r in todays],
                ))
            inlets.append(InletTodayTemplate(
                template_id=t.id, template_name=t.name, cadence=t.cadence,
                suppliers=(t.attrs or {}).get("suppliers", []), items=out_items,
            ))
        return InletTodayOut(date=day.isoformat(), inlets=inlets, today_volume_by_source=by_source)


@router.post("/societies/{society_id}/reading-templates/{template_id}/suppliers", response_model=TemplateOut, status_code=201)
def add_supplier(society_id: UUID, template_id: UUID, payload: SupplierIn) -> TemplateOut:
    """Append a tanker supplier to an inlet template's list (predefined + add-new)."""
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="supplier name required")
    with tenant_session(society_id) as db:
        t = db.get(ReadingTemplate, template_id)
        if t is None:
            raise HTTPException(status_code=404, detail="template not found")
        attrs = dict(t.attrs or {})
        suppliers = list(attrs.get("suppliers", []))
        if any((s.get("name") or "").lower() == name.lower() for s in suppliers):
            raise HTTPException(status_code=409, detail="supplier already exists")
        suppliers.append({"id": _uuid.uuid4().hex, "name": name, "active": True})
        attrs["suppliers"] = suppliers
        t.attrs = attrs
        db.flush()
        return _template_out(db, t)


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
        imap = _item_label_map(db, [r.template_item_id for r in rs])
        return [_reading_out(r, _reading_label(r, amap, lmap, imap)) for r in rs]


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
        imap = _item_label_map(db, [r.template_item_id])
        return _reading_out(r, _reading_label(r, amap, lmap, imap))
