"""Store & Inventory API — a department store (HK now, MEP next).

Available stock per item is the running sum of an append-only ledger (inventory_stock_txns);
a denormalized on_hand is kept on the item for cheap reads. Two chains move stock:

  • Withdrawal (stock OUT): HK Supervisor raises a request → AFM/FM/CRM approve → the
    approval posts negative ledger rows (issued).
  • Procurement (stock IN): AFM raises an Indent, which spins up a PaymentRequest on the
    existing `material` finance workflow (CRM quotes → MC approves → … in Payments). When
    goods arrive, AFM/FM/CRM log a Receipt (GRN) → MC approves → positive ledger rows.

Everything is society-scoped (RLS) and department-tagged.
"""
import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import case, func, select

from app.auth.deps import (
    Principal,
    get_principal,
    require_inventory_approve,
    require_inventory_indent,
    require_inventory_manage,
    require_inventory_receipt,
    require_inventory_receipt_approve,
    require_inventory_view,
    require_inventory_withdraw,
)
from app.db.session import tenant_session
from app.models import (
    InventoryIndent,
    InventoryIndentLine,
    InventoryItem,
    InventoryReceipt,
    InventoryReceiptLine,
    InventoryStockTxn,
    InventoryWithdrawal,
    InventoryWithdrawalLine,
    PaymentRequest,
    PaymentRequestEvent,
    Person,
    WorkflowDefinition,
    WorkflowStage,
)
from app.schemas.inventory import (
    ConsumptionDeptOut,
    ConsumptionItemOut,
    DecisionIn,
    IndentCreate,
    IndentOut,
    InsightItemOut,
    InventoryConsumptionOut,
    InventoryInsightsOut,
    InventorySummaryOut,
    ItemCreate,
    ItemOut,
    ItemUpdate,
    LineOut,
    ReceiptCreate,
    ReceiptOut,
    StockTxnOut,
    UNITS,
    WithdrawalCreate,
    WithdrawalOut,
)

router = APIRouter()


# ── helpers ───────────────────────────────────────────────────────────────────
def _now() -> datetime:
    return datetime.now(timezone.utc)


def _actor(db, principal: Principal) -> str:
    if principal.kind == "platform_admin":
        return "App Admin"
    if principal.person_id:
        p = db.get(Person, principal.person_id)
        if p and p.display_name:
            return p.display_name
    return principal.role or "member"


def _role(principal: Principal) -> str:
    return principal.role or principal.tier or ""


def _slug(name: str) -> str:
    s = re.sub(r"[^A-Za-z0-9]+", "_", (name or "").strip().upper()).strip("_")
    return s[:48] or "ITEM"


def _D(x) -> Decimal:
    return Decimal(str(x))


def _f(x) -> float:
    return float(x or 0)


def _item_out(it: InventoryItem) -> ItemOut:
    rl = it.reorder_level
    low = rl is not None and it.on_hand <= rl
    return ItemOut(
        id=it.id, code=it.code, name=it.name, unit=it.unit, category=it.category,
        subcategory=it.subcategory,
        department=it.department, on_hand=_f(it.on_hand),
        reorder_level=_f(rl) if rl is not None else None, low=low,
        display_order=it.display_order, active=it.active,
    )


def _get_item(db, item_id: UUID) -> InventoryItem:
    it = db.get(InventoryItem, item_id)
    if it is None:
        raise HTTPException(status_code=404, detail="item not found")
    return it


def _items_map(db, item_ids: set[UUID]) -> dict[UUID, InventoryItem]:
    if not item_ids:
        return {}
    rows = db.execute(select(InventoryItem).where(InventoryItem.id.in_(item_ids))).scalars().all()
    return {it.id: it for it in rows}


def _line_out(line, item: InventoryItem | None, *, with_stock: bool = False) -> LineOut:
    return LineOut(
        id=line.id, item_id=line.item_id,
        item_name=item.name if item else "—", unit=item.unit if item else "",
        qty=_f(line.qty),
        on_hand=(_f(item.on_hand) if (with_stock and item) else None),
    )


def _post_txn(db, society_id: UUID, item: InventoryItem, delta: Decimal, *, kind: str,
              actor: str, ref_kind: str | None = None, ref_id: UUID | None = None,
              note: str | None = None) -> None:
    """Append a ledger row and move the item's denormalized on_hand."""
    item.on_hand = (item.on_hand or Decimal(0)) + delta
    db.add(InventoryStockTxn(
        society_id=society_id, item_id=item.id, delta=delta, kind=kind,
        balance_after=item.on_hand, ref_kind=ref_kind, ref_id=ref_id,
        actor=actor, note=note, at=_now(),
    ))


def _validate_unit(u: str | None) -> None:
    if u is not None and u not in UNITS:
        raise HTTPException(status_code=422, detail=f"invalid unit '{u}' (allowed: {', '.join(UNITS)})")


# ── Items & stock board ─────────────────────────────────────────────────────────
@router.get("/societies/{society_id}/inventory-items", response_model=list[ItemOut],
            dependencies=[Depends(require_inventory_view)])
def list_items(society_id: UUID, department: str | None = None, active: bool | None = None,
               low: bool = False) -> list[ItemOut]:
    with tenant_session(society_id) as db:
        q = select(InventoryItem)
        if department:
            q = q.where(InventoryItem.department == department)
        if active is not None:
            q = q.where(InventoryItem.active.is_(active))
        rows = db.execute(q.order_by(InventoryItem.display_order, InventoryItem.name)).scalars().all()
        out = [_item_out(it) for it in rows]
        if low:
            out = [o for o in out if o.low]
        return out


@router.post("/societies/{society_id}/inventory-items", response_model=ItemOut, status_code=201,
             dependencies=[Depends(require_inventory_manage)])
def create_item(society_id: UUID, payload: ItemCreate,
                principal: Principal = Depends(get_principal)) -> ItemOut:
    _validate_unit(payload.unit)
    with tenant_session(society_id) as db:
        code = (payload.code or _slug(payload.name)).upper()
        exists = db.execute(
            select(InventoryItem).where(InventoryItem.code == code)
        ).scalar_one_or_none()
        if exists is not None:
            raise HTTPException(status_code=409, detail=f"item code '{code}' already exists")
        maxord = db.execute(select(func.coalesce(func.max(InventoryItem.display_order), 0))).scalar() or 0
        it = InventoryItem(
            society_id=society_id, code=code, name=payload.name, unit=payload.unit,
            category=payload.category, subcategory=payload.subcategory, department=payload.department,
            reorder_level=_D(payload.reorder_level) if payload.reorder_level is not None else None,
            display_order=payload.display_order if payload.display_order is not None else maxord + 1,
            on_hand=Decimal(0),
        )
        db.add(it)
        db.flush()
        if payload.opening_stock:
            _post_txn(db, society_id, it, _D(payload.opening_stock), kind="opening",
                      actor=_actor(db, principal), note="Opening stock")
        db.flush()
        return _item_out(it)


@router.patch("/societies/{society_id}/inventory-items/{item_id}", response_model=ItemOut,
              dependencies=[Depends(require_inventory_manage)])
def edit_item(society_id: UUID, item_id: UUID, payload: ItemUpdate,
              principal: Principal = Depends(get_principal)) -> ItemOut:
    _validate_unit(payload.unit)
    with tenant_session(society_id) as db:
        it = _get_item(db, item_id)
        data = payload.model_dump(exclude_unset=True)
        if "reorder_level" in data:
            rl = data.pop("reorder_level")
            it.reorder_level = _D(rl) if rl is not None else None
        for k, v in data.items():
            setattr(it, k, v)
        db.flush()
        return _item_out(it)


@router.post("/societies/{society_id}/inventory-items/{item_id}/adjust", response_model=ItemOut,
             dependencies=[Depends(require_inventory_manage)])
def adjust_item(society_id: UUID, item_id: UUID, delta: float = Query(...), note: str | None = None,
                principal: Principal = Depends(get_principal)) -> ItemOut:
    """Manual stock correction (stock-take / write-off). Posts an 'adjustment' ledger row."""
    if not delta:
        raise HTTPException(status_code=422, detail="delta must be non-zero")
    with tenant_session(society_id) as db:
        it = _get_item(db, item_id)
        _post_txn(db, society_id, it, _D(delta), kind="adjustment",
                  actor=_actor(db, principal), note=note or "Manual adjustment")
        db.flush()
        return _item_out(it)


@router.get("/societies/{society_id}/inventory-items/{item_id}/ledger", response_model=list[StockTxnOut],
            dependencies=[Depends(require_inventory_view)])
def item_ledger(society_id: UUID, item_id: UUID, limit: int = 100) -> list[StockTxnOut]:
    with tenant_session(society_id) as db:
        it = _get_item(db, item_id)
        rows = db.execute(
            select(InventoryStockTxn).where(InventoryStockTxn.item_id == item_id)
            .order_by(InventoryStockTxn.at.desc()).limit(limit)
        ).scalars().all()
        return [
            StockTxnOut(
                id=t.id, item_id=t.item_id, item_name=it.name, delta=_f(t.delta), kind=t.kind,
                balance_after=_f(t.balance_after), ref_kind=t.ref_kind, ref_id=t.ref_id,
                actor=t.actor, note=t.note, at=t.at,
            )
            for t in rows
        ]


# ── Withdrawals (stock OUT) ───────────────────────────────────────────────────
def _withdrawal_out(db, w: InventoryWithdrawal, items: dict[UUID, InventoryItem] | None = None) -> WithdrawalOut:
    lines = db.execute(
        select(InventoryWithdrawalLine).where(InventoryWithdrawalLine.withdrawal_id == w.id)
    ).scalars().all()
    im = items if items is not None else _items_map(db, {ln.item_id for ln in lines})
    return WithdrawalOut(
        id=w.id, status=w.status, department=w.department, purpose=w.purpose,
        requested_by=w.requested_by, requested_role=w.requested_role,
        decided_by=w.decided_by, decided_role=w.decided_role, decided_at=w.decided_at,
        decision_note=w.decision_note, created_at=w.created_at,
        lines=[_line_out(ln, im.get(ln.item_id), with_stock=True) for ln in lines],
    )


@router.get("/societies/{society_id}/inventory-withdrawals", response_model=list[WithdrawalOut],
            dependencies=[Depends(require_inventory_view)])
def list_withdrawals(society_id: UUID, status: str | None = None, department: str | None = None,
                     limit: int = 100) -> list[WithdrawalOut]:
    with tenant_session(society_id) as db:
        q = select(InventoryWithdrawal)
        if status:
            q = q.where(InventoryWithdrawal.status == status)
        if department:
            q = q.where(InventoryWithdrawal.department == department)
        rows = db.execute(q.order_by(InventoryWithdrawal.created_at.desc()).limit(limit)).scalars().all()
        return [_withdrawal_out(db, w) for w in rows]


@router.post("/societies/{society_id}/inventory-withdrawals", response_model=WithdrawalOut, status_code=201,
             dependencies=[Depends(require_inventory_withdraw)])
def create_withdrawal(society_id: UUID, payload: WithdrawalCreate,
                      principal: Principal = Depends(get_principal)) -> WithdrawalOut:
    if not payload.lines:
        raise HTTPException(status_code=422, detail="add at least one item")
    with tenant_session(society_id) as db:
        im = _items_map(db, {ln.item_id for ln in payload.lines})
        for ln in payload.lines:
            if ln.item_id not in im:
                raise HTTPException(status_code=422, detail="unknown item in request")
            if ln.qty is None or ln.qty <= 0:
                raise HTTPException(status_code=422, detail="quantity must be greater than zero")
        w = InventoryWithdrawal(
            society_id=society_id, status="pending", department=payload.department,
            purpose=payload.purpose, requested_by=_actor(db, principal),
            requested_role=_role(principal),
        )
        db.add(w)
        db.flush()
        for ln in payload.lines:
            db.add(InventoryWithdrawalLine(
                society_id=society_id, withdrawal_id=w.id, item_id=ln.item_id, qty=_D(ln.qty),
            ))
        db.flush()
        return _withdrawal_out(db, w)


@router.post("/societies/{society_id}/inventory-withdrawals/{wid}/approve", response_model=WithdrawalOut,
             dependencies=[Depends(require_inventory_approve)])
def approve_withdrawal(society_id: UUID, wid: UUID, payload: DecisionIn | None = None,
                       principal: Principal = Depends(get_principal)) -> WithdrawalOut:
    with tenant_session(society_id) as db:
        w = db.get(InventoryWithdrawal, wid)
        if w is None:
            raise HTTPException(status_code=404, detail="withdrawal not found")
        if w.status != "pending":
            raise HTTPException(status_code=409, detail=f"withdrawal already {w.status}")
        lines = db.execute(
            select(InventoryWithdrawalLine).where(InventoryWithdrawalLine.withdrawal_id == w.id)
        ).scalars().all()
        im = _items_map(db, {ln.item_id for ln in lines})
        actor = _actor(db, principal)
        for ln in lines:
            item = im.get(ln.item_id)
            if item is not None:
                _post_txn(db, society_id, item, -_D(ln.qty), kind="withdrawal", actor=actor,
                          ref_kind="withdrawal", ref_id=w.id, note=w.purpose)
        w.status = "approved"
        w.decided_by, w.decided_role = actor, _role(principal)
        w.decided_at = _now()
        w.decision_note = (payload.note if payload else None)
        db.flush()
        return _withdrawal_out(db, w, im)


@router.post("/societies/{society_id}/inventory-withdrawals/{wid}/reject", response_model=WithdrawalOut,
             dependencies=[Depends(require_inventory_approve)])
def reject_withdrawal(society_id: UUID, wid: UUID, payload: DecisionIn | None = None,
                      principal: Principal = Depends(get_principal)) -> WithdrawalOut:
    with tenant_session(society_id) as db:
        w = db.get(InventoryWithdrawal, wid)
        if w is None:
            raise HTTPException(status_code=404, detail="withdrawal not found")
        if w.status != "pending":
            raise HTTPException(status_code=409, detail=f"withdrawal already {w.status}")
        w.status = "rejected"
        w.decided_by, w.decided_role = _actor(db, principal), _role(principal)
        w.decided_at = _now()
        w.decision_note = (payload.note if payload else None)
        db.flush()
        return _withdrawal_out(db, w)


# ── Indents (stock IN — money via the material finance flow) ──────────────────
def _pr_snapshot(db, pr_id: UUID | None) -> tuple[str | None, str | None]:
    if pr_id is None:
        return None, None
    pr = db.get(PaymentRequest, pr_id)
    if pr is None:
        return None, None
    stage = None
    if pr.workflow_id is not None:
        s = db.execute(
            select(WorkflowStage).where(WorkflowStage.workflow_id == pr.workflow_id,
                                        WorkflowStage.seq == pr.current_seq)
        ).scalar_one_or_none()
        stage = s.name if s else None
    return pr.status, stage


def _indent_out(db, ind: InventoryIndent, items: dict[UUID, InventoryItem] | None = None) -> IndentOut:
    lines = db.execute(
        select(InventoryIndentLine).where(InventoryIndentLine.indent_id == ind.id)
    ).scalars().all()
    im = items if items is not None else _items_map(db, {ln.item_id for ln in lines})
    pstatus, pstage = _pr_snapshot(db, ind.payment_request_id)
    return IndentOut(
        id=ind.id, title=ind.title, status=ind.status, department=ind.department, vendor=ind.vendor,
        est_amount=_f(ind.est_amount) if ind.est_amount is not None else None, notes=ind.notes,
        raised_by=ind.raised_by, raised_role=ind.raised_role,
        payment_request_id=ind.payment_request_id, payment_status=pstatus, payment_stage=pstage,
        created_at=ind.created_at,
        lines=[_line_out(ln, im.get(ln.item_id), with_stock=True) for ln in lines],
    )


def _spawn_material_request(db, society_id: UUID, ind: InventoryIndent, actor: str,
                            actor_role: str) -> PaymentRequest | None:
    """Create a PaymentRequest on the `material` finance workflow for this indent and start
    it at the quotes stage (raising the indent == completing the 'raise' stage). amount is
    left open — quotes in Payments establish the real cost. Returns None if the material
    flow is not seeded (the indent still stands on its own, to be linked later)."""
    d = db.execute(
        select(WorkflowDefinition).where(WorkflowDefinition.code == "material",
                                         WorkflowDefinition.active.is_(True))
    ).scalar_one_or_none()
    if d is None:
        return None
    stages = db.execute(select(WorkflowStage).where(WorkflowStage.workflow_id == d.id)).scalars().all()
    # the indent IS the over-petty procurement chain — skip the petty-cash direct-pay stage
    chain = [s for s in sorted(stages, key=lambda x: x.seq) if s.action != "pay_direct"]
    if not chain:
        return None
    pr = PaymentRequest(
        society_id=society_id, workflow_id=d.id, workflow_code=d.code, workflow_name=d.name,
        title=ind.title, department=ind.department, vendor=ind.vendor, amount=None,
        raised_by=actor, status="in_progress", current_seq=chain[0].seq,
        notes=ind.notes, attrs={"inventory_indent_id": str(ind.id)},
    )
    db.add(pr)
    db.flush()
    db.add(PaymentRequestEvent(
        society_id=society_id, request_id=pr.id, seq=-1, stage_code="created", action="create",
        actor=actor, actor_role=actor_role, decision="done",
        note=f"Indent raised from the store by {actor}", at=_now(),
    ))
    raise_stage = next((s for s in chain if s.action == "raise"), None)
    if raise_stage is not None:
        db.add(PaymentRequestEvent(
            society_id=society_id, request_id=pr.id, seq=raise_stage.seq, stage_code=raise_stage.code,
            action="raise", actor=actor, actor_role=raise_stage.actor_role, decision="done", at=_now(),
        ))
        nxt = next((s for s in chain if s.seq > raise_stage.seq), None)
        pr.current_seq = nxt.seq if nxt is not None else raise_stage.seq
    db.flush()
    return pr


@router.get("/societies/{society_id}/inventory-indents", response_model=list[IndentOut],
            dependencies=[Depends(require_inventory_view)])
def list_indents(society_id: UUID, status: str | None = None, department: str | None = None,
                 limit: int = 100) -> list[IndentOut]:
    with tenant_session(society_id) as db:
        q = select(InventoryIndent)
        if status:
            q = q.where(InventoryIndent.status == status)
        if department:
            q = q.where(InventoryIndent.department == department)
        rows = db.execute(q.order_by(InventoryIndent.created_at.desc()).limit(limit)).scalars().all()
        return [_indent_out(db, ind) for ind in rows]


@router.post("/societies/{society_id}/inventory-indents", response_model=IndentOut, status_code=201,
             dependencies=[Depends(require_inventory_indent)])
def create_indent(society_id: UUID, payload: IndentCreate,
                  principal: Principal = Depends(get_principal)) -> IndentOut:
    if not payload.lines:
        raise HTTPException(status_code=422, detail="add at least one item")
    with tenant_session(society_id) as db:
        im = _items_map(db, {ln.item_id for ln in payload.lines})
        for ln in payload.lines:
            if ln.item_id not in im:
                raise HTTPException(status_code=422, detail="unknown item in indent")
            if ln.qty is None or ln.qty <= 0:
                raise HTTPException(status_code=422, detail="quantity must be greater than zero")
        actor, role = _actor(db, principal), _role(principal)
        title = payload.title or ("Material indent — " + ", ".join(
            im[ln.item_id].name for ln in payload.lines[:3]
        ) + (" …" if len(payload.lines) > 3 else ""))
        ind = InventoryIndent(
            society_id=society_id, title=title[:200], status="open", department=payload.department,
            vendor=payload.vendor,
            est_amount=_D(payload.est_amount) if payload.est_amount is not None else None,
            notes=payload.notes, raised_by=actor, raised_role=role,
        )
        db.add(ind)
        db.flush()
        for ln in payload.lines:
            db.add(InventoryIndentLine(
                society_id=society_id, indent_id=ind.id, item_id=ln.item_id, qty=_D(ln.qty),
            ))
        # tag along with the existing material procurement flow
        pr = _spawn_material_request(db, society_id, ind, actor, role)
        if pr is not None:
            ind.payment_request_id = pr.id
        db.flush()
        return _indent_out(db, ind, im)


@router.post("/societies/{society_id}/inventory-indents/{iid}/cancel", response_model=IndentOut,
             dependencies=[Depends(require_inventory_indent)])
def cancel_indent(society_id: UUID, iid: UUID,
                  principal: Principal = Depends(get_principal)) -> IndentOut:
    with tenant_session(society_id) as db:
        ind = db.get(InventoryIndent, iid)
        if ind is None:
            raise HTTPException(status_code=404, detail="indent not found")
        if ind.status in ("cancelled", "closed"):
            raise HTTPException(status_code=409, detail=f"indent already {ind.status}")
        ind.status = "cancelled"
        db.flush()
        return _indent_out(db, ind)


# ── Receipts / GRN (stock IN — MC approves → stock adds up) ───────────────────
def _receipt_out(db, r: InventoryReceipt, items: dict[UUID, InventoryItem] | None = None) -> ReceiptOut:
    lines = db.execute(
        select(InventoryReceiptLine).where(InventoryReceiptLine.receipt_id == r.id)
    ).scalars().all()
    im = items if items is not None else _items_map(db, {ln.item_id for ln in lines})
    return ReceiptOut(
        id=r.id, status=r.status, department=r.department, indent_id=r.indent_id, vendor=r.vendor,
        notes=r.notes, added_by=r.added_by, added_role=r.added_role, decided_by=r.decided_by,
        decided_role=r.decided_role, decided_at=r.decided_at, decision_note=r.decision_note,
        created_at=r.created_at,
        lines=[_line_out(ln, im.get(ln.item_id)) for ln in lines],
    )


@router.get("/societies/{society_id}/inventory-receipts", response_model=list[ReceiptOut],
            dependencies=[Depends(require_inventory_view)])
def list_receipts(society_id: UUID, status: str | None = None, department: str | None = None,
                  limit: int = 100) -> list[ReceiptOut]:
    with tenant_session(society_id) as db:
        q = select(InventoryReceipt)
        if status:
            q = q.where(InventoryReceipt.status == status)
        if department:
            q = q.where(InventoryReceipt.department == department)
        rows = db.execute(q.order_by(InventoryReceipt.created_at.desc()).limit(limit)).scalars().all()
        return [_receipt_out(db, r) for r in rows]


@router.post("/societies/{society_id}/inventory-receipts", response_model=ReceiptOut, status_code=201,
             dependencies=[Depends(require_inventory_receipt)])
def create_receipt(society_id: UUID, payload: ReceiptCreate,
                   principal: Principal = Depends(get_principal)) -> ReceiptOut:
    if not payload.lines:
        raise HTTPException(status_code=422, detail="add at least one item")
    with tenant_session(society_id) as db:
        im = _items_map(db, {ln.item_id for ln in payload.lines})
        for ln in payload.lines:
            if ln.item_id not in im:
                raise HTTPException(status_code=422, detail="unknown item in receipt")
            if ln.qty is None or ln.qty <= 0:
                raise HTTPException(status_code=422, detail="quantity must be greater than zero")
        if payload.indent_id is not None and db.get(InventoryIndent, payload.indent_id) is None:
            raise HTTPException(status_code=422, detail="unknown indent")
        r = InventoryReceipt(
            society_id=society_id, status="pending", department=payload.department,
            indent_id=payload.indent_id, vendor=payload.vendor, notes=payload.notes,
            added_by=_actor(db, principal), added_role=_role(principal),
        )
        db.add(r)
        db.flush()
        for ln in payload.lines:
            db.add(InventoryReceiptLine(
                society_id=society_id, receipt_id=r.id, item_id=ln.item_id, qty=_D(ln.qty),
            ))
        db.flush()
        return _receipt_out(db, r, im)


@router.post("/societies/{society_id}/inventory-receipts/{rid}/approve", response_model=ReceiptOut,
             dependencies=[Depends(require_inventory_receipt_approve)])
def approve_receipt(society_id: UUID, rid: UUID, payload: DecisionIn | None = None,
                    principal: Principal = Depends(get_principal)) -> ReceiptOut:
    with tenant_session(society_id) as db:
        r = db.get(InventoryReceipt, rid)
        if r is None:
            raise HTTPException(status_code=404, detail="receipt not found")
        if r.status != "pending":
            raise HTTPException(status_code=409, detail=f"receipt already {r.status}")
        lines = db.execute(
            select(InventoryReceiptLine).where(InventoryReceiptLine.receipt_id == r.id)
        ).scalars().all()
        im = _items_map(db, {ln.item_id for ln in lines})
        actor = _actor(db, principal)
        for ln in lines:
            item = im.get(ln.item_id)
            if item is not None:
                _post_txn(db, society_id, item, _D(ln.qty), kind="receipt", actor=actor,
                          ref_kind="receipt", ref_id=r.id, note=r.vendor)
        r.status = "approved"
        r.decided_by, r.decided_role = actor, _role(principal)
        r.decided_at = _now()
        r.decision_note = (payload.note if payload else None)
        # mark the linked indent received
        if r.indent_id is not None:
            ind = db.get(InventoryIndent, r.indent_id)
            if ind is not None and ind.status == "open":
                ind.status = "received"
        db.flush()
        return _receipt_out(db, r, im)


@router.post("/societies/{society_id}/inventory-receipts/{rid}/reject", response_model=ReceiptOut,
             dependencies=[Depends(require_inventory_receipt_approve)])
def reject_receipt(society_id: UUID, rid: UUID, payload: DecisionIn | None = None,
                   principal: Principal = Depends(get_principal)) -> ReceiptOut:
    with tenant_session(society_id) as db:
        r = db.get(InventoryReceipt, rid)
        if r is None:
            raise HTTPException(status_code=404, detail="receipt not found")
        if r.status != "pending":
            raise HTTPException(status_code=409, detail=f"receipt already {r.status}")
        r.status = "rejected"
        r.decided_by, r.decided_role = _actor(db, principal), _role(principal)
        r.decided_at = _now()
        r.decision_note = (payload.note if payload else None)
        db.flush()
        return _receipt_out(db, r)


# ── Summary (dashboard header) ────────────────────────────────────────────────
@router.get("/societies/{society_id}/inventory-summary", response_model=InventorySummaryOut,
            dependencies=[Depends(require_inventory_view)])
def summary(society_id: UUID, department: str | None = None) -> InventorySummaryOut:
    with tenant_session(society_id) as db:
        itq = select(InventoryItem).where(InventoryItem.active.is_(True))
        if department:
            itq = itq.where(InventoryItem.department == department)
        items = db.execute(itq).scalars().all()
        low = sum(1 for it in items if it.reorder_level is not None and it.on_hand <= it.reorder_level)
        pend_w = db.execute(
            select(func.count()).select_from(InventoryWithdrawal).where(InventoryWithdrawal.status == "pending")
        ).scalar() or 0
        open_i = db.execute(
            select(func.count()).select_from(InventoryIndent).where(InventoryIndent.status == "open")
        ).scalar() or 0
        pend_r = db.execute(
            select(func.count()).select_from(InventoryReceipt).where(InventoryReceipt.status == "pending")
        ).scalar() or 0
        return InventorySummaryOut(
            items=len(items), low_stock=low, pending_withdrawals=pend_w,
            open_indents=open_i, pending_receipts=pend_r,
        )


# ── Insights (burn rate + depletion alerts from the ledger) ───────────────────
@router.get("/societies/{society_id}/inventory-insights", response_model=InventoryInsightsOut,
            dependencies=[Depends(require_inventory_view)])
def insights(society_id: UUID, department: str | None = None,
             window: int = Query(90, ge=30, le=365)) -> InventoryInsightsOut:
    """Per-item burn rate, days-of-cover and a month-over-month trend, from the
    approved-withdrawal ledger. Drives the depleting / out / fast-burn alerts."""
    now = datetime.now(timezone.utc)
    w30, w60, wwin = now - timedelta(days=30), now - timedelta(days=60), now - timedelta(days=window)
    with tenant_session(society_id) as db:
        itq = select(InventoryItem).where(InventoryItem.active.is_(True))
        if department:
            itq = itq.where(InventoryItem.department == department)
        items = db.execute(itq.order_by(InventoryItem.display_order)).scalars().all()

        # Sum consumption (withdrawals are stored as negative deltas) per item per window.
        def _consumed(since: datetime, until: datetime | None = None):
            q = (
                select(InventoryStockTxn.item_id, func.coalesce(func.sum(-InventoryStockTxn.delta), 0))
                .where(InventoryStockTxn.kind == "withdrawal", InventoryStockTxn.at >= since)
            )
            if until is not None:
                q = q.where(InventoryStockTxn.at < until)
            q = q.group_by(InventoryStockTxn.item_id)
            return {r[0]: float(r[1]) for r in db.execute(q).all()}

        c30 = _consumed(w30)
        cprev = _consumed(w60, w30)          # the 30 days before the last 30
        cwin = _consumed(wwin)
        days = max((now - wwin).days, 1)

        rows: list[InsightItemOut] = []
        out_n = dep_n = fast_n = 0
        for it in items:
            on_hand = _f(it.on_hand)
            burn30 = c30.get(it.id, 0.0)
            burnprev = cprev.get(it.id, 0.0)
            burnwin = cwin.get(it.id, 0.0)
            avg_daily = burnwin / days
            days_cover = (on_hand / avg_daily) if avg_daily > 0 else None

            if burn30 == 0 and burnprev == 0:
                trend = "idle"
            elif burn30 > burnprev * 1.3:
                trend = "accelerating"
            elif burn30 < burnprev * 0.7:
                trend = "slowing"
            else:
                trend = "steady"

            if on_hand <= 0:
                status = "out"; out_n += 1
            elif days_cover is not None and days_cover < 14:
                status = "depleting"; dep_n += 1
            elif days_cover is not None and days_cover < 30:
                status = "watch"
            else:
                status = "ok"
            if burn30 > 0 and trend == "accelerating":
                fast_n += 1

            rows.append(InsightItemOut(
                item_id=it.id, name=it.name, category=it.category, subcategory=it.subcategory,
                unit=it.unit, on_hand=on_hand, consumed_30d=burn30, consumed_prev_30d=burnprev,
                consumed_90d=burnwin, avg_daily=round(avg_daily, 3),
                days_cover=round(days_cover, 1) if days_cover is not None else None,
                trend=trend, status=status,
            ))

        # Most urgent first: out, then fewest days of cover, then biggest recent burn.
        _rank = {"out": 0, "depleting": 1, "watch": 2, "ok": 3}
        rows.sort(key=lambda r: (_rank[r.status],
                                 r.days_cover if r.days_cover is not None else 1e9,
                                 -r.consumed_30d))
        return InventoryInsightsOut(
            window_days=window, generated_at=now, items=rows,
            out_count=out_n, depleting_count=dep_n, fast_burn_count=fast_n,
        )


_IST = ZoneInfo("Asia/Kolkata")


def _month_bounds_utc(month: str) -> tuple[datetime, datetime]:
    """UTC [start, end) for a calendar month given as 'YYYY-MM', on IST boundaries."""
    try:
        y, m = (int(x) for x in month.split("-"))
        start = datetime(y, m, 1, 0, 0, tzinfo=_IST)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail="month must be 'YYYY-MM'") from exc
    nxt = datetime(y + 1, 1, 1, tzinfo=_IST) if m == 12 else datetime(y, m + 1, 1, tzinfo=_IST)
    return start.astimezone(timezone.utc), nxt.astimezone(timezone.utc)


@router.get("/societies/{society_id}/inventory-consumption", response_model=InventoryConsumptionOut,
            dependencies=[Depends(require_inventory_view)])
def consumption(society_id: UUID, month: str = Query(..., description="YYYY-MM"),
                department: str | None = None) -> InventoryConsumptionOut:
    """Monthly consumption report from the stock ledger: per department and item,
    opening balance, added (receipts/positive moves), consumed (withdrawals), and
    closing balance. Everything is derived from the append-only ledger."""
    m0, m1 = _month_bounds_utc(month)
    with tenant_session(society_id) as db:
        itq = select(InventoryItem)
        if department:
            itq = itq.where(InventoryItem.department == department)
        items = db.execute(itq.order_by(InventoryItem.department, InventoryItem.display_order)).scalars().all()

        # Opening balance = running sum of every ledger movement BEFORE the month.
        opq = (
            select(InventoryStockTxn.item_id, func.coalesce(func.sum(InventoryStockTxn.delta), 0))
            .where(InventoryStockTxn.at < m0)
            .group_by(InventoryStockTxn.item_id)
        )
        opening = {r[0]: _f(r[1]) for r in db.execute(opq).all()}

        # In-month movement, split by sign: added (delta>0) vs consumed (-delta where delta<0).
        pos = func.sum(case((InventoryStockTxn.delta > 0, InventoryStockTxn.delta), else_=0))
        neg = func.sum(case((InventoryStockTxn.delta < 0, -InventoryStockTxn.delta), else_=0))
        mvq = (
            select(InventoryStockTxn.item_id, func.coalesce(pos, 0), func.coalesce(neg, 0))
            .where(InventoryStockTxn.at >= m0, InventoryStockTxn.at < m1)
            .group_by(InventoryStockTxn.item_id)
        )
        moved = {r[0]: (_f(r[1]), _f(r[2])) for r in db.execute(mvq).all()}

        by_dept: dict[str, list[ConsumptionItemOut]] = {}
        total = 0
        for it in items:
            op = opening.get(it.id, 0.0)
            added, consumed = moved.get(it.id, (0.0, 0.0))
            # Skip dormant items: nothing on hand at either end and no movement this month.
            if op == 0 and added == 0 and consumed == 0:
                continue
            row = ConsumptionItemOut(
                item_id=it.id, code=it.code, name=it.name, unit=it.unit,
                department=it.department, category=it.category, subcategory=it.subcategory,
                opening=round(op, 2), added=round(added, 2), consumed=round(consumed, 2),
                closing=round(op + added - consumed, 2),
            )
            by_dept.setdefault(it.department, []).append(row)
            total += 1

        depts = [
            ConsumptionDeptOut(department=d, items=rows, item_count=len(rows))
            for d, rows in sorted(by_dept.items())
        ]
        return InventoryConsumptionOut(
            month=month, generated_at=datetime.now(timezone.utc),
            departments=depts, item_count=total,
        )
