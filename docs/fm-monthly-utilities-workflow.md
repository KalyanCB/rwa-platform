# FM Monthly Utilities Workflow — Lansum Etania

How the Facility Manager (FM) closes the monthly prepaid-electricity + water billing cycle in the **"Revised Utilities Computation Template"** workbook (the "Utilities Book"). This document reverse-engineers the November 2026 book and records each step, its inputs, formulas, tariffs, verification method, and known caveats.

> **Status note (as captured for Nov-2026):** the per-flat/meter sheets (Recharges, EB/DG Mthly, Balances, Recon, Common, Solar) and the **Water Units / Bills & LateFees** sheets are completed through **November**. The **Vendor bills** and **Charges** sheets lag one month (completed through **October**) — vendors are billed in arrears and Charges pulls from prior-month workbooks via external links.

---

## 0. The metering system & monthly source files

**Site:** Lansum Etania — 561 prepaid smart meters. Towers A–G (A/B = 2 flats/floor, C/G = 4, D/F = 5, E = 6; 19 floors), plus `xG` commons, Clubhouse `CG`, EV chargers, and commercial units.

Each flat/unit has a **prepaid smart meter** with a ₹ wallet. Consumption is drawn against the wallet; residents recharge online. Two energy registers per meter:
- **EB** (`Wh Rec.`) = grid energy (tariff **₹8.25/unit**)
- **DG** (`Wh Del.`) = diesel-generator energy (tariff **₹40/unit**)

**Files the FM downloads each month** (all `.xls` that are really streamed XLSX — parse the sheet XML directly; `openpyxl.load_workbook` fails on them):

| File | Content |
|---|---|
| `December eb (N).xls` | EB export — 561 meter columns, 15-min cumulative `Wh Rec.` readings, col A = timestamp |
| `december dg (N).xls` | DG export — cumulative `Wh Del.` per meter |
| `december balance amount (N).xls` | Balance export — ₹ wallet balance per meter |
| `Recharge History for All Customers <month>.pdf` | Recharge transaction log (Customer ID = flat, date, Payment Mode, RC Amount) |

> The file names say "december" because they are exported at the start of December to close **November**. Each export covers `31/10 00:00 → ~01/12`.

### ⚠ Export timestamp gotcha (critical for any re-computation)
Column A timestamps are mostly text `dd/mm/yyyy HH:MM`, but two stretches are written as **corrupted Excel date-serials** that don't decode, AND those numeric runs are **missing ~29 readings** over the month. So you can neither trust the serials nor count rows by index. Reliable anchors = clean string-run edges:
- Row **after** `31/10/2026 23:45` = **01/11 00:00** (≈ idx 96)
- Row **after** `30/11/2026 23:45` = **01/12 00:00** (≈ idx 2946)

Per-flat **blank** cells → walk back to the previous non-blank ("previous instance available" rule). `Ev4` and `Dummey` appear in exports but not in the billing sheets — exclude.

---

## Step 1 — Recharges sheet

**What the FM does:** sums every recharge transaction per flat from the Recharge PDF and enters one number per flat into the current month column.

- Layout: col A = flat; row 1 = month columns (Mar-2025 → …); **Nov-2026 = col V**; **col W = Remarks**; a "Total" row at the bottom **double-counts** (ignore it).
- The FM reads the PDF recharge log, groups by Customer ID (flat), sums `RC Amount` for the month.

**Cash-recharge rules (do not flag these as errors):**
1. **Gateway-failure backend recharge** — if the payment gateway fails, FM does a manual **Cash** recharge; when the resident later pays online, FM reverses it as a **−Cash** entry.
2. **Meter-swap carry-over** — when a meter is replaced, FM moves the old meter's leftover balance to the new meter as a **Cash** recharge. These are flagged in the **Remarks (col W)**.

**Verification:** rebuild per-flat monthly totals from the PDF. Note `extract_tables()` drops ~17 page-break rows — recover them from raw text. Always read col W before flagging a short entry.
*Nov-2026 result:* all 560 flats matched except E304, whose Remarks explained a ₹2,350 meter-swap carry-over (FM correctly entered only the ₹1,000 real recharge). **FM correct.**

---

## Step 2 — EB Mthly & DG Mthly sheets (per-flat consumption)

**What the FM does:** for each flat, consumption = (reading at **01/next-month 00:00**) − (reading at **01/this-month 00:00**), computed separately for EB and DG. If a boundary reading is blank, use the previous available instance.

- Layout: col A = flat; row 1 = month columns (Apr-2024 → …); **Nov-2026 = col AG**. Values are hard-coded (FM pastes computed numbers).
- Bottom subtotal rows (EB Mthly): **563 Total** `=SUM(AG2:AG561)`, **564 Ratnadeep** `=AG264`, **565 Flats** `=SUM(AG2:AG557)−AG564`, **566 EV** `=SUM(AG558:AG561)`. (DG Mthly: 562 Total, 563 Ratnadeep, 564 Flats, 565 EV.)

**Verification:** recompute each flat's consumption from the EB/DG exports using the anchored boundaries + blank fallback, compare to the sheet.
*Nov-2026 result:* EB 559 flats max diff 0.00 (total 2,12,646 kWh); DG 559 flats max diff 0.00 (total 895 kWh). **FM correct.**

---

## Step 3 — Balances sheet (closing ₹ snapshot)

**What the FM does:** for each flat, record the ₹ wallet balance at **01/next-month 00:00** (previous available if blank).

- Layout: col A = flat, col B = Desc, month cols from Mar-2025; **col W = 01/11/2026**, **col X = 01/12/2026** (Nov closing).

**Verification:** compute each flat's balance at the 01/12 00:00 snapshot from the Balance export, compare to col X.
*Nov-2026 result:* 559 flats, 0 mismatches. **FM correct.**

---

## Step 4 — Recon sheet (per-flat ₹ consumption + low-usage flags)

**What the FM does:** adds a new month column (copy previous month's formulas), which derives each flat's monthly ₹ spend, breaks it into EB/DG units + charge, and flags flats with suspiciously low EB usage.

- Layout: A = Flat; B–F = monthly ₹ consumption (Nov = **col F**); G = Remarks; H = EB units; I = DG units; J = Charge; K = Gap; L–O = "Per Daily" block.
- **Monthly ₹ consumption (F)** `=Balances!W − Balances!X + Recharges!V` (opening balance − closing balance + recharges = what was spent).
- **Charge (J)** `=H×8.25 + I×40` (EB units × EB rate + DG units × DG rate).
- **Gap (K)** `=J − F` (reconciliation of charge-from-units vs balance-derived spend).
- The FM then reviews flats with **EB < 100 units** and adds a Remark (vocabulary: Empty / Occupied / Recently occupied / Sleepout / Interior works).

**Verification:** check F and J formulas, tie H against EB Mthly, confirm every EB<100 flat has a remark.
*Nov-2026 result:* F formula 0 deviations; J formula 0 deviations; H vs EB Mthly 0 mismatches; 41 flats EB<100, all 41 remarked (0 missed). **FM correct.**

---

## Step 5 — Solar sheet

**What the FM does:** adds the next-month reading column to the Readings table, then adds the current-month column to the Generation table as `current − previous`.

- Readings table (rows 1–7): meters C/D/E/F/G, cumulative; FM adds **col H = 01/12/2026**.
- Generation table (rows 11–17): `=<next-month reading> − <this-month reading>`; Nov = **col G**; Total = SUM.

**Verification:** recompute each meter's generation = reading difference.
*Nov-2026 result:* 0 formula/value deviations, Total 5,608.5. **FM correct.** ⚠ Raw readings not source-verifiable (no solar export shared).

---

## Step 6 — Common sheet (common-area / panel meters)

**What the FM does:** adds the next-month reading column (manual readings) to the Readings table, then adds the current-month column to the Consumption table (copy previous formula), applying a **×1000 rule** to specific panel meters.

- **Readings table** (rows 1–~39, cumulative): CSP per tower A–G, Club House, STP, WTP, Fire Panel, DG battery, Fire-Pump panels A–G, exhaust fans, tennis court, ~14 Club House sub-meters. FM adds **col H = 01/12/2026**.
- **Consumption table** (rows ~43–81): `=Hread − Gread` per meter; Total rows = SUM. Nov column = **col G**.
- **⚠ Special ×1000 rule:** 14 panel meters read in MWh-scale units, so their consumption formula is `=(Hread−Gread)×1000`: all CSP A–G, Club House, STP, WTP, plus Fire-Pump "B", Club House A/C-outdoor, Security-room, 6th-floor-office. The rest are plain differences. When adding the new column, the ×1000 **set must be preserved identically** to the prior month.
- Quirk to eyeball: Fire-Pump "B" is ×1000 but Fire-Pump "A" is not (both read ~320) — per-meter unit difference.

**Verification:** confirm each new-column formula = prior-column formula shifted one month; confirm the ×1000 set is unchanged; recompute values; check totals.
*Nov-2026 result:* formula-copy 0 deviations; ×1000 set identical to Oct; values recompute 0 mismatches; totals 87,831.1 (row 66) / 8,151.2 (row 81). **FM correct.** ⚠ Raw Dec readings not source-verifiable (no common-meter export shared).

---

## Step 7 — Vendor bills sheet (commercial tenants)

**What the FM does:** adds the latest cumulative reading column (manual) to the Readings table, then adds the matching consumption column (`current − previous`).

- 15 commercial sub-meters: 7 Block Laundries (A–G), Pink Blues Gents + Ladies (salon), Club House Restaurant, E School, Kiddy Palace, IRA Pharmacy, **Airtel Tower** (biggest ~3,000/mo), Doctor room.
- Readings (rows 1–16, cumulative); Consumption (rows 20–35) `=cur − prev`, Total = `SUM`.
- **⚠ Vendors lag one month:** the latest column is the **current month 1st** (Nov book → 01/11/2026, col Z), so the newest consumption = **October** (01/10→01/11), one month behind the resident/common tables. Vendors billed in arrears.
- Header year labels are drag-fill-glitched (say 2025 where they mean 2026; values are fine).

**Verification:** recompute every consumption cell = reading difference; check formula copy; handle meter resets.
*Nov-2026 result:* latest column (Z) all 15 vendors recompute exactly, Total 5,345.6 ties. **Current work correct.** Legacy blemishes (historical, not this month): A-Block-Laundry Mar-2025 cell F20 has a stray `=C20*D20` → shows 0 not ~124; Pink-Blues-Ladies hardcoded flat 268 for Nov25–Feb26 (faulty-meter estimate) and 341 at Jul-2026 (meter reset 14961→341, overridden correctly). ⚠ Raw readings not source-verifiable.

---

## Step 8 — Overall sheet (estate-wide energy balance / loss)

**What the FM does:** adds a new month column — enters the one manual Total-units figure and extends four formulas that pull from EB Mthly and Common.

- Cols B→U = Apr-2025 → Nov-2026; **Nov = col U**. Col map: Overall U → EB Mthly col AG → Common col G.

| Row | Line | Source |
|---|---|---|
| 2 | **Total units** (whole estate) | **manual** — main HT / DISCOM meter |
| 3 | **Flats + EV** ("Axonify") | `='EB Mthly'!<col>565 + <col>566` |
| 4 | **Ratnadeep** | `='EB Mthly'!<col>564` |
| 5 | **Common Area (Computed)** | `= Total − (Flats + Ratnadeep)` (by difference) |
| 6 | **Common Area (Known)** | `= Common!<col>66` (metered; populated from Jul-2026 on) |

**Output = the gap** (row 5 − row 6) = unaccounted energy (line/transformer losses, unmetered loads, metering error, theft).

**Verification:** tie U3 = EB Mthly Flats + EV; U4 = Ratnadeep; U3+U4 = EB Mthly Total; U5 = Total − sub-metered; U6 = Common total.
*Nov-2026 result:* U3=214,249.51, U4=3,003.6 (U3+U4=217,253.11 = EB Mthly Total), U5=98,226.89, U6=87,831.06 — all tie. Gap ≈ **10,396 units ≈ 3.3%** of total (Aug–Oct ~9–11k; **Jul-2026 outlier ~54k / 15.6% — flag**). ⚠ U2 (Total units) not verifiable without the main-meter bill — it is the single input driving the loss figure.

---

## Ratnadeep — how the supermarket tenant is handled

Ratnadeep is a **commercial retail tenant** on one prepaid meter, code **`EG5`**, at **row 264** inside the flats block of both EB & DG Mthly. It is tracked and billed as a separate consumer:

1. **Carve its units out of flats:** EB Mthly row 564 (`=AG264`) and DG Mthly row 563 (`=AG264`) pull the meter; the **Flats** subtotal then subtracts it (`SUM − AG564`) so residents don't pay for the shop.
   - *Nov-2026:* EB 3,003.6 units, DG 17.65 units.
2. **Bill it for BOTH grid + generator (Charges sheet):**
   - r9 **Ratnadeep Electricity Bill** = EB units × ₹8.25
   - r14 **Ratnadeep Diesel Bill** = DG units × ₹40
   - r10 **Ratnadeep Actual Bill charged** = `r9 + r14`
   - *Oct example from sheet:* 30,492.41 + 3,939.20 = ₹34,431.61. *Computed Nov (not yet in book):* 3,003.6×8.25 + 17.65×40 = **₹25,485.70**.
3. **Deduct from society cost:** the LEWA electricity expense subtracts Ratnadeep (with Flats+EV, Recon gap, Vendors) so the shop's power never lands on residents.

---

## Step 9 — Water Units sheet (monthly water volumes, KL)

**What the FM does:** enters two manual volumes per month; the rest are formulas.

- Cols B (Apr-2023) → **AS = Nov-2026**.
- **Metro Water (r2)** — municipal/HMWSSB supply volume (manual). *Nov:* 8,807 KL.
- **Tanker Water (r3)** — private tanker volume (manual). *Nov:* 511 KL.
- **Total Consumption (r4)** `=SUM(r2:r3)` → 9,318 KL.
- **Water Capacity (r6)** = sanctioned slab capacity per day (currently **350** KL/day; previously 278).
- **Slab KL (r5)** `=r6 × DAY(EOMONTH(col1,0))` = capacity × days-in-month = the cheap-rate threshold. *Nov (30d):* 350×30 = 10,500 KL.
- **Previous Water Capacity (r8)** = 278; **Previous Slab KL (r7)** `=r8 × days` = old threshold (8,340), kept for the savings comparison.

---

## Step 10 — Bills & LateFees sheet (water bill under slab tariff + late fees)

**What the FM does:** enters the actual invoices + any late fees; formulas compute the slab bill and the savings.

- Cols B (Apr-2023) → **AS = Nov-2026**.
- **Metro Water Bill (r2)** — actual HMWSSB invoice (manual). *Nov:* ₹1,19,044.30.
- **Tanker Water Bill (r3)** — actual tanker invoices (manual). *Nov:* ₹56,210.
- **Metro Computed Bill (r4)** `=IF(Metro < SlabKL, Metro×13.5, SlabKL×13.5 + (Metro−SlabKL)×54) + 150`.
  - **Water tariff: ₹13.5/KL within slab, ₹54/KL above slab, + ₹150 fixed.**
  - *Nov:* ₹1,19,044.50 — matches the actual bill to ±₹0.20 (tariff model validated).
- **Metro Old Slab Bill (r5)** — same formula on the old 278/day slab (r7). *Nov:* ₹1,67,118.
- **Savings (r6)** `=r5 − r4` = benefit of the 278→350 KL/day capacity enhancement. *Nov:* ₹48,073.50.
- **Tanker ₹/KL (r7)** `=IF(tanker=0,0, bill ÷ tanker KL)`. *Nov:* 56,210 ÷ 511 = ₹110/KL.
- **Water Late Fees (r9)** / **EB Late Fees (r10)** — manual (Nov: 0; Oct EB late fee was ₹2,130).

---

## Step 11 — Charges sheet (billing consolidation & account payment split) — **done by the ACCOUNTANT, not the FM**

> **Role handoff:** the FM completes Steps 1–10 (meter + water data). The **Accountant** then does the Charges sheet: the final cost allocation, ₹/sq.ft, and bank-account settlement.
> Currently filled through **October** (col F); Nov (col G) not yet done. Several formulas reference prior-month workbooks via external links `[1]`, `[2]`. "LEWA" = Lansum Etania Welfare Association (the society). *Worked numbers below = October (col F).*

**A. Inputs (actual invoices, keyed manually):** r2 Electricity Bill 29,24,625 · r3 Diesel Bill 1,03,760 · r4 Water Bill 1,25,497.80 · r5 Tankers Bill 0.

**B. Electricity carve-out** (each sub-metered consumer valued at tariff and removed):
- r7 **Flats+EV ("Axonify")** `=(EB Mthly Flats+EV)×8.25` = 20,87,434.06
- r8 **Reconciliation Gap** `=Recon!J565` = −866.52
- r9 **Ratnadeep Electricity** `=Ratnadeep EB×8.25` = 30,492.41
- r10 **Ratnadeep Actual Bill** `=r9+r14` = 34,431.61 (grid + diesel)
- r11 **Vendor Electricity** `=Vendor Total×8.25` = 48,237.75
- r12 **LEWA Electricity Bill** `=r2−r7−r8−r10−r11` = **7,55,388.10** (society's own electricity cost)

**C. Diesel carve-out:**
- r13 **Flats Diesel** `=(DG Mthly Flats+EV)×40` = 1,75,364.80
- r14 **Ratnadeep Diesel** `=Ratnadeep DG×40` = 3,939.20
- r15 **LEWA Diesel Bill** `=r3−r13` = **−71,604.80** ⚠ *negative = flats billed more for diesel (₹40/unit) than the actual diesel invoice = over-recovery; swings month to month (Sep +1,02,230).*

**D. LEWA summary → rate:** r17 Elec=r12 · r19 Diesel=r15 · r20 Water=r4 · r21 Tanker=r5 → **r22 Total LEWA Utilities `=SUM(r17:r21)`** = 8,09,281.10 ÷ r23 15,45,020 sq.ft = **r24 Rate/Sq.Ft ₹0.52**.

**E. Bank-account settlement (Kotak):**
- r26 **Prepaid → Electricity (3907)** `=r7+r8+r13` = 22,61,932.34 (prepaid-funded portion)
- r27 **Utilities → Electricity (3945)** `=r2−r26` = 6,62,692.66
- r28 **Utilities → Water (3945)** = r20 · r29 **Utilities → Tanker** = r21 · r30 **Utilities → Diesel** = r3

**F. Cross-check block (r32–45):** re-derives LEWA cost a second way — r36 LEWA Electricity (=r33−r34−r35) ties to r12; r43 Total (=SUM(r36,r39:r41)) ties to r22; r45 rate ties to r24. All three tie for October → sheet internally consistent.

**Purpose:** convert FM meter data + real invoices into (1) the society's true common-utility cost (after flats/EV/Ratnadeep/vendors pay their own share), (2) the ₹/sq.ft that feeds owner maintenance billing, (3) the inter-account payment plan; the duplicate block is a built-in reconciliation.

---

## Tariff & reference quick-sheet

| Item | Rate |
|---|---|
| EB (grid) electricity | ₹8.25 / unit |
| DG (diesel-gen) electricity | ₹40 / unit |
| Water — within slab | ₹13.5 / KL |
| Water — above slab | ₹54 / KL |
| Water — fixed charge | + ₹150 |
| Water slab capacity | 350 KL/day (was 278) |
| Total built-up area | 15,45,020 sq.ft |

**Key column anchors (Nov-2026 book):** Recharges `V` (+Remarks `W`) · EB/DG Mthly `AG` · Balances open `W` / close `X` · Recon `F` · Solar reading `H` / generation `G` · Common reading `H` / consumption `G` · Vendor `Z` (lag) · Overall `U` · Water Units `AS` · Bills & LateFees `AS` · Charges `F` (lag).

**Verification principle (recurring):** always test what is **displayed/computed**, not just that a formula exists — recompute from source where a source file exists (EB/DG/Balance exports, Recharge PDF), and clearly flag the inputs that are **manual and un-sourced** (Total units, Metro/Tanker bills, Common/Solar/Vendor raw readings).

---

*Reverse-engineered and verified against the November-2026 book. All current-month work verified correct; unverifiable manual inputs explicitly flagged above.*
