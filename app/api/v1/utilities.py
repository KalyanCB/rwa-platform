"""Monthly Utilities Book — the FM/Accountant reconciliation wizard API.

Resident money: every write is role-gated (fill / charges / signoff), progress
is persisted at each step so the FM can resume, and the computed book (with live
formulas) is downloadable at any point, in-progress included. Nothing here
estimates — the engine is pure arithmetic on the four exports plus hand inputs.
"""

from __future__ import annotations

import datetime as _dt
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import select

from app.auth.deps import (
    get_principal, require_utilities_charges, require_utilities_fill,
    require_utilities_signoff, require_utilities_view,
)
from app.db.session import tenant_session
from app.models import (
    Society, UtilitiesComputed, UtilitiesManualReading, UtilitiesMeter,
    UtilitiesPeriod, UtilitiesSourceFile,
)
from app.models.utilities import DRAFT, LOCKED, MC_SIGNED
from app.services.utilities import orchestrator, store
from app.services.utilities.seed_meters import seed_utilities_meters

router = APIRouter()

_FILL_FIELDS = {
    "total_units", "metro_water_kl", "tanker_water_kl", "metro_water_bill",
    "tanker_water_bill", "water_late_fee", "eb_late_fee", "recon_gap",
    "recharge_excludes", "recharge_remarks", "balance_open_overrides", "occupancy_remarks",
    "recharge_cash_decisions",
}
_CHARGE_FIELDS = {"electricity_bill", "diesel_bill"}
_KINDS = {"eb", "dg", "balance", "recharge"}


def _period(db, society_id: UUID, pid: UUID) -> UtilitiesPeriod:
    p = db.get(UtilitiesPeriod, pid)
    if p is None or p.society_id != society_id:
        raise HTTPException(404, "period not found")
    return p


def _locked(p: UtilitiesPeriod) -> None:
    if p.status == LOCKED:
        raise HTTPException(409, "period is locked")


def _actor(principal) -> str | None:
    return getattr(principal, "person_id", None) and str(principal.person_id) or None


# ---------------------------------------------------------------------------
# Periods
# ---------------------------------------------------------------------------
class PeriodIn(BaseModel):
    period_month: _dt.date  # any day; normalised to the 1st


@router.get("/societies/{society_id}/utilities/periods",
            dependencies=[Depends(require_utilities_view)])
def list_periods(society_id: UUID) -> list[dict]:
    with tenant_session(society_id) as db:
        rows = db.execute(
            select(UtilitiesPeriod).where(UtilitiesPeriod.society_id == society_id)
            .order_by(UtilitiesPeriod.period_month.desc())
        ).scalars().all()
        out = []
        for p in rows:
            files = db.execute(
                select(UtilitiesSourceFile.kind)
                .where(UtilitiesSourceFile.period_id == p.id)
            ).scalars().all()
            out.append({
                "id": str(p.id), "period_month": p.period_month.isoformat(),
                "status": p.status, "files": sorted(set(files)),
                "finalized_at": p.finalized_at.isoformat() if p.finalized_at else None,
            })
        return out


@router.post("/societies/{society_id}/utilities/periods", status_code=201,
             dependencies=[Depends(require_utilities_fill)])
def create_period(society_id: UUID, payload: PeriodIn,
                  principal=Depends(get_principal)) -> dict:
    month = payload.period_month.replace(day=1)
    with tenant_session(society_id) as db:
        existing = db.scalar(
            select(UtilitiesPeriod).where(
                UtilitiesPeriod.society_id == society_id,
                UtilitiesPeriod.period_month == month)
        )
        if existing is not None:
            raise HTTPException(409, "period already exists")
        # seed the hand-read meter catalog on first use
        if not db.scalar(select(UtilitiesMeter.id)
                         .where(UtilitiesMeter.society_id == society_id).limit(1)):
            seed_utilities_meters(db, society_id)
        p = UtilitiesPeriod(society_id=society_id, period_month=month, status=DRAFT,
                            inputs={}, progress={}, created_by=_actor(principal))
        db.add(p)
        db.flush()
        return {"id": str(p.id), "period_month": month.isoformat(), "status": p.status}


@router.get("/societies/{society_id}/utilities/periods/{pid}",
            dependencies=[Depends(require_utilities_view)])
def get_period(society_id: UUID, pid: UUID) -> dict:
    with tenant_session(society_id) as db:
        p = _period(db, society_id, pid)
        files = [
            {"kind": f.kind, "original_name": f.original_name, "parsed_ok": f.parsed_ok,
             "meter_count": f.meter_count, "attrs": f.attrs}
            for f in db.execute(
                select(UtilitiesSourceFile).where(UtilitiesSourceFile.period_id == pid)
            ).scalars()
        ]
        readings = [
            {"meter_code": r.meter_code, "group": r.group,
             "this": float(r.reading_this) if r.reading_this is not None else None,
             "next": float(r.reading_next) if r.reading_next is not None else None}
            for r in db.execute(
                select(UtilitiesManualReading).where(UtilitiesManualReading.period_id == pid)
            ).scalars()
        ]
        return {
            "id": str(p.id), "period_month": p.period_month.isoformat(),
            "status": p.status, "inputs": p.inputs, "progress": p.progress,
            "files": files, "readings": readings,
            "cash_recharges": (p.attrs or {}).get("cash_recharges", {}),
            "has_data": bool(files),
        }


# ---------------------------------------------------------------------------
# Meter catalog
# ---------------------------------------------------------------------------
@router.get("/societies/{society_id}/utilities/meters",
            dependencies=[Depends(require_utilities_view)])
def list_meters(society_id: UUID) -> list[dict]:
    with tenant_session(society_id) as db:
        rows = db.execute(
            select(UtilitiesMeter).where(UtilitiesMeter.society_id == society_id,
                                         UtilitiesMeter.active.is_(True))
            .order_by(UtilitiesMeter.group, UtilitiesMeter.display_order)
        ).scalars().all()
        return [{"code": m.code, "group": m.group, "section": m.section,
                 "label": m.label, "x1000": m.x1000, "order": m.display_order}
                for m in rows]


@router.post("/societies/{society_id}/utilities/meters/seed",
             dependencies=[Depends(require_utilities_fill)])
def seed_meters(society_id: UUID) -> dict:
    with tenant_session(society_id) as db:
        n = seed_utilities_meters(db, society_id)
        return {"seeded": n}


# ---------------------------------------------------------------------------
# File upload + ingest
# ---------------------------------------------------------------------------
@router.post("/societies/{society_id}/utilities/periods/{pid}/files",
             status_code=201, dependencies=[Depends(require_utilities_fill)])
async def upload_file(society_id: UUID, pid: UUID, kind: str = Form(...),
                      file: UploadFile = File(...),
                      principal=Depends(get_principal)) -> dict:
    kind = (kind or "").lower().strip()
    if kind not in _KINDS:
        raise HTTPException(422, f"kind must be one of {sorted(_KINDS)}")
    raw = await file.read()
    if not raw:
        raise HTTPException(422, "empty file")
    name = file.filename or ""
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ("pdf" if kind == "recharge" else "xls")
    try:
        key = store.save_blob(society_id, raw, ext)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    with tenant_session(society_id) as db:
        p = _period(db, society_id, pid)
        _locked(p)
        row = db.scalar(select(UtilitiesSourceFile).where(
            UtilitiesSourceFile.period_id == pid, UtilitiesSourceFile.kind == kind))
        if row is None:
            row = UtilitiesSourceFile(society_id=society_id, period_id=pid, kind=kind)
            db.add(row)
        row.storage_key, row.original_name = key, name
        row.parsed_ok, row.uploaded_by = False, _actor(principal)
        db.flush()
        kinds = set(db.execute(
            select(UtilitiesSourceFile.kind).where(UtilitiesSourceFile.period_id == pid)
        ).scalars())
        summary = None
        if kinds >= _KINDS:
            summary = _run_ingest(db, p)
        return {"kind": kind, "stored": True, "all_present": kinds >= _KINDS,
                "ingest": summary}


def _run_ingest(db, p: UtilitiesPeriod) -> dict:
    files = {f.kind: f for f in db.execute(
        select(UtilitiesSourceFile).where(UtilitiesSourceFile.period_id == p.id)
    ).scalars()}
    blobs = {k: store.read_blob(p.society_id, files[k].storage_key) for k in _KINDS}
    summary = orchestrator.ingest_files(
        db, p, eb_bytes=blobs["eb"], dg_bytes=blobs["dg"],
        balance_bytes=blobs["balance"], recharge_bytes=blobs["recharge"])
    for k, f in files.items():
        f.parsed_ok = True
        if k in ("eb", "dg", "balance"):
            f.meter_count = summary.get(f"{ 'eb' if k=='eb' else 'dg' if k=='dg' else 'balance'}_meters")
        elif k == "recharge":
            f.meter_count = summary.get("recharge_flats")
        f.attrs = {"warnings": summary.get("warnings", [])}
    p.progress = {**(p.progress or {}), "ingested": True}
    db.flush()
    return summary


@router.post("/societies/{society_id}/utilities/periods/{pid}/ingest",
             dependencies=[Depends(require_utilities_fill)])
def reingest(society_id: UUID, pid: UUID) -> dict:
    with tenant_session(society_id) as db:
        p = _period(db, society_id, pid)
        _locked(p)
        kinds = set(db.execute(
            select(UtilitiesSourceFile.kind).where(UtilitiesSourceFile.period_id == pid)
        ).scalars())
        if kinds < _KINDS:
            raise HTTPException(409, f"missing files: {sorted(_KINDS - kinds)}")
        return _run_ingest(db, p)


# ---------------------------------------------------------------------------
# Inputs / readings / remarks
# ---------------------------------------------------------------------------
class InputsIn(BaseModel):
    values: dict


@router.put("/societies/{society_id}/utilities/periods/{pid}/inputs",
            dependencies=[Depends(require_utilities_fill)])
def put_inputs(society_id: UUID, pid: UUID, payload: InputsIn) -> dict:
    bad = set(payload.values) - _FILL_FIELDS
    if bad:
        raise HTTPException(422, f"not fill fields: {sorted(bad)}")
    with tenant_session(society_id) as db:
        p = _period(db, society_id, pid)
        _locked(p)
        p.inputs = {**(p.inputs or {}), **payload.values}
        db.flush()
        return {"ok": True, "inputs": p.inputs}


@router.put("/societies/{society_id}/utilities/periods/{pid}/charges",
            dependencies=[Depends(require_utilities_charges)])
def put_charges(society_id: UUID, pid: UUID, payload: InputsIn) -> dict:
    bad = set(payload.values) - _CHARGE_FIELDS
    if bad:
        raise HTTPException(422, f"not charge fields: {sorted(bad)}")
    with tenant_session(society_id) as db:
        p = _period(db, society_id, pid)
        _locked(p)
        p.inputs = {**(p.inputs or {}), **payload.values}
        db.flush()
        return {"ok": True}


class ReadingRow(BaseModel):
    meter_code: str
    this: float | None = None
    next: float | None = None


class ReadingsIn(BaseModel):
    group: str  # common | vendor | solar
    rows: list[ReadingRow]


@router.put("/societies/{society_id}/utilities/periods/{pid}/readings",
            dependencies=[Depends(require_utilities_fill)])
def put_readings(society_id: UUID, pid: UUID, payload: ReadingsIn,
                 principal=Depends(get_principal)) -> dict:
    if payload.group not in ("common", "vendor", "solar"):
        raise HTTPException(422, "group must be common|vendor|solar")
    with tenant_session(society_id) as db:
        p = _period(db, society_id, pid)
        _locked(p)
        existing = {r.meter_code: r for r in db.execute(
            select(UtilitiesManualReading).where(
                UtilitiesManualReading.period_id == pid,
                UtilitiesManualReading.group == payload.group)
        ).scalars()}
        for row in payload.rows:
            cons = (None if row.this is None or row.next is None else row.next - row.this)
            r = existing.get(row.meter_code)
            if r is None:
                db.add(UtilitiesManualReading(
                    society_id=society_id, period_id=pid, meter_code=row.meter_code,
                    group=payload.group, reading_this=row.this, reading_next=row.next,
                    consumption=cons, entered_by=_actor(principal)))
            else:
                r.reading_this, r.reading_next, r.consumption = row.this, row.next, cons
        db.flush()
        return {"ok": True, "count": len(payload.rows)}


# ---------------------------------------------------------------------------
# Preview / export / finalize
# ---------------------------------------------------------------------------
@router.get("/societies/{society_id}/utilities/periods/{pid}/preview",
            dependencies=[Depends(require_utilities_view)])
def preview(society_id: UUID, pid: UUID) -> dict:
    with tenant_session(society_id) as db:
        p = _period(db, society_id, pid)
        res = orchestrator.build_result(db, p)
        return orchestrator.result_to_dict(res)


@router.get("/societies/{society_id}/utilities/periods/{pid}/export.xlsx",
            dependencies=[Depends(require_utilities_view)])
def export_book(society_id: UUID, pid: UUID) -> StreamingResponse:
    with tenant_session(society_id) as db:
        p = _period(db, society_id, pid)
        soc = db.scalar(select(Society).where(Society.id == society_id))
        data = orchestrator.export_xlsx(db, p, society_name=soc.name if soc else "Society")
        mono = p.period_month.strftime("%B-%Y")
        tag = "" if p.status in (MC_SIGNED, LOCKED) else "DRAFT-"
        fname = f"Utilities-Book-{tag}{mono}.xlsx"
    return StreamingResponse(
        iter([data]),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


class FinalizeIn(BaseModel):
    note: str | None = None
    override: bool = False


@router.post("/societies/{society_id}/utilities/periods/{pid}/finalize",
             dependencies=[Depends(require_utilities_signoff)])
def finalize(society_id: UUID, pid: UUID, payload: FinalizeIn,
             principal=Depends(get_principal)) -> dict:
    with tenant_session(society_id) as db:
        p = _period(db, society_id, pid)
        if p.status == LOCKED:
            raise HTTPException(409, "already locked")
        res = orchestrator.build_result(db, p)
        cc = res.crosschecks
        failing = [k for k, v in cc.items() if not v.get("ok")]
        if failing and not payload.override:
            raise HTTPException(409, {
                "detail": "cross-checks failing; pass override with a note to finalize anyway",
                "failing": failing,
                "crosschecks": cc,
            })
        snap = orchestrator.result_to_dict(res)
        comp = db.scalar(select(UtilitiesComputed)
                         .where(UtilitiesComputed.period_id == pid))
        if comp is None:
            comp = UtilitiesComputed(society_id=society_id, period_id=pid)
            db.add(comp)
        comp.snapshot = snap
        p.status = LOCKED
        p.finalized_by = _actor(principal)
        p.finalized_at = _dt.datetime.now(_dt.timezone.utc)
        p.attrs = {**(p.attrs or {}),
                   "finalize_note": payload.note, "override": payload.override,
                   "failing_at_finalize": failing}
        db.flush()
        return {"ok": True, "status": p.status, "failing": failing}
