# Time-apportioned water inflow (long fills that span the clock)

## Problem
An inflow (Manjeera/borewell/tanker) was a **point event**: one reading at a single `taken_at`,
with the whole volume credited to the one window (water-day, or hourly-trend interval) that
contains that timestamp. A fill that physically runs for hours — e.g. Manjeera 173 KL from
23:00 to 15:00 — therefore dumped its entire volume into a single hour/day:

- **Daily trend:** all 173 KL landed in the water-day holding the reading's timestamp; the
  other day got nothing → one day's consumption overstated, the adjacent day understated.
- **Hourly trend:** the whole 173 KL spiked into the single hour containing the timestamp,
  while the real fill hours showed ~0 (rising levels net negative, clamped to 0).

## Change
An inlet reading may carry an explicit receiving window in `attrs`:

- `recv_start` — ISO-8601 (IST) when the supply started
- `recv_end`   — ISO-8601 (IST) when it stopped

When both are present, `_inflows(t0, t1)` credits only the **fraction of the volume that
overlaps** the query window, assuming a uniform fill rate:

```
credited = volume * overlap([recv_start, recv_end], (t0, t1]) / (recv_end − recv_start)
```

So a 16-hour, 173 KL fill is split across every water-day and every hourly bucket it touches,
proportional to time. With no `recv_start`/`recv_end`, behaviour is unchanged — the whole
volume is credited at `taken_at` (back-compatible for tanker and instantaneous captures).

## Where it flows
- **Capture** (`_inlet_entry_attrs`) passes `recv_start`/`recv_end` through from the entry's
  attrs; validated start < end when both given.
- **Correct** (`InletCorrect` → `correct_inlet`) accepts `recv_start`/`recv_end` and stores
  them on the superseding reading.
- **Engine** (`_inflows`) apportions; both `_compute_day` (daily) and `_hourly_trend` consume it.
- **Frontend** inlet capture & correction add optional "started / stopped" time inputs.

## Note
Apportioning is uniform across the span. It does not model a variable fill rate; for that the
supply would need to be captured as multiple readings (one per hourly round), which the uniform
model approximates well for a steady municipal line.
