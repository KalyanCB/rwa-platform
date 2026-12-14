from uuid import UUID

from pydantic import BaseModel


class ResourceCatalog(BaseModel):
    code: str
    label: str
    actions: list[str]


class RoleOut(BaseModel):
    id: UUID
    code: str
    label: str
    category: str
    is_superuser: bool
    permissions: list[str]


class RolesResponse(BaseModel):
    catalog: list[ResourceCatalog]
    roles: list[RoleOut]


class RolePermissionsUpdate(BaseModel):
    permissions: list[str]
