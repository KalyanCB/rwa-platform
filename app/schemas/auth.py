from uuid import UUID

from pydantic import BaseModel, Field


class AdminLoginRequest(BaseModel):
    mobile: str = Field(min_length=4, max_length=20)
    pin: str = Field(min_length=4, max_length=12)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class AdminMe(BaseModel):
    id: str
    mobile: str | None = None
    display_name: str


class MemberLoginRequest(BaseModel):
    mobile: str = Field(min_length=4, max_length=20)
    pin: str = Field(min_length=4, max_length=12)
    society_id: UUID | None = None  # required only if the person holds memberships in >1 society


class SetPinRequest(BaseModel):
    pin: str = Field(min_length=4, max_length=12)


class ChangePinRequest(BaseModel):
    """A logged-in member resets their own login PIN (must know the current one)."""
    current_pin: str = Field(min_length=4, max_length=12)
    new_pin: str = Field(min_length=4, max_length=12)


class Me(BaseModel):
    """The authenticated principal — either the platform admin or a society member."""
    kind: str  # platform_admin | member
    person_id: str | None = None
    membership_id: str | None = None
    society_id: str | None = None
    name: str
    mobile: str | None = None
    tier: str | None = None     # committee | management | staff  (members)
    role: str | None = None     # designation (President / FM …)
    is_superuser: bool = False
    requires_cluster_approval: bool = False  # committee: cluster/sub-cluster changes are maker-checked
    permissions: list[str] = []
