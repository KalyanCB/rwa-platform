from datetime import date
from uuid import UUID

from pydantic import BaseModel


class MemberOut(BaseModel):
    id: UUID  # membership id
    person_id: UUID
    name: str
    phone: str | None
    email: str | None
    category: str  # committee | management | staff  (stored as membership.tier)
    role: str | None
    department: str | None
    agency: str  # stored as membership.employer
    status: str
    has_pin: bool  # whether a login PIN has been set
    active_from: date | None
    active_to: date | None


class MemberCreate(BaseModel):
    name: str
    phone: str | None = None
    email: str | None = None
    category: str = "management"
    role: str | None = None
    department: str | None = None
    agency: str = "association"
    status: str = "active"
    active_from: date | None = None


class MemberUpdate(BaseModel):
    name: str | None = None
    phone: str | None = None
    email: str | None = None
    category: str | None = None
    role: str | None = None
    department: str | None = None
    agency: str | None = None
    status: str | None = None
    active_from: date | None = None
    active_to: date | None = None
