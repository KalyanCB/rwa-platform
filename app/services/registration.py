from sqlalchemy.orm import Session

from app.models import Membership, Person, Society
from app.schemas.admin import SocietyRegisterRequest


def register_society(db: Session, req: SocietyRegisterRequest) -> tuple[Society, Membership]:
    """Provision a new tenant (society) + its initial management-tier admin.

    Runs on the admin (RLS-bypassing) session — this is a platform provisioning
    action, not a tenant-scoped one. Returns (society, admin_membership).
    """
    society = Society(
        name=req.name,
        city=req.city,
        timezone=req.timezone,
        day_boundary=req.day_boundary,
    )
    db.add(society)
    db.flush()

    person = Person(
        display_name=req.admin.display_name,
        phone=req.admin.phone,
        email=req.admin.email,
    )
    db.add(person)
    db.flush()

    membership = Membership(
        society_id=society.id,
        person_id=person.id,
        tier="management",
        department="admin",
        employer="association",
        auth_kind="password",
    )
    db.add(membership)
    db.flush()

    return society, membership
