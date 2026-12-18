"""PPM scope + classification endpoints.

Reuses the existing asset register — the only new primitive is `assets.ppm_class`. These
endpoints let an operator see what's in PPM scope, auto-fill the class from the shared
taxonomy, and confirm/override per asset. Reads: exec view. Writes: staff-assign (FM/mgmt).
"""
from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select

from app.auth.deps import require_exec_view, require_staff_assign
from app.db.session import tenant_session
from app.models.assets import Asset, AssetType
from app.models.locations import Location
from app.models.softservices import ChecklistSection, ChecklistTask, ChecklistTemplate
from app.ppm.calendar import WEEKS, plan_asset, weekly_load
from app.ppm.checklists import DEFAULT_MARKER, GENERIC_PM, PPM_GROUP
from app.ppm.taxonomy import BY_KEY, CLASSES, classify
from app.schemas.ppm import (
    AutoClassifyResult, PpmAssetRow, PpmCalendarOut, PpmCalRow, PpmChecklistOut,
    PpmChecklistSection, PpmClassRow, PpmScopeOut, SetPpmClass,
)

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
        rows: list[PpmCalRow] = []
        for aid, name, ident, cls_key, loc in recs:
            cls = BY_KEY.get(cls_key)
            if cls is None:
                continue
            cells = plan_asset(str(aid), cls.levels, cls.system, cls.statutory)
            rows.append(PpmCalRow(
                asset_id=aid, name=name or ident or "—", identifier=ident, location=_loc_label(loc),
                class_key=cls.key, class_label=cls.label, system=cls.system, statutory=cls.statutory,
                cells=cells,
            ))
    rows.sort(key=lambda r: (r.system, r.class_label, r.name))
    load = weekly_load([r.cells for r in rows])
    return PpmCalendarOut(
        year=yr, weeks=WEEKS, service_total=sum(load),
        statutory_assets=sum(1 for r in rows if r.statutory),
        weekly_load=load, rows=rows,
    )
