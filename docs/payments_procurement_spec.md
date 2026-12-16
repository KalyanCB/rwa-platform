# Payments & Procurement — module spec

A **configurable, expandable workflow engine** for how Lansum (and any society) moves work
from request → approval → payment. The seven current Lansum flows are **seed data**, not
hardcoded logic: a society can add/edit flows, stages, roles, thresholds and signatory rules
from the Configuration area without a code change.

## Principles
- **Config-driven.** A flow is a `WorkflowDefinition` + ordered `WorkflowStage`s stored as
  data (same philosophy as the checklist/template engine). New flow = new rows.
- **Amount-gated stages.** Each stage can carry `amount_min` / `amount_max`; the engine only
  runs stages whose band matches the request amount. Petty cash is *not* special-cased — it
  is simply a `pay_direct` stage with `amount_max = threshold`, while the approval/cheque
  stages carry `amount_min = threshold`.
- **Pluggable actions & signatory rules.** A stage names an `actor_role` and an `action`
  (raise, gather_quotes, verify_attendance, approve, prepare_voucher, prepare_cheque, sign,
  work_order, verify_work, disburse, pay_direct, acknowledge). Sign stages carry a
  `signatory_rule` like `ANY2_OF:T,GS,P` or `ALL:GS`.
- **One engine, every flow.** Requests of all types share one lifecycle + one audit trail.

## Entities

### Config (MC-managed, under Configuration → Payments & Procurement)
- **WorkflowDefinition**: `code`, `name`, `category` (payment | agreement | statutory | other),
  `petty_cash_threshold` (nullable), `active`, `display_order`, `attrs`.
- **WorkflowStage**: `workflow_id`, `seq`, `code`, `name`, `actor_role`, `action`,
  `signatory_rule` (nullable), `amount_min` (nullable), `amount_max` (nullable),
  `optional` (bool), `attrs`.

### Operate (the live requests)
- **PaymentRequest**: `workflow_code`/`workflow_name` (snapshot), `title`, `department`
  (service-contract dept code, nullable), `vendor`, `amount`, `service_contract_id` (nullable),
  `amc_id` (nullable), `raised_by`, `status` (open | in_progress | approved | paid | rejected
  | cancelled | closed), `current_seq`, `attrs`.
- **PaymentRequestEvent** (audit): `request_id`, `seq`, `stage_code`, `action`, `actor`,
  `actor_role`, `decision` (done | approved | rejected | signed | paid), `note`,
  `signatories` (jsonb), `at`.

## Engine
- **Applicable stages** = the definition's stages ordered by `seq`, filtered to those whose
  `[amount_min, amount_max]` band contains the request amount (null = unbounded).
- **Create** → `current_seq` = first applicable stage.
- **Act** → the current stage's `actor_role` (or a privileged user) performs its `action`,
  which appends an event and advances `current_seq` to the next applicable stage. `sign`
  stages require the `signatory_rule` to be satisfied (the chosen signatories recorded on the
  event) before advancing. `reject` sets status `rejected` and stops.
- **Terminal** = no next applicable stage → `status` = closed/paid.

## Seeded Lansum flows (defaults)
1. **regular_invoice** (payment) — vendor raise → CRM verify_attendance → voucher → MC approve → cheque → `ANY2_OF:T,GS,P` sign → disburse.
2. **material** (payment) — FM/AFM raise (indent) → CRM gather_quotes → MC approve → voucher → cheque → sign → disburse.
3. **repair** (payment) — raise → quotes → MC approve → **advance** voucher/cheque/sign → CRM work_order → vendor execute → FM verify_work + CRM verify_attendance → **final** voucher → MC approve → cheque → sign → disburse.
4. **project** (payment) — same as repair (differs by threshold/scale only).
5. **statutory** (statutory) — Accountant raise → `ANY2_OF:T,GS,P` sign → disburse. (signature count TBC — may be configurable to 1.)
6. **contract_renewal** (agreement) — FM/CRM gather_quotes → MC approve → `ALL:GS` sign → executed contract (updates service_contracts / AmcContract).
- **Petty cash**: every payment flow's chain stages carry `amount_min = petty_cash_threshold` (₹1000) and a `pay_direct` stage (CRM/Accountant) carries `amount_max = threshold`.

## RBAC
- **Config**: `require_finance_manage` = committee (MC) / platform admin.
- **Create request**: FM / AFM / CRM / Accountant / committee.
- **Stage action**: principal's role must equal the stage's `actor_role` (privileged bypass).
- **Signatories (T/GS/P offices)**: v1 records which office(s) signed and requires the actor
  to be committee; a formal MC-office → member map and corresponding-MC-portfolio routing are
  phase 2.

## Phasing
- **v1 (this build):** engine + config CRUD + seed + request lifecycle + audit; Configuration
  screen (view/seed/toggle/threshold/stage list) and an operate Requests screen (list, raise,
  act with timeline). Amount gate + signatory rules enforced.
- **Phase 2:** MC-office/member map + corresponding-MC-portfolio routing, voucher/cheque
  documents & numbering, reconciliation, attendance pull wired to the live deployment sheet,
  budgets, notifications.
