"""Create (or update the PIN of) a platform admin (App Admin).

Usage:
    uv run python scripts/create_platform_admin.py <mobile> <pin> ["Display Name"]
"""
import sys

from sqlalchemy import select

from app.core.security import hash_password
from app.db.session import admin_session
from app.models import PlatformAdmin


def main() -> None:
    if len(sys.argv) < 3:
        print(__doc__)
        raise SystemExit(1)
    mobile = sys.argv[1].strip()
    pin = sys.argv[2]
    display_name = sys.argv[3] if len(sys.argv) > 3 else mobile

    with admin_session() as db:
        admin = db.execute(
            select(PlatformAdmin).where(PlatformAdmin.mobile == mobile)
        ).scalar_one_or_none()
        if admin is None:
            admin = PlatformAdmin(
                mobile=mobile, password_hash=hash_password(pin), display_name=display_name
            )
            db.add(admin)
            action = "created"
        else:
            admin.password_hash = hash_password(pin)
            admin.display_name = display_name
            admin.is_active = True
            action = "updated"
    print(f"platform admin {action}: {mobile}")


if __name__ == "__main__":
    main()
