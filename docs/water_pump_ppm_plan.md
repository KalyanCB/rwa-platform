# Water Pump PPM — build spec (Part B)

Captured 2026-12-17 (Lansum Etania `le`). Confirmed with user across several messages.

## Scope — 10 potable-water pumps only

Fire and STP-process pumps are **separate departments — do not mix**.

| Set (section) | Pumps |
|---|---|
| Domestic Supply | Pump 1–4 |
| Kitchen Supply | Pump 1–3 |
| E1 Pump | ×1 |
| WTP Feeding | Pump 1–2 |

- **WTP = Sand + Carbon filters only** (fed by WTP Feeding pumps). The UF / chlorine / acid-alkali
  dosing / filter-press pumps are **STP**, not WTP → excluded.
- Excluded — Fire: Main ×8, Jockey ×8, DG ×8, Diesel Engine ×8 + Fire Pump Panels.
- Excluded — STP: Raw Sewage, Sludge, Decant, STP Supply, UF feed/backwash, dosing.
- (Possible later add: sand/carbon **filter** PPM — backwash/media — as WTP equipment, not pumps.)

## Department tag (no migration — stored in template `attrs`)

- Pump forms: `attrs.department = "Mechanical"`, `attrs.group = "water"`.
- Backfill existing checklist templates → `attrs.department = "HK"`.
- HK day-plan + checklist list **filtered to HK** (treat missing as HK), so pump forms never
  appear in HK's Planned-for-Today. Fire/STP mechanical can later be split by `group`.

## Forms (3, checklist engine, cadence in attrs)

Each form = **one section per pump set** (Domestic Supply / Kitchen Supply / E1 / WTP Feeding).
Every item: pass/fail or a value, **+ big remarks + photo**.

**1. Daily Pump Shift Log** (`cadence=daily`) — one row per pump: status/mode · suction &
discharge pressure · gland leak · noise/vibration · motor temp · sump level + low-level cutoff ·
panel/alarms · standby ready.

**2. Monthly Pump PPM** (`cadence=monthly`) — per pump: amps R/Y/B vs rated · insulation (megger) ·
bearing greasing · coupling/alignment · vibration · gland/seal · pressure-switch/level test ·
NRV/foot-valve · strainer clean · terminal/earth · panel contactors & overload.

**3. Quarterly Pump PPM** (`cadence=quarterly`) — per pump: bearing/seal inspection · impeller &
wear-ring · flow/head vs rated · valve servicing · motor clean/blow-out · anti-corrosion ·
electrical test.

## Assignment & verification

- **Assignee: one OR MORE** of the MEP pool. Roster reality: only a generic **`MEP` role (4
  members)** exists — no distinct Plumber / Electrician / MEP-Supervisor role yet. Pool = those 4
  MEP members (multi-select). Designations (Plumber/Electrician) can be added later.
- **Multi-assignee** needs a list → store on the day-plan row's `attrs` (the single
  `assignee_membership_id` column stays for back-compat / primary).
- **Verified by FM.**

## Build order

1. Seed the 3 forms (sections per set + items) with the Mechanical/water tag + cadence;
   backfill existing templates to `department=HK`; filter HK day-plan/list to HK. Verify HK's
   Planned-for-Today is unchanged.
2. A minimal **MEP · Water Pumps** view: list the 3 forms by cadence, multi-assign from MEP
   members, fill (remarks/photo), FM verify. (These are filtered out of HK, so they need their
   own home — the first slice of the per-department Daily Routines.)

## Open / later

- Plumber/Electrician designations on MEP members (if the Super/Plumber/Electric split matters).
- Sand/Carbon filter PPM (WTP equipment).
- Due-date surfacing (last-done + frequency) for monthly/quarterly PPM.
