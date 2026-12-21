"""Soft Services (housekeeping) checklist schemas."""
from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel


# ── Template / sections / tasks (the form definition) ───────────────────────────
class TaskCreate(BaseModel):
    text: str
    requires_photo: bool = False
    display_order: int = 0
    attrs: dict = {}


class TaskUpdate(BaseModel):
    text: str | None = None
    requires_photo: bool | None = None
    active: bool | None = None
    display_order: int | None = None
    attrs: dict | None = None


class TaskOut(BaseModel):
    id: UUID
    section_id: UUID
    text: str
    requires_photo: bool
    active: bool
    display_order: int
    attrs: dict


class SectionCreate(BaseModel):
    name: str
    display_order: int = 0
    tasks: list[TaskCreate] = []
    attrs: dict = {}


class SectionUpdate(BaseModel):
    name: str | None = None
    display_order: int | None = None
    attrs: dict | None = None


class SectionOut(BaseModel):
    id: UUID
    template_id: UUID
    name: str
    display_order: int
    tasks: list[TaskOut] = []
    attrs: dict


class TemplateCreate(BaseModel):
    name: str
    kind: str = "checklist"            # checklist | staff
    area: str = "common_area"
    description: str | None = None
    active: bool = True
    display_order: int = 0
    attrs: dict = {}


class TemplateUpdate(BaseModel):
    name: str | None = None
    kind: str | None = None
    area: str | None = None
    description: str | None = None
    active: bool | None = None
    display_order: int | None = None
    attrs: dict | None = None


class TemplateOut(BaseModel):
    id: UUID
    name: str
    kind: str = "checklist"
    area: str
    description: str | None
    active: bool
    display_order: int
    section_count: int = 0
    task_count: int = 0
    attrs: dict


class TemplateDetail(TemplateOut):
    sections: list[SectionOut] = []


# ── Submissions / entries (a filled round) ──────────────────────────────────────
class EntryIn(BaseModel):
    task_id: UUID
    status: str = "not_started"      # not_started|in_progress|completed
    checked: bool = False
    remarks: str | None = None
    photos: list[str] = []           # upload keys
    value: str | None = None         # chosen option / number for a typed task (stored in attrs.value)


class SubmissionCreate(BaseModel):
    performed_at: datetime
    performer: str | None = None
    cluster_id: UUID | None = None
    sub_cluster_id: UUID | None = None
    section_id: UUID | None = None     # common-area spot (= template section)
    location_label: str | None = None
    workers_attended: int | None = None
    time_in: datetime | None = None
    time_out: datetime | None = None
    notes: str | None = None
    photos: list[str] = []            # round-level upload keys
    entries: list[EntryIn] = []


class RoundOpenIn(BaseModel):
    """Open (or resume today's) living round for a location."""
    template_id: UUID
    cluster_id: UUID | None = None
    sub_cluster_id: UUID | None = None
    section_id: UUID | None = None     # common-area spot
    location_label: str | None = None
    performer: str | None = None
    round_day: date | None = None      # defaults to today (IST) server-side


class SubmissionUpdate(BaseModel):
    """Incremental save of an OPEN round — partial header + task states."""
    performer: str | None = None
    workers_attended: int | None = None
    time_in: datetime | None = None
    time_out: datetime | None = None
    notes: str | None = None
    photos: list[str] | None = None
    entries: list[EntryIn] = []        # upserted by task_id


class EntryOut(BaseModel):
    id: UUID
    task_id: UUID | None
    task_text: str | None = None
    section_name: str | None = None
    status: str
    checked: bool
    remarks: str | None
    photos: list[str]
    attrs: dict


class SubmissionOut(BaseModel):
    id: UUID
    template_id: UUID | None
    template_name: str | None = None
    cluster_id: UUID | None = None
    sub_cluster_id: UUID | None = None
    section_id: UUID | None = None
    location_label: str | None = None
    round_day: date | None = None
    performed_at: datetime
    performer: str | None
    workers_attended: int | None = None
    time_in: datetime | None = None
    time_out: datetime | None = None
    status: str                      # open|live|verified
    auto_finalized: bool = False
    verified_by: str | None
    verified_at: datetime | None
    notes: str | None
    photos: list[str] = []
    entry_count: int = 0
    completed_count: int = 0


class SubmissionDetail(SubmissionOut):
    entries: list[EntryOut] = []


class VerifyIn(BaseModel):
    verified_by: str | None = None


# ── Location options for the round picker (towers → floors) ──────────────────────
class FloorOption(BaseModel):
    sub_cluster_id: UUID
    name: str
    level_index: int


class TowerOption(BaseModel):
    cluster_id: UUID
    code: str
    name: str
    floors: list[FloorOption] = []


class CommonSpotOption(BaseModel):
    section_id: UUID
    name: str
    display_order: int = 0


# ── FM/AFM observations → HK micro-fixes (separate from the action tracker) ──────
class ObservationCreate(BaseModel):
    text: str
    severity: str = "normal"           # low|normal|high
    cluster_id: UUID | None = None
    sub_cluster_id: UUID | None = None
    section_id: UUID | None = None
    submission_id: UUID | None = None
    location_label: str | None = None
    assigned_to: str | None = None
    raised_by: str | None = None
    photos: list[str] = []


class ObservationFixIn(BaseModel):
    fix_note: str | None = None
    fix_photos: list[str] = []
    fixed_by: str | None = None


class ObservationVerifyIn(BaseModel):
    verified_by: str | None = None


class ObservationOut(BaseModel):
    id: UUID
    cluster_id: UUID | None = None
    sub_cluster_id: UUID | None = None
    section_id: UUID | None = None
    submission_id: UUID | None = None
    location_label: str | None = None
    text: str
    severity: str
    photos: list[str] = []
    raised_by: str | None = None
    assigned_to: str | None = None
    status: str                        # open|fixed|verified|cancelled
    fixed_by: str | None = None
    fixed_at: datetime | None = None
    fix_note: str | None = None
    fix_photos: list[str] = []
    verified_by: str | None = None
    verified_at: datetime | None = None
    created_at: datetime | None = None


class ObservationEventOut(BaseModel):
    id: UUID
    kind: str                          # created|update|status|reassign
    note: str | None = None
    photos: list[str] = []
    status_from: str | None = None
    status_to: str | None = None
    actor: str | None = None
    created_at: datetime | None = None


class ObservationDetail(ObservationOut):
    events: list[ObservationEventOut] = []   # newest → oldest


class ObservationUpdateIn(BaseModel):
    note: str | None = None
    photos: list[str] = []
    assigned_to: str | None = None     # optional reassign in the same update
    actor: str | None = None


# ── AFM/FM live coverage board ──────────────────────────────────────────────────
class CoverageCell(BaseModel):
    """One location's state today — a floor under a tower, or a common spot."""
    sub_cluster_id: UUID | None = None
    section_id: UUID | None = None
    name: str
    level_index: int = 0
    status: str                        # none|open|live|verified
    submission_id: UUID | None = None
    completed: int = 0
    total: int = 0
    performer: str | None = None
    updated_at: datetime | None = None
    observations_open: int = 0


class CoverageTower(BaseModel):
    cluster_id: UUID
    code: str
    name: str
    floors_total: int = 0
    floors_touched: int = 0            # any round today (open/live/verified)
    floors_done: int = 0               # live or verified
    floors: list[CoverageCell] = []


class CoverageOut(BaseModel):
    day: date
    towers: list[CoverageTower] = []
    common: list[CoverageCell] = []
    observations_open: int = 0


# ── Staff Deployments — daily sheet filled against a 'staff' template ────────────
class StaffLineIn(BaseModel):
    task_id: UUID | None = None        # the template row this fills
    section_id: UUID | None = None     # the department (template section)
    area_label: str
    tower_label: str | None = None
    shift: str | None = None           # security: morning|evening
    male_count: int = 0
    female_count: int = 0
    equipment: str | None = None
    deep_clean: bool = False
    display_order: int = 0


class StaffLineOut(BaseModel):
    id: UUID
    task_id: UUID | None = None
    section_id: UUID | None = None
    area_label: str
    tower_label: str | None = None
    shift: str | None = None
    male_count: int = 0
    female_count: int = 0
    total: int = 0                     # male + female
    equipment: str | None = None
    deep_clean: bool = False
    display_order: int = 0


class StaffDeploymentSaveIn(BaseModel):
    notes: str | None = None
    actor: str | None = None
    lines: list[StaffLineIn] = []


class StaffDeploymentVerifyIn(BaseModel):
    actor: str | None = None           # verifier's display name


class StaffDeploymentOut(BaseModel):
    id: UUID
    template_id: UUID
    template_name: str | None = None
    deploy_date: date
    shift: str = ""
    notes: str | None = None
    created_by: str | None = None
    updated_by: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    status: str = "draft"              # draft | submitted | verified
    verified_by: str | None = None
    verified_role: str | None = None
    verified_at: datetime | None = None
    lines: list[StaffLineOut] = []
    total_staff: int = 0
    total_male: int = 0
    total_female: int = 0


class StaffDeploySummaryOut(BaseModel):
    """Today-at-a-glance for one staff-deployment layout — for the Staff Deployments tiles."""
    template_id: UUID
    deploy_date: date
    filled: bool                       # any headcount recorded for the day
    total: int = 0                     # today's on-duty headcount (largest single shift)
    male: int = 0
    female: int = 0
    status: str = "empty"              # empty | draft | submitted | verified
    shifts: dict[str, int] = {}        # shift key → headcount (empty for single-fill layouts)


class StaffDeployHistoryOut(BaseModel):
    """One past staff-deployment sheet (submitted/verified) for the history table."""
    template_id: UUID
    template_name: str | None = None
    deploy_date: date
    shift: str = ""
    status: str = "submitted"
    total: int = 0
    male: int = 0
    female: int = 0
    updated_by: str | None = None
    updated_at: datetime | None = None
    verified_by: str | None = None
    verified_at: datetime | None = None


class DeepCleanTowerStatus(BaseModel):
    tower_label: str
    last_deep_clean: date | None = None
    days_ago: int | None = None
    compliant: bool = False            # a deep clean within window_days


class StaffInsightsOut(BaseModel):
    as_of: date
    window_days: int = 7
    towers: list[DeepCleanTowerStatus] = []
    overdue_count: int = 0


# ── Daily Consolidated Checklist (per tower + common area) ──────────────────────
class ConsolidatedRound(BaseModel):
    """One HK round on a floor/spot today. A floor can have several (a re-clean after
    sign-off); they are preserved and appended rather than overwriting each other."""
    submission_id: UUID
    status: str = "live"               # open|live|verified
    completed: int = 0
    total: int = 0
    performer: str | None = None
    performer_role: str | None = None
    performed_at: datetime | None = None


class ConsolidatedFloor(BaseModel):
    """A floor (tower) or spot (common). If it had an HK round, carries that round's data;
    otherwise it offers a 'Confirmed with staff' toggle."""
    sub_cluster_id: UUID | None = None
    section_id: UUID | None = None
    name: str
    level_index: int = 0
    has_round: bool = False
    status: str = "none"               # none|open|live|verified — the LATEST round's state
    submission_id: UUID | None = None
    completed: int = 0
    total: int = 0
    performer: str | None = None
    performer_role: str | None = None  # HK Supervisor | AFM | FM | CRM | …
    observations_open: int = 0
    # every round today, oldest→newest — a later round is appended, not overwritten; an
    # earlier verified round is preserved here even after a fresh round reopens the floor.
    rounds: list[ConsolidatedRound] = []
    rounds_count: int = 0
    prior_verified: bool = False       # an earlier round today was already verified
    # confirm toggle (floors without a round)
    confirmed: bool = False
    confirmed_by: str | None = None
    confirmed_by_role: str | None = None
    confirmed_at: datetime | None = None


class ConsolidatedGroup(BaseModel):
    """One tower's consolidated sheet, or the common-area sheet (cluster_id null)."""
    cluster_id: UUID | None = None
    code: str | None = None
    name: str
    floors: list[ConsolidatedFloor] = []
    total: int = 0
    rounds_done: int = 0               # floors with a live/verified round
    confirmed_count: int = 0           # floors confirmed-with-staff (no round)
    covered: int = 0                   # rounds_done + confirmed_count
    verify_status: str = "open"        # open|verified
    verified_by: str | None = None
    verified_role: str | None = None
    verified_at: datetime | None = None


class ConsolidatedOut(BaseModel):
    day: date
    groups: list[ConsolidatedGroup] = []
    pending_signoff: int = 0           # groups not yet verified today


class FloorConfirmIn(BaseModel):
    key: str                           # sub_cluster_id (tower floor) or section_id (common spot)
    confirmed: bool = True
    actor: str | None = None


class ServiceContractOut(BaseModel):
    """A manpower/service contract per department (domain-agnostic). The roster is the
    agreed capacity; vendor/term/value are the commercial header. MC-governed."""
    id: UUID
    department: str                    # code: HK | Mgmt | Security | Garden | STP | MEP | …
    label: str = ""                    # display name
    template_id: UUID | None = None    # staff template that supplies the live present count
    template_name: str | None = None
    roster: dict[str, int] = {}        # agreed capacity — open role->count map (day total)
    shift_roster: dict[str, dict[str, int]] = {}  # per-shift agreed {shift: {role: count}}; empty = flat
    agreed_total: int = 0              # sum of roster values
    vendor: str | None = None
    reference: str | None = None
    start_on: date | None = None
    end_on: date | None = None
    cost: float | None = None
    cost_period: str = "monthly"       # monthly|annual|one_time
    status: str = "active"             # active|expired|terminated
    display_order: int = 0
    active: bool = True
    notes: str | None = None


class ServiceContractIn(BaseModel):
    """Upsert one department's service contract (MC only)."""
    department: str
    label: str = ""
    template_id: UUID | None = None
    roster: dict[str, int] = {}
    shift_roster: dict[str, dict[str, int]] = {}  # per-shift agreed; when set, roster is derived from it
    vendor: str | None = None
    reference: str | None = None
    start_on: date | None = None
    end_on: date | None = None
    cost: float | None = None
    cost_period: str = "monthly"
    status: str = "active"
    display_order: int = 0
    active: bool = True
    notes: str | None = None


# ── Planned for Today (day plan) ────────────────────────────────────────────────
class DayPlanItemOut(BaseModel):
    """One checklist form in today's plan. Daily (towers + common area) are mandatory;
    weekly/monthly are opt-in. Every planned form carries one primary assignee."""
    template_id: UUID
    name: str
    area: str                                   # common_area | tower
    cadence: str                                # daily | weekly | monthly
    mandatory: bool                             # daily => always planned, can't be switched off
    included: bool
    cluster_id: UUID | None = None              # set for tower-area forms (one row per tower)
    cluster_label: str | None = None            # tower name, when cluster_id is set
    assignee_membership_id: UUID | None = None  # primary (back-compat / HK single-assignee)
    assignee_name: str | None = None
    assignee_ids: list[UUID] = []               # all assignees (MEP forms can have one or more)
    assignee_labels: list[str] = []


class DeptOption(BaseModel):
    code: str
    label: str


class DayPlanOut(BaseModel):
    day: date
    department: str = "HK"                        # which department's plan this is
    departments: list[DeptOption] = []            # departments that have checklist forms (for the picker)
    frozen: bool = False                          # FM/AFM froze THIS department's plan for the day
    frozen_by: str | None = None
    frozen_at: datetime | None = None
    daily: list[DayPlanItemOut] = []
    weekly: list[DayPlanItemOut] = []
    monthly: list[DayPlanItemOut] = []
    quarterly: list[DayPlanItemOut] = []


class DayPlanFreezeIn(BaseModel):
    actor: str | None = None


class DayPlanUpsertIn(BaseModel):
    """FM/AFM set a form's inclusion and/or assignee(s) for a day. Only the fields sent are
    changed. assignee_membership_ids (list) is the multi-assignee path (MEP); the singular
    assignee_membership_id stays for HK (null is an explicit clear)."""
    template_id: UUID
    cluster_id: UUID | None = None               # target a specific tower's row (tower-area forms)
    included: bool | None = None
    assignee_membership_id: UUID | None = None
    assignee_membership_ids: list[UUID] | None = None
    actor: str | None = None


# ── QR/NFC floor-tag scan → resolve + ground-staff clean capture ─────────────────
class ScanLocRef(BaseModel):
    id: UUID
    code: str
    name: str


class FloorCleanSessionOut(BaseModel):
    id: UUID
    cluster_id: UUID | None = None
    sub_cluster_id: UUID | None = None
    location_label: str | None = None
    clean_date: date
    staff_name: str | None = None
    staff_role: str | None = None
    started_at: datetime
    completed_at: datetime | None = None
    status: str                                  # in_progress|completed|discarded
    duration_seconds: int | None = None


class ScanResolveOut(BaseModel):
    """Everything the /s/<code> scan landing needs to render + route by role."""
    code: str
    block: str
    floor_code: str
    cluster: ScanLocRef
    sub_cluster: ScanLocRef
    location_label: str
    # Where this caller should land: staff_clean | supervisor_checklist | manager_status | floor_info
    landing: str
    # The tower HK checklist template to open for a supervisor (if one exists).
    tower_template_id: UUID | None = None
    tower_template_name: str | None = None
    # The caller's own open (in-progress) clean on this floor today, if any.
    my_open_session: FloorCleanSessionOut | None = None
    # Today's clean sessions on this floor (for staff context + manager status).
    today_sessions: list[FloorCleanSessionOut] = []
    # The supervisor's round status for this floor today: none | open | live | verified.
    supervisor_round_status: str | None = None


class FloorCleanStartIn(BaseModel):
    cluster_id: UUID
    sub_cluster_id: UUID
    location_label: str | None = None
    clean_date: date | None = None


class FloorCleanCompleteOut(BaseModel):
    session: FloorCleanSessionOut
    discarded: bool = False                       # true when completed under the min-duration guard
    min_seconds: int = 120
    message: str | None = None
