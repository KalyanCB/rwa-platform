"""Public (unauthenticated) endpoints.

Deliberately tiny and read-only. The SPA calls this before login to resolve a
per-tenant subdomain label (`<slug>.bms.sribruhan.org`) to a society, so it can
scope its login + landing to that tenant. Returns only non-sensitive identity
fields (id, name, slug) for an ACTIVE society.
"""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select

from app.db.session import admin_session
from app.models import Society

router = APIRouter()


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
