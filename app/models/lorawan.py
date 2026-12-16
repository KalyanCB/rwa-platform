"""Raw LoRaWAN ingest.

A secondary (mirror) Semtech UDP endpoint persists every packet the gateway
forwards, untouched. This is platform-level, NOT society-scoped: raw ingest is
gateway-wide and a packet is linked to a society/tank later, during the decode
step, via its DevAddr. No RLS — only the admin/ingest role writes here.
"""
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import BigInteger, DateTime, Index, Integer, Numeric, SmallInteger, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UUIDPrimaryKeyMixin


class LorawanPacket(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "lorawan_packets"
    __table_args__ = (
        Index("ix_lorawan_packets_received_at", "received_at"),
        Index("ix_lorawan_packets_gateway_eui", "gateway_eui"),
        Index("ix_lorawan_packets_devaddr", "devaddr"),
    )

    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    src_ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    src_port: Mapped[int | None] = mapped_column(Integer, nullable=True)
    gateway_eui: Mapped[str | None] = mapped_column(String(16), nullable=True)   # hex

    # Semtech packet-forwarder framing
    msg_type: Mapped[str] = mapped_column(String(16), nullable=False)            # push_data|pull_data|tx_ack|unknown
    proto_version: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    token: Mapped[int | None] = mapped_column(Integer, nullable=True)
    kind: Mapped[str] = mapped_column(String(8), nullable=False)                 # rxpk|stat|pull|txack|raw

    # Identify — cleartext LoRaWAN MAC header (no decryption needed)
    mtype: Mapped[str | None] = mapped_column(String(24), nullable=True)
    devaddr: Mapped[str | None] = mapped_column(String(8), nullable=True)        # hex, uplink data frames
    fcnt: Mapped[int | None] = mapped_column(Integer, nullable=True)

    # Radio metadata (from the gateway's rxpk)
    freq: Mapped[Decimal | None] = mapped_column(Numeric(10, 4), nullable=True)
    datr: Mapped[str | None] = mapped_column(String(24), nullable=True)
    rssi: Mapped[int | None] = mapped_column(Integer, nullable=True)
    lsnr: Mapped[Decimal | None] = mapped_column(Numeric(6, 2), nullable=True)
    tmst: Mapped[int | None] = mapped_column(BigInteger, nullable=True)          # gateway uint32 counter

    phy_b64: Mapped[str | None] = mapped_column(Text, nullable=True)             # raw PHYPayload, base64
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)   # the rxpk/stat object (or full frame)
