"""Diesel Receipts — the fuel-intake slip that feeds the Electricity dashboard's 'Received'.

Mirrors the water tanker Delivery Receipt: each receipt is one append-a-row reading on the
'Diesel Receipts' template (group 'Electricity Readings', item ele_role='diesel_received',
unit L). Creating a receipt stamps a sequential receipt number (DSL-YYYY-0001) and the
verified-by/on metadata, then a printable acknowledgement slip is served per receipt.
"""
from __future__ import annotations

from datetime import datetime
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select

from app.auth.deps import require_diesel_receipt, require_electricity_view
from app.db.session import tenant_session
from app.models import Reading, ReadingLog, ReadingTemplate, ReadingTemplateItem, Society
from app.schemas.electricity import DieselReceiptCreated, DieselReceiptIn, DieselReceiptOut

router = APIRouter()
_IST = ZoneInfo("Asia/Kolkata")
GROUP = "Electricity Readings"


def _diesel_item(db, society_id: UUID) -> ReadingTemplateItem:
    """The single diesel_received item on the Diesel Receipts template (404 if not configured)."""
    tpl_ids = db.execute(select(ReadingTemplate.id).where(
        ReadingTemplate.society_id == society_id,
        ReadingTemplate.attrs["group"].astext == GROUP,
        ReadingTemplate.attrs["form"].astext == "diesel_receipt",
    )).scalars().all()
    if tpl_ids:
        it = db.scalar(select(ReadingTemplateItem).where(
            ReadingTemplateItem.template_id.in_(tpl_ids),
            ReadingTemplateItem.attrs["ele_role"].astext == "diesel_received",
        ))
        if it is not None:
            return it
    raise HTTPException(status_code=404, detail="Diesel Receipts form is not configured for this society")


def _next_receipt_no(db) -> str:
    """Sequential diesel receipt number per society per IST year: DSL-YYYY-0001."""
    prefix = f"DSL-{datetime.now(_IST).year}-"
    n = db.scalar(
        select(func.count()).select_from(Reading)
        .where(Reading.attrs["receipt_no"].astext.like(f"{prefix}%"))
    ) or 0
    return f"{prefix}{n + 1:04d}"


@router.post("/societies/{society_id}/electricity/diesel-receipts", response_model=DieselReceiptCreated,
             status_code=201, dependencies=[Depends(require_diesel_receipt)])
def create_diesel_receipt(society_id: UUID, payload: DieselReceiptIn) -> DieselReceiptCreated:
    if payload.quantity_l is None or payload.quantity_l <= 0:
        raise HTTPException(status_code=422, detail="quantity (L) must be greater than 0")
    with tenant_session(society_id) as db:
        it = _diesel_item(db, society_id)
        log = ReadingLog(
            society_id=society_id, template_id=it.template_id, taken_at=payload.received_at,
            reader=payload.reader, status="final",
            notes=(f"Diesel receipt — {payload.supplier}" if payload.supplier else "Diesel receipt"),
        )
        db.add(log)
        db.flush()
        attrs = {
            "source_type": "diesel",
            "supplier": payload.supplier,
            "invoice_no": payload.invoice_no,
            "vehicle_no": payload.vehicle_no,
            "rate": payload.rate,
            "amount": payload.amount,
            "verified_by": payload.verified_by,
            "verified_at": datetime.now(_IST).isoformat(),
            "receipt_no": _next_receipt_no(db),
        }
        r = Reading(
            society_id=society_id, log_id=log.id, template_item_id=it.id,
            asset_id=it.asset_id, location_id=it.location_id, metric=it.metric, unit=it.unit,
            value=payload.quantity_l, taken_at=payload.received_at, source="manual",
            reader=payload.reader, notes=None, attrs=attrs,
        )
        db.add(r)
        db.flush()
        return DieselReceiptCreated(reading_id=r.id, receipt_no=attrs["receipt_no"])


@router.get("/societies/{society_id}/electricity/diesel-receipts/{reading_id}/receipt",
            response_model=DieselReceiptOut, dependencies=[Depends(require_electricity_view)])
def diesel_receipt(society_id: UUID, reading_id: UUID) -> DieselReceiptOut:
    with tenant_session(society_id) as db:
        r = db.get(Reading, reading_id)
        if r is None:
            raise HTTPException(status_code=404, detail="receipt not found")
        attrs = r.attrs or {}
        if attrs.get("source_type") != "diesel" or not attrs.get("receipt_no"):
            raise HTTPException(status_code=409, detail="not a diesel receipt")
        soc = db.scalar(select(Society).where(Society.id == society_id))
        return DieselReceiptOut(
            reading_id=r.id, receipt_no=attrs["receipt_no"], society_name=soc.name if soc else "",
            received_at=r.taken_at, supplier=attrs.get("supplier"),
            quantity_l=(float(r.value) if r.value is not None else None),
            invoice_no=attrs.get("invoice_no"), vehicle_no=attrs.get("vehicle_no"),
            rate=attrs.get("rate"), amount=attrs.get("amount"),
            verified_by=attrs.get("verified_by"), verified_at=attrs.get("verified_at"),
        )
