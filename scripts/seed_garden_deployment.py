"""Seed a simple Garden staff-deployment layout for Lansum Etania.

One kind='staff' ChecklistTemplate → one 'Garden' section → role rows. Each row gets a
daily male/female headcount on the Staff Deployment sheet, so the FM / AFM / Garden
Supervisor records how many Supervisors / (M/F) Gardeners / (M/F) Skilled Gardeners are
deployed. Mirrors the existing Mgmt / MEP role-based layouts.

Idempotent: skips if 'Daily Garden Deployment' already exists; tops up any missing rows.
"""
from sqlalchemy import select, func
from app.db.session import admin_session
from app.models import ChecklistTemplate, ChecklistSection, ChecklistTask, Society

SOCIETY = "Lansum Etania"
TEMPLATE_NAME = "Daily Garden Deployment"
SECTION_NAME = "Garden"
ROWS = ["Supervisor", "Gardener", "Skilled Gardener"]


def main() -> None:
    with admin_session() as db:
        sid = db.execute(
            select(Society).where(func.lower(Society.name) == SOCIETY.lower())
        ).scalar_one().id

        tmpl = db.execute(
            select(ChecklistTemplate).where(
                ChecklistTemplate.society_id == sid,
                ChecklistTemplate.kind == "staff",
                ChecklistTemplate.name == TEMPLATE_NAME,
            )
        ).scalar_one_or_none()

        created_tmpl = False
        if tmpl is None:
            max_order = db.execute(
                select(func.coalesce(func.max(ChecklistTemplate.display_order), 0)).where(
                    ChecklistTemplate.society_id == sid, ChecklistTemplate.kind == "staff"
                )
            ).scalar_one()
            tmpl = ChecklistTemplate(
                society_id=sid, name=TEMPLATE_NAME, kind="staff", area="common_area",
                description="Daily garden & landscaping headcount — Supervisor / Gardeners / Skilled Gardeners (M/F per row).",
                active=True, display_order=max_order + 1, attrs={},
            )
            db.add(tmpl)
            db.flush()
            created_tmpl = True

        sec = db.execute(
            select(ChecklistSection).where(
                ChecklistSection.template_id == tmpl.id, ChecklistSection.name == SECTION_NAME
            )
        ).scalar_one_or_none()
        if sec is None:
            sec = ChecklistSection(society_id=sid, template_id=tmpl.id, name=SECTION_NAME, display_order=0, attrs={})
            db.add(sec)
            db.flush()

        have = {
            t.text for t in db.execute(
                select(ChecklistTask).where(ChecklistTask.section_id == sec.id)
            ).scalars()
        }
        added = 0
        for i, label in enumerate(ROWS):
            if label in have:
                continue
            db.add(ChecklistTask(
                society_id=sid, section_id=sec.id, text=label,
                requires_photo=False, active=True, display_order=i, attrs={},
            ))
            added += 1
        db.flush()

        print(f"template: {'created' if created_tmpl else 'existed'}  | section 'Garden' | rows +{added} (now {len(have) + added})")
        print(f"  rows: {ROWS}")


if __name__ == "__main__":
    main()
