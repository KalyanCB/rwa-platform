"""Executive dashboard — one aggregated snapshot for MC + management, their default home.

Phase 1 composes Water (live consumption, stock, days-of-cover, quality, trend) and the
Action Tracker (status counts, aging, the awaiting-MC queue). A single call, so the home
page has no request waterfall. Health is auto-derived from a few thresholds (below).
"""
from datetime import datetime, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from sqlalchemy import func, select

from app.api.v1.softservices import agreed_staffing_summary, _build_day_plan, get_consolidated
from app.api.v1.water import (
    _hourly_trend, _last_completed_day, _stock_summary, _today_live, _window,
)
from app.auth.deps import require_exec_view
from app.db.session import tenant_session
from app.models import ActionItem, ChecklistObservation, Reading, WaterConsumptionDaily

router = APIRouter()

_IST = ZoneInfo("Asia/Kolkata")

OPEN_STATUSES = ("not_started", "in_progress", "awaiting_mc_approval")
AWAITING_MC = "awaiting_mc_approval"

# Health thresholds (tunable in one place).
COVER_RED_DAYS = 1.0        # < 1 day of water left → red
COVER_AMBER_DAYS = 2.0      # < 2 days → amber
AGE_OVERDUE_DAYS = 7        # open action older than this (in its current status) is "overdue"
STAFF_SHORT_AMBER = 3       # deployed this many below agreed → amber
STAFF_SHORT_RED_PCT = 10    # deployed this % or more below agreed → red


def _days_in_status(it: ActionItem, now: datetime) -> float:
    ref = it.status_since or it.created_at
    if ref is None:
        return 0.0
    if ref.tzinfo is None:
        ref = ref.replace(tzinfo=timezone.utc)
    return max(0.0, (now - ref).total_seconds() / 86400.0)


@router.get("/societies/{society_id}/exec-dashboard", dependencies=[Depends(require_exec_view)])
def exec_dashboard(society_id: UUID) -> dict:
    now = datetime.now(timezone.utc)
    with tenant_session(society_id) as db:
        # ── Water ────────────────────────────────────────────────────────────
        live = _today_live(db)
        stock = _stock_summary(db)

        # days of cover = current main stock ÷ average daily use over recent complete days
        daily = db.execute(
            select(WaterConsumptionDaily)
            .where(WaterConsumptionDaily.society_id == society_id)
            .order_by(WaterConsumptionDaily.day.desc())
            .limit(30)
        ).scalars().all()
        complete = [r for r in daily if r.opening_complete and r.closing_complete and r.consumption_kl is not None]
        avg_daily = (sum(float(r.consumption_kl) for r in complete) / len(complete)) if complete else None
        main_stock = float(stock.main_total_kl or 0)
        days_cover = (main_stock / avg_daily) if (avg_daily and avg_daily > 0) else None
        trend = [{"day": r.day.isoformat(), "consumption_kl": float(r.consumption_kl)}
                 for r in reversed(daily[:7]) if r.consumption_kl is not None]

        # today's tanker water quality (TDS / pH range) — the still-open water-day window
        t0, t1 = _window(_last_completed_day() + timedelta(days=1))
        tankers = db.execute(
            select(Reading).where(
                Reading.superseded_by.is_(None), Reading.taken_at > t0, Reading.taken_at <= t1,
            )
        ).scalars().all()
        tankers = [r for r in tankers if (r.attrs or {}).get("source_type") == "tanker"]
        tds = [float(r.attrs["tds"]) for r in tankers if (r.attrs or {}).get("tds") is not None]
        phs = [float(r.attrs["ph"]) for r in tankers if (r.attrs or {}).get("ph") is not None]
        quality = ({"tds_min": min(tds), "tds_max": max(tds), "ph_min": min(phs), "ph_max": max(phs)}
                   if (tds and phs) else None)

        water_provisional = (not live.opening_fresh) or (not live.current_complete)
        round_missing = not live.opening_fresh

        water = {
            "today_consumption_kl": float(live.consumption_kl) if live.consumption_kl is not None else None,
            "today_provisional": water_provisional,
            "round_missing": round_missing,
            "main_stock_kl": main_stock,
            "main_capacity_kl": float(stock.main_capacity_kl or 0),
            "main_pct": round(main_stock / float(stock.main_capacity_kl) * 100) if stock.main_capacity_kl else None,
            "fire_stock_kl": float(stock.fire_total_kl or 0),
            "fire_capacity_kl": float(stock.fire_capacity_kl or 0),
            "days_of_cover": round(days_cover, 1) if days_cover is not None else None,
            "avg_daily_kl": round(avg_daily) if avg_daily is not None else None,
            "received_total": float(live.inflow_total or 0),
            "received_tanker": float(live.inflow_tanker or 0),
            "received_manjeera": float(live.inflow_manjeera or 0),
            "received_borewell": float(live.inflow_borewell or 0),
            "tanker_count": len(tankers),
            "quality": quality,
            "trend": trend,
            "stock_by_service": [
                {"service": sv.service, "current_kl": float(sv.current_kl or 0),
                 "capacity_kl": float(sv.capacity_kl or 0),
                 "tanks": [{"name": t.name, "current_kl": float(t.current_kl or 0),
                            "capacity_kl": float(t.capacity_kl or 0), "pct": t.level_pct}
                           for t in sv.tanks]}
                for sv in stock.services
            ],
            "hourly": _hourly_trend(db, 24).model_dump(),
        }

        # ── Action tracker ───────────────────────────────────────────────────
        counts = dict(db.execute(
            select(ActionItem.status, func.count()).group_by(ActionItem.status)
        ).all())
        open_items = db.execute(
            select(ActionItem).where(ActionItem.status.in_(OPEN_STATUSES))
        ).scalars().all()
        bands = {"green": 0, "yellow": 0, "orange": 0, "red": 0}
        overdue = 0
        for it in open_items:
            d = _days_in_status(it, now)
            if d <= 2:
                bands["green"] += 1
            elif d <= 4:
                bands["yellow"] += 1
            elif d <= 7:
                bands["orange"] += 1
            else:
                bands["red"] += 1
            if d > AGE_OVERDUE_DAYS:
                overdue += 1

        awaiting = db.execute(
            select(ActionItem).where(ActionItem.status == AWAITING_MC)
            .order_by(ActionItem.status_since.asc().nulls_last()).limit(6)
        ).scalars().all()
        recent_done = db.execute(
            select(ActionItem).where(ActionItem.status == "completed")
            .order_by(ActionItem.completed_at.desc().nulls_last()).limit(5)
        ).scalars().all()

        awaiting_mc_n = counts.get(AWAITING_MC, 0)
        actions = {
            "not_started": counts.get("not_started", 0),
            "in_progress": counts.get("in_progress", 0),
            "awaiting_mc": awaiting_mc_n,
            "completed_total": counts.get("completed", 0),
            "open_total": sum(counts.get(s, 0) for s in OPEN_STATUSES),
            "overdue": overdue,
            "age_bands": bands,
            "awaiting_mc_items": [{"id": str(it.id), "title": it.title, "owner_role": it.owner_role,
                                   "days": round(_days_in_status(it, now))} for it in awaiting],
            "recent_completed": [{"id": str(it.id), "title": it.title,
                                  "completed_at": it.completed_at.isoformat() if it.completed_at else None,
                                  "completed_by": it.completed_by} for it in recent_done],
        }

        # ── Soft Services staffing (agreed vs deployed) ──────────────────────
        staffing = agreed_staffing_summary(db, now.astimezone(_IST).date())
        # departments deployed short of their agreed roster today
        staff_short = [s for s in staffing if s["tracked"] and s["has_data"] and s["short"] > 0]
        staff_missing = [s for s in staffing if s["tracked"] and not s["has_data"]]  # no sheet filed yet
        staff_red = [s for s in staff_short
                     if s["agreed_total"] and (s["short"] / s["agreed_total"]) * 100 >= STAFF_SHORT_RED_PCT]
        staff_amber = [s for s in staff_short if s["short"] >= STAFF_SHORT_AMBER and s not in staff_red]
        # ── Housekeeping today: plan + coverage (HK tile) ────────────────────
        _today = now.astimezone(_IST).date()
        _plan = _build_day_plan(db, society_id, _today)
        _items = [*_plan.daily, *_plan.weekly, *_plan.monthly]
        hk_plan = {
            "planned": sum(1 for i in _items if i.included),
            "total": len(_items),
            "frozen": _plan.frozen,
            "daily": sum(1 for i in _plan.daily if i.included),
            "weekly": sum(1 for i in _plan.weekly if i.included),
            "monthly": sum(1 for i in _plan.monthly if i.included),
        }
        _cons = get_consolidated(society_id, _today)
        _towers = [g for g in _cons.groups if g.cluster_id]
        hk_coverage = {
            "towers_total": len(_towers),
            "towers_signed": sum(1 for g in _towers if g.verify_status == "verified"),
            "spots_total": sum(g.total for g in _cons.groups),
            "covered": sum(g.covered for g in _cons.groups),
            "rounds_done": sum(g.rounds_done for g in _cons.groups),
            "confirmed": sum(g.confirmed_count for g in _cons.groups),
            "pending_signoff": _cons.pending_signoff,
        }
        hk_open_fixes = db.execute(
            select(func.count()).select_from(ChecklistObservation)
            .where(ChecklistObservation.status == "open")
        ).scalar() or 0
        soft_services = {
            "day": _today.isoformat(),
            "staffing": staffing,
            "short_count": len(staff_short),
            "hk": {"plan": hk_plan, "coverage": hk_coverage, "open_fixes": int(hk_open_fixes)},
        }

        # ── Health (auto) ────────────────────────────────────────────────────
        reasons: list[str] = []
        health = "green"
        if days_cover is not None and days_cover < COVER_RED_DAYS:
            health = "red"; reasons.append(f"Only {round(days_cover,1)} days of water cover")
        if overdue > 0:
            health = "red"; reasons.append(f"{overdue} action{'s' if overdue != 1 else ''} overdue >7 days")
        def _shift_detail(s: dict) -> str:
            short_shifts = [f"{sh['shift']} −{sh['short']}" for sh in s.get("shifts", []) if sh.get("short")]
            return f" [{', '.join(short_shifts)}]" if short_shifts else ""
        for s in staff_red:
            health = "red"; reasons.append(f"{s['label']}: {s['present']}/{s['agreed_total']} deployed ({s['short']} short){_shift_detail(s)}")
        if health != "red":
            for s in staff_amber:
                health = "amber"; reasons.append(f"{s['label']}: {s['short']} below agreed strength{_shift_detail(s)}")
            if awaiting_mc_n > 0:
                health = "amber"; reasons.append(f"{awaiting_mc_n} awaiting MC approval")
            if round_missing:
                health = "amber"; reasons.append("Today's 6:30 water round not logged")
            elif water_provisional:
                health = "amber"; reasons.append("Water reading still provisional")
            if days_cover is not None and days_cover < COVER_AMBER_DAYS:
                health = "amber"; reasons.append(f"{round(days_cover,1)} days of water cover")
        if not reasons:
            reasons.append("All clear")

        attention = {
            "awaiting_mc": awaiting_mc_n,
            "overdue_actions": overdue,
            "water_provisional": water_provisional,
            "round_missing": round_missing,
            "staff_short": len(staff_short),
            "staff_sheets_missing": len(staff_missing),
        }

        return {
            "as_of": now.isoformat(),
            "health": health,
            "health_reasons": reasons,
            "attention": attention,
            "water": water,
            "actions": actions,
            "soft_services": soft_services,
        }
