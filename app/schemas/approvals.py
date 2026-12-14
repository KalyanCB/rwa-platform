from datetime import datetime
from uuid import UUID

from pydantic import BaseModel


class ChangeRequestCreate(BaseModel):
    action: str          # cluster.create | cluster.update | … | sub_cluster.delete
    payload: dict


class ChangeRequestOut(BaseModel):
    id: UUID
    resource: str
    action: str
    target_ref: str | None
    summary: str
    before_snapshot: dict | None
    status: str
    actor_label: str | None
    approver_label: str | None
    result: dict | None
    reason: str | None
    created_at: datetime
    decided_at: datetime | None


class RejectRequest(BaseModel):
    reason: str | None = None
