"""Payments & Procurement — configurable workflow engine API.

Config (MC-managed): workflow definitions + stages. Operate: raise a request, act on its
current stage; the engine walks the amount-applicable stages and audits every action.
Flows are seed data (seed-defaults), not hardcoded. See docs/payments_procurement_spec.md.
"""
import re
from datetime import datetime
from decimal import Decimal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select

from app.auth.deps import Principal, get_principal, require_finance_manage, require_finance_use, require_softservice_view
from app.db.session import tenant_session
from app.models import Membership, PaymentRequest, PaymentRequestEvent, Person, WorkflowDefinition, WorkflowStage
from app.schemas.finance import (
    PaymentEventOut,
    PaymentRequestCreate,
    PaymentRequestOut,
    StageActionIn,
    WorkflowDefinitionIn,
    WorkflowDefinitionOut,
    WorkflowStageIn,
    WorkflowStageOut,
)

router = APIRouter()
_IST = ZoneInfo("Asia/Kolkata")


# ── Seed defaults (the 7 Lansum flows as data) ──────────────────────────────────────────
PETTY = 1000
OVER_PETTY = 1000.01  # chain stages apply strictly above the petty threshold
_SIGN2 = "ANY2_OF:T,GS,P"

DEFAULTS: list[dict] = [
    {"code": "regular_invoice", "name": "Regular Invoice (contract / AMC)", "category": "payment",
     "notes": "Monthly/periodic vendor invoices against a running contract or AMC",
     "stages": [
        ("raise", "Vendor raises invoice", "Vendor", "raise", None, None, None),
        ("verify_attendance", "CRM verifies attendance", "CRM", "verify_attendance", None, None, None),
        ("voucher", "Accountant prepares voucher", "Accountant", "prepare_voucher", None, None, None),
        ("approve", "Corresponding MC approves", "MC", "approve", None, None, None),
        ("cheque", "Accountant prepares cheque", "Accountant", "prepare_cheque", None, None, None),
        ("sign", "MC signs cheque", "MC", "sign", _SIGN2, None, None),
        ("disburse", "Vendor collects", "Accountant", "disburse", None, None, None),
     ]},
    {"code": "material", "name": "Material purchase", "category": "payment", "petty": PETTY,
     "notes": "Buying materials/consumables/spares (indent → quotes → purchase)",
     "stages": [
        ("pay_direct", "CRM/Accountant pay off (petty cash)", "CRM", "pay_direct", None, None, PETTY),
        ("raise", "FM/AFM raises indent", "FM", "raise", None, OVER_PETTY, None),
        ("quotes", "CRM gathers quotes → MC", "CRM", "gather_quotes", None, OVER_PETTY, None),
        ("approve", "Corresponding MC approves", "MC", "approve", None, OVER_PETTY, None),
        ("voucher", "Accountant prepares voucher", "Accountant", "prepare_voucher", None, OVER_PETTY, None),
        ("cheque", "Accountant prepares cheque", "Accountant", "prepare_cheque", None, OVER_PETTY, None),
        ("sign", "MC signs cheque", "MC", "sign", _SIGN2, OVER_PETTY, None),
        ("disburse", "Vendor collects", "Accountant", "disburse", None, OVER_PETTY, None),
     ]},
    {"code": "repair", "name": "Repair", "category": "payment", "petty": PETTY,
     "notes": "One-off breakdown or fix — a specific thing stopped working",
     "stages": [
        ("pay_direct", "CRM/Accountant pay off (petty cash)", "CRM", "pay_direct", None, None, PETTY),
        ("raise", "FM/AFM raises request", "FM", "raise", None, OVER_PETTY, None),
        ("quotes", "CRM gathers quotes → MC", "CRM", "gather_quotes", None, OVER_PETTY, None),
        ("approve", "Corresponding MC approves", "MC", "approve", None, OVER_PETTY, None),
        ("adv_voucher", "Advance — voucher", "Accountant", "prepare_voucher", None, OVER_PETTY, None),
        ("adv_cheque", "Advance — cheque", "Accountant", "prepare_cheque", None, OVER_PETTY, None),
        ("adv_sign", "Advance — MC signs", "MC", "sign", _SIGN2, OVER_PETTY, None),
        ("work_order", "CRM prepares Work Order", "CRM", "work_order", None, OVER_PETTY, None),
        ("execute", "Vendor executes work", "Vendor", "acknowledge", None, OVER_PETTY, None),
        ("verify_work", "FM verifies work", "FM", "verify_work", None, OVER_PETTY, None),
        ("verify_attendance", "CRM verifies attendance", "CRM", "verify_attendance", None, OVER_PETTY, None),
        ("final_voucher", "Final — voucher", "Accountant", "prepare_voucher", None, OVER_PETTY, None),
        ("final_approve", "Final — MC approves", "MC", "approve", None, OVER_PETTY, None),
        ("final_cheque", "Final — cheque", "Accountant", "prepare_cheque", None, OVER_PETTY, None),
        ("final_sign", "Final — MC signs", "MC", "sign", _SIGN2, OVER_PETTY, None),
        ("disburse", "Vendor collects", "Accountant", "disburse", None, OVER_PETTY, None),
     ]},
    {"code": "project", "name": "Project work", "category": "payment", "petty": PETTY,
     "notes": "Annual maintenance & civil works — planned jobs, not a breakdown",
     "stages": [  # same shape as repair
        ("pay_direct", "CRM/Accountant pay off (petty cash)", "CRM", "pay_direct", None, None, PETTY),
        ("raise", "FM/AFM raises request", "FM", "raise", None, OVER_PETTY, None),
        ("quotes", "CRM gathers quotes → MC", "CRM", "gather_quotes", None, OVER_PETTY, None),
        ("approve", "Corresponding MC approves", "MC", "approve", None, OVER_PETTY, None),
        ("adv_voucher", "Advance — voucher", "Accountant", "prepare_voucher", None, OVER_PETTY, None),
        ("adv_cheque", "Advance — cheque", "Accountant", "prepare_cheque", None, OVER_PETTY, None),
        ("adv_sign", "Advance — MC signs", "MC", "sign", _SIGN2, OVER_PETTY, None),
        ("work_order", "CRM prepares Work Order", "CRM", "work_order", None, OVER_PETTY, None),
        ("execute", "Vendor executes work", "Vendor", "acknowledge", None, OVER_PETTY, None),
        ("verify_work", "FM verifies work", "FM", "verify_work", None, OVER_PETTY, None),
        ("verify_attendance", "CRM verifies attendance", "CRM", "verify_attendance", None, OVER_PETTY, None),
        ("final_voucher", "Final — voucher", "Accountant", "prepare_voucher", None, OVER_PETTY, None),
        ("final_approve", "Final — MC approves", "MC", "approve", None, OVER_PETTY, None),
        ("final_cheque", "Final — cheque", "Accountant", "prepare_cheque", None, OVER_PETTY, None),
        ("final_sign", "Final — MC signs", "MC", "sign", _SIGN2, OVER_PETTY, None),
        ("disburse", "Vendor collects", "Accountant", "disburse", None, OVER_PETTY, None),
     ]},
    {"code": "statutory", "name": "Govt / statutory (GST, IT, TDS)", "category": "statutory",
     "notes": "Government dues — Accountant raises, MC signs the cheque (2 of 3)",
     "stages": [
        ("raise", "Accountant raises", "Accountant", "raise", None, None, None),
        ("sign", "MC signs cheque", "MC", "sign", _SIGN2, None, None),
        ("disburse", "Paid", "Accountant", "disburse", None, None, None),
     ]},
    {"code": "contract_renewal", "name": "Contract / Rental / AMC renewal", "category": "agreement",
     "notes": "Renewing/signing an agreement — FM/CRM quotes → MC approves → GS signs",
     "stages": [
        ("quotes", "FM/CRM gathers quotes → MC", "CRM", "gather_quotes", None, None, None),
        ("approve", "MC approval", "MC", "approve", None, None, None),
        ("sign", "GS signs agreement", "GS", "sign", "ALL:GS", None, None),
     ]},
]


# ── helpers ──────────────────────────────────────────────────────────────────
def _ist_now() -> datetime:
    return datetime.now(_IST)


def _stage_out(s: WorkflowStage) -> WorkflowStageOut:
    return WorkflowStageOut(
        id=s.id, seq=s.seq, code=s.code, name=s.name, actor_role=s.actor_role, action=s.action,
        signatory_rule=s.signatory_rule,
        amount_min=float(s.amount_min) if s.amount_min is not None else None,
        amount_max=float(s.amount_max) if s.amount_max is not None else None,
        optional=s.optional,
    )


def _applicable(stages: list[WorkflowStage], amount: Decimal | None) -> list[WorkflowStage]:
    out = []
    for s in sorted(stages, key=lambda x: x.seq):
        if amount is not None:
            if s.amount_min is not None and amount < s.amount_min:
                continue
            if s.amount_max is not None and amount > s.amount_max:
                continue
        out.append(s)
    return out


def _signatures_ok(rule: str | None, signatories: list[str]) -> bool:
    if not rule or ":" not in rule:
        return True
    left, right = rule.split(":", 1)
    offices = {o.strip() for o in right.split(",") if o.strip()}
    chosen = {s.strip() for s in signatories}
    matched = chosen & offices
    if left.startswith("ALL"):
        return offices <= chosen
    m = re.search(r"ANY(\d+)_OF", left)
    return len(matched) >= (int(m.group(1)) if m else 1)


def _authorized(principal: Principal, actor_role: str) -> bool:
    if principal.kind == "platform_admin" or principal.tier == "committee":
        return True
    if actor_role in ("MC", "GS", "T", "P"):
        return False  # signatory/approver stages: committee only
    if actor_role in ("Vendor", "System", ""):
        return True   # externally-performed steps recorded by whoever is operating
    return (principal.role or "") == actor_role


def _def_out(d: WorkflowDefinition, stages: list[WorkflowStage]) -> WorkflowDefinitionOut:
    return WorkflowDefinitionOut(
        id=d.id, code=d.code, name=d.name, category=d.category,
        petty_cash_threshold=float(d.petty_cash_threshold) if d.petty_cash_threshold is not None else None,
        display_order=d.display_order, active=d.active, notes=d.notes,
        stages=[_stage_out(s) for s in sorted(stages, key=lambda x: x.seq)],
    )


def _load_stages(db, workflow_ids: list[UUID]) -> dict[UUID, list[WorkflowStage]]:
    if not workflow_ids:
        return {}
    rows = db.execute(select(WorkflowStage).where(WorkflowStage.workflow_id.in_(workflow_ids))).scalars().all()
    out: dict[UUID, list[WorkflowStage]] = {}
    for s in rows:
        out.setdefault(s.workflow_id, []).append(s)
    return out


# ── Signatory offices → committee office-bearers (read from the members we already have) ──
# Cheque signatories are abstract office codes on the workflow (T/GS/P). The holders are the
# committee members whose designation matches — no separate office table, GS == Secretary.
_OFFICE_ROLES: dict[str, tuple[str, ...]] = {
    "P": ("president",),
    "GS": ("secretary", "general secretary", "gen secretary"),
    "T": ("treasurer",),
    "VP": ("vice president",),
    "JS": ("joint secretary",),
}


def _office_holders(db) -> dict[str, str]:
    """Map each signatory office code → the active committee member's name holding it."""
    rows = db.execute(
        select(Membership.role, Person.display_name)
        .join(Person, Person.id == Membership.person_id)
        .where(Membership.tier == "committee", Membership.status == "active")
    ).all()
    by_role: dict[str, str] = {}
    for role, name in rows:
        if role:
            by_role.setdefault(role.strip().lower(), name)
    holders: dict[str, str] = {}
    for code, aliases in _OFFICE_ROLES.items():
        for a in aliases:
            if a in by_role:
                holders[code] = by_role[a]
                break
    return holders


def _name_signatories(codes: list[str], holders: dict[str, str]) -> list[str]:
    """Record each signed office as 'CODE · Name' when the office-bearer is on file."""
    out = []
    for c in codes:
        c = c.strip()
        if not c:
            continue
        out.append(f"{c} · {holders[c]}" if c in holders else c)
    return out


# ── Config: workflow definitions ────────────────────────────────────────────
@router.get("/societies/{society_id}/payment-workflows", response_model=list[WorkflowDefinitionOut],
            dependencies=[Depends(require_softservice_view)])
def list_workflows(society_id: UUID) -> list[WorkflowDefinitionOut]:
    with tenant_session(society_id) as db:
        defs = db.execute(
            select(WorkflowDefinition).order_by(WorkflowDefinition.display_order.asc(), WorkflowDefinition.code.asc())
        ).scalars().all()
        stages = _load_stages(db, [d.id for d in defs])
        return [_def_out(d, stages.get(d.id, [])) for d in defs]


@router.post("/societies/{society_id}/payment-workflows/seed-defaults", response_model=list[WorkflowDefinitionOut],
             dependencies=[Depends(require_finance_manage)])
def seed_defaults(society_id: UUID) -> list[WorkflowDefinitionOut]:
    """Create the default Lansum flows for any code not already present (idempotent)."""
    with tenant_session(society_id) as db:
        existing = {c for (c,) in db.execute(select(WorkflowDefinition.code)).all()}
        for order, spec in enumerate(DEFAULTS):
            if spec["code"] in existing:
                continue
            d = WorkflowDefinition(
                society_id=society_id, code=spec["code"], name=spec["name"], category=spec["category"],
                petty_cash_threshold=Decimal(str(spec["petty"])) if spec.get("petty") else None, display_order=order,
                notes=spec.get("notes"),
            )
            db.add(d)
            db.flush()
            for seq, (code, name, role, action, rule, amin, amax) in enumerate(spec["stages"]):
                db.add(WorkflowStage(
                    society_id=society_id, workflow_id=d.id, seq=seq, code=code, name=name,
                    actor_role=role, action=action, signatory_rule=rule,
                    amount_min=Decimal(str(amin)) if amin is not None else None,
                    amount_max=Decimal(str(amax)) if amax is not None else None,
                ))
        db.flush()
        defs = db.execute(
            select(WorkflowDefinition).order_by(WorkflowDefinition.display_order.asc(), WorkflowDefinition.code.asc())
        ).scalars().all()
        stages = _load_stages(db, [d.id for d in defs])
        return [_def_out(d, stages.get(d.id, [])) for d in defs]


@router.put("/societies/{society_id}/payment-workflows", response_model=WorkflowDefinitionOut,
            dependencies=[Depends(require_finance_manage)])
def upsert_workflow(society_id: UUID, body: WorkflowDefinitionIn) -> WorkflowDefinitionOut:
    """Create/update a workflow by code. If `stages` is provided it replaces the stage list."""
    code = body.code.strip()
    if not code:
        raise HTTPException(status_code=422, detail="code is required")
    with tenant_session(society_id) as db:
        d = db.execute(select(WorkflowDefinition).where(WorkflowDefinition.code == code)).scalar_one_or_none()
        if d is None:
            d = WorkflowDefinition(society_id=society_id, code=code)
            db.add(d)
        d.name = body.name
        d.category = body.category
        d.petty_cash_threshold = Decimal(str(body.petty_cash_threshold)) if body.petty_cash_threshold is not None else None
        d.display_order = body.display_order
        d.active = body.active
        d.notes = body.notes
        db.flush()
        if body.stages is not None:
            db.execute(WorkflowStage.__table__.delete().where(WorkflowStage.workflow_id == d.id))
            for seq, st in enumerate(body.stages):
                db.add(WorkflowStage(
                    society_id=society_id, workflow_id=d.id, seq=seq, code=st.code or f"s{seq}", name=st.name,
                    actor_role=st.actor_role, action=st.action, signatory_rule=st.signatory_rule,
                    amount_min=Decimal(str(st.amount_min)) if st.amount_min is not None else None,
                    amount_max=Decimal(str(st.amount_max)) if st.amount_max is not None else None,
                    optional=st.optional,
                ))
        db.flush()
        stages = db.execute(select(WorkflowStage).where(WorkflowStage.workflow_id == d.id)).scalars().all()
        return _def_out(d, stages)


@router.delete("/societies/{society_id}/payment-workflows/{code}", status_code=204,
               dependencies=[Depends(require_finance_manage)])
def delete_workflow(society_id: UUID, code: str) -> None:
    with tenant_session(society_id) as db:
        d = db.execute(select(WorkflowDefinition).where(WorkflowDefinition.code == code)).scalar_one_or_none()
        if d is not None:
            db.delete(d)


# ── Operate: requests ─────────────────────────────────────────────────────────
def _request_out(db, r: PaymentRequest) -> PaymentRequestOut:
    all_stages = db.execute(select(WorkflowStage).where(WorkflowStage.workflow_id == r.workflow_id)).scalars().all() if r.workflow_id else []
    applicable = _applicable(all_stages, r.amount)
    current = next((s for s in applicable if s.seq == r.current_seq), None)
    events = db.execute(
        select(PaymentRequestEvent).where(PaymentRequestEvent.request_id == r.id).order_by(PaymentRequestEvent.at.asc())
    ).scalars().all()
    return PaymentRequestOut(
        id=r.id, workflow_id=r.workflow_id, workflow_code=r.workflow_code, workflow_name=r.workflow_name,
        title=r.title, department=r.department, vendor=r.vendor,
        amount=float(r.amount) if r.amount is not None else None,
        service_contract_id=r.service_contract_id, amc_id=r.amc_id, raised_by=r.raised_by,
        status=r.status, current_seq=r.current_seq, notes=r.notes, created_at=r.created_at,
        current_stage=_stage_out(current) if current else None,
        stages=[_stage_out(s) for s in applicable],
        events=[PaymentEventOut(
            id=e.id, seq=e.seq, stage_code=e.stage_code, action=e.action, actor=e.actor,
            actor_role=e.actor_role, decision=e.decision, note=e.note, signatories=list(e.signatories or []), at=e.at,
        ) for e in events],
        office_holders=_office_holders(db) if any(s.action == "sign" for s in applicable) else {},
    )


@router.get("/societies/{society_id}/payment-requests", response_model=list[PaymentRequestOut],
            dependencies=[Depends(require_finance_use)])
def list_requests(society_id: UUID, status: str | None = None, workflow_code: str | None = None,
                  department: str | None = None) -> list[PaymentRequestOut]:
    with tenant_session(society_id) as db:
        q = select(PaymentRequest).order_by(PaymentRequest.created_at.desc())
        if status:
            q = q.where(PaymentRequest.status == status)
        if workflow_code:
            q = q.where(PaymentRequest.workflow_code == workflow_code)
        if department:
            q = q.where(PaymentRequest.department == department)
        return [_request_out(db, r) for r in db.execute(q).scalars().all()]


@router.get("/societies/{society_id}/payment-requests/{request_id}", response_model=PaymentRequestOut,
            dependencies=[Depends(require_finance_use)])
def get_request(society_id: UUID, request_id: UUID) -> PaymentRequestOut:
    with tenant_session(society_id) as db:
        r = db.get(PaymentRequest, request_id)
        if r is None:
            raise HTTPException(status_code=404, detail="request not found")
        return _request_out(db, r)


@router.post("/societies/{society_id}/payment-requests", response_model=PaymentRequestOut)
def create_request(society_id: UUID, body: PaymentRequestCreate,
                   principal: Principal = Depends(require_finance_use)) -> PaymentRequestOut:
    with tenant_session(society_id) as db:
        d = db.execute(
            select(WorkflowDefinition).where(WorkflowDefinition.code == body.workflow_code, WorkflowDefinition.active.is_(True))
        ).scalar_one_or_none()
        if d is None:
            raise HTTPException(status_code=404, detail="workflow not found")
        amount = Decimal(str(body.amount)) if body.amount is not None else None
        stages = db.execute(select(WorkflowStage).where(WorkflowStage.workflow_id == d.id)).scalars().all()
        applicable = _applicable(stages, amount)
        r = PaymentRequest(
            society_id=society_id, workflow_id=d.id, workflow_code=d.code, workflow_name=d.name,
            title=body.title, department=body.department, vendor=body.vendor, amount=amount,
            service_contract_id=body.service_contract_id, amc_id=body.amc_id,
            raised_by=body.raised_by or principal.role or "", status="in_progress",
            current_seq=applicable[0].seq if applicable else 0,
        )
        db.add(r)
        db.flush()
        db.add(PaymentRequestEvent(
            society_id=society_id, request_id=r.id, seq=-1, stage_code="created", action="create",
            actor=body.raised_by, actor_role=principal.role or principal.tier, decision="done",
            note=body.notes, at=_ist_now(),
        ))
        # If the first applicable stage is the "raise" (creating == raising), auto-complete it.
        if applicable and applicable[0].action == "raise":
            first = applicable[0]
            db.add(PaymentRequestEvent(
                society_id=society_id, request_id=r.id, seq=first.seq, stage_code=first.code, action=first.action,
                actor=body.raised_by, actor_role=first.actor_role, decision="done", at=_ist_now(),
            ))
            nxt = next((s for s in applicable if s.seq > first.seq), None)
            r.current_seq = nxt.seq if nxt else first.seq
            if nxt is None:
                r.status = "closed"
        db.flush()
        return _request_out(db, r)


@router.post("/societies/{society_id}/payment-requests/{request_id}/act", response_model=PaymentRequestOut)
def act_on_request(society_id: UUID, request_id: UUID, body: StageActionIn,
                   principal: Principal = Depends(require_finance_use)) -> PaymentRequestOut:
    with tenant_session(society_id) as db:
        r = db.get(PaymentRequest, request_id)
        if r is None:
            raise HTTPException(status_code=404, detail="request not found")
        if r.status in ("rejected", "cancelled", "closed", "paid"):
            raise HTTPException(status_code=409, detail=f"request already {r.status}")
        stages = db.execute(select(WorkflowStage).where(WorkflowStage.workflow_id == r.workflow_id)).scalars().all()
        applicable = _applicable(stages, r.amount)
        current = next((s for s in applicable if s.seq == r.current_seq), None)
        if current is None:
            raise HTTPException(status_code=409, detail="no current stage to act on")
        if not _authorized(principal, current.actor_role):
            raise HTTPException(status_code=403, detail=f"this stage is for {current.actor_role or 'the assigned role'}")

        if body.decision == "rejected":
            db.add(PaymentRequestEvent(
                society_id=society_id, request_id=r.id, seq=current.seq, stage_code=current.code, action=current.action,
                actor=body.actor, actor_role=current.actor_role, decision="rejected", note=body.note, at=_ist_now(),
            ))
            r.status = "rejected"
            db.flush()
            return _request_out(db, r)

        if current.action == "sign" and not _signatures_ok(current.signatory_rule, body.signatories):
            raise HTTPException(status_code=422, detail=f"signatures required: {current.signatory_rule}")

        signed = _name_signatories(list(body.signatories or []), _office_holders(db)) if current.action == "sign" else []
        db.add(PaymentRequestEvent(
            society_id=society_id, request_id=r.id, seq=current.seq, stage_code=current.code, action=current.action,
            actor=body.actor, actor_role=current.actor_role,
            decision=body.decision if body.decision != "done" else ("signed" if current.action == "sign" else "done"),
            note=body.note, signatories=signed, at=_ist_now(),
        ))
        nxt = next((s for s in applicable if s.seq > current.seq), None)
        if nxt is None:
            r.status = "paid" if r.workflow_code != "contract_renewal" and current.action in ("disburse", "sign", "pay_direct") else "closed"
        else:
            r.current_seq = nxt.seq
            r.status = "in_progress"
        db.flush()
        return _request_out(db, r)
