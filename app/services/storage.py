"""Evidence-photo storage on local disk (per-society subfolders).

Layout:  {uploads_dir}/{society_id}/{uuid}.jpg
A stored object's *key* is just the filename (``<uuid>.jpg``); the society comes
from the request path, so keys can never traverse outside a society's folder.
Images are re-encoded to JPEG and downscaled so phone photos don't bloat the disk.
"""
from __future__ import annotations

import io
import re
import uuid
from pathlib import Path

from app.core.config import get_settings

_KEY_RE = re.compile(r"^[0-9a-f]{32}\.jpg$")
_ALLOWED_CT = {"image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic", "image/heif"}


def _society_dir(society_id) -> Path:
    base = Path(get_settings().uploads_dir).resolve()
    d = (base / str(society_id)).resolve()
    if not str(d).startswith(str(base)):  # defence-in-depth against traversal
        raise ValueError("invalid society path")
    d.mkdir(parents=True, exist_ok=True)
    return d


def is_valid_key(key: str) -> bool:
    return bool(_KEY_RE.match(key or ""))


def save_image(society_id, raw: bytes, content_type: str | None) -> str:
    """Validate, downscale and store an image. Returns the object key (filename)."""
    settings = get_settings()
    if content_type and content_type.lower() not in _ALLOWED_CT:
        raise ValueError(f"unsupported content-type: {content_type}")
    if len(raw) > settings.upload_max_bytes:
        raise ValueError("file too large")

    from PIL import Image, ImageOps  # local import keeps the dep lazy

    try:
        img = Image.open(io.BytesIO(raw))
        img = ImageOps.exif_transpose(img)  # honour phone orientation
        img = img.convert("RGB")
    except Exception as exc:  # any decode failure = a bad image
        raise ValueError("not a readable image") from exc

    img.thumbnail((settings.upload_image_max_px, settings.upload_image_max_px))
    key = f"{uuid.uuid4().hex}.jpg"
    out = _society_dir(society_id) / key
    img.save(out, format="JPEG", quality=80, optimize=True)
    return key


def open_image(society_id, key: str) -> Path:
    """Resolve a stored key to its file path. Raises FileNotFoundError if missing."""
    if not is_valid_key(key):
        raise FileNotFoundError(key)
    path = _society_dir(society_id) / key
    if not path.is_file():
        raise FileNotFoundError(key)
    return path
