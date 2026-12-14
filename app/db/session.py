from collections.abc import Generator
from contextlib import contextmanager
from uuid import UUID

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings

# ── Application engine (non-superuser role → SUBJECT to RLS) ──────────────────
_engine: Engine | None = None
_SessionLocal: sessionmaker[Session] | None = None

# ── Admin engine (superuser/owner → BYPASSES RLS; provisioning + platform ops) ─
_admin_engine: Engine | None = None
_AdminSessionLocal: sessionmaker[Session] | None = None


def get_engine(settings: Settings | None = None) -> Engine:
    global _engine
    if _engine is None:
        settings = settings or get_settings()
        _engine = create_engine(
            settings.database_url,
            pool_pre_ping=settings.db_pool_pre_ping,
            pool_size=settings.db_pool_size,
            max_overflow=settings.db_max_overflow,
        )
    return _engine


def get_session_factory(settings: Settings | None = None) -> sessionmaker[Session]:
    global _SessionLocal
    if _SessionLocal is None:
        _SessionLocal = sessionmaker(bind=get_engine(settings), autocommit=False, autoflush=False)
    return _SessionLocal


def get_admin_engine(settings: Settings | None = None) -> Engine:
    global _admin_engine
    if _admin_engine is None:
        settings = settings or get_settings()
        _admin_engine = create_engine(
            settings.migration_database_url,
            pool_pre_ping=settings.db_pool_pre_ping,
        )
    return _admin_engine


def get_admin_session_factory(settings: Settings | None = None) -> sessionmaker[Session]:
    global _AdminSessionLocal
    if _AdminSessionLocal is None:
        _AdminSessionLocal = sessionmaker(
            bind=get_admin_engine(settings), autocommit=False, autoflush=False
        )
    return _AdminSessionLocal


def _set_tenant(session: Session, society_id: UUID) -> None:
    """Bind the current transaction to a society for RLS.

    Uses ``set_config(..., is_local => true)`` (not ``SET LOCAL``) because a
    plain SET statement cannot take a bound parameter. Transaction-scoped, so it
    cannot leak across pooled connections.
    """
    session.execute(
        text("SELECT set_config('app.society_id', :sid, true)"),
        {"sid": str(society_id)},
    )


@contextmanager
def tenant_session(society_id: UUID, settings: Settings | None = None) -> Generator[Session, None, None]:
    """A session scoped to one tenant. Every query inside sees only that society's rows."""
    session = get_session_factory(settings)()
    try:
        _set_tenant(session, society_id)
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


@contextmanager
def admin_session(settings: Settings | None = None) -> Generator[Session, None, None]:
    """A privileged session for provisioning/platform ops (BYPASSES RLS)."""
    session = get_admin_session_factory(settings)()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency placeholder (app role). Tenant scoping is layered on in
    the API auth dependency once JWT/membership resolution lands; today this yields
    an un-scoped app-role session (RLS default-denies with no tenant set)."""
    session = get_session_factory()()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def dispose_engines() -> None:
    global _engine, _SessionLocal, _admin_engine, _AdminSessionLocal
    for eng in (_engine, _admin_engine):
        if eng is not None:
            eng.dispose()
    _engine = _SessionLocal = _admin_engine = _AdminSessionLocal = None
