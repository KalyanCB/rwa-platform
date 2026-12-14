# 05 — Access Control, RBAC/ABAC & Maker-Checker

Status: draft v0.1 · Design partner: LEWA (Lansum Etania) · Author: design spec for review (no code yet)

This document specifies the **authorization layer**: who can log in, what each role may do (RBAC + ABAC), and the **dual-authorization (maker-checker)** workflow where a change made by one committee member must be approved by another before it takes effect. It is the build reference for the phased rollout in §10. Nothing here is implemented yet — access control is currently a single `platform_admin` token gating all 45 mutating endpoints.

---

## 1. Goals & non-goals

**Goals**
- **App Admin** = absolute, unrestricted, no approval required (platform operator / us).
- **Committee (MC)** = **same absolute access as App Admin**, applied directly — **except changes to Clusters & Sub-clusters**, which go through maker-checker: a *different* committee member must approve before they apply. (Rationale: clusters/sub-clusters are the structural backbone; deleting/renaming one cascades to every unit and asset under it. Everything else is lower-blast-radius and stays direct.)
- **Management & Staff** = **RBAC-scoped** — only the actions their role grants, optionally **ABAC-scoped** (e.g. MEP staff only touch MEP assets).
- A **Role Access screen** to configure the roles × permissions matrix and per-role policies (approval-required, scope) without code changes — *config over code*.
- A complete, immutable **audit trail** of who changed what, who approved, and the result.

**Non-goals (v1)**
- Not resident-facing auth (residents stay in MyGate — see `00`).
- Not field-agent SSO / OAuth. PIN login is enough for the pilot (`Membership.auth_kind` already anticipates `pin | otp | password`).
- Not per-field cell-level approval. Approval is per **action** (create/edit/delete/move an entity), not per attribute.

---

## 2. Actors & access tiers

| Tier | Who | Access | Maker-Checker |
|---|---|---|---|
| **App Admin** | platform operator (exists: mobile 9620199899) | absolute, superuser bypass | never |
| **Committee (MC)** | President, VP, Secretary, Jt. Secretary, Treasurer, Jt. Treasurer, MC Member | **same as App Admin** — all resources, applied directly | **only Clusters & Sub-clusters** (create/edit/delete) need a 2nd committee approval |
| **Management** | CRM, FM, AFM, Clubhouse/HelpDesk Exec, Accountant, Project Supervisor | RBAC per role | configurable (default no) |
| **Staff** | Housekeeping, Security, Garden, MEP | RBAC, usually operational-only (readings, service logs), ABAC-scoped to their department | configurable (default no) |

Tier = `membership.tier` (`committee | management | staff`); App Admin is the existing `platform_admin`. Superuser bypass is an explicit boolean on the role, not implied by tier.

**Governance:** the **MC configures what Management & Staff may do at each resource level** (holds `access:manage`; see §4.2 / §8). Management & Staff have *no* access until MC grants it.

---

## 3. Identity & authentication (prerequisite — P1)

Members cannot log in today; this is the foundation everything else stands on.

- **Credential**: a hashed PIN on the membership (new `pin_hash`, `pin_set_at`). Login = `mobile + PIN` (mobile lives on `Person`, unique).
- **Login endpoint**: `POST /auth/member/login {mobile, pin, society_id?}` → JWT. A person may hold memberships in several societies (`Person` is cross-society by design); if >1, the token carries the chosen `society_id`.
- **Token claims**: `sub` (person_id), `mid` (membership_id), `sid` (society_id), `tier`, `role`, `role_id`. Permissions are resolved server-side per request (not baked into the token, so revocation is immediate).
- **Principal** (replaces the bare `PlatformAdminPrincipal`): `{ kind: 'platform_admin' | 'member', person_id, membership_id, society_id, tier, role_id, is_superuser, requires_approval, resolved_permissions[] }`.
- `GET /me` → the principal + resolved permissions + policy flags (drives what the UI shows/enables).

---

## 4. RBAC / ABAC model

### 4.1 Permissions (the vocabulary)
A permission is `resource:action`. Resources map to the domains we already have:

`assets · locations · clusters · members · access · amc · readings · water · approvals`

Actions: `view · create · edit · delete · move · submit · approve · manage`.

Examples: `assets:edit`, `members:delete`, `readings:submit`, `access:manage`, `approvals:approve`. The **catalog is a fixed enum in code** (adding a resource/action is a code change); *assignment* of permissions to roles is data (configurable).

### 4.2 Roles → permissions (RBAC)
- A society-scoped **`role`** catalog: `code, label, category (tier), is_superuser, requires_approval, scope_type`. Seeded from the taxonomy already in the Members module (President … MEP), plus a synthetic `app_admin` superuser role.
- **`role_permission`**: `role_id → permission`. This is the matrix the Role Access screen edits.
- A member's effective permissions = union of their role's permissions (v1: one role per membership; the existing `membership.role` string resolves to a `role` row + we add `membership.role_id`).

**Who governs the matrix (`access:manage`) — the MC.** App Admin *and* Committee (MC) hold `access:manage`. **MC decides, at each resource level, what Management & Staff roles may do** (view/create/edit/delete/submit per resource) via the Role Access screen (§8). Guardrails:
- MC may only configure **Management & Staff** roles. It **cannot** edit App Admin, cannot grant `is_superuser`, and cannot escalate a role's `requires_approval`/scope to weaken the cluster maker-checker on the Committee tier.
- The Committee tier itself is **uniform and absolute** — MC does not set per-MC-member permissions; every MC member has the same App-Admin-equivalent reach (with the cluster/sub-cluster approval gate).
- Editing the matrix is a **direct** action for MC (not maker-checked — only clusters/sub-clusters are), but every change is written to the audit log with the editing MC member and before/after.

### 4.3 ABAC conditions (attributes & policy)
Beyond "can you do this action at all", policies refine *when/on what*:
- **`requires_approval`** (per role, **per resource**) — for Committee it is true **only for the `clusters` resource** (cluster + sub-cluster create/edit/delete); every other action applies directly. Stored as a small set of `(role, resource)` pairs, not a blanket flag.
- **`scope_type`** (per role) — `none | department | cluster`:
  - `department` → the actor may only mutate assets whose `attrs.category`/discipline matches `membership.department` (e.g. MEP staff ↔ MEP/electrical assets).
  - `cluster` → limited to assets rolling up under assigned cluster(s) (future: a `membership_cluster` link).
- **`self_approval = forbidden`** (global invariant) — the approver of a change request must not be its maker.
- **`is_superuser`** (App Admin) — bypasses every check, never enters the approval queue.

Enforcement is a FastAPI dependency `require(permission)` on each endpoint that (a) checks the permission, (b) applies scope, (c) if `requires_approval`, diverts to the change-request path (§5) instead of executing.

---

## 5. Maker-Checker

### 5.0 Scope — exactly 6 endpoints
Maker-checker applies **only to the `clusters` resource** for Committee members. That is a fixed, small set:

| Action | Endpoint |
|---|---|
| create cluster | `POST /societies/{sid}/clusters` |
| edit cluster | `PATCH /societies/{sid}/clusters/{id}` |
| delete cluster | `DELETE /societies/{sid}/clusters/{id}` |
| create sub-cluster | `POST /societies/{sid}/clusters/{cid}/sub-clusters` |
| edit sub-cluster | `PATCH /societies/{sid}/sub-clusters/{id}` |
| delete sub-cluster | `DELETE /societies/{sid}/sub-clusters/{id}` |

Every **other** committee write (assets, members, readings, water, amc, moves, spaces…) executes directly, identical to App Admin. This makes the mechanism choice easy — we only need to wrap these six.

### 5.1 The mechanism — how to stage & replay
Three mechanisms considered:

| Option | How | Pros | Cons |
|---|---|---|---|
| **A. Generic HTTP capture + replay** | dependency snapshots `(method, path, body)`; approval re-dispatches the same request | one implementation, covers everything automatically | opaque review (raw JSON), replay re-parses/re-validates, state-drift risk, hard to show a human diff |
| **B. Command registry** (recommended) | each mutating op is a named **action** with `schema`, `summarize(before,payload)`, `apply()`; committee UI *proposes* an action; approval calls `apply()` | type-safe, **human-readable diffs** in the queue, testable, explicit | must register ~45 actions (mechanical; many share a base) |
| **C. Diff/event-sourcing** | every write emits before/after; approve commits the event | perfect audit | large rewrite, overkill for pilot |

**Recommendation: B (command registry).** With only 6 endpoints in scope it's a tiny registry, and it gives reviewers a real diff — *"Sub-cluster `A-East-Pod` → rename to `A East Podium`"* or *"Delete cluster `POD` (37 sub-clusters, 2,288 assets underneath)"* — instead of a JSON blob. The six cluster/sub-cluster handlers each become a thin call to a registered `ClusterAction.apply()`. The maker-checker dependency decides: App Admin (or any non-approval role) → `apply()` now; Committee → stage a `change_request`.

Because delete/rename of a cluster has a large blast radius, the change-request `summary` **must surface the impact** (counts of sub-clusters / units / assets affected) so the checker approves with eyes open.

### 5.2 Change-request lifecycle
```
propose ──▶ pending ──▶ approved ──▶ applied            (happy path)
                   └──▶ rejected                        (checker declines)
                   └──▶ expired                         (TTL, default 7d)
      approved ────────▶ failed                         (apply() errored / conflict)
```
- **propose**: committee actor invokes an action → `change_request(status=pending)` with `resource, action, target_ref, payload, summary, before_snapshot`.
- **approve**: a *different* committee member (self-approval forbidden) approves → `apply()` runs in a transaction → `applied` (+ `result`) or `failed` (+ error). A **conflict check** compares `before_snapshot` to current state; if drifted, `apply` is refused as `failed(conflict)` and must be re-proposed.
- **reject**: checker declines with a reason.
- **N-of-M**: v1 = **1 approval** suffices. `approvals_required` is a per-role/per-resource setting so we can raise it later (e.g. financial changes need 2).
- **App Admin override**: App Admin may apply/reject any pending request directly (emergency lever), always audited.

### 5.3 Audit
`change_request` **is** the committee audit log — immutable once decided, carrying maker, checker, timestamps, before/after, and outcome. A lighter `audit_log` for *non-approval* writes (admin/management direct actions) is **P4/optional**.

---

## 6. Data model (new tables & columns)

```
membership   += pin_hash, pin_set_at, role_id (FK role)          # P1/P2
role            id, society_id, code, label, category,           # P2
                is_superuser, requires_approval, scope_type,
                approvals_required (int, default 1), is_system
role_permission role_id, permission                              # P2  (the matrix)
change_request  id, society_id, actor_membership_id,             # P3
                resource, action, target_ref, payload jsonb,
                summary, before_snapshot jsonb,
                status, approver_membership_id, decided_at,
                result jsonb, reason, created_at, expires_at
```
All society-scoped tables get the standard RLS policy (`society_id = current_setting('app.society_id')`). `role`/`role_permission`/`change_request` follow the existing RLS + `APP_ROLE` grant pattern (`migrations/0001`).

---

## 7. API surface

**Auth** · `POST /auth/member/login` · `GET /me`
**Roles / RBAC** · `GET /societies/{sid}/roles` · `GET /permissions` (catalog) · `PUT /societies/{sid}/roles/{role_id}/permissions` · `PATCH /societies/{sid}/roles/{role_id}` (policy flags) *(all `access:manage`, and themselves maker-checked)*
**Approvals** · `GET /societies/{sid}/change-requests?status=pending&mine=…` · `GET /change-requests/{id}` (detail + diff) · `POST /change-requests/{id}/approve` · `POST /change-requests/{id}/reject`
**Enforcement** · every mutating endpoint gains `Depends(require("<resource>:<action>"))`.

---

## 8. Screens / UX

- **Member login** — mobile + PIN (+ society picker if multi-society).
- **Role Access screen** (`access:manage`) — **the MC's governance surface.** Management & Staff **roles** down the left, the **resource × action** matrix across (columns: view · create · edit · delete · submit per resource), with per-role toggles for *Scope* (dept/cluster). MC ticks what each role can do at each resource level; App Admin + MC see it, App Admin also sees Committee/App-Admin rows (read-only for MC). Edits apply directly + audit-logged (not maker-checked).
- **Approvals queue** — pending change requests as human diffs (*"Ramesh (President) · Edit asset A12551 · cost 0 → ₹6,500,000"*), Approve / Reject; the maker's own items are visible but non-actionable.
- **My submissions** — a committee member tracks the status of what they proposed.
- **Global banner** — "Signed in as President (Committee) — your changes need a second approval." Write buttons relabel to **"Propose change"** for approval-required roles.

---

## 9. Open decisions (resolve before/within each phase)

1. ~~**Approval scope**~~ — **RESOLVED (per LEWA):** maker-checker applies to **Clusters & Sub-clusters only** (create/edit/delete). All other Committee actions apply directly, exactly like App Admin.
2. **Do Management/Staff ever need maker-checker**, or is it committee-only? (Default: committee-only; per-role toggle exists.)
3. **1 vs N approvals** — start at 1; expose `approvals_required` for financial actions later.
4. **Conflict policy** — on state drift between propose & approve: auto-fail + re-propose (recommended) vs best-effort apply.
5. **Role cardinality** — one role per membership (v1) vs multiple.
6. **PIN management** — who sets/resets member PINs (App Admin + committee via maker-checker?), lockout policy.
7. **App Admin identity for committee** — App Admin stays the platform login; committee are society members with `tier=committee` + PIN. Confirmed by the tier model.

---

## 10. Phased rollout

- **P1 — Identity**: PIN login for members, `Principal`, `/me`. No behavior change to existing admin flows. *Ships: members can log in; UI shows who you are.*
- **P2 — RBAC + Role Access screen**: role catalog + permission matrix + `require()` enforcement on endpoints + the config UI. *Ships: management/staff see only what they're allowed; App Admin unchanged.*
- **P3 — Maker-Checker (Clusters/Sub-clusters only)**: command registry for the 6 cluster/sub-cluster actions, change-request table, approvals queue with blast-radius summaries, approve→apply, audit. *Ships: a committee member's cluster/sub-cluster change becomes a proposal; a second committee member approves.*
- **P4 — ABAC + hardening**: department/cluster scoping for staff, N-of-M approvals, expiry, broader audit log.

Each phase is independently shippable and leaves the app working. P1→P2 add capability without removing the current admin path; P3 is the first behavioral change and applies **only** to `tier=committee` acting on **clusters/sub-clusters**.

> **v0.2 amendment (LEWA):** Committee = App-Admin-equivalent; maker-checker is scoped to **Clusters & Sub-clusters** only. §1, §2, §4.3, §5.0, §9.1 reflect this.
> **v0.3 amendment (LEWA):** the **MC governs the RBAC/ABAC matrix** — MC decides what Management & Staff may do at each resource level (holds `access:manage`; cannot touch App Admin or the Committee tier). §2, §4.2, §8 reflect this.
