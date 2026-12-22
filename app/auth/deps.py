import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.security import decode_token

_bearer = HTTPBearer(auto_error=True)


class PlatformAdminPrincipal:
    def __init__(self, admin_id: str, mobile: str | None):
        self.admin_id = admin_id
        self.mobile = mobile


def require_platform_admin(
    credentials: HTTPAuthorizationCredentials = Depends(_bearer),
) -> PlatformAdminPrincipal:
    try:
        payload = decode_token(credentials.credentials)
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="invalid or expired token"
        ) from exc

    if payload.get("role") != "platform_admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="platform admin role required"
        )
    return PlatformAdminPrincipal(admin_id=payload["sub"], mobile=payload.get("mobile"))


class Principal:
    """A resolved caller — the platform admin, or a society member with a tier/role."""

    def __init__(self, kind: str, *, person_id=None, membership_id=None, society_id=None,
                 tier=None, role=None, is_superuser=False):
        self.kind = kind  # platform_admin | member
        self.person_id = person_id
        self.membership_id = membership_id
        self.society_id = society_id
        self.tier = tier
        self.role = role
        self.is_superuser = is_superuser  # platform admin, or a superuser role (committee)


def get_principal(credentials: HTTPAuthorizationCredentials = Depends(_bearer)) -> Principal:
    """Decode either an admin or a member token into a Principal."""
    try:
        claims = decode_token(credentials.credentials)
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="invalid or expired token") from exc
    if claims.get("role") == "platform_admin":
        return Principal("platform_admin", is_superuser=True, role="app_admin")
    if claims.get("kind") == "member":
        return Principal(
            "member", person_id=claims.get("sub"), membership_id=claims.get("mid"),
            society_id=claims.get("sid"), tier=claims.get("tier"), role=claims.get("member_role"),
            is_superuser=(claims.get("tier") == "committee"),
        )
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="unrecognized token")


def require_access_manage(principal: Principal = Depends(get_principal)) -> Principal:
    """Governs the RBAC matrix — App Admin and Committee (MC) only."""
    if principal.kind == "platform_admin" or principal.tier == "committee":
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="access:manage required")


def _scope_society(principal: Principal, request: Request) -> None:
    sid = request.path_params.get("society_id")
    if sid is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="members operate within a society")
    if principal.society_id and str(sid) != str(principal.society_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="outside your society")


def require_water_view(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Read the water dashboard — App Admin, Committee, or anyone with water:view."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or "water:view" in _member_permissions(principal):
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="water:view required")


# Facility hierarchy for the close/finalize action: Admin » MC (committee) » AFM » MEP.
# "AFM and above" = AFM, FM, committee, platform_admin (not MEP / other staff).
CLOSE_DAY_ROLES = {"AFM", "Security Officer", "FM"}


def require_close_day(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Close/finalize a water-day — AFM and above only (AFM, FM, Committee, App Admin)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in CLOSE_DAY_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="AFM and above required")


# Executive dashboard (default home for the leadership + operations chain).
def require_exec_view(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """View the executive dashboard — App Admin, Committee (MC), or management (FM/CRM/AFM)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier in ("committee", "management"):
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="executive dashboard access required")


# Correcting a captured inlet / tanker reading (append-only supersede): FM, AFM, CRM, MC.
INLET_CORRECT_ROLES = {"AFM", "Security Officer", "FM", "CRM", "MC"}


def require_inlet_correct(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Edit/correct an inlet or tanker record — App Admin, Committee (MC), or AFM/FM/CRM."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in INLET_CORRECT_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="FM/AFM/CRM/MC required")


def require_electricity_view(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """View the electricity dashboard — App Admin, Committee, management, or readings/water view."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    perms = _member_permissions(principal)
    if principal.tier in ("committee", "management") or "readings:view" in perms or "water:view" in perms:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="electricity dashboard access required")


# Issuing a diesel fuel-intake receipt is a leads/finance action (verifies a fuel delivery and
# stamps a receipt number), per owner policy restricted to FM / CRM / MC (+ committee/app admin) —
# NOT the broad reading-capture chain. (It was wrongly gated by require_console, which can't
# classify the /electricity path and so denied every non-committee user.)
DIESEL_RECEIPT_ROLES = {"FM", "CRM", "MC"}


def require_diesel_receipt(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Issue a diesel fuel-intake receipt — App Admin, Committee (MC), or FM / CRM."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in DIESEL_RECEIPT_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="FM / CRM / MC required")


# Monthly Utilities Book (the FM/Accountant reconciliation that splits the DISCOM /
# diesel / water bills across flats, Ratnadeep, vendors and the society). Resident
# money — MC/FM are answerable, so the gates are explicit and role-scoped:
#   view  — the ops/finance chain + committee
#   fill  — the FM steps (upload, readings, remarks, water): FM/AFM/CRM + management + committee
#   charges   — the Accountant cost-allocation step: Accountant/MC (+ committee)
#   signoff   — finalize + lock the book: MC (+ committee)
UTILITIES_FILL_ROLES = {"FM", "AFM", "CRM", "MC", "Accountant"}
UTILITIES_CHARGES_ROLES = {"Accountant", "MC", "FM"}
UTILITIES_SIGNOFF_ROLES = {"MC"}


def require_utilities_view(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """View the Monthly Utilities Book — App Admin, Committee, management, or the ops/finance chain."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier in ("committee", "management") or principal.role in (
        UTILITIES_FILL_ROLES | UTILITIES_CHARGES_ROLES
    ):
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="utilities book access required")


def require_utilities_fill(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Run the FM steps of the utilities book — App Admin, Committee, management, or FM/AFM/CRM."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier in ("committee", "management") or principal.role in UTILITIES_FILL_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="FM / AFM / CRM / MC required")


def require_utilities_charges(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Enter the Accountant cost-allocation (invoices) — App Admin, Committee, Accountant / MC / FM."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in UTILITIES_CHARGES_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accountant / MC required")


def require_utilities_signoff(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Finalize + lock the utilities book — App Admin, Committee (MC)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in UTILITIES_SIGNOFF_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="MC sign-off required")


# Verify + authenticate a tanker delivery (issuing the vendor receipt): Security Officer / ASO.
TANKER_VERIFY_ROLES = {"Security Officer", "ASO"}


def require_tanker_verify(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Verify a tanker delivery + issue its receipt — App Admin, Committee, or Security Officer / ASO."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in TANKER_VERIFY_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Security Officer / ASO required")


# Soft Services (housekeeping). The whole section is given to the full ops chain —
# HK Supervisor, AFM, ASO, FM, CRM, MC — who can all view + submit (run) a checklist round,
# and raise/work/fix HK observations. AFM and above verify a live round. Only the Managing
# Committee (MC) and app management can build/edit the checklist FORMS (templates).
# HK fillers + the MEP department (its own daily checklists live under Soft Services, dept-scoped).
# Field + supervisor staff ENTER (run/submit) checklists; FM/AFM and above VERIFY.
SOFTSERVICE_FILL_ROLES = {
    "Housekeeping", "HK Supervisor", "AFM", "ASO", "Security Officer", "FM", "CRM", "MC",
    "MEP", "MEP Supervisor", "Plumber", "Electrician",
    "STP Operator", "Gas Operator", "Fire Operator",
}
# Policy: a live checklist round is verified by FM/AFM (and above — committee/app admin, below).
SOFTSERVICE_VERIFY_ROLES = {"AFM", "FM"}
# The Daily Consolidated Checklist is signed off once a day by FM, AFM or CRM (+ MC/admin).
CONSOLIDATION_VERIFY_ROLES = {"AFM", "FM", "CRM"}


def require_softservice_view(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """View soft-services checklists — App Admin, Committee, or the ops chain (HK/AFM/FM/CRM/MC)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in SOFTSERVICE_FILL_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="soft-services access required")


def require_softservice_fill(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Run a checklist round (submit a filled form) — the ops chain (HK/AFM/FM/CRM/MC)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in SOFTSERVICE_FILL_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="soft-services submit access required")


def require_softservice_verify(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Verify a live submission (and raise/verify observations) — AFM and above."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in SOFTSERVICE_VERIFY_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="AFM and above required")


def require_consolidation_verify(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Sign off the Daily Consolidated Checklist — FM/AFM/CRM (+ committee/app admin)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in CONSOLIDATION_VERIFY_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="FM/AFM/CRM required to sign off")


def require_softservice_manage(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Create/edit checklist FORMS (templates/sections/tasks) — only MC (committee) and app management."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee":
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="only MC / management can edit checklist forms")


# Payments & Procurement — the finance workflow engine.
#   manage (edit workflow config): MC (committee) + app management only.
#   use (raise requests, act on stages): the ops + finance chain; stage-level role is
#   enforced per stage inside the engine, this is the coarse gate.
FINANCE_USE_ROLES = {"AFM", "FM", "CRM", "MC", "Accountant", "Security Officer"}


def require_finance_manage(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Edit the Payments & Procurement workflow config — MC (committee) / app management only."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee":
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="only MC / management can edit payment workflows")


def require_finance_use(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Raise/act on payment requests — App Admin, Committee, or the FM/AFM/CRM/Accountant chain."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier in ("committee", "management") or principal.role in FINANCE_USE_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="FM/AFM/CRM/Accountant/MC required")


# Staff Assignment (Daily Staff Deployment sheet) — ops leads only: AFM / FM / Security Officer /
# CRM (+ committee/app admin). Field staff do NOT touch deployments (unlike checklists).
# Garden Supervisor is included so they can run the Garden deployment sheet (gate is global).
STAFF_ASSIGN_ROLES = {"AFM", "FM", "Security Officer", "CRM", "Garden Supervisor"}


def require_staff_assign(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """View/open the staff deployment sheet — App Admin, Committee (MC), or FM/AFM/SO/CRM."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in STAFF_ASSIGN_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="FM/AFM/SO/CRM/MC required")


# Deployment-sheet maker-checker: ops leads AFM / FM / Security Officer / CRM ENTER (fill & save the
# roster); FM/AFM and above VERIFY (committee/app admin via tier/kind). A submitter can't verify own.
# Garden Supervisor can ENTER (for the Garden deployment sheet) but not verify.
STAFF_SUBMIT_ROLES = {"AFM", "FM", "Security Officer", "CRM", "Garden Supervisor"}
STAFF_VERIFY_ROLES = {"AFM", "FM"}


def require_staff_submit(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Fill & submit a staff deployment sheet — App Admin, Committee (MC), or FM/AFM."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in STAFF_SUBMIT_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="FM/AFM/MC required to submit")


def require_staff_verify(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Verify a submitted staff deployment sheet — App Admin, Committee (MC), or CRM/Security Officer."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in STAFF_VERIFY_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CRM/Security Officer/MC required to verify")


# Action Tracker — community action items juggled between AFM < FM < CRM < MC.
# Flat model: any of these roles (plus committee/admin) can view, create, move across any
# column (anyone can close), reassign and comment. Deleting an item (drops its timeline) is
# restricted to CRM and above.
ACTION_ROLES = {"AFM", "Security Officer", "FM", "CRM", "MC"}
ACTION_MANAGE_ROLES = {"CRM", "MC"}


def require_action_view(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """View the action board — App Admin, Committee, or the AFM/FM/CRM/MC chain."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in ACTION_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="action-tracker access required")


def require_action_edit(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Create / move / reassign / comment on an action item — any AFM/FM/CRM/MC (anyone can close)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in ACTION_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="action-tracker access required")


def require_action_manage(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Delete an action item — CRM and above (Committee / App Admin)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in ACTION_MANAGE_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CRM and above required")


# Issue Tracker — a sibling Kanban of issue items, mirroring the Action Tracker's flat
# model and roles (AFM < FM < CRM < MC + committee/admin). View/create/move/reassign/
# comment for any of these roles; delete (drops the timeline) is CRM and above.
ISSUE_ROLES = {"AFM", "Security Officer", "FM", "CRM", "MC"}
ISSUE_MANAGE_ROLES = {"CRM", "MC"}
# Who may RAISE an issue (create only): the issue chain plus the floor round-doers who
# find problems on the ground (HK Supervisor / ASO). They can escalate a finding into the
# tracker without gaining board access (view/move/manage stay on ISSUE_ROLES).
ISSUE_RAISE_ROLES = ISSUE_ROLES | {"HK Supervisor", "ASO"}


def require_issue_view(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """View the issue board — App Admin, Committee, or the AFM/FM/CRM/MC chain."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in ISSUE_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="issue-tracker access required")


def require_issue_edit(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Create / move / reassign / comment on an issue item — any AFM/FM/CRM/MC (anyone can close)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in ISSUE_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="issue-tracker access required")


def require_issue_manage(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Delete an issue item — CRM and above (Committee / App Admin)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in ISSUE_MANAGE_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CRM and above required")


def require_issue_raise(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Raise (create) an issue — the issue chain plus floor round-doers (HK Supervisor / ASO)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in ISSUE_RAISE_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="issue-tracker access required")


# ── Store & Inventory ────────────────────────────────────────────────────────────
# A department store (HK/MEP). View is the ops chain + the HK supervisor who draws
# materials. Withdrawals are raised by field leads (HK Supervisor) and the ops chain;
# approved by AFM/FM/CRM. Indents (procurement) are raised by AFM/FM and flow through
# the material finance workflow. Receipts (GRN) are logged by AFM/FM/CRM and approved
# (stock added) by MC / committee. Item registry edits are AFM/FM (+committee).
# MEP discipline roles use their own (department='MEP') store the same way HK Supervisor uses HK's.
_MEP_STORE_ROLES = {"MEP", "MEP Supervisor", "Plumber", "Electrician", "STP Operator", "Gas Operator", "Fire Operator"}
INVENTORY_VIEW_ROLES = {"HK Supervisor", "AFM", "FM", "CRM", "MC", "Security Officer"} | _MEP_STORE_ROLES
INVENTORY_WITHDRAW_ROLES = {"HK Supervisor", "AFM", "FM", "CRM"} | _MEP_STORE_ROLES
INVENTORY_APPROVE_ROLES = {"AFM", "FM", "CRM"}
INVENTORY_INDENT_ROLES = {"AFM", "FM"}
INVENTORY_RECEIPT_ROLES = {"AFM", "FM", "CRM"}
INVENTORY_MANAGE_ROLES = {"AFM", "FM"}


def require_inventory_view(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """See stock, withdrawals, indents & receipts — App Admin, Committee, or HK Super/AFM/FM/CRM/MC."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier in ("committee", "management") or principal.role in INVENTORY_VIEW_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="inventory access required")


def require_inventory_withdraw(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Raise a material withdrawal request — HK Supervisor (+ the ops chain)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier in ("committee", "management") or principal.role in INVENTORY_WITHDRAW_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="HK Supervisor / FM / AFM / CRM required")


def require_inventory_approve(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Approve/reject a withdrawal — AFM / FM / CRM (+committee/admin)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in INVENTORY_APPROVE_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="AFM / FM / CRM required")


def require_inventory_indent(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Raise a procurement indent — AFM / FM (+committee/admin)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in INVENTORY_INDENT_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="AFM / FM required")


def require_inventory_receipt(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Log a material arrival (GRN) — AFM / FM / CRM (+committee/admin)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in INVENTORY_RECEIPT_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="AFM / FM / CRM required")


def require_inventory_receipt_approve(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Approve a material arrival so stock adds up — MC / committee / App Admin only."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee":
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="only MC / committee can approve arrivals")


def require_inventory_manage(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Add/edit items in the registry — AFM / FM (+committee/admin)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier == "committee" or principal.role in INVENTORY_MANAGE_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="AFM / FM required")


# ── Garden & Landscaping ─────────────────────────────────────────────────────────
GARDEN_VIEW_ROLES = {"Garden Supervisor", "AFM", "FM", "CRM", "MC"}
GARDEN_MANAGE_ROLES = {"Garden Supervisor", "AFM", "FM"}  # feed the plant-inventory registry


def require_garden_view(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """See garden locations & plant inventory — App Admin, Committee/Mgmt, or Garden Supervisor/AFM/FM/CRM/MC."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier in ("committee", "management") or principal.role in GARDEN_VIEW_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="garden access required")


def require_garden_manage(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Add/edit garden locations & plant-inventory lines — Garden Supervisor / AFM / FM (+committee/admin)."""
    if principal.kind == "platform_admin":
        return principal
    _scope_society(principal, request)
    if principal.tier in ("committee", "management") or principal.role in GARDEN_MANAGE_ROLES:
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Garden Supervisor / AFM / FM required")


_METHOD_ACTION = {"GET": "view", "POST": "create", "PATCH": "edit", "PUT": "edit", "DELETE": "delete"}


def _readings_action(path: str, method: str) -> str:
    """Readings use view|submit|manage (not CRUD). Capturing a round (submitting a log),
    pushing a standalone reading/correction, or uploading evidence = `submit`; everything
    else that mutates (templates, items) = `manage`; reads = `view`."""
    if method == "GET":
        return "view"
    if method == "POST" and (
        path.endswith(("/logs", "/readings", "/suppliers")) or "/reading-uploads" in path
    ):
        return "submit"
    return "manage"


def _resource_from_path(path: str) -> str | None:
    """Map a console path to its RBAC resource (checked in priority order)."""
    if "/asset" in path:  # /assets, /asset-types, /locations/{}/assets
        return "assets"
    if "/amc" in path or "/contract" in path or "/schedule" in path or "/service-event" in path:
        return "amc"
    if "/reading" in path:
        return "readings"
    if "/tank" in path or "/water" in path:
        return "water"
    if "/member" in path:
        return "members"
    if "/role" in path or "/change-request" in path:
        return "access"
    if any(k in path for k in ("/cluster", "/sub-cluster", "/floor", "/space", "/amenit", "/location", "/building", "/common")):
        return "clusters"
    return None


def _member_permissions(principal: Principal) -> set[str]:
    """Resolve a member's effective permissions from their role."""
    from sqlalchemy import select

    from app.core.permissions import ALL_PERMISSIONS
    from app.db.session import admin_session
    from app.models import Role, RolePermission

    with admin_session() as db:
        role = db.execute(
            select(Role).where(Role.society_id == principal.society_id, Role.code == (principal.role or ""))
        ).scalar_one_or_none()
        if role is None:
            return set()
        if role.is_superuser:
            return set(ALL_PERMISSIONS)
        return {rp.permission for rp in db.execute(select(RolePermission).where(RolePermission.role_id == role.id)).scalars()}


def require_console(request: Request, principal: Principal = Depends(get_principal)) -> Principal:
    """Console access. App Admin = absolute. Committee = App-Admin-equivalent (scoped to their
    society; cluster mutations still blocked at those endpoints → maker-checker). Management/Staff
    = scoped to their granted RBAC permissions (resource:action derived from the path + method)."""
    if principal.kind == "platform_admin":
        return principal
    sid = request.path_params.get("society_id")
    if sid is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="members operate within a society")
    if principal.society_id and str(sid) != str(principal.society_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="outside your society")
    if principal.tier == "committee":
        return principal
    # Management / Staff: enforce the RBAC matrix.
    resource = _resource_from_path(request.url.path)
    if resource == "readings":
        action = _readings_action(request.url.path, request.method)
    else:
        action = _METHOD_ACTION.get(request.method, "view")
    if resource is None:
        if request.method == "GET":  # e.g. their own society detail
            return principal
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="not permitted")
    if f"{resource}:{action}" in _member_permissions(principal):
        return principal
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"{resource}:{action} required")
