"""Public (unauthenticated) endpoints.

Deliberately tiny and read-only. The SPA calls this before login to resolve a
per-tenant subdomain label (`<slug>.bms.sribruhan.org`) to a society, so it can
scope its login + landing to that tenant. Returns only non-sensitive identity
fields (id, name, slug) for an ACTIVE society.
"""
from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy import func, select

from app.core.config import get_settings
from app.db.session import admin_session
from app.models import Society

router = APIRouter()


def _active_slug_exists(slug: str) -> bool:
    key = slug.strip().lower()
    if not key:
        return False
    with admin_session() as db:
        return (
            db.execute(
                select(Society.id).where(
                    func.lower(Society.slug) == key,
                    Society.status == "active",
                )
            ).first()
            is not None
        )


class PublicSociety(BaseModel):
    id: str
    name: str
    slug: str


@router.get("/societies/by-slug/{slug}", response_model=PublicSociety)
def society_by_slug(slug: str) -> PublicSociety:
    key = slug.strip().lower()
    with admin_session() as db:
        society = db.execute(
            select(Society).where(
                func.lower(Society.slug) == key,
                Society.status == "active",
            )
        ).scalar_one_or_none()
        if society is None:
            raise HTTPException(status_code=404, detail="unknown tenant")
        return PublicSociety(id=str(society.id), name=society.name, slug=society.slug or key)


@router.get("/tls-check")
def tls_check(domain: str) -> Response:
    """On-demand TLS gate for Caddy (`ask` endpoint). No auth — Caddy cannot send one.

    Caddy calls GET /public/tls-check?domain=<sni-host> before minting a cert and
    issues ONLY on HTTP 200. We allow the apex (all-tenants console) and any
    <slug>.<base> where the slug resolves to an ACTIVE society — so a stranger who
    points DNS at our IP for a bogus host cannot mint a certificate.
    """
    base = get_settings().tenant_base_domain.lower().strip()
    host = (domain or "").lower().strip().rstrip(".")

    allowed = False
    if host == base:
        allowed = True
    elif host.endswith(f".{base}"):
        label = host[: -len(base) - 1]
        if label and "." not in label and label != "www":
            allowed = _active_slug_exists(label)

    if not allowed:
        raise HTTPException(status_code=404, detail="host not allowed")
    return Response(status_code=200)
