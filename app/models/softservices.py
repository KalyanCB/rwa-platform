"""Soft Services (housekeeping) checklists: templates → sections → tasks define the
carry-pad checklist; a submission is one filled round, with an entry per task. A
submission is 'live' until an FM/AFM verifies it. Mirrors the readings engine but the
entry is categorical (status / checked / remarks / photos), not a numeric reading."""
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class ChecklistTemplate(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A soft-services checklist form — e.g. 'Common Area HK Round'."""

    __tablename__ = "checklist_templates"

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    # checklist = a round of pass/fail tasks; staff = a Staff Deployment layout (sections
    # are departments, tasks are rows/areas/posts filled with male/female headcounts daily).
    kind: Mapped[str] = mapped_column(String(16), nullable=False, default="checklist")  # checklist|staff
    area: Mapped[str] = mapped_column(String(24), nullable=False, default="common_area")  # common_area|tower
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistSection(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A group of tasks within a template — e.g. Podium, Basement 1, Basement 2."""

    __tablename__ = "checklist_sections"

    template_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_templates.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistTask(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One checklist line in a section."""

    __tablename__ = "checklist_tasks"

    section_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_sections.id", ondelete="CASCADE"), nullable=False
    )
    text: Mapped[str] = mapped_column(Text, nullable=False)
    requires_photo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistSubmission(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A filled checklist round. Live until an FM/AFM verifies it."""

    __tablename__ = "checklist_submissions"

    template_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_templates.id", ondelete="SET NULL"), nullable=True
    )
    # Where the round was run. Tower round → cluster + sub_cluster (one floor per round);
    # common-area round → cluster/sub_cluster null. location_label is denormalized for reports.
    cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("clusters.id", ondelete="SET NULL"), nullable=True
    )
    sub_cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("sub_clusters.id", ondelete="SET NULL"), nullable=True
    )
    # For a common-area round, which spot (= template section) this round covers.
    section_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_sections.id", ondelete="SET NULL"), nullable=True
    )
    location_label: Mapped[str | None] = mapped_column(String(160), nullable=True)
    # The IST day this round belongs to — one open round per location per day; also the
    # key the 4:45 PM auto-consolidation uses.
    round_day: Mapped[date | None] = mapped_column(Date, nullable=True)
    performed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    performer: Mapped[str | None] = mapped_column(String(120), nullable=True)
    workers_attended: Mapped[int | None] = mapped_column(Integer, nullable=True)
    time_in: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    time_out: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # open = being filled through the day; live = consolidated/submitted (awaiting verify);
    # verified = FM/AFM signed off. auto_finalized marks a round the 4:45 PM job closed.
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="open")  # open|live|verified
    auto_finalized: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    verified_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    photos: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)  # round-level upload keys
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistEntry(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One task's result within a submission."""

    __tablename__ = "checklist_entries"

    submission_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_submissions.id", ondelete="CASCADE"), nullable=False
    )
    task_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_tasks.id", ondelete="SET NULL"), nullable=True
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="not_started")  # not_started|in_progress|completed
    checked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    remarks: Mapped[str | None] = mapped_column(Text, nullable=True)
    photos: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)  # upload keys
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistObservation(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """An FM/AFM inspection observation → a micro-action for an HK supervisor to fix.

    Deliberately SEPARATE from the management Action Tracker (action_items, which runs
    the FM/AFM → CRM → MC chain). This stays inside Soft Services: FM/AFM raise → HK
    fix → FM/AFM verify, scoped to a location."""

    __tablename__ = "checklist_observations"

    # Where it was observed — tower round → cluster + sub_cluster; common-area → section.
    cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("clusters.id", ondelete="SET NULL"), nullable=True
    )
    sub_cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("sub_clusters.id", ondelete="SET NULL"), nullable=True
    )
    section_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_sections.id", ondelete="SET NULL"), nullable=True
    )
    # Optional link to the round it was raised against.
    submission_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_submissions.id", ondelete="SET NULL"), nullable=True
    )
    location_label: Mapped[str | None] = mapped_column(String(160), nullable=True)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    severity: Mapped[str] = mapped_column(String(12), nullable=False, default="normal")  # low|normal|high
    photos: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)  # upload keys
    raised_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    assigned_to: Mapped[str | None] = mapped_column(String(120), nullable=True)  # HK supervisor name
    # open = to fix; fixed = HK marked done; verified = FM/AFM signed off; cancelled = dropped.
    status: Mapped[str] = mapped_column(String(12), nullable=False, default="open")  # open|fixed|verified|cancelled
    fixed_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    fixed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    fix_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    fix_photos: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    verified_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistObservationEvent(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One entry in an observation's timeline — a comment (with optional photos) and/or a
    status move (open→fixed→verified). Rendered newest→oldest in the fix-list card popup,
    mirroring the Action Tracker's ActionItemEvent."""

    __tablename__ = "checklist_observation_events"

    observation_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_observations.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(16), nullable=False, default="update")  # created|update|status|reassign
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    photos: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)  # upload keys
    status_from: Mapped[str | None] = mapped_column(String(12), nullable=True)
    status_to: Mapped[str | None] = mapped_column(String(12), nullable=True)
    actor: Mapped[str | None] = mapped_column(String(120), nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class StaffDeployment(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One daily staff-deployment sheet for a society on a given day, filled against a staff
    template (built in the Form Builder by mgmt/MC). The template's sections are departments
    (Housekeeping, Security, …) and its tasks are the rows (areas/posts). One sheet per
    society per day per template. Edited by the ops leads only (FM/AFM/SO/CRM/MC)."""

    __tablename__ = "staff_deployments"
    __table_args__ = (
        UniqueConstraint("society_id", "deploy_date", "template_id", "shift", name="uq_staff_deployment_day"),
    )

    template_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_templates.id", ondelete="CASCADE"), nullable=False
    )
    deploy_date: Mapped[date] = mapped_column(Date, nullable=False)
    # Sheet-level shift for departments run per shift (Security: morning|evening). Empty for
    # single-fill departments (Housekeeping). The sheet is filled once per shift.
    shift: Mapped[str] = mapped_column(String(12), nullable=False, default="")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    updated_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # Maker-checker: FM/AFM submit the sheet, CRM/Security Officer verify it. Editing a verified
    # sheet resets it to 'submitted' (verification is stale). draft = auto-created, not yet saved.
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="draft")  # draft|submitted|verified
    verified_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    verified_role: Mapped[str | None] = mapped_column(String(60), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class StaffDeploymentLine(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One filled row of a deployment sheet: a template row (task) in a department (section)
    → staff headcount (male/female) + optional equipment/remark. For security the row is a
    post (Main Gate, Exit Gate, Clubhouse, Tower X, Podium, Patrol) with a shift (morning/
    evening) — one line per shift. For housekeeping, a line flagged deep_clean (e.g. 'scrubber
    machine') records that tower's deep clean; every tower must be deep-cleaned ≥ once a week.
    area_label/tower_label are snapshotted from the row so history survives template edits."""

    __tablename__ = "staff_deployment_lines"

    deployment_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("staff_deployments.id", ondelete="CASCADE"), nullable=False
    )
    task_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_tasks.id", ondelete="SET NULL"), nullable=True
    )
    section_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_sections.id", ondelete="SET NULL"), nullable=True
    )
    area_label: Mapped[str] = mapped_column(String(160), nullable=False)
    tower_label: Mapped[str | None] = mapped_column(String(120), nullable=True)  # for deep-clean compliance
    shift: Mapped[str | None] = mapped_column(String(12), nullable=True)  # security: morning|evening
    male_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    female_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    equipment: Mapped[str | None] = mapped_column(String(200), nullable=True)  # e.g. 'Scrubber machine'
    deep_clean: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistConsolidation(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One Daily Consolidated Checklist per tower per day (cluster_id NULL = common area).

    Floors/spots with an HK-Supervisor round pull that round's data live; floors/spots
    without a round carry a 'Confirmed with staff' toggle in floor_confirms, keyed by
    sub_cluster_id (tower floor) or section_id (common spot) → {confirmed, by, by_role, at}.
    FM/AFM/CRM sign off the whole sheet once a day (status open → verified)."""

    __tablename__ = "checklist_consolidations"
    __table_args__ = (
        UniqueConstraint("society_id", "cluster_id", "round_day", name="uq_consolidation_day"),
    )

    cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=True
    )
    round_day: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="open")  # open|verified
    verified_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    verified_role: Mapped[str | None] = mapped_column(String(40), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    floor_confirms: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ServiceContract(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A manpower/service contract with an agency, one per department — the agreement that
    daily staff deployment is measured against (NOT an equipment AMC, which is AmcContract).
    Domain-agnostic: HK, Mgmt, Security today; Garden, STP, MEP and any future department are
    just more rows, no schema change. Managed ONLY by the MC (tier=committee) / platform admin.

    `roster` is the AGREED CAPACITY — an open role->count map so each department names its own
    roles (HK: {staff, supervisors}; Garden: {gardeners, supervisors}; MEP: {technicians, …}).
    `template_id` links the staff-deployment template whose filled lines are that department's
    live "present" headcount; NULL = reference-only (e.g. Mgmt FM/AFM, not on a deployment
    sheet). The contract header (vendor/reference/term/value/status) carries the commercial
    terms; the roster is the key operational term the Executive Dashboard tracks."""

    __tablename__ = "service_contracts"
    __table_args__ = (
        UniqueConstraint("society_id", "department", name="uq_service_contract_dept"),
    )

    department: Mapped[str] = mapped_column(String(40), nullable=False)  # code: HK|Mgmt|Security|Garden|STP|MEP|…
    label: Mapped[str] = mapped_column(String(80), nullable=False, default="")  # display name
    template_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_templates.id", ondelete="SET NULL"), nullable=True
    )
    roster: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)  # agreed capacity {role: count}
    # Per-shift agreed capacity for departments deployed across named shifts (e.g. MEP:
    # A/B/C/General). Shape {shift: {role: count}}. Empty = single flat roster (the common
    # case). When present, `roster` above is the derived day total (per-role sums across
    # shifts) so the existing total rollup keeps working, and the dashboard also flags
    # per-shift shortfalls.
    shift_roster: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    # Contract header (commercial terms).
    vendor: Mapped[str | None] = mapped_column(String(160), nullable=True)      # agency name
    reference: Mapped[str | None] = mapped_column(String(80), nullable=True)    # contract number
    start_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    end_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    cost: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    cost_period: Mapped[str] = mapped_column(String(12), nullable=False, default="monthly")  # monthly|annual|one_time
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")  # active|expired|terminated
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistDayPlan(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """What checklist forms are planned for a given day, and who owns each.

    Daily forms (towers + common area) are always planned — mandatory, can't be switched off.
    Weekly/monthly forms (cadence lives in ChecklistTemplate.attrs.cadence) are opt-in: FM/AFM
    toggle `included` per day. Every planned form carries one primary assignee — an HK
    Supervisor or the AFM. One row per (society, plan_date, template)."""

    __tablename__ = "checklist_day_plans"
    # Uniqueness is a functional index (society, plan_date, template, COALESCE(cluster,0)) in
    # migration 0038 — a tower-area form has one row per tower, everything else a single row.

    plan_date: Mapped[date] = mapped_column(Date, nullable=False)
    template_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_templates.id", ondelete="CASCADE"), nullable=False
    )
    # The tower this plan row is for (tower-area forms are planned & assigned per tower). NULL
    # for common-area / weekly / monthly single forms.
    cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=True
    )
    included: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    assignee_membership_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("memberships.id", ondelete="SET NULL"), nullable=True
    )
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class FloorCleanSession(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A ground HK-staff physical clean of ONE tower floor, captured by scanning the floor's
    QR/NFC tag: tap Start → go clean → tap Complete. A 'clean' completed under 2 minutes after
    Start is marked `discarded` (a mis-tap/double-scan, not a real clean), not counted.

    Deliberately SEPARATE from the HK-Supervisor's ChecklistSubmission round — that is the
    supervised checklist; this is the field worker's own on-the-floor start/finish evidence.
    One live (`in_progress`) session per (staff, floor, day); a floor can be cleaned more than
    once a day, so completed/discarded sessions accumulate."""

    __tablename__ = "floor_clean_sessions"

    cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("clusters.id", ondelete="SET NULL"), nullable=True
    )
    sub_cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("sub_clusters.id", ondelete="SET NULL"), nullable=True
    )
    location_label: Mapped[str | None] = mapped_column(String(160), nullable=True)
    # The IST day this clean belongs to.
    clean_date: Mapped[date] = mapped_column(Date, nullable=False)
    membership_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("memberships.id", ondelete="SET NULL"), nullable=True
    )
    staff_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    staff_role: Mapped[str | None] = mapped_column(String(60), nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="in_progress")  # in_progress|completed|discarded
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistDayPlanLock(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A frozen day plan. FM/AFM freeze the day so HK supervisors execute a fixed list and the
    assignments stop changing under them. Row present = frozen; unfreeze deletes it."""

    __tablename__ = "checklist_day_plan_locks"
    __table_args__ = (
        UniqueConstraint("society_id", "plan_date", "department", name="uq_checklist_day_plan_lock"),
    )

    plan_date: Mapped[date] = mapped_column(Date, nullable=False)
    department: Mapped[str] = mapped_column(String(24), nullable=False, default="HK")
    frozen_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    frozen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
