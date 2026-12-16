"""Auto-consolidate open Soft Services rounds that the supervisor didn't submit.

Policy: if a supervisor submits, great; otherwise at 4:45 PM IST we consolidate the
day's still-open rounds so FM/AFM have the full checklist to verify. Any open round
from a PAST day is also closed (a round is never left open across days).

Run daily just after 16:45 IST (= 11:15 UTC) via cron on the VPS:
    docker exec rwa-rwa-api-1 python /app/scripts/auto_finalize_rounds.py

Idempotent — only touches rows still in 'open'. Marks auto_finalized=True so the
board can show "auto-closed at 4:45" vs a manual submit.
"""
from datetime import datetime, time, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import select

from app.db.session import admin_session
from app.models import ChecklistSubmission

IST = ZoneInfo("Asia/Kolkata")
AUTO_AFTER = time(16, 45)


def run() -> int:
    now_ist = datetime.now(IST)
    today = now_ist.date()
    # Today's rounds only close once we're past 4:45 PM IST; earlier days always close.
    close_today = now_ist.time() >= AUTO_AFTER
    closed = 0
    # admin_session bypasses RLS → one sweep across all societies.
    with admin_session() as db:
        q = select(ChecklistSubmission).where(ChecklistSubmission.status == "open")
        q = q.where(ChecklistSubmission.round_day <= today) if close_today \
            else q.where(ChecklistSubmission.round_day < today)
        for sub in db.execute(q).scalars():
            sub.status = "live"
            sub.auto_finalized = True
            if sub.time_out is None:
                sub.time_out = datetime.now(timezone.utc)
            closed += 1
        db.commit()
    print(f"[auto-finalize] {now_ist:%Y-%m-%d %H:%M %Z}: consolidated {closed} open round(s)")
    return closed


if __name__ == "__main__":
    run()
