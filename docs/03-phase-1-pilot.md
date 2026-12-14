# 03 — Phase 1 Pilot Slice

Status: draft v0.1 · Companion to the architecture, domain, and data-model docs

**The single job of Phase 1: prove design-partner value at LEWA with the fewest moving parts.** Scope creep before pilot is Open Risk #2. This doc fixes the boundary so we can say *no* to everything outside it and *yes, later, as configuration*.

---

## What ships in Phase 1 (and nothing else)

From discovery §11, the proposed pilot — four highest-value flows plus the water reading round:

1. **Water daily reading round** — meters (board + tanker inlets, common water meters) + 15 tanks + STP tank levels. Offline mobile (Expo/RN) capture, previous-value prefill, < 2 min/round target.
2. **STP daily shift log** — the highest-stakes Phase-1 checklist: inlet/outlet flows, batch records, pH, MLSS, color, chlorine dosed, all tank levels; 3-shift accountability.
3. **Tanker delivery workflow** — two-step stateful event (arrival → completion) with computed volume, TDS band check, and a **generated receipt** (PDF/image to supplier via WhatsApp, archived on record).
4. **Fire pump-room daily check** — 8 pump rooms, QR-scanned; pressure/leak/battery/diesel; the "verify-don't-assume" readiness evidence.

Plus the **supervisor in-app review loop** over all four — the adoption lever.

**Run mode:** parallel with existing WhatsApp/Excel practice. *Never cutover* — the old registers die of neglect once the app is proven (onboarding principle §13).

---

## Why these four (value density)

- All four are **daily, high-frequency** → the habit forms fast and the value compounds.
- Water + STP + tanker together instantiate the **reconciliation identity** (P-5) end-to-end: the tanker verification triangle and STP recovery ratio are computable in week one.
- Fire pump-room check is the cleanest **verify-don't-assume** (P-9) win — pure evidence, low data complexity, life-safety weight.
- Together they exercise **every architectural primitive** (event log, templates-as-data, offline capture, generated document, supervisor review) on a small surface — a true vertical slice.

---

## Tables touched (subset of `02-data-model.md`)

Phase 1 stands up only what these flows need:

- **Spine:** `societies`, `structures`, `locations`, `persons`, `memberships`, `assets`, `asset_clusters` (fire pump rooms, STP pump set), `asset_categories` [GLOBAL].
- **Water/STP topology:** `tanks`, `tank_fill_rules`, `meters` (water subset), `reading_schedules`.
- **Event log:** `readings`, `submissions`, `submission_entries`, `checklist_templates` (+ `template_items`), `transfers` (STP/water).
- **Tanker:** `tanker_deliveries`, `suppliers` (tanker only).
- **Config:** `metric_catalog` [GLOBAL] (water/STP metrics), `thresholds` (fire tank tolerance, TDS band, STP limits), `audit_log`.
- **Evidence:** central `evidence` store (photos, generated receipts).

**Deferred to later phases (schema exists under RLS from migration 1, but not exercised):** electricity/DG modules, full asset census, financial governance (repair orders, petty cash, leases), issues↔MyGate bridge, deployment boards, compliance calendar beyond STP, charges/units billing, dynamic form-builder UI, connectors.

---

## What we deliberately do NOT build in Phase 1

- ❌ Dynamic form-builder **UI** — templates are data (P-4), but *we* author the four templates directly; the admin builder surface waits (C11, P-10).
- ❌ Any **connector** (Planet Smart, Elmeasure, MyGate) — manual is the floor (P-7). Sensor ingestion is a Phase-2 accelerator.
- ❌ Electricity, DG/diesel, lifts, lighting, amenities, leases, petty cash, repair orders.
- ❌ Self-serve onboarding, agency portfolio views (P-10).
- ❌ LLM narrative/NL-query — comes after the deterministic numbers exist and are trusted (P-1).

---

## Success gate (from onboarding playbook §13, stage 7)

Phase 1 is "done" when:
- **2 consecutive weeks ≥ 85% round/checklist completion** across the four flows, **and**
- **supervisors reviewing unprompted** (the review loop has become habit, not a nag), **and**
- the **tanker verification triangle** and **STP recovery ratio** produce numbers the FM trusts enough to act on, **and**
- fire readiness is provable ("% days all 8 fire tanks within tolerance" + pump-room check coverage).

Exit → expansion waves every 2–3 weeks (full MEP → HK/garden/security → financial workflows → dashboards & GB report), and the **first auto-generated monthly MC report**.

---

## Open items that gate Phase 1 build (must collect from FM)

These are the residuals from §14 that actually block the pilot (most residuals do *not*):

- **Tank calibration** — capacity + level→volume mapping for all 15 tanks (drawings). Without this, tank readings are levels not volumes. *Highest-priority collect.*
- **Checklist/register formats with photos** — we mirror existing formats (P-8); need the current STP shift log, fire pump-room register, and water reading sheet. §14.1 flags this as "the single highest-value collect outstanding."
- **STP specifics** — actual daily throughput vs 500 KLD rated; UF pass-through wording vs CFO; current shift-log parameters (mostly captured in §5.4).
- **Fire tank transfer source** — reserves-via-transfer-pump vs T1·T2 (affects the >10%-gap workflow).
- **Tanker receipt format** — supplier expectations, vehicle capacities per supplier (for the generated receipt).
- **Reading schedule confirmation** — the ~06/10/14/18/20/23 rounds and per-round scope.

None of these block *schema* design — they block *seeding LEWA's configuration*. We can build the engine while collecting.

---

## Suggested build order within Phase 1 (for when we start)

Not a commitment — a sketch to react to:

1. **Migration 0** — tenancy + RLS skeleton (`societies`, `persons`, `memberships`, RLS policies) + the spine (`structures`, `locations`, `assets`). Prove RLS isolation with a test.
2. **Event log core** — `readings` + `checklist_templates`/`submissions` with the immutable/supersede discipline; one seeded template (STP log).
3. **Offline mobile capture shell** (Expo/RN) — auth (PIN for field), department-scoped round view, `expo-sqlite` offline queue + reconnect sync, previous-value prefill.
4. **Water reading round + tank calibration** — meters/tanks seeded from LEWA config; consumption deltas derived.
5. **Tanker workflow + generated receipt** — two-step event, verification triangle, PDF/image receipt.
6. **Fire pump-room check** — QR-scanned, 8 rooms, readiness KPI.
7. **Supervisor review loop + minimal dashboard** — completion %, the reconciliation numbers, fire readiness.

Each step is demoable to the FM; we don't move to the next until the prior earns a nod.
