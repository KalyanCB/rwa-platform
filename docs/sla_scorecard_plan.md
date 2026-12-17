# SLA Scorecard — plan (deferred; "take it later")

Source: Lansum Etania "LE @ RE SLA OCT-2026" sheet (tabs: **SUMMARY / MANAGEMENT / MEP / HK**).
Captured 2026-12-17. This is a **plan only** — not built. Build "Planned for Today" first
(done), then this.

## What the SLA sheet is

Per department, activities are grouped into three **cadence buckets**, each with a monthly
target count of tasks and a **90%-achievement → 90-point** score. Three parts per department:

| Part | Bucket                | Target (HK) | 90% line | Points |
|------|-----------------------|-------------|----------|--------|
| 1    | Daily                 | 390 / mo    | 351      | 90     |
| 2    | Weekly / Bi-weekly    | 12 / mo     | 10.8     | 90     |
| 3    | Monthly / Bi-monthly  | 9 / mo      | 8.1      | 90     |

Score per part = (achieved / target); ≥ 90% earns the 90 points (exact banding TBC with user).
SUMMARY tab rolls the three parts up per department and across HK / MEP / Management.

## HK activity catalog (the cadence source of truth)

**Daily (mandatory — already exist as checklist forms: Tower Floor Round, Common Area Round):**
Tower Cleaning ×7 (210), Deep Cleaning ×7 blocks — 1/day (30), Clubhouse Cleaning (30),
Litter pickup B1/B2/G (30), Dusting & Seating (30), B1 Chute/Washroom/Tennis (30),
Temple/Offices/Driver Rooms (30). → 390/mo.

**Weekly / Bi-weekly (6):** B2 Duct (4), Gate 3 (4), Temple water wash (4),
Solar panels cleaning (2), CCTV + Lights (2), Pump Rooms (2). → 12/mo.

**Monthly / Bi-monthly (9):** B1 Floor Cleaning (A–D), B1 Floor Cleaning (E–G, Ch),
B2 Floor Cleaning (A–D), B2 Floor Cleaning (E–G, Ch), Cobwebs & Pipes B1, Cobwebs & Pipes B2,
Terrace, Water Fountain cleaning, Podium Pressure Wash. → 9/mo.

(MEP and Management tabs not yet captured — get those sheets before building their scorecards.)

## How it connects to what's already built

- **Cadence** already lives in `ChecklistTemplate.attrs.cadence` (`daily|weekly|monthly`), set
  in Build Forms. Daily = mandatory.
- **Planned for Today** (`checklist_day_plans`) already tracks, per day, which weekly/monthly
  forms are *done* and who owns each. That is the raw signal for "achieved" counts.
- So the scorecard is largely an **aggregation layer** over existing data, not new capture.

## Proposed build (when we take it up)

1. **Seed the catalog** — create the 6 weekly + 9 monthly HK activities as separate checklist
   forms (`cadence` set), each one selectable in Planned for Today. (Deferred per user: "take
   SLA later." `B1 Monthly Dusting` already set to `monthly` as the first example.)
2. **Monthly targets** — store the per-bucket monthly target (e.g. HK daily 390). Options:
   a count on each form (expected completions/month) summed per bucket, or a per-department
   `sla_target` row. Prefer deriving from forms so it stays in step with the catalog.
3. **Achievement counter** — count completions per cadence bucket in the month:
   daily from consolidated rounds/confirmations; weekly/monthly from `checklist_day_plans`
   rows that were included **and** marked done (needs a `done`/completed flag on the day plan,
   or tie to a submission). Add that flag when we build this.
4. **Scorecard view** — per department: 3 parts (achieved / target / %, 90-pt banding) +
   SUMMARY rollup. New read-only screen (or extend exec-dashboard). Likely a new
   `GET /societies/{id}/softservices/sla-scorecard?month=` endpoint.
5. **Deployment-sheet alignment** — the HK Staff Deployment sheet (18 grouped rows) and the
   daily SLA activities describe the same ground differently (areas+headcount vs activities+
   counts). Decide whether to cross-link them (e.g. map deployment areas → daily activities) or
   keep them independent. **Ask the user** which, before wiring.

## Open questions for the user

- Exact scoring bands (is it binary at 90%, or linear/tiered below 90%?).
- Are "bi-weekly" / "bi-monthly" distinct cadences to track separately, or folded into
  weekly / monthly (current assumption: folded)?
- MEP + Management activity catalogs (need those tabs).
- Deployment-sheet ↔ SLA activity linkage (alignment task above).
