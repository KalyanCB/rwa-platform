from sqlalchemy import Boolean, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class PlatformAdmin(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Platform-level operator (Implementation Coordinator / App Admin).

    Cross-tenant by nature — NOT society-scoped, NOT under RLS, and never granted
    to the app role. Only the admin (superuser) session touches this table.
    """

    __tablename__ = "platform_admins"

    # Primary credential is mobile + PIN (PIN stored hashed in password_hash).
    mobile: Mapped[str | None] = mapped_column(String(20), nullable=True, unique=True)
    email: Mapped[str | None] = mapped_column(String(254), nullable=True, unique=True)
    password_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    display_name: Mapped[str] = mapped_column(String(200), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
