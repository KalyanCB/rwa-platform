"""Soft Services (housekeeping) checklists API.

Editor (templates → sections → tasks) is AFM-and-above; running a checklist round
(submission) is HK-Supervisor-and-above; verifying a live submission is AFM-and-above.
A submission stays 'live' until verified.
"""
from datetime import date, datetime, time, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_, select

from app.auth.deps import (
    Principal,
    get_principal,
    require_consolidation_verify,
    require_softservice_fill,
    require_softservice_manage,
    require_softservice_verify,
    require_softservice_view,
    require_staff_assign,
    require_staff_submit,
    require_staff_verify,
)
from app.db.session import tenant_session
from app.models import (
    ChecklistConsolidation,
    ChecklistDayPlan,
    ChecklistDayPlanLock,
    ChecklistEntry,
    ChecklistObservation,
    ChecklistObservationEvent,
    ChecklistSection,
    ChecklistSubmission,
    ChecklistTask,
    ChecklistTemplate,
    FloorCleanSession,
    ServiceContract,
    StaffDeployment,
    StaffDeploymentLine,
)
from app.models.tenancy import Membership, Person
from app.models.spatial import Cluster, SubCluster
from app.schemas.softservices import (
    CommonSpotOption,
    ConsolidatedFloor,
    ConsolidatedGroup,
    ConsolidatedOut,
    ConsolidatedRound,
    DayPlanFreezeIn,
    DayPlanItemOut,
    DayPlanOut,
    DayPlanUpsertIn,
    FloorCleanCompleteOut,
    FloorCleanSessionOut,
    FloorCleanStartIn,
    ScanLocRef,
    ScanResolveOut,
    CoverageCell,
    CoverageOut,
    CoverageTower,
    EntryOut,
    FloorConfirmIn,
    FloorOption,
    ObservationCreate,
    ObservationDetail,
    ObservationEventOut,
    ObservationFixIn,
    ObservationOut,
    ObservationUpdateIn,
    ObservationVerifyIn,
    DeepCleanTowerStatus,
    RoundOpenIn,
    SectionCreate,
    SectionOut,
    SectionUpdate,
    ServiceContractIn,
    ServiceContractOut,
    StaffDeploymentOut,
    StaffDeploymentSaveIn,
    StaffDeploymentVerifyIn,
    StaffDeployHistoryOut,
    StaffDeploySummaryOut,
    StaffInsightsOut,
    StaffLineOut,
    SubmissionCreate,
    SubmissionDetail,
    SubmissionOut,
    SubmissionUpdate,
    TaskCreate,
    TaskOut,
    TaskUpdate,
    TemplateCreate,
    TemplateDetail,
    TemplateOut,
    TemplateUpdate,
    TowerOption,
    VerifyIn,
)

router = APIRouter()

IST = ZoneInfo("Asia/Kolkata")
AUTO_FINALIZE_AFTER = time(16, 45)        # 4:45 PM IST — open rounds auto-consolidate


def _ist_today() -> date:
    return datetime.now(IST).date()


# ── builders ────────────────────────────────────────────────────────────────────
def _task_out(t: ChecklistTask) -> TaskOut:
    return TaskOut(
        id=t.id, section_id=t.section_id, text=t.text, requires_photo=t.requires_photo,
        active=t.active, display_order=t.display_order, attrs=t.attrs or {},
    )


def _tasks_of(db, section_id: UUID) -> list[ChecklistTask]:
    return list(db.execute(
        select(ChecklistTask).where(ChecklistTask.section_id == section_id, ChecklistTask.active.is_(True))
        .order_by(ChecklistTask.display_order, ChecklistTask.created_at)
    ).scalars())


def _section_out(db, s: ChecklistSection) -> SectionOut:
    return SectionOut(
        id=s.id, template_id=s.template_id, name=s.name, display_order=s.display_order,
        attrs=s.attrs or {}, tasks=[_task_out(t) for t in _tasks_of(db, s.id)],
    )


def _template_out(db, t: ChecklistTemplate) -> TemplateOut:
    sec_ids = list(db.execute(
        select(ChecklistSection.id).where(ChecklistSection.template_id == t.id)
    ).scalars())
    task_n = 0
    if sec_ids:
        task_n = db.scalar(
            select(func.count()).select_from(ChecklistTask)
            .where(ChecklistTask.section_id.in_(sec_ids), ChecklistTask.active.is_(True))
        ) or 0
    return TemplateOut(
        id=t.id, name=t.name, kind=t.kind, area=t.area, description=t.description, active=t.active,
        display_order=t.display_order, section_count=len(sec_ids), task_count=task_n, attrs=t.attrs or {},
    )


def _template_detail(db, t: ChecklistTemplate) -> TemplateDetail:
    base = _template_out(db, t)
    sections = db.execute(
        select(ChecklistSection).where(ChecklistSection.template_id == t.id)
        .order_by(ChecklistSection.display_order, ChecklistSection.created_at)
    ).scalars()
    return TemplateDetail(**base.model_dump(), sections=[_section_out(db, s) for s in sections])


def _submission_out(db, sub: ChecklistSubmission) -> SubmissionOut:
    tpl = db.get(ChecklistTemplate, sub.template_id) if sub.template_id else None
    total = db.scalar(
        select(func.count()).select_from(ChecklistEntry).where(ChecklistEntry.submission_id == sub.id)
    ) or 0
    done = db.scalar(
        select(func.count()).select_from(ChecklistEntry)
        .where(ChecklistEntry.submission_id == sub.id, ChecklistEntry.status == "completed")
    ) or 0
    return SubmissionOut(
        id=sub.id, template_id=sub.template_id, template_name=tpl.name if tpl else None,
        cluster_id=sub.cluster_id, sub_cluster_id=sub.sub_cluster_id, section_id=sub.section_id,
        location_label=sub.location_label, round_day=sub.round_day,
        performed_at=sub.performed_at, performer=sub.performer,
        workers_attended=sub.workers_attended, time_in=sub.time_in, time_out=sub.time_out,
        status=sub.status, auto_finalized=sub.auto_finalized,
        verified_by=sub.verified_by, verified_at=sub.verified_at,
        notes=sub.notes, photos=sub.photos or [], entry_count=total, completed_count=done,
    )


def _submission_detail(db, sub: ChecklistSubmission) -> SubmissionDetail:
    base = _submission_out(db, sub)
    entries = list(db.execute(
        select(ChecklistEntry).where(ChecklistEntry.submission_id == sub.id)
        .order_by(ChecklistEntry.created_at)
    ).scalars())
    task_ids = [e.task_id for e in entries if e.task_id]
    tmap: dict[UUID, ChecklistTask] = {}
    smap: dict[UUID, str] = {}
    if task_ids:
        tasks = db.execute(select(ChecklistTask).where(ChecklistTask.id.in_(task_ids))).scalars()
        tmap = {t.id: t for t in tasks}
        sec_ids = [t.section_id for t in tmap.values()]
        if sec_ids:
            for s in db.execute(select(ChecklistSection).where(ChecklistSection.id.in_(sec_ids))).scalars():
                smap[s.id] = s.name
    out_entries = []
    for e in entries:
        task = tmap.get(e.task_id) if e.task_id else None
        out_entries.append(EntryOut(
            id=e.id, task_id=e.task_id, task_text=task.text if task else None,
            section_name=smap.get(task.section_id) if task else None,
            status=e.status, checked=e.checked, remarks=e.remarks, photos=e.photos or [], attrs=e.attrs or {},
        ))
    return SubmissionDetail(**base.model_dump(), entries=out_entries)


def _get(db, model, oid: UUID, what: str):
    obj = db.get(model, oid)
    if obj is None:
        raise HTTPException(status_code=404, detail=f"{what} not found")
    return obj


# ── Location options (towers → floors) for the round picker ───────────────────────
@router.get("/societies/{society_id}/checklist-locations", response_model=list[TowerOption],
            dependencies=[Depends(require_softservice_view)])
def checklist_locations(society_id: UUID) -> list[TowerOption]:
    with tenant_session(society_id) as db:
        towers = db.execute(
            select(Cluster).where(Cluster.kind == "high_rise").order_by(Cluster.display_order)
        ).scalars().all()
        subs_by_cluster: dict[UUID, list[SubCluster]] = {}
        if towers:
            rows = db.execute(
                select(SubCluster).where(SubCluster.cluster_id.in_([t.id for t in towers]))
                .order_by(SubCluster.level_index)
            ).scalars()
            for s in rows:
                subs_by_cluster.setdefault(s.cluster_id, []).append(s)
        return [
            TowerOption(
                cluster_id=t.id, code=t.code, name=t.name,
                floors=[FloorOption(sub_cluster_id=s.id, name=s.name, level_index=s.level_index)
                        for s in subs_by_cluster.get(t.id, [])],
            )
            for t in towers
        ]


# ── Templates (view) ─────────────────────────────────────────────────────────────
@router.get("/societies/{society_id}/checklist-templates", response_model=list[TemplateOut],
            dependencies=[Depends(require_softservice_view)])
def list_templates(society_id: UUID, area: str | None = None, kind: str | None = None,
                   department: str | None = None) -> list[TemplateOut]:
    with tenant_session(society_id) as db:
        q = select(ChecklistTemplate)
        if area:
            q = q.where(ChecklistTemplate.area == area)
        # Default to checklist templates so the checklist screens don't show staff layouts;
        # pass kind=staff for the Staff Deployments picker, or kind=all for everything.
        if kind and kind != "all":
            q = q.where(ChecklistTemplate.kind == kind)
        elif not kind:
            q = q.where(ChecklistTemplate.kind == "checklist")
        rows = db.execute(q.order_by(ChecklistTemplate.display_order, ChecklistTemplate.name)).scalars()
        out = [t for t in rows if department is None or _tpl_dept(t) == department]
        return [_template_out(db, t) for t in out]


@router.get("/societies/{society_id}/checklist-templates/{template_id}", response_model=TemplateDetail,
            dependencies=[Depends(require_softservice_view)])
def get_template(society_id: UUID, template_id: UUID) -> TemplateDetail:
    with tenant_session(society_id) as db:
        return _template_detail(db, _get(db, ChecklistTemplate, template_id, "template"))


# ── Templates / sections / tasks editing (manage = MC / app management only) ──────
@router.post("/societies/{society_id}/checklist-templates", response_model=TemplateDetail, status_code=201,
             dependencies=[Depends(require_softservice_manage)])
def create_template(society_id: UUID, payload: TemplateCreate) -> TemplateDetail:
    with tenant_session(society_id) as db:
        t = ChecklistTemplate(society_id=society_id, **payload.model_dump())
        db.add(t)
        db.flush()
        return _template_detail(db, t)


@router.patch("/societies/{society_id}/checklist-templates/{template_id}", response_model=TemplateOut,
              dependencies=[Depends(require_softservice_manage)])
def update_template(society_id: UUID, template_id: UUID, payload: TemplateUpdate) -> TemplateOut:
    with tenant_session(society_id) as db:
        t = _get(db, ChecklistTemplate, template_id, "template")
        for k, v in payload.model_dump(exclude_unset=True).items():
            setattr(t, k, v)
        db.flush()
        return _template_out(db, t)


@router.delete("/societies/{society_id}/checklist-templates/{template_id}", status_code=204,
               dependencies=[Depends(require_softservice_manage)])
def delete_template(society_id: UUID, template_id: UUID) -> None:
    with tenant_session(society_id) as db:
        db.delete(_get(db, ChecklistTemplate, template_id, "template"))


@router.post("/societies/{society_id}/checklist-templates/{template_id}/sections", response_model=SectionOut,
             status_code=201, dependencies=[Depends(require_softservice_manage)])
def add_section(society_id: UUID, template_id: UUID, payload: SectionCreate) -> SectionOut:
    with tenant_session(society_id) as db:
        _get(db, ChecklistTemplate, template_id, "template")
        s = ChecklistSection(
            society_id=society_id, template_id=template_id, name=payload.name,
            display_order=payload.display_order, attrs=payload.attrs,
        )
        db.add(s)
        db.flush()
        for i, tk in enumerate(payload.tasks):
            db.add(ChecklistTask(
                society_id=society_id, section_id=s.id, text=tk.text, requires_photo=tk.requires_photo,
                display_order=tk.display_order or i, attrs=tk.attrs,
            ))
        db.flush()
        return _section_out(db, s)


@router.patch("/societies/{society_id}/checklist-sections/{section_id}", response_model=SectionOut,
              dependencies=[Depends(require_softservice_manage)])
def update_section(society_id: UUID, section_id: UUID, payload: SectionUpdate) -> SectionOut:
    with tenant_session(society_id) as db:
        s = _get(db, ChecklistSection, section_id, "section")
        for k, v in payload.model_dump(exclude_unset=True).items():
            setattr(s, k, v)
        db.flush()
        return _section_out(db, s)


@router.delete("/societies/{society_id}/checklist-sections/{section_id}", status_code=204,
               dependencies=[Depends(require_softservice_manage)])
def delete_section(society_id: UUID, section_id: UUID) -> None:
    with tenant_session(society_id) as db:
        db.delete(_get(db, ChecklistSection, section_id, "section"))


@router.post("/societies/{society_id}/checklist-sections/{section_id}/tasks", response_model=TaskOut,
             status_code=201, dependencies=[Depends(require_softservice_manage)])
def add_task(society_id: UUID, section_id: UUID, payload: TaskCreate) -> TaskOut:
    with tenant_session(society_id) as db:
        _get(db, ChecklistSection, section_id, "section")
        t = ChecklistTask(
            society_id=society_id, section_id=section_id, text=payload.text,
            requires_photo=payload.requires_photo, display_order=payload.display_order, attrs=payload.attrs,
        )
        db.add(t)
        db.flush()
        return _task_out(t)


@router.patch("/societies/{society_id}/checklist-tasks/{task_id}", response_model=TaskOut,
              dependencies=[Depends(require_softservice_manage)])
def update_task(society_id: UUID, task_id: UUID, payload: TaskUpdate) -> TaskOut:
    with tenant_session(society_id) as db:
        t = _get(db, ChecklistTask, task_id, "task")
        for k, v in payload.model_dump(exclude_unset=True).items():
            setattr(t, k, v)
        db.flush()
        return _task_out(t)


@router.delete("/societies/{society_id}/checklist-tasks/{task_id}", status_code=204,
               dependencies=[Depends(require_softservice_manage)])
def delete_task(society_id: UUID, task_id: UUID) -> None:
    with tenant_session(society_id) as db:
        db.delete(_get(db, ChecklistTask, task_id, "task"))


# ── Submissions ──────────────────────────────────────────────────────────────────
@router.get("/societies/{society_id}/checklist-submissions", response_model=list[SubmissionOut],
            dependencies=[Depends(require_softservice_view)])
def list_submissions(society_id: UUID, template_id: UUID | None = None, status: str | None = None,
                     cluster_id: UUID | None = None, sub_cluster_id: UUID | None = None,
                     performer: str | None = None, limit: int = 50) -> list[SubmissionOut]:
    with tenant_session(society_id) as db:
        q = select(ChecklistSubmission)
        if template_id:
            q = q.where(ChecklistSubmission.template_id == template_id)
        if status:
            q = q.where(ChecklistSubmission.status == status)
        if cluster_id:
            q = q.where(ChecklistSubmission.cluster_id == cluster_id)
        if sub_cluster_id:
            q = q.where(ChecklistSubmission.sub_cluster_id == sub_cluster_id)
        if performer:
            q = q.where(ChecklistSubmission.performer == performer)
        rows = db.execute(
            q.order_by(ChecklistSubmission.performed_at.desc()).limit(min(limit, 200))
        ).scalars()
        return [_submission_out(db, s) for s in rows]


@router.get("/societies/{society_id}/checklist-submissions/{submission_id}", response_model=SubmissionDetail,
            dependencies=[Depends(require_softservice_view)])
def get_submission(society_id: UUID, submission_id: UUID) -> SubmissionDetail:
    with tenant_session(society_id) as db:
        return _submission_detail(db, _get(db, ChecklistSubmission, submission_id, "submission"))


@router.post("/societies/{society_id}/checklist-templates/{template_id}/submissions",
             response_model=SubmissionDetail, status_code=201,
             dependencies=[Depends(require_softservice_fill)])
def submit_checklist(society_id: UUID, template_id: UUID, payload: SubmissionCreate) -> SubmissionDetail:
    with tenant_session(society_id) as db:
        _get(db, ChecklistTemplate, template_id, "template")
        sub = ChecklistSubmission(
            society_id=society_id, template_id=template_id, performed_at=payload.performed_at,
            performer=payload.performer, cluster_id=payload.cluster_id, sub_cluster_id=payload.sub_cluster_id,
            location_label=payload.location_label, workers_attended=payload.workers_attended,
            time_in=payload.time_in, time_out=payload.time_out,
            status="live", notes=payload.notes, photos=payload.photos,
        )
        db.add(sub)
        db.flush()
        for e in payload.entries:
            db.add(ChecklistEntry(
                society_id=society_id, submission_id=sub.id, task_id=e.task_id, status=e.status,
                checked=e.checked, remarks=e.remarks, photos=e.photos,
                attrs={"value": e.value} if e.value is not None else {},
            ))
        db.flush()
        return _submission_detail(db, sub)


@router.post("/societies/{society_id}/checklist-submissions/{submission_id}/verify",
             response_model=SubmissionDetail, dependencies=[Depends(require_softservice_verify)])
def verify_submission(society_id: UUID, submission_id: UUID, payload: VerifyIn) -> SubmissionDetail:
    with tenant_session(society_id) as db:
        sub = _get(db, ChecklistSubmission, submission_id, "submission")
        sub.status = "verified"
        sub.verified_by = payload.verified_by
        sub.verified_at = datetime.now(timezone.utc)
        db.flush()
        return _submission_detail(db, sub)


# ── Living daily rounds: open/resume → save progress → finalize ───────────────────
def _scope_task_ids(db, template_id: UUID, section_id: UUID | None) -> list[UUID]:
    """Active task ids in scope — one section (common spot) or the whole template."""
    if section_id is not None:
        return [t.id for t in _tasks_of(db, section_id)]
    sec_ids = list(db.execute(
        select(ChecklistSection.id).where(ChecklistSection.template_id == template_id)
        .order_by(ChecklistSection.display_order, ChecklistSection.created_at)
    ).scalars())
    ids: list[UUID] = []
    for sid in sec_ids:
        ids.extend(t.id for t in _tasks_of(db, sid))
    return ids


def _principal_role(p: Principal) -> str | None:
    """A display role for the person acting (round performer / consolidation signoff)."""
    if p.kind == "platform_admin":
        return "Admin"
    return p.role or ("MC" if p.tier == "committee" else None)


@router.post("/societies/{society_id}/checklist-rounds/open", response_model=SubmissionDetail)
def open_round(society_id: UUID, payload: RoundOpenIn,
               principal: Principal = Depends(require_softservice_fill)) -> SubmissionDetail:
    """Open today's living round for a location, or resume the one already open.

    One open round per (template, cluster, sub_cluster, section, day). A supervisor
    logs into it incrementally all day; it stays 'open' until submitted or the 4:45
    PM auto-finalize closes it."""
    with tenant_session(society_id) as db:
        _get(db, ChecklistTemplate, payload.template_id, "template")
        day = payload.round_day or _ist_today()
        q = select(ChecklistSubmission).where(
            ChecklistSubmission.template_id == payload.template_id,
            ChecklistSubmission.round_day == day,
            ChecklistSubmission.status == "open",
        )
        q = q.where(ChecklistSubmission.cluster_id == payload.cluster_id) if payload.cluster_id \
            else q.where(ChecklistSubmission.cluster_id.is_(None))
        q = q.where(ChecklistSubmission.sub_cluster_id == payload.sub_cluster_id) if payload.sub_cluster_id \
            else q.where(ChecklistSubmission.sub_cluster_id.is_(None))
        q = q.where(ChecklistSubmission.section_id == payload.section_id) if payload.section_id \
            else q.where(ChecklistSubmission.section_id.is_(None))
        existing = db.execute(q.order_by(ChecklistSubmission.created_at).limit(1)).scalar_one_or_none()
        role = _principal_role(principal)
        if existing is not None:
            if payload.performer and not existing.performer:
                existing.performer = payload.performer
                if role and not (existing.attrs or {}).get("performer_role"):
                    existing.attrs = {**(existing.attrs or {}), "performer_role": role}
                db.flush()
            return _submission_detail(db, existing)

        sub = ChecklistSubmission(
            society_id=society_id, template_id=payload.template_id,
            cluster_id=payload.cluster_id, sub_cluster_id=payload.sub_cluster_id,
            section_id=payload.section_id, location_label=payload.location_label,
            round_day=day, performed_at=datetime.now(timezone.utc), performer=payload.performer,
            status="open", notes=None, photos=[], attrs={"performer_role": role} if role else {},
        )
        db.add(sub)
        db.flush()
        for tid in _scope_task_ids(db, payload.template_id, payload.section_id):
            db.add(ChecklistEntry(society_id=society_id, submission_id=sub.id, task_id=tid,
                                  status="not_started", checked=False))
        db.flush()
        return _submission_detail(db, sub)


@router.patch("/societies/{society_id}/checklist-submissions/{submission_id}", response_model=SubmissionDetail,
              dependencies=[Depends(require_softservice_fill)])
def update_round(society_id: UUID, submission_id: UUID, payload: SubmissionUpdate) -> SubmissionDetail:
    """Incremental save of an OPEN round — header fields + per-task states (upsert by task)."""
    with tenant_session(society_id) as db:
        sub = _get(db, ChecklistSubmission, submission_id, "submission")
        if sub.status != "open":
            raise HTTPException(status_code=409, detail="Round is already submitted and can no longer be edited")
        data = payload.model_dump(exclude_unset=True)
        for k in ("performer", "workers_attended", "time_in", "time_out", "notes", "photos"):
            if k in data and data[k] is not None:
                setattr(sub, k, data[k])
        if payload.entries:
            existing = {e.task_id: e for e in db.execute(
                select(ChecklistEntry).where(ChecklistEntry.submission_id == sub.id)
            ).scalars() if e.task_id}
            for ein in payload.entries:
                e = existing.get(ein.task_id)
                if e is None:
                    db.add(ChecklistEntry(
                        society_id=society_id, submission_id=sub.id, task_id=ein.task_id,
                        status=ein.status, checked=ein.checked, remarks=ein.remarks, photos=ein.photos,
                        attrs={"value": ein.value} if ein.value is not None else {},
                    ))
                else:
                    e.status = ein.status
                    e.checked = ein.checked
                    e.remarks = ein.remarks
                    e.photos = ein.photos
                    e.attrs = {**(e.attrs or {}), "value": ein.value} if ein.value is not None \
                        else {k: v for k, v in (e.attrs or {}).items() if k != "value"}
        db.flush()
        return _submission_detail(db, sub)


@router.post("/societies/{society_id}/checklist-submissions/{submission_id}/finalize",
             response_model=SubmissionDetail, dependencies=[Depends(require_softservice_fill)])
def finalize_round(society_id: UUID, submission_id: UUID) -> SubmissionDetail:
    """Consolidate an open round → 'live' (awaiting FM/AFM verify)."""
    with tenant_session(society_id) as db:
        sub = _get(db, ChecklistSubmission, submission_id, "submission")
        if sub.status == "verified":
            raise HTTPException(status_code=409, detail="Round is already verified")
        sub.status = "live"
        if sub.time_out is None:
            sub.time_out = datetime.now(timezone.utc)
        db.flush()
        return _submission_detail(db, sub)


# ── FM/AFM observations → HK micro-fixes ─────────────────────────────────────────
def _obs_out(o: ChecklistObservation) -> ObservationOut:
    return ObservationOut(
        id=o.id, cluster_id=o.cluster_id, sub_cluster_id=o.sub_cluster_id, section_id=o.section_id,
        submission_id=o.submission_id, location_label=o.location_label, text=o.text, severity=o.severity,
        photos=o.photos or [], raised_by=o.raised_by, assigned_to=o.assigned_to, status=o.status,
        fixed_by=o.fixed_by, fixed_at=o.fixed_at, fix_note=o.fix_note, fix_photos=o.fix_photos or [],
        verified_by=o.verified_by, verified_at=o.verified_at, created_at=o.created_at,
    )


def _obs_event_out(e: ChecklistObservationEvent) -> ObservationEventOut:
    return ObservationEventOut(
        id=e.id, kind=e.kind, note=e.note, photos=e.photos or [],
        status_from=e.status_from, status_to=e.status_to, actor=e.actor, created_at=e.created_at,
    )


def _obs_log(db, society_id, o, actor, *, kind, note=None, photos=None,
             status_from=None, status_to=None) -> None:
    db.add(ChecklistObservationEvent(
        society_id=society_id, observation_id=o.id, kind=kind, note=note,
        photos=photos or [], status_from=status_from, status_to=status_to, actor=actor,
    ))


def _obs_detail(db, o: ChecklistObservation) -> ObservationDetail:
    events = db.execute(
        select(ChecklistObservationEvent)
        .where(ChecklistObservationEvent.observation_id == o.id)
        .order_by(ChecklistObservationEvent.created_at.desc())
    ).scalars().all()
    return ObservationDetail(**_obs_out(o).model_dump(), events=[_obs_event_out(e) for e in events])


@router.get("/societies/{society_id}/checklist-observations", response_model=list[ObservationOut],
            dependencies=[Depends(require_softservice_view)])
def list_observations(society_id: UUID, status: str | None = None, cluster_id: UUID | None = None,
                      sub_cluster_id: UUID | None = None, section_id: UUID | None = None,
                      assigned_to: str | None = None, limit: int = 100) -> list[ObservationOut]:
    with tenant_session(society_id) as db:
        q = select(ChecklistObservation)
        if status:
            q = q.where(ChecklistObservation.status == status)
        if cluster_id:
            q = q.where(ChecklistObservation.cluster_id == cluster_id)
        if sub_cluster_id:
            q = q.where(ChecklistObservation.sub_cluster_id == sub_cluster_id)
        if section_id:
            q = q.where(ChecklistObservation.section_id == section_id)
        if assigned_to:
            q = q.where(ChecklistObservation.assigned_to == assigned_to)
        rows = db.execute(q.order_by(ChecklistObservation.created_at.desc()).limit(min(limit, 300))).scalars()
        return [_obs_out(o) for o in rows]


@router.post("/societies/{society_id}/checklist-observations", response_model=ObservationOut, status_code=201,
             dependencies=[Depends(require_softservice_fill)])
def create_observation(society_id: UUID, payload: ObservationCreate) -> ObservationOut:
    with tenant_session(society_id) as db:
        o = ChecklistObservation(society_id=society_id, status="open", **payload.model_dump())
        db.add(o)
        db.flush()
        _obs_log(db, society_id, o, payload.raised_by, kind="created",
                 note=o.text, photos=o.photos or [], status_to="open")
        return _obs_out(o)


@router.post("/societies/{society_id}/checklist-observations/{obs_id}/fix", response_model=ObservationOut,
             dependencies=[Depends(require_softservice_fill)])
def fix_observation(society_id: UUID, obs_id: UUID, payload: ObservationFixIn) -> ObservationOut:
    # A photo of the fix is mandatory to mark an observation fixed (proof of work).
    if not payload.fix_photos:
        raise HTTPException(status_code=422, detail="A photo of the fix is required to mark it fixed")
    with tenant_session(society_id) as db:
        o = _get(db, ChecklistObservation, obs_id, "observation")
        prev = o.status
        o.status = "fixed"
        o.fixed_by = payload.fixed_by
        o.fixed_at = datetime.now(timezone.utc)
        o.fix_note = payload.fix_note
        o.fix_photos = payload.fix_photos
        _obs_log(db, society_id, o, payload.fixed_by, kind="status", note=payload.fix_note,
                 photos=payload.fix_photos, status_from=prev, status_to="fixed")
        db.flush()
        return _obs_out(o)


@router.post("/societies/{society_id}/checklist-observations/{obs_id}/verify", response_model=ObservationOut,
             dependencies=[Depends(require_softservice_verify)])
def verify_observation(society_id: UUID, obs_id: UUID, payload: ObservationVerifyIn) -> ObservationOut:
    with tenant_session(society_id) as db:
        o = _get(db, ChecklistObservation, obs_id, "observation")
        prev = o.status
        o.status = "verified"
        o.verified_by = payload.verified_by
        o.verified_at = datetime.now(timezone.utc)
        _obs_log(db, society_id, o, payload.verified_by, kind="status",
                 status_from=prev, status_to="verified")
        db.flush()
        return _obs_out(o)


@router.get("/societies/{society_id}/checklist-observations/{obs_id}", response_model=ObservationDetail,
            dependencies=[Depends(require_softservice_view)])
def get_observation(society_id: UUID, obs_id: UUID) -> ObservationDetail:
    with tenant_session(society_id) as db:
        o = _get(db, ChecklistObservation, obs_id, "observation")
        return _obs_detail(db, o)


@router.post("/societies/{society_id}/checklist-observations/{obs_id}/update", response_model=ObservationDetail,
             dependencies=[Depends(require_softservice_fill)])
def update_observation(society_id: UUID, obs_id: UUID, payload: ObservationUpdateIn) -> ObservationDetail:
    # The card popup composer: a comment and/or photos, with an optional reassign.
    if not (payload.note or payload.photos or payload.assigned_to):
        raise HTTPException(status_code=422, detail="nothing to post")
    with tenant_session(society_id) as db:
        o = _get(db, ChecklistObservation, obs_id, "observation")
        reassigned = payload.assigned_to is not None and payload.assigned_to != o.assigned_to
        if payload.assigned_to is not None:
            o.assigned_to = payload.assigned_to
        _obs_log(db, society_id, o, payload.actor,
                 kind="reassign" if (reassigned and not payload.note and not payload.photos) else "update",
                 note=payload.note, photos=payload.photos or [])
        db.flush()
        return _obs_detail(db, o)


def _daily_common_tpl(db) -> "ChecklistTemplate | None":
    """The common-area template for the HK daily round / consolidation.

    Many templates carry area='common_area': the HK daily living round, HK weekly/monthly
    scheduled sheets (B1 Monthly Dusting, Gate 3, Solar Panels…), MEP equipment PMs, and the
    daily deployment sheets. The consolidation must use the *HK daily living round* — the one
    HK supervisors log their micro-location rounds against (Temple, Basements, Podium…).

    Signal: that round is department=HK with NO cadence (it runs continuously); the scheduled
    HK sheets all carry a cadence, MEP templates carry department=MEP, and the deployment
    sheets carry no department. We take the first such template by display order, with
    defensive fallbacks so a mis-tagged tenant still gets a non-MEP, non-scheduled template.
    """
    tpls = db.execute(
        select(ChecklistTemplate).where(ChecklistTemplate.area == "common_area",
                                        ChecklistTemplate.active.is_(True))
        .order_by(ChecklistTemplate.display_order)
    ).scalars().all()

    def _dept(t) -> str | None:
        return (t.attrs or {}).get("department")

    def _cadence(t) -> str:
        return str((t.attrs or {}).get("cadence") or "").strip()

    # 1. the HK daily living round: department=HK, no cadence (not a scheduled weekly/monthly sheet)
    for t in tpls:
        if _dept(t) == "HK" and not _cadence(t):
            return t
    # 2. any non-MEP living (no-cadence) round
    for t in tpls:
        if _dept(t) != "MEP" and not _cadence(t):
            return t
    # 3. last resort: first non-MEP template
    for t in tpls:
        if _dept(t) != "MEP":
            return t
    return None


# ── AFM/FM live coverage board ───────────────────────────────────────────────────
@router.get("/societies/{society_id}/checklist-coverage", response_model=CoverageOut,
            dependencies=[Depends(require_softservice_view)])
def checklist_coverage(society_id: UUID, day: date | None = None) -> CoverageOut:
    """What's happening right now across towers (floors) and common spots — the AFM board."""
    with tenant_session(society_id) as db:
        d = day or _ist_today()
        subs = list(db.execute(
            select(ChecklistSubmission).where(ChecklistSubmission.round_day == d)
        ).scalars())
        # entry totals per submission today
        tot: dict[UUID, int] = {}
        don: dict[UUID, int] = {}
        if subs:
            sids = [s.id for s in subs]
            for row in db.execute(
                select(ChecklistEntry.submission_id, func.count(),
                       func.count().filter(ChecklistEntry.status == "completed"))
                .where(ChecklistEntry.submission_id.in_(sids))
                .group_by(ChecklistEntry.submission_id)
            ):
                tot[row[0]] = row[1]
                don[row[0]] = row[2]
        by_floor: dict[UUID, ChecklistSubmission] = {}
        by_section: dict[UUID, ChecklistSubmission] = {}
        for s in subs:
            if s.sub_cluster_id:
                cur = by_floor.get(s.sub_cluster_id)
                if cur is None or s.created_at > cur.created_at:
                    by_floor[s.sub_cluster_id] = s
            elif s.section_id:
                cur = by_section.get(s.section_id)
                if cur is None or s.created_at > cur.created_at:
                    by_section[s.section_id] = s
        # open observations per location (all-time open, not day-bound)
        obs_floor: dict[UUID, int] = {}
        obs_section: dict[UUID, int] = {}
        total_obs_open = 0
        for row in db.execute(
            select(ChecklistObservation.sub_cluster_id, ChecklistObservation.section_id, func.count())
            .where(ChecklistObservation.status.in_(("open", "fixed")))
            .group_by(ChecklistObservation.sub_cluster_id, ChecklistObservation.section_id)
        ):
            total_obs_open += row[2]
            if row[0]:
                obs_floor[row[0]] = obs_floor.get(row[0], 0) + row[2]
            elif row[1]:
                obs_section[row[1]] = obs_section.get(row[1], 0) + row[2]

        def _cell(name, level, sub_cluster_id=None, section_id=None) -> CoverageCell:
            sub = by_floor.get(sub_cluster_id) if sub_cluster_id else by_section.get(section_id)
            if sub is None:
                return CoverageCell(sub_cluster_id=sub_cluster_id, section_id=section_id, name=name,
                                    level_index=level, status="none",
                                    observations_open=(obs_floor.get(sub_cluster_id, 0) if sub_cluster_id
                                                       else obs_section.get(section_id, 0)))
            return CoverageCell(
                sub_cluster_id=sub_cluster_id, section_id=section_id, name=name, level_index=level,
                status=sub.status, submission_id=sub.id,
                completed=don.get(sub.id, 0), total=tot.get(sub.id, 0),
                performer=sub.performer, updated_at=sub.updated_at,
                observations_open=(obs_floor.get(sub_cluster_id, 0) if sub_cluster_id
                                   else obs_section.get(section_id, 0)),
            )

        # towers → floors
        towers = db.execute(
            select(Cluster).where(Cluster.kind == "high_rise").order_by(Cluster.display_order)
        ).scalars().all()
        floors_by_c: dict[UUID, list[SubCluster]] = {}
        if towers:
            for sc in db.execute(
                select(SubCluster).where(SubCluster.cluster_id.in_([t.id for t in towers]))
                .order_by(SubCluster.level_index)
            ).scalars():
                floors_by_c.setdefault(sc.cluster_id, []).append(sc)
        tower_out: list[CoverageTower] = []
        for t in towers:
            cells = [_cell(sc.name, sc.level_index, sub_cluster_id=sc.id) for sc in floors_by_c.get(t.id, [])]
            tower_out.append(CoverageTower(
                cluster_id=t.id, code=t.code, name=t.name, floors_total=len(cells),
                floors_touched=sum(1 for c in cells if c.status != "none"),
                floors_done=sum(1 for c in cells if c.status in ("live", "verified")),
                floors=cells,
            ))
        # common spots = active common-area template sections
        common_cells: list[CoverageCell] = []
        ctpl = _daily_common_tpl(db)
        if ctpl is not None:
            for sec in db.execute(
                select(ChecklistSection).where(ChecklistSection.template_id == ctpl.id)
                .order_by(ChecklistSection.display_order, ChecklistSection.created_at)
            ).scalars():
                common_cells.append(_cell(sec.name, sec.display_order, section_id=sec.id))
        return CoverageOut(day=d, towers=tower_out, common=common_cells, observations_open=total_obs_open)


# ── Daily Consolidated Checklist (per tower + common area) ────────────────────────
def _get_or_create_consolidation(db, society_id: UUID, cluster_id: UUID | None, day: date) -> ChecklistConsolidation:
    q = select(ChecklistConsolidation).where(ChecklistConsolidation.round_day == day)
    q = q.where(ChecklistConsolidation.cluster_id == cluster_id) if cluster_id \
        else q.where(ChecklistConsolidation.cluster_id.is_(None))
    row = db.execute(q).scalar_one_or_none()
    if row is None:
        row = ChecklistConsolidation(society_id=society_id, cluster_id=cluster_id, round_day=day)
        db.add(row)
        db.flush()
    return row


@router.get("/societies/{society_id}/softservices/consolidated", response_model=ConsolidatedOut,
            dependencies=[Depends(require_softservice_view)])
def get_consolidated(society_id: UUID, day: date | None = None) -> ConsolidatedOut:
    """One consolidated daily sheet per tower (+ common area): floors with an HK round pull
    that round's data; floors without one show a 'Confirmed with staff' toggle. FM/AFM/CRM
    sign off each sheet once a day."""
    with tenant_session(society_id) as db:
        d = day or _ist_today()
        subs = list(db.execute(
            select(ChecklistSubmission).where(ChecklistSubmission.round_day == d)
        ).scalars())
        tot: dict[UUID, int] = {}
        don: dict[UUID, int] = {}
        if subs:
            sids = [s.id for s in subs]
            for row in db.execute(
                select(ChecklistEntry.submission_id, func.count(),
                       func.count().filter(ChecklistEntry.status == "completed"))
                .where(ChecklistEntry.submission_id.in_(sids)).group_by(ChecklistEntry.submission_id)
            ):
                tot[row[0]] = row[1]
                don[row[0]] = row[2]
        # Keep EVERY round per floor/spot (oldest→newest), not just the latest — a re-clean
        # after sign-off is appended and an earlier verified round is preserved, not wiped.
        rounds_by_floor: dict[UUID, list[ChecklistSubmission]] = {}
        rounds_by_section: dict[UUID, list[ChecklistSubmission]] = {}
        for s in sorted(subs, key=lambda x: x.created_at):
            if s.sub_cluster_id:
                rounds_by_floor.setdefault(s.sub_cluster_id, []).append(s)
            elif s.section_id:
                rounds_by_section.setdefault(s.section_id, []).append(s)
        obs_floor: dict[UUID, int] = {}
        obs_section: dict[UUID, int] = {}
        for row in db.execute(
            select(ChecklistObservation.sub_cluster_id, ChecklistObservation.section_id, func.count())
            .where(ChecklistObservation.status.in_(("open", "fixed")))
            .group_by(ChecklistObservation.sub_cluster_id, ChecklistObservation.section_id)
        ):
            if row[0]:
                obs_floor[row[0]] = obs_floor.get(row[0], 0) + row[2]
            elif row[1]:
                obs_section[row[1]] = obs_section.get(row[1], 0) + row[2]

        # consolidation rows (verify status + per-floor confirm toggles), keyed by cluster_id
        cons = {row.cluster_id: row for row in db.execute(
            select(ChecklistConsolidation).where(ChecklistConsolidation.round_day == d)
        ).scalars()}

        def _floor(name, level, *, sub_cluster_id=None, section_id=None, confirms: dict) -> ConsolidatedFloor:
            rounds = (rounds_by_floor.get(sub_cluster_id, []) if sub_cluster_id
                      else rounds_by_section.get(section_id, []))
            obs = obs_floor.get(sub_cluster_id, 0) if sub_cluster_id else obs_section.get(section_id, 0)
            key = str(sub_cluster_id or section_id)
            cf = confirms.get(key) or {}
            if rounds:
                latest = rounds[-1]   # newest round = current state; a fresh round reopens the floor
                round_outs = [ConsolidatedRound(
                    submission_id=s.id, status=s.status,
                    completed=don.get(s.id, 0), total=tot.get(s.id, 0),
                    performer=s.performer, performer_role=(s.attrs or {}).get("performer_role"),
                    performed_at=s.performed_at,
                ) for s in rounds]
                return ConsolidatedFloor(
                    sub_cluster_id=sub_cluster_id, section_id=section_id, name=name, level_index=level,
                    has_round=True, status=latest.status, submission_id=latest.id,
                    completed=don.get(latest.id, 0), total=tot.get(latest.id, 0),
                    performer=latest.performer, performer_role=(latest.attrs or {}).get("performer_role"),
                    observations_open=obs, rounds=round_outs, rounds_count=len(round_outs),
                    prior_verified=any(s.status == "verified" for s in rounds[:-1]),
                )
            return ConsolidatedFloor(
                sub_cluster_id=sub_cluster_id, section_id=section_id, name=name, level_index=level,
                has_round=False, status="none", observations_open=obs,
                confirmed=bool(cf.get("confirmed")), confirmed_by=cf.get("by"),
                confirmed_by_role=cf.get("by_role"), confirmed_at=cf.get("at"),
            )

        groups: list[ConsolidatedGroup] = []

        def _rollup(g: ConsolidatedGroup, row: ChecklistConsolidation | None) -> ConsolidatedGroup:
            g.total = len(g.floors)
            g.rounds_done = sum(1 for f in g.floors if f.status in ("live", "verified"))
            g.confirmed_count = sum(1 for f in g.floors if not f.has_round and f.confirmed)
            g.covered = g.rounds_done + g.confirmed_count
            if row is not None:
                g.verify_status = row.status
                g.verified_by = row.verified_by
                g.verified_role = row.verified_role
                g.verified_at = row.verified_at
            return g

        # towers → floors
        towers = db.execute(
            select(Cluster).where(Cluster.kind == "high_rise").order_by(Cluster.display_order)
        ).scalars().all()
        floors_by_c: dict[UUID, list[SubCluster]] = {}
        if towers:
            for sc in db.execute(
                select(SubCluster).where(SubCluster.cluster_id.in_([t.id for t in towers]))
                .order_by(SubCluster.level_index)
            ).scalars():
                floors_by_c.setdefault(sc.cluster_id, []).append(sc)
        for t in towers:
            row = cons.get(t.id)
            confirms = (row.floor_confirms or {}) if row else {}
            floors = [_floor(sc.name, sc.level_index, sub_cluster_id=sc.id, confirms=confirms)
                      for sc in floors_by_c.get(t.id, [])]
            groups.append(_rollup(ConsolidatedGroup(cluster_id=t.id, code=t.code, name=t.name, floors=floors), row))

        # common area = active common-area template sections
        ctpl = _daily_common_tpl(db)
        if ctpl is not None:
            row = cons.get(None)
            confirms = (row.floor_confirms or {}) if row else {}
            spots = [_floor(sec.name, sec.display_order, section_id=sec.id, confirms=confirms)
                     for sec in db.execute(
                         select(ChecklistSection).where(ChecklistSection.template_id == ctpl.id)
                         .order_by(ChecklistSection.display_order, ChecklistSection.created_at)
                     ).scalars()]
            groups.append(_rollup(ConsolidatedGroup(cluster_id=None, code=None, name="Common area", floors=spots), row))

        pending = sum(1 for g in groups if g.verify_status != "verified")
        return ConsolidatedOut(day=d, groups=groups, pending_signoff=pending)


@router.put("/societies/{society_id}/softservices/consolidated/floor-confirm",
            response_model=ConsolidatedOut, dependencies=[Depends(require_softservice_view)])
def confirm_consolidated_floor(society_id: UUID, payload: FloorConfirmIn,
                               cluster_id: UUID | None = None, day: date | None = None,
                               principal: Principal = Depends(require_softservice_fill)) -> ConsolidatedOut:
    """Toggle 'Confirmed with staff' for a floor/spot that had no round (all scheduled
    activities done, yes/no). Resets the day's sign-off so it is re-verified."""
    with tenant_session(society_id) as db:
        d = day or _ist_today()
        row = _get_or_create_consolidation(db, society_id, cluster_id, d)
        confirms = dict(row.floor_confirms or {})
        if payload.confirmed:
            confirms[payload.key] = {
                "confirmed": True, "by": payload.actor or _principal_role(principal),
                "by_role": _principal_role(principal),
                "at": datetime.now(timezone.utc).isoformat(),
            }
        else:
            confirms.pop(payload.key, None)
        row.floor_confirms = confirms
        # a change after sign-off re-opens the sheet for re-verification
        if row.status == "verified":
            row.status = "open"
            row.verified_by = row.verified_role = None
            row.verified_at = None
        db.flush()
    return get_consolidated(society_id, day)


@router.post("/societies/{society_id}/softservices/consolidated/verify",
             response_model=ConsolidatedOut, dependencies=[Depends(require_softservice_view)])
def verify_consolidated(society_id: UUID, cluster_id: UUID | None = None, day: date | None = None,
                        actor: str | None = None,
                        principal: Principal = Depends(require_consolidation_verify)) -> ConsolidatedOut:
    """FM/AFM/CRM sign off a tower's (or common area's) consolidated sheet for the day."""
    with tenant_session(society_id) as db:
        d = day or _ist_today()
        row = _get_or_create_consolidation(db, society_id, cluster_id, d)
        role = _principal_role(principal)
        row.status = "verified"
        row.verified_role = role
        row.verified_by = actor or role
        row.verified_at = datetime.now(timezone.utc)
        db.flush()
    return get_consolidated(society_id, day)


# ── Staff Deployments (daily sheet filled against a 'staff' template) ─────────────
def _staff_line_out(ln: StaffDeploymentLine) -> StaffLineOut:
    return StaffLineOut(
        id=ln.id, task_id=ln.task_id, section_id=ln.section_id, area_label=ln.area_label,
        tower_label=ln.tower_label, shift=ln.shift, male_count=ln.male_count,
        female_count=ln.female_count, total=(ln.male_count or 0) + (ln.female_count or 0),
        equipment=ln.equipment, deep_clean=ln.deep_clean, display_order=ln.display_order,
    )


def _staff_out(db, dep: StaffDeployment) -> StaffDeploymentOut:
    lines = list(db.execute(
        select(StaffDeploymentLine).where(StaffDeploymentLine.deployment_id == dep.id)
        .order_by(StaffDeploymentLine.display_order, StaffDeploymentLine.created_at)
    ).scalars())
    tpl = db.get(ChecklistTemplate, dep.template_id)
    tm = sum(ln.male_count or 0 for ln in lines)
    tf = sum(ln.female_count or 0 for ln in lines)
    return StaffDeploymentOut(
        id=dep.id, template_id=dep.template_id, template_name=tpl.name if tpl else None,
        deploy_date=dep.deploy_date, shift=dep.shift or "", notes=dep.notes, created_by=dep.created_by,
        updated_by=dep.updated_by, created_at=dep.created_at, updated_at=dep.updated_at,
        status=dep.status, verified_by=dep.verified_by, verified_role=dep.verified_role,
        verified_at=dep.verified_at,
        lines=[_staff_line_out(ln) for ln in lines], total_staff=tm + tf, total_male=tm, total_female=tf,
    )


def _get_or_create_deployment(db, society_id, template_id, day, shift="", actor=None) -> StaffDeployment:
    dep = db.execute(
        select(StaffDeployment).where(
            StaffDeployment.template_id == template_id, StaffDeployment.deploy_date == day,
            StaffDeployment.shift == (shift or ""))
    ).scalar_one_or_none()
    if dep is None:
        dep = StaffDeployment(society_id=society_id, template_id=template_id, deploy_date=day,
                              shift=shift or "", created_by=actor)
        db.add(dep)
        db.flush()
    return dep


# ── Planned for Today (day plan) ────────────────────────────────────────────────
_CADENCES = ("daily", "weekly", "monthly", "quarterly")


def _cadence_of(t: ChecklistTemplate) -> str:
    """Cadence lives in the template's attrs; anything unset/unknown is a daily (mandatory) form."""
    c = (t.attrs or {}).get("cadence")
    return c if c in _CADENCES else "daily"


_DEPT_LABEL = {"HK": "Housekeeping", "MEP": "MEP / Water"}
# role -> the department whose Daily Routines that member lives in (one-department staff).
_DEPT_FOR_ROLE = {
    "Housekeeping": "HK", "HK Supervisor": "HK",
    "MEP": "MEP", "MEP Supervisor": "MEP", "Plumber": "MEP", "Electrician": "MEP",
}


def _tpl_dept(t: ChecklistTemplate) -> str:
    """A checklist form's department tag (attrs.department); untagged forms are HK (legacy)."""
    return (t.attrs or {}).get("department") or "HK"


def _available_departments(db) -> list[dict]:
    """Departments that actually have checklist forms — drives the FM/mgmt department picker."""
    codes = {
        _tpl_dept(t) for t in db.execute(
            select(ChecklistTemplate).where(
                ChecklistTemplate.kind == "checklist", ChecklistTemplate.active.is_(True)
            )
        ).scalars()
    }
    order = ["HK", "MEP"]
    ordered = [c for c in order if c in codes] + sorted(codes - set(order))
    return [{"code": c, "label": _DEPT_LABEL.get(c, c)} for c in ordered]


def _assignee_names(db, society_id: UUID) -> dict[UUID, str]:
    """membership_id -> person display name, for this society's assignable members."""
    rows = db.execute(
        select(Membership.id, Person.display_name)
        .join(Person, Person.id == Membership.person_id)
        .where(Membership.society_id == society_id)
    ).all()
    return {mid: name for mid, name in rows}


def _day_plan_lock(db, d: date, department: str = "HK") -> ChecklistDayPlanLock | None:
    return db.execute(
        select(ChecklistDayPlanLock).where(
            ChecklistDayPlanLock.plan_date == d,
            ChecklistDayPlanLock.department == department,
        )
    ).scalar_one_or_none()


def _plan_assignee_ids(plan: ChecklistDayPlan | None) -> list[UUID]:
    """All assignees for a plan row: the multi list (attrs.assignee_ids) if set, else the
    single primary column. Keeps HK's single-assignee path and MEP's multi path in one shape."""
    if plan is None:
        return []
    raw = (plan.attrs or {}).get("assignee_ids")
    if raw:
        out = []
        for x in raw:
            try:
                out.append(UUID(str(x)))
            except (ValueError, TypeError):
                continue
        return out
    return [plan.assignee_membership_id] if plan.assignee_membership_id else []


def _build_day_plan(db, society_id: UUID, d: date, department: str = "HK") -> DayPlanOut:
    tpls = [
        t for t in db.execute(
            select(ChecklistTemplate).where(
                ChecklistTemplate.kind == "checklist", ChecklistTemplate.active.is_(True)
            )
        ).scalars().all()
        if _tpl_dept(t) == department
    ]
    plans = {
        (p.template_id, p.cluster_id): p
        for p in db.execute(
            select(ChecklistDayPlan).where(ChecklistDayPlan.plan_date == d)
        ).scalars().all()
    }
    names = _assignee_names(db, society_id)
    towers = db.execute(
        select(Cluster).where(Cluster.kind == "high_rise").order_by(Cluster.display_order)
    ).scalars().all()
    # Some tower-area forms also cover the clubhouse (e.g. the fire pump room, which has its own
    # CH panel). A template opts in with attrs.include_clubhouse so ordinary tower rounds (HK floor
    # rounds) stay tower-only.
    clubhouses = db.execute(
        select(Cluster).where(Cluster.kind == "clubhouse").order_by(Cluster.display_order)
    ).scalars().all()
    buckets: dict[str, list[DayPlanItemOut]] = {c: [] for c in _CADENCES}

    def _item(t: ChecklistTemplate, cad: str, mandatory: bool, cluster) -> DayPlanItemOut:
        cid = cluster.id if cluster else None
        plan = plans.get((t.id, cid))
        ids = _plan_assignee_ids(plan)
        return DayPlanItemOut(
            template_id=t.id, name=t.name, area=t.area, cadence=cad, mandatory=mandatory,
            included=True if mandatory else (plan.included if plan else False),
            cluster_id=cid, cluster_label=cluster.name if cluster else None,
            assignee_membership_id=ids[0] if ids else None,
            assignee_name=names.get(ids[0]) if ids else None,
            assignee_ids=ids,
            assignee_labels=[names.get(i, "?") for i in ids],
        )

    for t in tpls:
        cad = _cadence_of(t)
        mandatory = cad == "daily"
        # Tower-area forms are planned & assigned once per tower (+ clubhouse when opted in);
        # everything else once.
        fan = list(towers) + (clubhouses if (t.attrs or {}).get("include_clubhouse") else [])
        if t.area == "tower" and fan:
            for tw in fan:
                buckets[cad].append(_item(t, cad, mandatory, tw))
        else:
            buckets[cad].append(_item(t, cad, mandatory, None))
    for c in _CADENCES:
        buckets[c].sort(key=lambda i: (i.name.lower(), i.cluster_label or ""))
    lock = _day_plan_lock(db, d, department)
    return DayPlanOut(
        day=d, department=department, departments=_available_departments(db),
        frozen=lock is not None,
        frozen_by=lock.frozen_by if lock else None,
        frozen_at=lock.frozen_at if lock else None,
        daily=buckets["daily"], weekly=buckets["weekly"], monthly=buckets["monthly"],
        quarterly=buckets["quarterly"],
    )


@router.get("/societies/{society_id}/softservices/day-plan", response_model=DayPlanOut,
            dependencies=[Depends(require_softservice_view)])
def get_day_plan(society_id: UUID, day: date | None = None, department: str = "HK") -> DayPlanOut:
    """Today's checklist plan for a department, grouped by cadence. Daily forms (one per tower +
    Common Area for HK) are mandatory and always included; weekly/monthly are opt-in (default off
    until FM/AFM switch them on). Every form shows its assignee(s). `department` = HK | MEP."""
    with tenant_session(society_id) as db:
        return _build_day_plan(db, society_id, day or datetime.now(IST).date(), department)


@router.put("/societies/{society_id}/softservices/day-plan", response_model=DayPlanItemOut,
            dependencies=[Depends(require_staff_submit)])
def upsert_day_plan(society_id: UUID, payload: DayPlanUpsertIn, day: date | None = None) -> DayPlanItemOut:
    """FM/AFM toggle a weekly/monthly form on/off for a day and/or set its assignee(s)."""
    with tenant_session(society_id) as db:
        d = day or datetime.now(IST).date()
        t = _get(db, ChecklistTemplate, payload.template_id, "template")
        if _day_plan_lock(db, d, _tpl_dept(t)) is not None:
            raise HTTPException(status_code=409, detail="Plan is frozen — unfreeze to edit.")
        q = select(ChecklistDayPlan).where(
            ChecklistDayPlan.plan_date == d, ChecklistDayPlan.template_id == payload.template_id
        )
        q = q.where(ChecklistDayPlan.cluster_id.is_(None) if payload.cluster_id is None
                    else ChecklistDayPlan.cluster_id == payload.cluster_id)
        plan = db.execute(q).scalar_one_or_none()
        if plan is None:
            plan = ChecklistDayPlan(society_id=society_id, plan_date=d,
                                    template_id=payload.template_id, cluster_id=payload.cluster_id)
            db.add(plan)
        fields = payload.model_fields_set
        if "included" in fields and payload.included is not None:
            plan.included = payload.included
        if "assignee_membership_ids" in fields:
            # Multi-assignee (MEP): store the list in attrs; mirror the first into the single
            # column so the primary/back-compat path keeps working.
            ids = payload.assignee_membership_ids or []
            plan.attrs = {**(plan.attrs or {}), "assignee_ids": [str(i) for i in ids]}
            plan.assignee_membership_id = ids[0] if ids else None
        elif "assignee_membership_id" in fields:
            plan.assignee_membership_id = payload.assignee_membership_id
            plan.attrs = {k: v for k, v in (plan.attrs or {}).items() if k != "assignee_ids"}
        db.flush()
        cad = _cadence_of(t)
        mandatory = cad == "daily"
        names = _assignee_names(db, society_id)
        ids = _plan_assignee_ids(plan)
        cluster_label = None
        if plan.cluster_id:
            tw = db.get(Cluster, plan.cluster_id)
            cluster_label = tw.name if tw else None
        return DayPlanItemOut(
            template_id=t.id, name=t.name, area=t.area, cadence=cad, mandatory=mandatory,
            included=True if mandatory else plan.included,
            cluster_id=plan.cluster_id, cluster_label=cluster_label,
            assignee_membership_id=ids[0] if ids else None,
            assignee_name=names.get(ids[0]) if ids else None,
            assignee_ids=ids, assignee_labels=[names.get(i, "?") for i in ids],
        )


@router.post("/societies/{society_id}/softservices/day-plan/freeze", response_model=DayPlanOut,
             dependencies=[Depends(require_staff_submit)])
def freeze_day_plan(society_id: UUID, payload: DayPlanFreezeIn, day: date | None = None,
                    department: str = "HK") -> DayPlanOut:
    """FM/AFM freeze a department's day plan — assignments stop changing and staff execute a fixed list."""
    with tenant_session(society_id) as db:
        d = day or datetime.now(IST).date()
        lock = _day_plan_lock(db, d, department)
        if lock is None:
            lock = ChecklistDayPlanLock(society_id=society_id, plan_date=d, department=department)
            db.add(lock)
        lock.frozen_by = payload.actor
        lock.frozen_at = datetime.now(IST)
        db.flush()
        return _build_day_plan(db, society_id, d, department)


@router.post("/societies/{society_id}/softservices/day-plan/unfreeze", response_model=DayPlanOut,
             dependencies=[Depends(require_staff_submit)])
def unfreeze_day_plan(society_id: UUID, day: date | None = None, department: str = "HK") -> DayPlanOut:
    """FM/AFM reopen a frozen department's day plan for edits."""
    with tenant_session(society_id) as db:
        d = day or datetime.now(IST).date()
        lock = _day_plan_lock(db, d, department)
        if lock is not None:
            db.delete(lock)
            db.flush()
        return _build_day_plan(db, society_id, d, department)


@router.get("/societies/{society_id}/staff-deployments/{template_id}", response_model=StaffDeploymentOut,
            dependencies=[Depends(require_staff_assign)])
def get_staff_deployment(society_id: UUID, template_id: UUID, day: date | None = None,
                         shift: str = "") -> StaffDeploymentOut:
    with tenant_session(society_id) as db:
        _get(db, ChecklistTemplate, template_id, "template")
        dep = _get_or_create_deployment(db, society_id, template_id, day or _ist_today(), shift)
        return _staff_out(db, dep)


@router.put("/societies/{society_id}/staff-deployments/{template_id}", response_model=StaffDeploymentOut,
            dependencies=[Depends(require_staff_submit)])
def save_staff_deployment(society_id: UUID, template_id: UUID, payload: StaffDeploymentSaveIn,
                          day: date | None = None, shift: str = "") -> StaffDeploymentOut:
    with tenant_session(society_id) as db:
        _get(db, ChecklistTemplate, template_id, "template")
        dep = _get_or_create_deployment(db, society_id, template_id, day or _ist_today(), shift, actor=payload.actor)
        dep.notes = payload.notes
        dep.updated_by = payload.actor
        # Submitting (or re-submitting after an edit) clears any prior verification.
        dep.status = "submitted"
        dep.verified_by = dep.verified_role = None
        dep.verified_at = None
        # Full upsert of the sheet: replace every line.
        for old in db.execute(
            select(StaffDeploymentLine).where(StaffDeploymentLine.deployment_id == dep.id)
        ).scalars():
            db.delete(old)
        db.flush()
        for i, ln in enumerate(payload.lines):
            db.add(StaffDeploymentLine(
                society_id=society_id, deployment_id=dep.id, task_id=ln.task_id, section_id=ln.section_id,
                area_label=ln.area_label, tower_label=ln.tower_label, shift=ln.shift or (shift or None),
                male_count=ln.male_count, female_count=ln.female_count, equipment=ln.equipment,
                deep_clean=ln.deep_clean, display_order=ln.display_order or i,
            ))
        db.flush()
        return _staff_out(db, dep)


@router.post("/societies/{society_id}/staff-deployments/{template_id}/verify", response_model=StaffDeploymentOut)
def verify_staff_deployment(society_id: UUID, template_id: UUID, payload: StaffDeploymentVerifyIn,
                            day: date | None = None, shift: str = "",
                            principal: Principal = Depends(require_staff_verify)) -> StaffDeploymentOut:
    """CRM / Security Officer signs off a submitted deployment sheet (maker-checker)."""
    with tenant_session(society_id) as db:
        _get(db, ChecklistTemplate, template_id, "template")
        dep = _get_or_create_deployment(db, society_id, template_id, day or _ist_today(), shift)
        if dep.status != "submitted":
            raise HTTPException(status_code=409, detail="Only a submitted sheet can be verified")
        dep.status = "verified"
        dep.verified_by = payload.actor
        dep.verified_role = principal.role
        dep.verified_at = datetime.now(IST)
        db.flush()
        return _staff_out(db, dep)


@router.get("/societies/{society_id}/staff-deployments/{template_id}/insights",
            response_model=StaffInsightsOut, dependencies=[Depends(require_staff_assign)])
def staff_deployment_insights(society_id: UUID, template_id: UUID, day: date | None = None,
                              window_days: int = 7) -> StaffInsightsOut:
    """Deep-clean compliance: per tower_label seen on deep-clean lines, the last deep-clean
    date and whether there's been one within the window (default a week)."""
    with tenant_session(society_id) as db:
        as_of = day or _ist_today()
        start = as_of - timedelta(days=max(window_days, 1) - 1)
        rows = db.execute(
            select(StaffDeploymentLine.tower_label, StaffDeployment.deploy_date)
            .join(StaffDeployment, StaffDeploymentLine.deployment_id == StaffDeployment.id)
            .where(StaffDeployment.template_id == template_id,
                   StaffDeploymentLine.deep_clean.is_(True),
                   StaffDeploymentLine.tower_label.isnot(None),
                   StaffDeployment.deploy_date <= as_of)
        ).all()
        last_by_tower: dict[str, date] = {}
        for tower, dd in rows:
            if tower and (tower not in last_by_tower or dd > last_by_tower[tower]):
                last_by_tower[tower] = dd
        towers: list[DeepCleanTowerStatus] = []
        overdue = 0
        for tower in sorted(last_by_tower.keys()):
            last = last_by_tower[tower]
            compliant = last >= start
            if not compliant:
                overdue += 1
            towers.append(DeepCleanTowerStatus(
                tower_label=tower, last_deep_clean=last, days_ago=(as_of - last).days, compliant=compliant,
            ))
        return StaffInsightsOut(as_of=as_of, window_days=window_days, towers=towers, overdue_count=overdue)


# ── Service Contracts (MC-governed manpower contract per department) ─────────────────────
# The roster is the AGREED CAPACITY. Domain-agnostic: HK, Mgmt, Security today; Garden, STP,
# MEP and future departments are just more rows. Edited only by the MC
# (require_softservice_manage). The exec dashboard compares today's deployed headcount
# against each contract's agreed roster.

def _role_clause(include: list[str] | None, exclude: list[str] | None):
    """SQL filter on StaffDeploymentLine.area_label by role-name keyword (case-insensitive,
    substring). `include` keeps only matching rows; `exclude` drops matching rows."""
    clauses = []
    if include:
        clauses.append(or_(*[StaffDeploymentLine.area_label.ilike(f"%{k}%") for k in include]))
    if exclude:
        for k in exclude:
            clauses.append(~StaffDeploymentLine.area_label.ilike(f"%{k}%"))
    return clauses


def _present_headcount(db, template_id: UUID, day: date,
                       include: list[str] | None = None, exclude: list[str] | None = None) -> tuple[int, int, int, bool]:
    """Today's deployed headcount for a staff template = the largest single shift's M+F
    (so Security's two shifts aren't double-counted against a per-shift roster). Returns
    (total, male, female, has_data). Optional include/exclude filter rows by role keyword."""
    rows = db.execute(
        select(
            StaffDeployment.shift,
            func.coalesce(func.sum(StaffDeploymentLine.male_count), 0),
            func.coalesce(func.sum(StaffDeploymentLine.female_count), 0),
        )
        .join(StaffDeploymentLine, StaffDeploymentLine.deployment_id == StaffDeployment.id)
        .where(StaffDeployment.template_id == template_id, StaffDeployment.deploy_date == day,
               *_role_clause(include, exclude))
        .group_by(StaffDeployment.shift)
    ).all()
    if not rows:
        return (0, 0, 0, False)
    best = max(rows, key=lambda r: int(r[1]) + int(r[2]))
    m, f = int(best[1]), int(best[2])
    return (m + f, m, f, True)


def _shift_key(s: str | None) -> str:
    """Normalise a shift label for matching agreed shift_roster keys against deployment sheet
    shift values (case/space-insensitive)."""
    return (s or "").strip().lower()


def _present_by_shift(db, template_id: UUID, day: date,
                      include: list[str] | None = None, exclude: list[str] | None = None) -> dict[str, int]:
    """Today's deployed headcount for a staff template, broken down by shift (normalised key →
    M+F total). Used to compare per-shift agreed capacity against what's actually on the ground.
    Optional include/exclude filter rows by role keyword (for cross-department attribution)."""
    rows = db.execute(
        select(
            StaffDeployment.shift,
            func.coalesce(func.sum(StaffDeploymentLine.male_count), 0),
            func.coalesce(func.sum(StaffDeploymentLine.female_count), 0),
        )
        .join(StaffDeploymentLine, StaffDeploymentLine.deployment_id == StaffDeployment.id)
        .where(StaffDeployment.template_id == template_id, StaffDeployment.deploy_date == day,
               *_role_clause(include, exclude))
        .group_by(StaffDeployment.shift)
    ).all()
    out: dict[str, int] = {}
    for sh, m, f in rows:
        out[_shift_key(sh)] = out.get(_shift_key(sh), 0) + int(m) + int(f)
    return out


def _shifts_with_data(db, template_id: UUID, day: date) -> set[str]:
    """Shift keys that have a filled sheet (≥1 line) for this template/day — regardless of role.
    Lets a derived department tell 'shift logged, 0 of my role' from 'shift not logged yet'."""
    return set(_present_by_shift(db, template_id, day).keys())


def _deploy_status(db, template_id: UUID, day: date) -> str:
    """Aggregate status across a layout's sheets for the day (shift layouts have several):
    verified if every sheet-with-data is verified, else submitted if any is, else draft;
    empty if no sheet has been filled (a bare GET auto-creates an empty draft — ignore those)."""
    rows = db.execute(
        select(StaffDeployment.status, func.count(StaffDeploymentLine.id))
        .outerjoin(StaffDeploymentLine, StaffDeploymentLine.deployment_id == StaffDeployment.id)
        .where(StaffDeployment.template_id == template_id, StaffDeployment.deploy_date == day)
        .group_by(StaffDeployment.id, StaffDeployment.status)
    ).all()
    active = [st for st, nlines in rows if (nlines or 0) > 0 or st in ("submitted", "verified")]
    if not active:
        return "empty"
    if all(st == "verified" for st in active):
        return "verified"
    if any(st in ("submitted", "verified") for st in active):
        return "submitted"
    return "draft"


@router.get("/societies/{society_id}/staff-deployments-summary",
            response_model=list[StaffDeploySummaryOut], dependencies=[Depends(require_staff_assign)])
def staff_deployments_summary(society_id: UUID, day: date | None = None) -> list[StaffDeploySummaryOut]:
    """Today-at-a-glance for every staff-deployment layout, so the Staff Deployments tiles can
    show the on-duty headcount + fill status without opening each sheet."""
    with tenant_session(society_id) as db:
        d = day or _ist_today()
        tpl_ids = db.execute(
            select(ChecklistTemplate.id).where(
                ChecklistTemplate.society_id == society_id,
                ChecklistTemplate.kind == "staff", ChecklistTemplate.active.is_(True),
            )
        ).scalars().all()
        out: list[StaffDeploySummaryOut] = []
        for tid in tpl_ids:
            total, male, female, has = _present_headcount(db, tid, d)
            out.append(StaffDeploySummaryOut(
                template_id=tid, deploy_date=d, filled=has, total=total, male=male, female=female,
                status=_deploy_status(db, tid, d), shifts=_present_by_shift(db, tid, d),
            ))
        return out


@router.get("/societies/{society_id}/staff-deployments-history",
            response_model=list[StaffDeployHistoryOut], dependencies=[Depends(require_staff_assign)])
def staff_deployments_history(society_id: UUID, limit: int = 60) -> list[StaffDeployHistoryOut]:
    """Past submitted/verified staff-deployment sheets across all layouts — most recent first,
    for the history table under the Staff Deployments tiles."""
    with tenant_session(society_id) as db:
        rows = db.execute(
            select(
                StaffDeployment.template_id, ChecklistTemplate.name, StaffDeployment.deploy_date,
                StaffDeployment.shift, StaffDeployment.status,
                StaffDeployment.updated_by, StaffDeployment.updated_at,
                StaffDeployment.verified_by, StaffDeployment.verified_at,
                func.coalesce(func.sum(StaffDeploymentLine.male_count), 0),
                func.coalesce(func.sum(StaffDeploymentLine.female_count), 0),
            )
            .join(ChecklistTemplate, ChecklistTemplate.id == StaffDeployment.template_id)
            .outerjoin(StaffDeploymentLine, StaffDeploymentLine.deployment_id == StaffDeployment.id)
            .where(StaffDeployment.society_id == society_id,
                   StaffDeployment.status.in_(["submitted", "verified"]))
            .group_by(StaffDeployment.id, ChecklistTemplate.name)
            .order_by(StaffDeployment.deploy_date.desc(), ChecklistTemplate.name, StaffDeployment.shift)
            .limit(max(1, min(limit, 365)))
        ).all()
        out: list[StaffDeployHistoryOut] = []
        for (tid, tname, d, shift, status, upby, upat, vby, vat, m, f) in rows:
            out.append(StaffDeployHistoryOut(
                template_id=tid, template_name=tname, deploy_date=d, shift=shift or "", status=status,
                total=int(m) + int(f), male=int(m), female=int(f),
                updated_by=upby, updated_at=upat, verified_by=vby, verified_at=vat,
            ))
        return out


def agreed_staffing_summary(db, day: date) -> list[dict]:
    """Per-department agreed-vs-present rollup for the exec dashboard. Reusable (imported by
    the dashboard) so it runs inside the caller's tenant session."""
    caps = db.execute(
        select(ServiceContract).where(ServiceContract.active.is_(True))
        .order_by(ServiceContract.display_order.asc(), ServiceContract.department.asc())
    ).scalars().all()
    tpl_names = dict(db.execute(select(ChecklistTemplate.id, ChecklistTemplate.name)).all())
    # Cross-department attribution. A derived dept (STP/Gas/Accounts) pulls its headcount from
    # role-rows inside ANOTHER dept's sheet (config in contract.attrs['derive']); those same rows
    # are then EXCLUDED from the source dept's own count, so each person is counted once.
    #   derive = {"from": "<template name>", "roles": ["STP"], "shift": true, "only_shift": "General"}
    name_to_tid = {n: i for i, n in tpl_names.items()}
    exclude_by_tid: dict = {}
    for c in caps:
        dv = (c.attrs or {}).get("derive")
        if dv and dv.get("from") in name_to_tid:
            exclude_by_tid.setdefault(name_to_tid[dv["from"]], []).extend(dv.get("roles") or [])

    out: list[dict] = []
    for c in caps:
        agreed_total = sum(int(v) for v in (c.roster or {}).values())
        shift_roster = c.shift_roster or {}
        shifts: list[dict] = []
        derive = (c.attrs or {}).get("derive")
        src_tid = name_to_tid.get(derive["from"]) if derive else None

        if derive and src_tid is not None:
            # Derived dept: count only this dept's role-rows inside the source sheet. A source shift
            # that was logged but holds 0 of our role = short; a source shift not logged = pending.
            roles = derive.get("roles") or []
            data_shifts = _shifts_with_data(db, src_tid, day)
            if derive.get("shift") and shift_roster:
                by_shift = _present_by_shift(db, src_tid, day, include=roles)
                present_sum = 0; shift_short = 0; any_data = False
                for sh, rr in shift_roster.items():
                    ag = sum(int(v) for v in rr.values())
                    k = _shift_key(sh)
                    has = k in data_shifts
                    pr = by_shift.get(k, 0) if has else None
                    if has:
                        any_data = True; present_sum += pr; shift_short += max(0, ag - pr)
                    shifts.append({"shift": sh, "agreed": ag, "present": pr if has else None,
                                   "short": max(0, ag - pr) if has else 0, "has_data": has,
                                   "roster": {str(r): int(n) for r, n in rr.items()}})
                male, female = (0, 0)
                present, has_data, short = present_sum, any_data, (shift_short if any_data else 0)
            else:
                only = derive.get("only_shift")
                if only:
                    k = _shift_key(only)
                    has = k in data_shifts
                    present = _present_by_shift(db, src_tid, day, include=roles).get(k, 0) if has else 0
                    male, female, has_data = 0, 0, has
                else:
                    present, male, female, has_data = _present_headcount(db, src_tid, day, include=roles)
                short = max(0, agreed_total - present) if has_data else 0
            tracked = True
        elif shift_roster and c.template_id is not None:
            # Shift-aware department (MEP, …): each shift is a distinct crew vs its OWN agreed. The
            # shortfall counts ONLY filled shifts (unfilled = 'not logged yet', never a shortage), and
            # role-rows attributed to another dept (STP/Gas) are excluded here.
            excl = exclude_by_tid.get(c.template_id)
            by_shift = _present_by_shift(db, c.template_id, day, exclude=excl)
            present_sum = 0; shift_short = 0; any_data = False
            for sh, roles_ in shift_roster.items():
                ag = sum(int(v) for v in roles_.values())
                pr = by_shift.get(_shift_key(sh))
                has = pr is not None
                if has:
                    any_data = True; present_sum += pr; shift_short += max(0, ag - pr)
                shifts.append({
                    "shift": sh, "agreed": ag, "present": pr if has else None,
                    "short": max(0, ag - pr) if has else 0, "has_data": has,
                    "roster": {str(r): int(n) for r, n in roles_.items()},
                })
            male, female = (0, 0)
            present, has_data = (present_sum, any_data)
            short = shift_short if has_data else 0
            tracked = True
        elif c.template_id is not None:
            excl = exclude_by_tid.get(c.template_id)
            present, male, female, has_data = _present_headcount(db, c.template_id, day, exclude=excl)
            short = max(0, agreed_total - present) if has_data else 0
            tracked = True
        else:
            present, male, female, has_data = (0, 0, 0, False)  # reference-only (e.g. Mgmt)
            short = 0
            tracked = False
        out.append({
            "department": c.department,
            "label": c.label or c.department,
            "template_id": str(c.template_id or src_tid) if (c.template_id or src_tid) else None,
            "template_name": tpl_names.get(c.template_id or src_tid),
            "roster": c.roster or {},
            "shift_roster": {str(sh): {str(r): int(n) for r, n in (roles or {}).items()}
                             for sh, roles in shift_roster.items()},
            "shifts": shifts,   # per-shift agreed-vs-present (empty for flat-roster depts)
            "agreed_total": agreed_total,
            "tracked": tracked,   # False = reference-only roster (no sheet, not derived)
            "present": present if has_data else None,
            "present_male": male if has_data else None,
            "present_female": female if has_data else None,
            "has_data": has_data,
            "short": short,
            "pct": round(present / agreed_total * 100) if (has_data and agreed_total) else None,
        })
    return out


def _contract_out(c: ServiceContract, tpl_names: dict) -> ServiceContractOut:
    return ServiceContractOut(
        id=c.id, department=c.department, label=c.label or c.department,
        template_id=c.template_id, template_name=tpl_names.get(c.template_id),
        roster={k: int(v) for k, v in (c.roster or {}).items()},
        shift_roster={str(sh): {str(r): int(n) for r, n in (roles or {}).items()}
                      for sh, roles in (c.shift_roster or {}).items()},
        agreed_total=sum(int(v) for v in (c.roster or {}).values()),
        vendor=c.vendor, reference=c.reference, start_on=c.start_on, end_on=c.end_on,
        cost=float(c.cost) if c.cost is not None else None, cost_period=c.cost_period, status=c.status,
        display_order=c.display_order, active=c.active, notes=c.notes,
    )


@router.get("/societies/{society_id}/service-contracts", response_model=list[ServiceContractOut],
            dependencies=[Depends(require_softservice_view)])
def list_service_contracts(society_id: UUID) -> list[ServiceContractOut]:
    with tenant_session(society_id) as db:
        caps = db.execute(
            select(ServiceContract).order_by(ServiceContract.display_order.asc(), ServiceContract.department.asc())
        ).scalars().all()
        tpl_names = dict(db.execute(select(ChecklistTemplate.id, ChecklistTemplate.name)).all())
        return [_contract_out(c, tpl_names) for c in caps]


@router.put("/societies/{society_id}/service-contracts", response_model=ServiceContractOut,
            dependencies=[Depends(require_softservice_manage)])
def upsert_service_contract(society_id: UUID, body: ServiceContractIn) -> ServiceContractOut:
    """Create or update one department's service contract — MC only. Keyed by department code."""
    dept = body.department.strip()
    if not dept:
        raise HTTPException(status_code=422, detail="department is required")
    with tenant_session(society_id) as db:
        c = db.execute(
            select(ServiceContract).where(ServiceContract.department == dept)
        ).scalar_one_or_none()
        # Per-shift agreed capacity (optional). When present it is authoritative and the flat
        # roster (day total) is derived from it, so the existing total rollup stays correct.
        shift_roster: dict[str, dict[str, int]] = {}
        for sh, roles in (body.shift_roster or {}).items():
            shk = str(sh).strip()
            if not shk:
                continue
            rr = {str(k).strip(): int(v) for k, v in (roles or {}).items() if str(k).strip() and int(v) != 0}
            if rr:
                shift_roster[shk] = rr
        if shift_roster:
            roster = {}
            for roles in shift_roster.values():
                for role, n in roles.items():
                    roster[role] = roster.get(role, 0) + int(n)
        else:
            roster = {str(k).strip(): int(v) for k, v in (body.roster or {}).items() if str(k).strip()}
        if c is None:
            c = ServiceContract(society_id=society_id, department=dept)
            db.add(c)
        c.label = body.label or dept
        c.template_id = body.template_id
        c.roster = roster
        c.shift_roster = shift_roster
        c.vendor = body.vendor
        c.reference = body.reference
        c.start_on = body.start_on
        c.end_on = body.end_on
        c.cost = body.cost
        c.cost_period = body.cost_period
        c.status = body.status
        c.display_order = body.display_order
        c.active = body.active
        c.notes = body.notes
        db.flush()
        tpl_names = dict(db.execute(select(ChecklistTemplate.id, ChecklistTemplate.name)).all())
        return _contract_out(c, tpl_names)


@router.delete("/societies/{society_id}/service-contracts/{department}", status_code=204,
               dependencies=[Depends(require_softservice_manage)])
def delete_service_contract(society_id: UUID, department: str) -> None:
    with tenant_session(society_id) as db:
        c = db.execute(
            select(ServiceContract).where(ServiceContract.department == department)
        ).scalar_one_or_none()
        if c is not None:
            db.delete(c)


# ── QR/NFC floor-tag scan: resolve + ground-staff clean capture ──────────────────
FLOOR_CLEAN_MIN_SECONDS = 120  # a "clean" under this after Start is a mis-tap, not recorded.


def _principal_mid(p: Principal) -> UUID | None:
    try:
        return UUID(str(p.membership_id)) if p.membership_id else None
    except (ValueError, TypeError):
        return None


def _caller_name(db, p: Principal) -> str | None:
    mid = _principal_mid(p)
    if mid:
        m = db.get(Membership, mid)
        if m:
            per = db.get(Person, m.person_id)
            if per:
                return per.display_name
    return _principal_role(p)


def _floor_session_out(s: FloorCleanSession) -> FloorCleanSessionOut:
    dur = int((s.completed_at - s.started_at).total_seconds()) if (s.completed_at and s.started_at) else None
    return FloorCleanSessionOut(
        id=s.id, cluster_id=s.cluster_id, sub_cluster_id=s.sub_cluster_id,
        location_label=s.location_label, clean_date=s.clean_date,
        staff_name=s.staff_name, staff_role=s.staff_role,
        started_at=s.started_at, completed_at=s.completed_at, status=s.status, duration_seconds=dur,
    )


def _scan_landing(p: Principal) -> str:
    """Where a scanning caller should land, by role."""
    if p.kind == "platform_admin":
        return "manager_status"
    role = p.role or ""
    if role == "HK Supervisor":
        return "supervisor_checklist"
    if role == "Housekeeping":
        return "staff_clean"
    if p.tier in ("committee", "management"):
        return "manager_status"
    if role in {"FM", "AFM", "CRM", "Security Officer", "ASO", "MC"}:
        return "manager_status"
    return "floor_info"


def _tower_hk_template(db) -> ChecklistTemplate | None:
    """The active tower HK checklist template (what a supervisor fills per floor)."""
    rows = db.execute(
        select(ChecklistTemplate).where(
            ChecklistTemplate.kind == "checklist",
            ChecklistTemplate.area == "tower",
            ChecklistTemplate.active.is_(True),
        ).order_by(ChecklistTemplate.display_order, ChecklistTemplate.name)
    ).scalars()
    for t in rows:
        if _tpl_dept(t) == "HK":
            return t
    return None


def _resolve_scan(db, code: str) -> tuple[str, str, Cluster, SubCluster]:
    """Parse '<block>-<floor>' → (block, floor_code, cluster, sub_cluster). 404 if unknown."""
    raw = (code or "").strip()
    if "-" not in raw:
        raise HTTPException(status_code=400, detail="tag code must look like E-15")
    block, floor_code = raw.split("-", 1)
    block = block.strip().upper()
    floor_code = floor_code.strip()
    if not block or not floor_code:
        raise HTTPException(status_code=400, detail="tag code must look like E-15")
    towers = db.execute(select(Cluster).where(Cluster.kind == "high_rise")).scalars().all()

    def first_letter(c: Cluster) -> str:
        name = (c.name or "").replace("Tower ", "").strip()
        return ((c.code or name or "")[:1]).upper()

    cluster = next((t for t in towers if (t.code or "").upper() == block or first_letter(t) == block), None)
    if cluster is None:
        raise HTTPException(status_code=404, detail=f"no tower for block '{block}'")
    sub = db.execute(
        select(SubCluster).where(
            SubCluster.cluster_id == cluster.id,
            func.lower(SubCluster.code) == floor_code.lower(),
        )
    ).scalar_one_or_none()
    if sub is None:
        raise HTTPException(status_code=404, detail=f"no floor '{floor_code}' in {cluster.name}")
    return block, floor_code, cluster, sub


@router.get("/societies/{society_id}/scan/resolve", response_model=ScanResolveOut)
def scan_resolve(society_id: UUID, code: str, principal: Principal = Depends(get_principal)) -> ScanResolveOut:
    """Resolve a scanned floor tag (?code=E-15) → location + role-based landing + today's state.

    Open to any authenticated member of this society (residents land on floor info); the
    `landing` field tells the SPA where to route."""
    if principal.kind != "platform_admin" and principal.society_id and str(principal.society_id) != str(society_id):
        raise HTTPException(status_code=403, detail="outside your society")
    with tenant_session(society_id) as db:
        block, floor_code, cluster, sub = _resolve_scan(db, code)
        label = f"{cluster.name} · {sub.name}"
        tpl = _tower_hk_template(db)
        day = _ist_today()

        round_status = None
        if tpl is not None:
            round_status = db.execute(
                select(ChecklistSubmission.status).where(
                    ChecklistSubmission.template_id == tpl.id,
                    ChecklistSubmission.cluster_id == cluster.id,
                    ChecklistSubmission.sub_cluster_id == sub.id,
                    ChecklistSubmission.round_day == day,
                ).order_by(ChecklistSubmission.created_at.desc()).limit(1)
            ).scalar_one_or_none()

        today = db.execute(
            select(FloorCleanSession).where(
                FloorCleanSession.sub_cluster_id == sub.id,
                FloorCleanSession.clean_date == day,
            ).order_by(FloorCleanSession.started_at)
        ).scalars().all()

        mid = _principal_mid(principal)
        mine_open = next((s for s in today if s.status == "in_progress" and mid and s.membership_id == mid), None)

        return ScanResolveOut(
            code=f"{block}-{floor_code}", block=block, floor_code=floor_code,
            cluster=ScanLocRef(id=cluster.id, code=cluster.code, name=cluster.name),
            sub_cluster=ScanLocRef(id=sub.id, code=sub.code, name=sub.name),
            location_label=label, landing=_scan_landing(principal),
            tower_template_id=tpl.id if tpl else None,
            tower_template_name=tpl.name if tpl else None,
            my_open_session=_floor_session_out(mine_open) if mine_open else None,
            today_sessions=[_floor_session_out(s) for s in today],
            supervisor_round_status=round_status,
        )


@router.post("/societies/{society_id}/floor-clean/start", response_model=FloorCleanSessionOut)
def floor_clean_start(society_id: UUID, payload: FloorCleanStartIn,
                      principal: Principal = Depends(require_softservice_fill)) -> FloorCleanSessionOut:
    """Ground HK staff taps Start on a floor tag. Resumes their open clean on that floor today."""
    with tenant_session(society_id) as db:
        day = payload.clean_date or _ist_today()
        mid = _principal_mid(principal)
        q = select(FloorCleanSession).where(
            FloorCleanSession.sub_cluster_id == payload.sub_cluster_id,
            FloorCleanSession.clean_date == day,
            FloorCleanSession.status == "in_progress",
        )
        if mid:
            q = q.where(FloorCleanSession.membership_id == mid)
        existing = db.execute(q.order_by(FloorCleanSession.started_at.desc()).limit(1)).scalar_one_or_none()
        if existing is not None:
            return _floor_session_out(existing)
        sess = FloorCleanSession(
            society_id=society_id, cluster_id=payload.cluster_id, sub_cluster_id=payload.sub_cluster_id,
            location_label=payload.location_label, clean_date=day, membership_id=mid,
            staff_name=_caller_name(db, principal), staff_role=_principal_role(principal),
            started_at=datetime.now(timezone.utc), status="in_progress",
        )
        db.add(sess)
        db.flush()
        return _floor_session_out(sess)


@router.post("/societies/{society_id}/floor-clean/{session_id}/complete", response_model=FloorCleanCompleteOut)
def floor_clean_complete(society_id: UUID, session_id: UUID,
                         principal: Principal = Depends(require_softservice_fill)) -> FloorCleanCompleteOut:
    """Ground HK staff taps Complete. A clean finished under the min-duration guard is discarded."""
    with tenant_session(society_id) as db:
        sess = _get(db, FloorCleanSession, session_id, "clean session")
        if sess.status != "in_progress":
            return FloorCleanCompleteOut(
                session=_floor_session_out(sess), discarded=(sess.status == "discarded"),
                min_seconds=FLOOR_CLEAN_MIN_SECONDS,
                message="This clean was already closed.",
            )
        now = datetime.now(timezone.utc)
        dur = (now - sess.started_at).total_seconds()
        sess.completed_at = now
        if dur < FLOOR_CLEAN_MIN_SECONDS:
            sess.status = "discarded"
            db.flush()
            return FloorCleanCompleteOut(
                session=_floor_session_out(sess), discarded=True, min_seconds=FLOOR_CLEAN_MIN_SECONDS,
                message=(f"Only {int(dur)}s since Start — too quick to be a real clean, so it wasn't "
                         "recorded. Tap Start when you begin and Complete once the floor is done."),
            )
        sess.status = "completed"
        db.flush()
        return FloorCleanCompleteOut(
            session=_floor_session_out(sess), discarded=False, min_seconds=FLOOR_CLEAN_MIN_SECONDS,
            message="Clean recorded — thank you.",
        )
