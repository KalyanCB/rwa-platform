"""Raw-file storage for the utilities source exports (xls / pdf).

Unlike the image store, these are kept verbatim (the parsers need the original
bytes). Layout: {uploads_dir}/{society_id}/utilities/{key}, where key is a safe
``<32hex>.<ext>`` filename.
"""

from __future__ import annotations

import re
import uuid
from pathlib import Path

from app.core.config import get_settings

_KEY_RE = re.compile(r"^[0-9a-f]{32}\.(xls|xlsx|pdf)$")
_ALLOWED_EXT = {"xls", "xlsx", "pdf"}


def _dir(society_id) -> Path:
    base = Path(get_settings().uploads_dir).resolve()
    d = (base / str(society_id) / "utilities").resolve()
    if not str(d).startswith(str(base)):
        raise ValueError("invalid society path")
    d.mkdir(parents=True, exist_ok=True)
    return d


def is_valid_key(key: str) -> bool:
    return bool(_KEY_RE.match(key or ""))


def save_blob(society_id, raw: bytes, ext: str) -> str:
    settings = get_settings()
    ext = (ext or "").lower().lstrip(".")
    if ext not in _ALLOWED_EXT:
        raise ValueError(f"unsupported file type: {ext}")
    if len(raw) > getattr(settings, "upload_max_bytes", 50 * 1024 * 1024):
        raise ValueError("file too large")
    key = f"{uuid.uuid4().hex}.{ext}"
    (_dir(society_id) / key).write_bytes(raw)
    return key


def open_blob(society_id, key: str) -> Path:
    if not is_valid_key(key):
        raise FileNotFoundError(key)
    path = _dir(society_id) / key
    if not path.is_file():
        raise FileNotFoundError(key)
    return path


def read_blob(society_id, key: str) -> bytes:
    return open_blob(society_id, key).read_bytes()
