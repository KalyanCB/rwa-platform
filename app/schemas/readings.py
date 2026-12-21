from datetime import datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel


# ── Templates ─────────────────────────────────────────────────────────────────
class TemplateCreate(BaseModel):
    name: str
    description: str | None = None
    cadence: str | None = None
    active: bool = True
    attrs: dict = {}            # e.g. {"kind":"inlet","suppliers":[...]}


class TemplateUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    cadence: str | None = None
    active: bool | None = None
    attrs: dict | None = None


class TemplateOut(BaseModel):
    id: UUID
    name: str
    description: str | None
    cadence: str | None
    active: bool
    item_count: int
    attrs: dict = {}


# ── Items ─────────────────────────────────────────────────────────────────────
class ItemCreate(BaseModel):
    asset_id: UUID | None = None
    location_id: UUID | None = None
    metric: str
    unit: str
    label: str | None = None
    required: bool = True
    min_value: Decimal | None = None
    max_value: Decimal | None = None
    attrs: dict = {}            # e.g. {"source_type":"tanker"}


class ItemsCreate(BaseModel):
    items: list[ItemCreate]


class ItemUpdate(BaseModel):
    metric: str | None = None
    unit: str | None = None
    label: str | None = None
    required: bool | None = None
    min_value: Decimal | None = None
    max_value: Decimal | None = None
    display_order: int | None = None


class ItemOut(BaseModel):
    id: UUID
    subject_kind: str            # asset | location
    subject_id: UUID
    subject_label: str
    metric: str
    unit: str
    label: str | None
    required: bool
    min_value: Decimal | None
    max_value: Decimal | None
    display_order: int
    last_value: Decimal | None       # latest reading for this subject+metric (prefill = inlet start)
    last_taken_at: datetime | None
    attrs: dict = {}                 # e.g. {"source_type":"tanker"}


class TemplateDetail(TemplateOut):
    items: list[ItemOut]


# ── Logs (submit a round) ─────────────────────────────────────────────────────
class EntryIn(BaseModel):
    template_item_id: UUID
    value: Decimal | None = None     # inlet: the END meter reading
    start: Decimal | None = None     # diff meters, first-ever capture only: the OPENING reading to seed
    notes: str | None = None
    photos: list[str] = []           # evidence photo keys (from POST /reading-uploads)
    attrs: dict = {}                 # inlet tanker: {"supplier":…, "tds":…, "ph":…, "tanker_no":…}


class LogSubmit(BaseModel):
    taken_at: datetime
    reader: str | None = None
    status: str = "submitted"
    notes: str | None = None
    entries: list[EntryIn]


class ReadingOut(BaseModel):
    id: UUID
    log_id: UUID | None
    template_item_id: UUID | None
    asset_id: UUID | None
    location_id: UUID | None
    subject_label: str
    metric: str
    unit: str
    value: Decimal | None
    consumption: Decimal | None = None  # usage = value − prior reading (cumulative meters only)
    taken_at: datetime
    source: str
    reader: str | None
    superseded_by: UUID | None
    notes: str | None
    photos: list[str] = []           # evidence photo keys
    attrs: dict = {}                 # inlet: start, volume, source_type, supplier, tds, ph, …


class LogOut(BaseModel):
    id: UUID
    template_id: UUID | None
    template_name: str | None
    taken_at: datetime
    reader: str | None
    status: str
    reading_count: int
    # the authenticated account that submitted the round (accountability — always set on
    # new rounds, independent of the free-text 'reader'/Checked-by field)
    submitted_by: str | None = None
    submitted_by_person_id: UUID | None = None
    submitted_by_login: str | None = None


class LogDetail(LogOut):
    readings: list[ReadingOut]


# ── Inlets — today dashboard ──────────────────────────────────────────────────
class InletTodayItem(BaseModel):
    item_id: UUID
    label: str | None
    subject_label: str
    source_type: str | None
    unit: str
    last_value: Decimal | None       # the carried start for the next capture
    last_taken_at: datetime | None
    captured_today: bool
    today_count: int                 # tanker: number of deliveries today
    today_volume: float | None       # sum of volume captured today
    today_readings: list[ReadingOut]


class InletTodayTemplate(BaseModel):
    template_id: UUID
    template_name: str
    cadence: str | None
    suppliers: list[dict] = []
    items: list[InletTodayItem]


class InletTodayOut(BaseModel):
    date: str
    inlets: list[InletTodayTemplate]
    today_volume_by_source: dict = {}


class SupplierIn(BaseModel):
    name: str


# ── Standalone reading (correction / sensor push) ─────────────────────────────
class ReadingCreate(BaseModel):
    asset_id: UUID | None = None
    location_id: UUID | None = None
    metric: str
    unit: str
    value: Decimal | None = None
    taken_at: datetime
    source: str = "manual"
    reader: str | None = None
    supersedes: UUID | None = None   # id of the reading this one corrects
    notes: str | None = None


class ReadingCorrect(BaseModel):
    """Correct a submitted reading. The original is kept and marked superseded; this value
    (and optionally a corrected timestamp) takes over."""
    value: Decimal | None = None
    taken_at: datetime | None = None
    notes: str | None = None


# ── Inlet / tanker record correction (append-only supersede) ───────────────────
class InletCorrect(BaseModel):
    """Edit a captured inlet/tanker reading. Any field left None keeps the old value;
    the correction is saved as a new reading that supersedes the original."""
    value: Decimal | None = None      # meter 'end' reading (volume is recomputed = value − start)
    taken_at: datetime | None = None
    reader: str | None = None
    supplier: str | None = None
    tds: float | None = None
    ph: float | None = None
    tanker_no: str | None = None
    recv_start: datetime | None = None   # long fill: when the supply started (apportions inflow over the span)
    recv_end: datetime | None = None     # long fill: when the supply stopped
    reason: str | None = None         # why the correction was made (kept on the new reading's notes)


# ── Tanker verification + receipt ──────────────────────────────────────────────
class TankerVerifyIn(BaseModel):
    verified_by: str | None = None
    note: str | None = None


class TankerReceiptOut(BaseModel):
    """Everything the printable vendor receipt shows (quantity-only acknowledgement)."""
    receipt_no: str
    society_name: str
    supplier: str | None
    tanker_no: str | None
    volume_kl: float | None
    received_at: datetime
    verified_by: str | None
    verified_at: str | None
