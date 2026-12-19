"""Consumption-day boundary.

A daily *closing* reading is often logged just after midnight (e.g. 00:21), but it belongs to
the day that just ended — not the new calendar day. So a consumption "day" runs from
DAY_CUTOFF_HOUR:00 IST to the same time the next day: any reading taken before 03:00 IST rolls
into the previous calendar day. Shared by every daily dashboard (electricity, STP, gas, glance)
so the rule is identical across disciplines."""
from datetime import date as _date
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")
DAY_CUTOFF_HOUR = 3  # readings before 03:00 IST count toward the previous day's close


def day_bounds(d: _date) -> tuple[datetime, datetime]:
    """UTC [start, end) for consumption day `d`: 03:00 IST(d) → 03:00 IST(d+1)."""
    t0 = datetime.combine(d, time(DAY_CUTOFF_HOUR, 0), tzinfo=IST)
    return t0.astimezone(timezone.utc), (t0 + timedelta(days=1)).astimezone(timezone.utc)


def day_upto(d: _date) -> datetime:
    """Inclusive latest instant (UTC) belonging to consumption day `d`."""
    return day_bounds(d)[1] - timedelta(microseconds=1)


def consumption_date(dt: datetime) -> _date:
    """Which consumption day a reading at `dt` falls in (before 03:00 IST → previous day)."""
    return (dt.astimezone(IST) - timedelta(hours=DAY_CUTOFF_HOUR)).date()
