"""PPM scope + classification endpoints.

Reuses the existing asset register — the only new primitive is `assets.ppm_class`. These
endpoints let an operator see what's in PPM scope, auto-fill the class from the shared
taxonomy, and confirm/override per asset. Reads: exec view. Writes: staff-assign (FM/mgmt).
"""
from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select

from app.auth.deps import (
    Principal, require_exec_view, require_softservice_fill, require_softservice_verify,
    require_softservice_view, require_staff_assign,
)
from app.db.session import tenant_session
from app.models.assets import Asset, AssetType
from app.models.locations import Location
from app.models.ppm import PpmServiceLog
from app.models.softservices import ChecklistSection, ChecklistTask, ChecklistTemplate
from app.ppm.calendar import LEVEL_CODE, WEEKS, plan_asset, weekly_load
from app.ppm.checklists import DEFAULT_MARKER, GENERIC_PM, PPM_GROUP
from app.ppm.taxonomy import BY_KEY, CLASSES, classify
from app.schemas.ppm import (
    AutoClassifyResult, PpmAssetRow, PpmCalendarOut, PpmCalRow, PpmChecklistOut,
    PpmChecklistSection, PpmClassRow, PpmCompleteIn, PpmDueItem, PpmDueOut, PpmItem,
    PpmLogRow, PpmScopeOut, PpmVerifyIn, SetPpmClass,
)

LEVEL_LABEL = {"W": "Weekly", "M": "Monthly", "Q": "Quarterly", "H": "Half-yearly", "A": "Annual"}


def _who(p: Principal) -> tuple[str | None, str | None]:
    """Identity to stamp on a log row: (performed_by id, role)."""
    ident = p.person_id or p.membership_id or (p.role if p.kind == "platform_admin" else None)
    return (str(ident) if ident else None, p.role)

router = APIRouter()


def _loc_label(loc: Location | None) -> str | None:
    if loc is None:
        return None
    return loc.name or loc.code


@router.get("/societies/{society_id}/ppm/scope", response_model=PpmScopeOut,
            dependencies=[Depends(require_exec_view)])
def ppm_scope(society_id: UUID) -> PpmScopeOut:
    with tenant_session(society_id) as db:
        assets = db.execute(
            select(Asset.name, Asset.identifier, Asset.ppm_class).where(Asset.society_id == society_id)
        ).all()
    tagged_by: dict[str, int] = {}
    sugg_by: dict[str, int] = {}
    tagged = suggested = out = 0
    for name, ident, cls in assets:
        if cls:
            tagged += 1
            tagged_by[cls] = tagged_by.get(cls, 0) + 1
        else:
            s = classify(name, ident)
            if s:
                suggested += 1
                sugg_by[s] = sugg_by.get(s, 0) + 1
            else:
                out += 1
    rows = [
        PpmClassRow(
            key=c.key, label=c.label, system=c.system, levels=list(c.levels),
            responsibility=c.responsibility, statutory=c.statutory,
            tagged=tagged_by.get(c.key, 0), suggested=sugg_by.get(c.key, 0),
        )
        for c in CLASSES
        if tagged_by.get(c.key, 0) or sugg_by.get(c.key, 0)
    ]
    rows.sort(key=lambda r: (r.system, -(r.tagged + r.suggested)))
    return PpmScopeOut(
        total_assets=len(assets), tagged=tagged, suggested=suggested, out_of_scope=out, classes=rows,
    )


@router.post("/societies/{society_id}/ppm/auto-classify", response_model=AutoClassifyResult,
             dependencies=[Depends(require_staff_assign)])
def ppm_auto_classify(society_id: UUID) -> AutoClassifyResult:
    """Fill ppm_class from the taxonomy for every still-untagged asset. Never overwrites a
    human-set class; clears nothing."""
    applied = 0
    with tenant_session(society_id) as db:
        rows = db.execute(
            select(Asset).where(Asset.society_id == society_id, Asset.ppm_class.is_(None))
        ).scalars().all()
        for a in rows:
            s = classify(a.name, a.identifier)
            if s:
                a.ppm_class = s
                applied += 1
    return AutoClassifyResult(applied=applied)


@router.get("/societies/{society_id}/ppm/review", response_model=list[PpmAssetRow],
            dependencies=[Depends(require_exec_view)])
def ppm_review(
    society_id: UUID,
    cls: str | None = Query(None, description="filter to this ppm_class (tagged) or suggestion"),
    only: str = Query("all", pattern="^(all|tagged|suggested|unscoped)$"),
    limit: int = Query(200, le=1000),
) -> list[PpmAssetRow]:
    out: list[PpmAssetRow] = []
    with tenant_session(society_id) as db:
        tmap = {t.id: t.code for t in db.execute(
            select(AssetType).where(AssetType.society_id == society_id)).scalars()}
        lmap = {l.id: (l.name or l.code) for l in db.execute(
            select(Location).where(Location.society_id == society_id)).scalars()}
        rows = db.execute(
            select(Asset.id, Asset.name, Asset.identifier, Asset.type_id, Asset.location_id, Asset.ppm_class)
            .where(Asset.society_id == society_id)
        ).all()
        for aid, name, ident, type_id, loc_id, pcls in rows:
            sugg = classify(name, ident) if pcls is None else None
            if only == "tagged" and not pcls:
                continue
            if only == "suggested" and (pcls or not sugg):
                continue
            if only == "unscoped" and (pcls or sugg):
                continue
            if cls and pcls != cls and sugg != cls:
                continue
            out.append(PpmAssetRow(
                id=aid, name=name, identifier=ident, location=lmap.get(loc_id),
                discipline=tmap.get(type_id), ppm_class=pcls, suggested=sugg,
            ))
            if len(out) >= limit:
                break
    return out


@router.patch("/societies/{society_id}/assets/{asset_id}/ppm-class", response_model=PpmAssetRow,
              dependencies=[Depends(require_staff_assign)])
def set_ppm_class(society_id: UUID, asset_id: UUID, payload: SetPpmClass) -> PpmAssetRow:
    if payload.ppm_class is not None and payload.ppm_class not in BY_KEY:
        raise HTTPException(status_code=422, detail=f"unknown ppm_class '{payload.ppm_class}'")
    with tenant_session(society_id) as db:
        a = db.get(Asset, asset_id)
        if a is None or a.society_id != society_id:
            raise HTTPException(status_code=404, detail="asset not found")
        a.ppm_class = payload.ppm_class
        loc = db.get(Location, a.location_id)
        atype = db.get(AssetType, a.type_id)
        db.flush()
        return PpmAssetRow(
            id=a.id, name=a.name, identifier=a.identifier, location=_loc_label(loc),
            discipline=atype.code if atype else None,
            ppm_class=a.ppm_class, suggested=None,
        )


def _sections_of(db, template_id: UUID) -> list[PpmChecklistSection]:
    secs = db.execute(
        select(ChecklistSection).where(ChecklistSection.template_id == template_id)
        .order_by(ChecklistSection.display_order)
    ).scalars().all()
    out: list[PpmChecklistSection] = []
    for s in secs:
        tasks = db.execute(
            select(ChecklistTask.text).where(ChecklistTask.section_id == s.id, ChecklistTask.active.is_(True))
            .order_by(ChecklistTask.display_order)
        ).scalars().all()
        out.append(PpmChecklistSection(name=s.name, tasks=list(tasks)))
    return out


def _ensure_default_template(db, society_id: UUID) -> ChecklistTemplate:
    """Create the generic PM checklist as a real (editable) ChecklistTemplate if it doesn't exist."""
    tpl = db.execute(select(ChecklistTemplate).where(
        ChecklistTemplate.society_id == society_id,
        ChecklistTemplate.attrs[DEFAULT_MARKER].astext == "true")).scalars().first()
    if tpl is not None:
        return tpl
    tpl = ChecklistTemplate(
        society_id=society_id, name=GENERIC_PM["name"], kind="checklist", area="common_area",
        description="Generic preventive-maintenance checklist for PPM equipment.",
        attrs={"group": PPM_GROUP, "department": "MEP", "cadence": GENERIC_PM["cadence"], DEFAULT_MARKER: True},
    )
    db.add(tpl)
    db.flush()
    for si, sec in enumerate(GENERIC_PM["sections"]):
        s = ChecklistSection(society_id=society_id, template_id=tpl.id, name=sec["name"], display_order=si)
        db.add(s)
        db.flush()
        for ti, text in enumerate(sec["tasks"]):
            db.add(ChecklistTask(society_id=society_id, section_id=s.id, text=text, display_order=ti))
    db.flush()
    return tpl


@router.post("/societies/{society_id}/ppm/default-checklist", response_model=PpmChecklistOut,
             dependencies=[Depends(require_staff_assign)])
def ppm_default_checklist(society_id: UUID) -> PpmChecklistOut:
    """Create (idempotently) the shared generic PM checklist via the form builder and return it."""
    with tenant_session(society_id) as db:
        tpl = _ensure_default_template(db, society_id)
        db.flush()
        return PpmChecklistOut(
            ppm_class="*", template_id=tpl.id, name=tpl.name,
            cadence=str((tpl.attrs or {}).get("cadence", "quarterly")), is_default=True,
            sections=_sections_of(db, tpl.id),
        )


@router.get("/societies/{society_id}/ppm/checklist/{ppm_class}", response_model=PpmChecklistOut,
            dependencies=[Depends(require_exec_view)])
def ppm_checklist(society_id: UUID, ppm_class: str) -> PpmChecklistOut:
    """The PM checklist for a class — a class-specific template if one exists, else the generic one."""
    if ppm_class not in BY_KEY:
        raise HTTPException(status_code=404, detail=f"unknown ppm_class '{ppm_class}'")
    with tenant_session(society_id) as db:
        specific = db.execute(select(ChecklistTemplate).where(
            ChecklistTemplate.society_id == society_id,
            ChecklistTemplate.attrs["ppm_class"].astext == ppm_class)).scalars().first()
        tpl = specific or _ensure_default_template(db, society_id)
        db.flush()
        return PpmChecklistOut(
            ppm_class=ppm_class, template_id=tpl.id, name=tpl.name,
            cadence=str((tpl.attrs or {}).get("cadence", "quarterly")),
            is_default=specific is None, sections=_sections_of(db, tpl.id),
        )


@router.get("/societies/{society_id}/ppm/calendar", response_model=PpmCalendarOut,
            dependencies=[Depends(require_exec_view)])
def ppm_calendar(society_id: UUID, year: int | None = None) -> PpmCalendarOut:
    """The 52-week plan for every PPM-scoped asset — cadence-driven, smoothed, statutory-anchored."""
    from datetime import date
    yr = year or date.today().year
    with tenant_session(society_id) as db:
        recs = db.execute(
            select(Asset.id, Asset.name, Asset.identifier, Asset.ppm_class, Location)
            .join(Location, Location.id == Asset.location_id, isouter=True)
            .where(Asset.society_id == society_id, Asset.ppm_class.isnot(None))
        ).all()
        # overlay: what's already been done/verified this year
        done_map: dict[tuple[UUID, int], str] = {}
        for lg in db.execute(select(PpmServiceLog.asset_id, PpmServiceLog.week, PpmServiceLog.status)
                             .where(PpmServiceLog.society_id == society_id, PpmServiceLog.year == yr)).all():
            done_map[(lg[0], lg[1])] = "verified" if lg[2] == "verified" else "done"
        rows: list[PpmCalRow] = []
        for aid, name, ident, cls_key, loc in recs:
            cls = BY_KEY.get(cls_key)
            if cls is None:
                continue
            cells = plan_asset(str(aid), cls.levels, cls.system, cls.statutory)
            done = {wk: done_map[(aid, wk)] for wk in cells if (aid, wk) in done_map}
            rows.append(PpmCalRow(
                asset_id=aid, name=name or ident or "—", identifier=ident, location=_loc_label(loc),
                class_key=cls.key, class_label=cls.label, system=cls.system, statutory=cls.statutory,
                cells=cells, done=done,
            ))
    rows.sort(key=lambda r: (r.system, r.class_label, r.name))
    load = weekly_load([r.cells for r in rows])
    return PpmCalendarOut(
        year=yr, weeks=WEEKS, service_total=sum(load),
        statutory_assets=sum(1 for r in rows if r.statutory),
        weekly_load=load, rows=rows,
    )


# ── Execution loop: due → fill → log → verify ───────────────────────────────────
def _log_row(lg: PpmServiceLog, asset_name: str, cls_label: str) -> PpmLogRow:
    return PpmLogRow(
        id=lg.id, asset_id=lg.asset_id, asset_name=asset_name,
        class_key=lg.ppm_class, class_label=cls_label,
        year=lg.year, week=lg.week, level=lg.level, level_label=LEVEL_LABEL.get(lg.level, lg.level),
        status=lg.status, notes=lg.notes, items=[PpmItem(**it) for it in (lg.items or [])],
        performed_by=lg.performed_by, performed_by_role=lg.performed_by_role, performed_at=lg.performed_at,
        verified_by=lg.verified_by, verified_at=lg.verified_at, verify_note=lg.verify_note,
    )


@router.get("/societies/{society_id}/ppm/due", response_model=PpmDueOut,
            dependencies=[Depends(require_softservice_view)])
def ppm_due(society_id: UUID, year: int | None = None) -> PpmDueOut:
    """What needs doing now: services planned up to this week that aren't logged yet."""
    from datetime import date
    today = date.today()
    yr = year or today.year
    cur_week = min(WEEKS, max(1, today.isocalendar().week)) if yr == today.year else WEEKS
    with tenant_session(society_id) as db:
        recs = db.execute(
            select(Asset.id, Asset.name, Asset.identifier, Asset.ppm_class, Location)
            .join(Location, Location.id == Asset.location_id, isouter=True)
            .where(Asset.society_id == society_id, Asset.ppm_class.isnot(None))
        ).all()
        logged: dict[tuple[UUID, int], str] = {}
        for lg in db.execute(select(PpmServiceLog.asset_id, PpmServiceLog.week, PpmServiceLog.status)
                             .where(PpmServiceLog.society_id == society_id, PpmServiceLog.year == yr)).all():
            logged[(lg[0], lg[1])] = lg[2]
        pending = sum(1 for v in logged.values() if v == "done")
        due: list[PpmDueItem] = []
        overdue: list[PpmDueItem] = []
        for aid, name, ident, cls_key, loc in recs:
            cls = BY_KEY.get(cls_key)
            if cls is None:
                continue
            cells = plan_asset(str(aid), cls.levels, cls.system, cls.statutory)
            for wk, code in cells.items():
                if wk > cur_week or logged.get((aid, wk)) in ("done", "verified"):
                    continue
                item = PpmDueItem(
                    asset_id=aid, name=name or ident or "—", identifier=ident, location=_loc_label(loc),
                    class_key=cls.key, class_label=cls.label, level=code,
                    level_label=LEVEL_LABEL.get(code, code), week=wk,
                    status="due" if wk == cur_week else "overdue",
                )
                (due if wk == cur_week else overdue).append(item)
        overdue.sort(key=lambda x: x.week)
        due.sort(key=lambda x: (x.class_label, x.name))
    return PpmDueOut(year=yr, week=cur_week, due=due, overdue=overdue[:200], pending_verify=pending)


@router.post("/societies/{society_id}/ppm/complete", response_model=PpmLogRow)
def ppm_complete(society_id: UUID, payload: PpmCompleteIn,
                 principal: Principal = Depends(require_softservice_fill)) -> PpmLogRow:
    """Staff submits a filled checklist for a planned occurrence (asset×year×week×level)."""
    if payload.level not in LEVEL_LABEL:
        raise HTTPException(status_code=422, detail=f"unknown level '{payload.level}'")
    if not (1 <= payload.week <= WEEKS):
        raise HTTPException(status_code=422, detail="week out of range")
    with tenant_session(society_id) as db:
        a = db.get(Asset, payload.asset_id)
        if a is None or a.society_id != society_id or not a.ppm_class:
            raise HTTPException(status_code=404, detail="asset not in PPM scope")
        cls = BY_KEY.get(a.ppm_class)
        who, role = _who(principal)
        existing = db.execute(select(PpmServiceLog).where(
            PpmServiceLog.society_id == society_id, PpmServiceLog.asset_id == payload.asset_id,
            PpmServiceLog.year == payload.year, PpmServiceLog.week == payload.week,
            PpmServiceLog.level == payload.level)).scalars().first()
        if existing and existing.status in ("done", "verified"):
            raise HTTPException(status_code=409, detail="this service is already submitted")
        lg = existing or PpmServiceLog(
            society_id=society_id, asset_id=payload.asset_id, ppm_class=a.ppm_class,
            year=payload.year, week=payload.week, level=payload.level)
        lg.status = "done"
        lg.items = [it.model_dump() for it in payload.items]
        lg.notes = payload.notes
        lg.template_id = None
        lg.performed_by, lg.performed_by_role = who, role
        lg.performed_at = datetime.now(timezone.utc)
        lg.verified_by = lg.verified_at = lg.verify_note = None
        if existing is None:
            db.add(lg)
        db.flush()
        return _log_row(lg, a.name or a.identifier or "—", cls.label if cls else a.ppm_class)


@router.post("/societies/{society_id}/ppm/verify/{log_id}", response_model=PpmLogRow)
def ppm_verify(society_id: UUID, log_id: UUID, payload: PpmVerifyIn,
               principal: Principal = Depends(require_softservice_verify)) -> PpmLogRow:
    """FM/AFM verifies (or rejects) a submitted service — maker-checker."""
    with tenant_session(society_id) as db:
        lg = db.get(PpmServiceLog, log_id)
        if lg is None or lg.society_id != society_id:
            raise HTTPException(status_code=404, detail="log not found")
        who, role = _who(principal)
        lg.status = "verified" if payload.approve else "rejected"
        lg.verified_by, lg.verify_note = who, payload.note
        lg.verified_at = datetime.now(timezone.utc)
        a = db.get(Asset, lg.asset_id)
        cls = BY_KEY.get(lg.ppm_class)
        db.flush()
        return _log_row(lg, (a.name or a.identifier or "—") if a else "—", cls.label if cls else lg.ppm_class)


@router.get("/societies/{society_id}/ppm/log", response_model=list[PpmLogRow],
            dependencies=[Depends(require_softservice_view)])
def ppm_log(society_id: UUID, status: str | None = Query(None), limit: int = Query(100)) -> list[PpmLogRow]:
    """Recent executed services (filter by status: done | verified | rejected)."""
    with tenant_session(society_id) as db:
        q = select(PpmServiceLog).where(PpmServiceLog.society_id == society_id)
        if status:
            q = q.where(PpmServiceLog.status == status)
        logs = db.execute(q.order_by(PpmServiceLog.performed_at.desc()).limit(min(limit, 500))).scalars().all()
        aids = {lg.asset_id for lg in logs}
        amap: dict[UUID, str] = {}
        if aids:
            for aid, nm, idn in db.execute(
                    select(Asset.id, Asset.name, Asset.identifier).where(Asset.id.in_(aids))).all():
                amap[aid] = nm or idn or "—"
        return [_log_row(lg, amap.get(lg.asset_id, "—"),
                         BY_KEY[lg.ppm_class].label if lg.ppm_class in BY_KEY else lg.ppm_class)
                for lg in logs]
