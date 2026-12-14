from datetime import datetime, time
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class AdminContact(BaseModel):
    """The initial tenant admin (management-tier sponsor: CRM/FM) created with the society."""

    display_name: str = Field(min_length=1, max_length=200)
    phone: str | None = Field(default=None, max_length=20)
    email: EmailStr | None = None


class SocietyRegisterRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    city: str | None = Field(default=None, max_length=120)
    timezone: str = "Asia/Kolkata"
    day_boundary: time = time(6, 0)
    admin: AdminContact


class SocietyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    slug: str | None = None
    city: str | None
    timezone: str
    day_boundary: time
    status: str
    created_at: datetime


class SocietyRegisterResponse(BaseModel):
    society: SocietyResponse
    admin_membership_id: UUID
