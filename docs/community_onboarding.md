# Onboarding a new community — can it be "just settings", or do we need a Welcome & Setup plan?

*Prepared for review. Question: if we bring on a new community tomorrow, how much of standing
it up can be done through settings / a guided "Welcome & Setup" flow, and what would it take
to build that?*

---

## 1. What it took to stand up Lansum Etania (the honest baseline)

Lansum's live footprint on prod today:

| Layer | Count | How it got there |
|---|---|---|
| Society + admin | 1 + 1 | `register_society` (platform provisioning) |
| Roles | 19 | **auto-seeded** (`_seed_roles` — canonical Committee/Mgmt/Staff + default RBAC) |
| Location types | 14 | seeded taxonomy (unit, shafts, lobby, tank, …) |
| Clusters (towers/podium/clubhouse/plant) | 11 | hand-built |
| Sub-clusters (floors/spots) | 222 | hand-built |
| Assets | **4,864** | bulk / hand-built |
| Checklist templates / sections / tasks | 5 / 18 / 95 | hand-built in Form Builder |
| Reading templates / items | 10 / 129 | hand-built |
| Service contracts (agreed capacity) | 8 | hand-entered (this week) |
| AMC contracts | 2 | hand-entered |
| Payment workflows | 0→6 | **seed-defaults** (new, one click) |
| Members | 21 | hand-entered |

**Takeaway:** provisioning today creates a near-empty shell (society + admin). Roles/RBAC and
now payment workflows seed themselves; **everything else — the estate structure, the 4.8k-asset
inventory, the forms, the contracts and the people — was manual.** That's the gap a Welcome &
Setup plan has to close.

## 2. Can it be "just settings"?

**Partly — and it's worth being precise about which parts.** The work splits into three very
different kinds, and only one of them is a settings problem:

- **① Define (platform defaults → toggles):** roles & RBAC, location-type taxonomy, payment
  workflows, a starter library of checklist/reading templates. These are *the same for most
  communities*. They should **auto-seed on create** (or be one-click), then be tweakable in
  Configuration. → **Yes, settings.** (Roles, workflows already do this; the rest should.)
- **② Structure (guided entry):** towers, floor counts, common-area spots, amenities. Small in
  volume, highly per-community, but *patterned* (e.g. "7 towers, G+14, 4 units/floor"). → **A
  short wizard that generates the structure from a few parameters**, not hand-building 222
  sub-clusters. Settings alone can't do it; a generator can.
- **③ Inventory & People (bulk):** 4,864 assets, 21+ members, contracts, meter lists. Volume
  work. → **Bulk import (CSV/template) + review**, never hand entry. Not a settings screen.

So the answer: **a new community is ~60% seed-defaults + ~15% a structure generator + ~25%
bulk import.** A pure settings page covers only the first slice; the value is in the wizard
that sequences all three and shows how far along you are.

## 3. Proposed: a "Welcome & Setup" plan (onboarding wizard)

A staged, resumable checklist the admin lands on at first login — each step is a screen, each
reports done/skipped, and a **readiness meter** shows % complete. Steps:

1. **Society profile** — name, city, timezone, operational-day boundary, logo/slug. *(settings)*
2. **Seed the essentials** — one action seeds roles+RBAC, location types, payment workflows,
   and a starter template library. *(auto / one-click)*
3. **Committee & management** — name the MC offices (President/GS/Treasurer), FM/AFM/CRM/
   Accountant. Drives approvals + cheque signatories. *(short form)*
4. **Estate structure generator** — "towers × floors × units", plus common areas & amenities →
   generates clusters/sub-clusters/locations. Editable after. *(wizard + generator)*
5. **Asset & meter import** — upload the asset register and meter list (CSV templates
   provided) → review → commit. *(bulk import)*
6. **Contracts & agreed capacity** — add service contracts (HK/Security/Garden/…) + AMCs;
   pick which deployment sheet each is measured against. *(form, now exists)*
7. **Forms review** — confirm/adjust the seeded checklist & reading templates for this estate.
8. **Members & access** — invite/import members, confirm role grants. *(bulk + form)*
9. **Go-live checklist** — readiness meter hits 100%; water day-boundary set, first rounds
   scheduled.

Each step is skippable and re-enterable; the estate can operate before every step is done
(graceful partial setup).

## 4. What it takes to build

Mapped against what exists:

| Capability | State today | Work |
|---|---|---|
| Society provisioning | ✅ `register_society` | extend to seed location types + call role/workflow seeds (S) |
| Roles/RBAC seed | ✅ `_seed_roles` | surface in wizard (S) |
| Payment-workflow seed | ✅ `seed-defaults` | surface in wizard (S) |
| Location-type seed | ⚠️ taxonomy exists, not auto | move into provisioning (S) |
| Template library (starter checklist/reading) | ❌ hand-built | build a **default-template catalogue** + "import to society" (M) |
| **Estate structure generator** | ❌ | new: params → clusters/sub-clusters/locations generator + preview (M–L) |
| **Bulk import (assets/meters/members)** | ❌ | new: CSV templates + validate + commit endpoints + review UI (L) |
| MC offices (President/GS/Treasurer) + portfolios | ❌ (finance spec needs it) | office→member map; also unblocks approvals/signatories (M) |
| **Welcome & Setup wizard shell** | ❌ | new: resumable step framework + readiness meter + per-step screens (M) |
| Onboarding state/progress model | ❌ | `onboarding_state` per society (which steps done) (S) |

**Rough sizing:** S≈½–1 day, M≈2–4 days, L≈1 week. A credible v1 (wizard shell + seed steps +
structure generator + one bulk importer) is ~2–3 weeks; full bulk import for every entity and
the template catalogue push it toward ~4–5 weeks.

**Build order (each shippable):**
1. Provisioning hardening — one call seeds society + roles + location types + workflows. *(S)*
2. Onboarding state + wizard shell + readiness meter. *(M)*
3. MC offices/portfolio map (also unblocks the Payments module's approvals & signatories). *(M)*
4. Estate structure generator. *(M–L)*
5. Bulk import framework (assets first, then members/meters). *(L)*
6. Default-template catalogue + push-to-society. *(M)*

## 5. Recommendation

- **Settings alone is not enough** — but **most of a new community is seedable**, and the rest
  is a *generator + importer* problem, not hand data-entry. The expensive, error-prone part of
  Lansum (222 floors, 4,864 assets) must never be repeated manually.
- **Highest leverage first:** harden provisioning to auto-seed (#1) and build the wizard shell
  with a readiness meter (#2) — that alone turns a blank shell into a guided path and makes the
  state visible. The **structure generator** (#4) and **asset bulk import** (#5) are what make
  onboarding genuinely fast.
- **Nice side-effect:** the **MC offices/portfolio** piece (#3) is also a hard dependency for
  the Payments & Procurement approvals/signatories — building it for onboarding pays twice.

*Open questions for you:* do new communities follow a regular tower/floor/unit pattern we can
generate from, or are they irregular? Do you have the asset register in a spreadsheet already
(drives the importer format)? And should onboarding be self-serve by the community admin, or a
guided setup your team runs on their behalf?
