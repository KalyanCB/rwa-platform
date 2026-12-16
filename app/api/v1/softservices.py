"""Soft Services (housekeeping) checklists API.

Editor (templates → sections → tasks) is AFM-and-above; running a checklist round
(submission) is HK-Supervisor-and-above; verifying a live submission is AFM-and-above.
A submission stays 'live' until verified.
"""
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select

from app.auth.deps import (
    require_softservice_fill,
    require_softservice_verify,
    require_softservice_view,
)
from app.db.session import tenant_session
from app.models import (
    ChecklistEntry,
    ChecklistSection,
    ChecklistSubmission,
    ChecklistTask,
    ChecklistTemplate,
)
from app.models.spatial import Cluster, SubCluster
from app.schemas.softservices import (
    EntryOut,
    FloorOption,
    SectionCreate,
    SectionOut,
    SectionUpdate,
    SubmissionCreate,
    SubmissionDetail,
    SubmissionOut,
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
        id=t.id, name=t.name, area=t.area, description=t.description, active=t.active,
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
        cluster_id=sub.cluster_id, sub_cluster_id=sub.sub_cluster_id, location_label=sub.location_label,
        performed_at=sub.performed_at, performer=sub.performer,
        workers_attended=sub.workers_attended, time_in=sub.time_in, time_out=sub.time_out,
        status=sub.status, verified_by=sub.verified_by, verified_at=sub.verified_at,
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
def list_templates(society_id: UUID, area: str | None = None) -> list[TemplateOut]:
    with tenant_session(society_id) as db:
        q = select(ChecklistTemplate)
        if area:
            q = q.where(ChecklistTemplate.area == area)
        rows = db.execute(q.order_by(ChecklistTemplate.display_order, ChecklistTemplate.name)).scalars()
        return [_template_out(db, t) for t in rows]


@router.get("/societies/{society_id}/checklist-templates/{template_id}", response_model=TemplateDetail,
            dependencies=[Depends(require_softservice_view)])
def get_template(society_id: UUID, template_id: UUID) -> TemplateDetail:
    with tenant_session(society_id) as db:
        return _template_detail(db, _get(db, ChecklistTemplate, template_id, "template"))


# ── Templates / sections / tasks editing (verify = AFM and above) ─────────────────
@router.post("/societies/{society_id}/checklist-templates", response_model=TemplateDetail, status_code=201,
             dependencies=[Depends(require_softservice_verify)])
def create_template(society_id: UUID, payload: TemplateCreate) -> TemplateDetail:
    with tenant_session(society_id) as db:
        t = ChecklistTemplate(society_id=society_id, **payload.model_dump())
        db.add(t)
        db.flush()
        return _template_detail(db, t)


@router.patch("/societies/{society_id}/checklist-templates/{template_id}", response_model=TemplateOut,
              dependencies=[Depends(require_softservice_verify)])
def update_template(society_id: UUID, template_id: UUID, payload: TemplateUpdate) -> TemplateOut:
    with tenant_session(society_id) as db:
        t = _get(db, ChecklistTemplate, template_id, "template")
        for k, v in payload.model_dump(exclude_unset=True).items():
            setattr(t, k, v)
        db.flush()
        return _template_out(db, t)


@router.delete("/societies/{society_id}/checklist-templates/{template_id}", status_code=204,
               dependencies=[Depends(require_softservice_verify)])
def delete_template(society_id: UUID, template_id: UUID) -> None:
    with tenant_session(society_id) as db:
        db.delete(_get(db, ChecklistTemplate, template_id, "template"))


@router.post("/societies/{society_id}/checklist-templates/{template_id}/sections", response_model=SectionOut,
             status_code=201, dependencies=[Depends(require_softservice_verify)])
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
              dependencies=[Depends(require_softservice_verify)])
def update_section(society_id: UUID, section_id: UUID, payload: SectionUpdate) -> SectionOut:
    with tenant_session(society_id) as db:
        s = _get(db, ChecklistSection, section_id, "section")
        for k, v in payload.model_dump(exclude_unset=True).items():
            setattr(s, k, v)
        db.flush()
        return _section_out(db, s)


@router.delete("/societies/{society_id}/checklist-sections/{section_id}", status_code=204,
               dependencies=[Depends(require_softservice_verify)])
def delete_section(society_id: UUID, section_id: UUID) -> None:
    with tenant_session(society_id) as db:
        db.delete(_get(db, ChecklistSection, section_id, "section"))


@router.post("/societies/{society_id}/checklist-sections/{section_id}/tasks", response_model=TaskOut,
             status_code=201, dependencies=[Depends(require_softservice_verify)])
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
              dependencies=[Depends(require_softservice_verify)])
def update_task(society_id: UUID, task_id: UUID, payload: TaskUpdate) -> TaskOut:
    with tenant_session(society_id) as db:
        t = _get(db, ChecklistTask, task_id, "task")
        for k, v in payload.model_dump(exclude_unset=True).items():
            setattr(t, k, v)
        db.flush()
        return _task_out(t)


@router.delete("/societies/{society_id}/checklist-tasks/{task_id}", status_code=204,
               dependencies=[Depends(require_softservice_verify)])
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
