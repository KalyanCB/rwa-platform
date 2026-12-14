"""Evidence-photo uploads for readings (inlet captures, status checks, …).

Two-step flow: the client POSTs each photo here and gets back a ``key``, then
submits the reading with those keys in the entry's ``photos`` list. Download is
served back through this authenticated, society-scoped route — never a public URL.
"""
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.auth.deps import require_console
from app.services import storage

router = APIRouter(dependencies=[Depends(require_console)])


@router.post("/societies/{society_id}/reading-uploads", status_code=201)
async def upload_reading_photo(society_id: UUID, file: UploadFile = File(...)) -> dict:
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=422, detail="empty file")
    try:
        key = storage.save_image(society_id, raw, file.content_type)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"key": key}


@router.get("/societies/{society_id}/reading-uploads/{key}")
def get_reading_photo(society_id: UUID, key: str) -> FileResponse:
    try:
        path = storage.open_image(society_id, key)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="photo not found") from exc
    return FileResponse(path, media_type="image/jpeg")
