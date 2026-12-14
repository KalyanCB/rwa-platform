# 01 — Domain Map (Bounded Contexts)

Status: draft v0.1 · Companion to `00-architecture-and-principles.md`

The system decomposes into **bounded contexts**. Each owns its language, its rules, and a slice of the data spine. They communicate through the shared event log and a few well-defined references (asset, location/zone, person, issue). This map is the shared vocabulary — when we say "reading" or "issue" or "submission," it means the thing defined here.

---

## The shared spine (used by every context)

These are not a context; they are the substrate every context references.

- **Spatial spine** — `society → tower → floor → space/location`, plus an **outdoor zone registry** that references the spine but isn't a child of any floor. Locations grid: structure × level (19 floors→G, B1, B2 per tower; Clubhouse G–7 + B1/B2).
- **Asset registry** — every physical thing with a failure mode: pumps, transformers, DGs, lifts, tanks, meters, fixtures, movable/immovable equipment. Parent/cluster relationships for redundancy.
- **Event log** — immutable `readings` and `submissions` (+ entries). The append-only truth (P-2, P-3).
- **Person / membership** — persons modeled independently of societies; `membership = (person, society, tier, department, employer)`.
- **Metric catalog / thresholds / schedules / templates** — the configuration layer (P-4).

---

## Contexts

### C1 — Water
**Owns:** inlet metering (board + tankers), 15-tank inventory across 5 classes (drinking / main / reserve / emergency / fire), fill-priority rules, WTP treatment & transfer events, STP (SBR, 500 KLD, batch-shaped, shift logs, chlorination, blowers, compliance), dewatering/rainwater pits, tanker delivery two-step workflow, board/tanker billing reconciliation.
**Signature computations:** consumption deltas per tank/meter; recovery ratio; **shortage advisor** (levels + day-of-week demand + expected supply → divert vs. order); tanker verification triangle (challan vs meter vs level-rise); fire readiness %.
**Key rule:** fire tanks target 100%; gap ≤10% normal, >10% → internal transfer (source TBD). Fire tanks are manual-read (no sensor).

### C2 — Electricity
**Owns:** distribution topology (11kV → 2×1250kVA transformers → HT panel → EB1/EB2 cross-feeding PCC1/PCC2 → tower risers + CSP panels → facility sub-meters), the **meter tree** (every meter has a parent), feed-state/changeover events, HT bill predict-and-verify, MD-vs-contract, PF drift.
**Signature computation — the prepaid-system audit (flagship):** `Σ flat units (Elmeasure export) + Σ common (manual rounds) + losses = HT units purchased`; and `flat-rate revenue vs blended HT cost = monthly margin/subsidy`.
**Confirmed boundary (LEWA):** single-point HT; all flat meters are association-owned prepaid sub-meters on Elmeasure AMR, recharged via MyGate → **no flat re-billing module needed at LEWA**, only the audit layer. Manual tier = HT + PCC1/2 + 8 CSPs + facility sub-meters (electrician's existing daily read).
**Note:** other societies re-bill → the re-billing module *does* exist in the product; LEWA just doesn't switch it on. (See charges model in C9.)

### C3 — DG / Diesel
**Owns:** 4×500kVA DGs → sync panel → both PCCs; per-DG run events (EB-fail/test/manual), daily readiness checks (fuel/battery/coolant/oil/leaks), sync-panel daily state check (auto-mode ON — the silent killer), loaded test runs; diesel as a **tanker-pattern reconciliation** (level readings + fill events + burn curve → pilferage detection).
**Signature computations:** complete EB outage log (from auto-starts), run-hour rotation balance across 4 DGs, DG cost/unit vs EB rate, `purchased = burned + Δ(day tanks + barrels)`.
**Confirmed:** 640 L day-tank ×4 + ~1000 L barrel reserve, ~90% policy level (itself a monitored threshold); sync panel gives no metrics → run events are manual capture.

### C4 — Asset Registry & Census
**Owns:** the full fixed-asset register on the **movable/immovable axis** (different failure modes → different disciplines). Pumps (~45+, clustered with redundancy floors), electrical assets, lifts (28, two-vendor AMC), plants (STP/WTP/pool/fountains/RO), fire distribution (sprinklers/curtains/hydrant boxes via QR), lighting/fixture schedules (counts not identities), amenities & leased spaces.
**Immovable → maintenance problem:** PM calendar + spend-per-asset history. **Movable → custody problem:** QR tags, transfer log, periodic physical verification.
**Census** is the onboarding activation moment: one structured mobile-app walk per location populates the register while training staff.

### C5 — Operations
**Owns:** shifts (per-department config), **reading rounds** (dynamic schedules, entry-time validation), **deployment boards** (one mechanism, three departments — HK/Garden/Security), **zones** (shared spatial registry), **patrol checkpoints** (QR/NFC → verified coverage + geo-anchored observations), garden↔water coupling (irrigation log vs STP outlet), **waste management & composter** (daily cycle + circular compost→garden loop).
**Signature computations:** round completion %, checklist compliance, zone coverage freshness heat map, patrol checkpoint coverage, post-fill rate, % functional lighting.

### C6 — Maintenance & Compliance
**Owns:** checklist **templates** (frequency × asset scope × owner role, versioned — submissions reference the version filled), PM calendar (daily→shift rounds; monthly/annual→due queue with overdue flags), the **statutory compliance calendar** (28 lift licenses, CFO renewal, fire NOC, electrical inspectorate) with long-lead alerts, evidence capture (service-report photos, lab reports).
**Key idea:** operating-log-doubles-as-compliance-evidence (STP shift log, composter log, pool quality log).

### C7 — Issues & Complaints (the two-record bridge)
**Owns:** the platform **issue** — asset/location context, department assignment via deployment, fix evidence, repair-order trail. Resident complaints originate as **MyGate tickets**; when a ticket needs work it links to a platform issue. Staff-spotted defects enter directly (their native channel — no MyGate).
**Signature value MyGate can't provide:** complaint-to-asset correlation ("Tower D service lift → 9 tickets this quarter").
**Phase 1:** manual bridge (ticket number referenced on the issue); helpdesk connector later.

### C8 — Financial Governance
**Owns:** the **reconciliation matrix** (tankers, HMWSSB, EB/HT, diesel, three agency-manning invoices, re-billing, leases), the **repair-order state machine** (`raised → quotes → MC-approved → executed → verified → invoice → approved → cheque → WO issued → closed`) with three streams (recurring / ad-hoc / pre-approved recurring categories), **petty cash** (₹30k/month, >₹1,000 needs MC approval, threshold-dodge detection), **income side** (leases: rent due-vs-received, escalations, deposit ledger, renewal alerts; utility re-billing).
**Signature computations:** discrepancies caught (₹)/month/stream, manning invoice variance, repair-order cycle times, aging views per stage, lease collection %.
**Governance continuity:** MCs change annually; the approval/quote record does not ("every repair above ₹X had N quotes and an MC approval" = AGM-grade statement).

### C9 — Units, Charges & Tenancy
**Owns:** **units as first-class entities** (society/tower/floor/unit-no/type/area/occupancy/meter-links), CSV import against the spatial spine, per-society **charge configuration** (global `charge_components` catalog + per-society `unit_charge_config` — CAM basis, sinking fund, re-billing tariff, water charges, penalty/interest, vacancy treatment), versioned with effective dates so historical invoices reproduce.
**Positioning:** the platform is the **system of record for charge computation**; per society it either generates invoices natively or exports computed charges to their collection app. *Computation depth is the moat; collection is optional.* LEWA is prepaid → only the audit layer applies locally.

### C10 — Identity, Agencies & Multi-Tenancy
**Owns:** the tenancy root (`societies`), RLS enforcement, the **person/membership** model, **agency** entities with **portfolio views across served societies** (the go-to-market wedge — one agency adoption brings its whole portfolio), DPDP posture (per-tenant export/deletion, audit trails).

### C11 — Onboarding-as-Product
**Owns:** the guided wizard mirroring the discovery (society profile → structures → water topology → electrical single-line → workforce/shifts → zones/posts → amenities/leases), the census-as-activation flow, the **dynamic form builder** (compose checklists from field types, attach to locations/zones/assets, set frequency + owner role, publish versions), and the IC-driven onboarding playbook (8 stages, ~6–8 weeks to go-live).
**Phase-1 note (P-10):** the *playbook* runs manually for LEWA; the *product surfaces* (self-serve wizard, form-builder UI) come after LEWA value is proven.

---

## The MyGate boundary (draw it once, hold it)

| MyGate owns (resident-facing) | The platform owns (operations & reconciliation) |
|---|---|
| Attendance (all staff except MC) | Deployment boards, work evidence, everything behind the ticket |
| Visitor management | Asset/location context on every issue |
| Amenity bookings + charges (collection) | Turnover checklists + damage evidence that inform deposit decisions |
| Prepaid electricity recharge | The prepaid-system audit (losses %, margin/subsidy) |
| Resident complaint tickets (intake) | The platform issue: assignment, fix evidence, repair-order trail |

**Integration, not competition.** Phase-1 touchpoints are manual/export bridges:
- Monthly **attendance export (CSV)** → manning reconciliation.
- Complaint **ticket number** referenced on the platform issue.
Later connector candidates: helpdesk export/API; gate-log cross-check of tanker vehicles.

---

## Roles → permission tiers (from §4)

Fourteen named roles collapse into **4 tiers × department attribute**. A person record = `(person, tier, department, employer)`.

| Tier | Roles | Permissions (summary) |
|---|---|---|
| Governance | MC (10) | Dashboards, GB reports, audit log + approval actions (quotes, invoices, spends > ₹1,000) |
| Management | CRM, FM, AFM | Full: configure templates/thresholds/schedules, approve, assign, issues lifecycle |
| Supervisor | MEP, HK, Garden, SO/ASO, Fire Officer, CH Executive | Review/approve own department's submissions, assign, raise issues |
| Field | Electricians, plumbers, mason, carpenter, STP operators, HK staff, gardeners, guards | Submit checklists/readings for own department; view own history |

- `employer ∈ {association, facilities_agency, security_agency, garden_agency}` — drives manning-invoice reconciliation.
- Field-tier auth: **PIN / supervisor-issued identity** (no password ceremony); accountability comes from the log.
- **Department scoping:** a person sees only their department's items today. Focus drives adoption.
