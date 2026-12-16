"""Semtech UDP packet-forwarder protocol (GWMP) — parse + ACK builders.

Reference: Semtech "LoRa Gateway packet forwarder" protocol.
Datagram framing:  version(1) | token(2) | type(1) | [gateway EUI(8)] | [JSON]

We act ONLY as a passive secondary server: we parse uplinks/stats and ACK so the
gateway keeps us in its server list, but we NEVER emit PULL_RESP (a downlink),
so we cannot touch device sessions, ACKs or joins — those stay with the primary.
"""
from __future__ import annotations

import base64
import json
from dataclasses import dataclass, field
from typing import Any

# Packet types (byte offset 3)
PUSH_DATA = 0x00
PUSH_ACK = 0x01
PULL_DATA = 0x02
PULL_RESP = 0x03  # downlink — we deliberately never send this
PULL_ACK = 0x04
TX_ACK = 0x05

MSG_TYPE_NAME = {
    PUSH_DATA: "push_data",
    PULL_DATA: "pull_data",
    TX_ACK: "tx_ack",
}

# LoRaWAN MHDR MType (top 3 bits of the first PHYPayload byte)
MTYPE_NAME = {
    0: "join_request",
    1: "join_accept",
    2: "unconfirmed_up",
    3: "unconfirmed_down",
    4: "confirmed_up",
    5: "confirmed_down",
    6: "rejoin_request",
    7: "proprietary",
}
_UP_DOWN_DATA = {2, 3, 4, 5}


@dataclass
class SemtechPacket:
    version: int
    token: bytes               # the raw 2 token bytes (echoed verbatim in the ACK)
    ptype: int
    gateway_eui: str | None = None   # hex, lower-case
    json_obj: dict[str, Any] | None = None
    raw: bytes = b""

    @property
    def token_int(self) -> int:
        return int.from_bytes(self.token, "big")

    @property
    def msg_name(self) -> str:
        return MSG_TYPE_NAME.get(self.ptype, "unknown")


def parse_packet(data: bytes) -> SemtechPacket:
    """Parse a datagram. Raises ValueError if it is too short to be GWMP."""
    if len(data) < 4:
        raise ValueError("datagram too short")
    version = data[0]
    token = data[1:3]
    ptype = data[3]
    gateway_eui: str | None = None
    json_obj: dict[str, Any] | None = None

    if ptype in (PUSH_DATA, PULL_DATA, TX_ACK):
        if len(data) >= 12:
            gateway_eui = data[4:12].hex()
    if ptype in (PUSH_DATA, TX_ACK):
        body = data[12:]
        if body:
            try:
                parsed = json.loads(body.decode("utf-8"))
                if isinstance(parsed, dict):
                    json_obj = parsed
            except (ValueError, UnicodeDecodeError):
                json_obj = None
    return SemtechPacket(version=version, token=token, ptype=ptype,
                         gateway_eui=gateway_eui, json_obj=json_obj, raw=data)


def build_ack(pkt: SemtechPacket) -> bytes | None:
    """The ACK the gateway expects, echoing the protocol version + token.

    PUSH_DATA -> PUSH_ACK, PULL_DATA -> PULL_ACK. Anything else (incl. TX_ACK)
    needs no reply. Never returns a PULL_RESP.
    """
    if pkt.ptype == PUSH_DATA:
        ack = PUSH_ACK
    elif pkt.ptype == PULL_DATA:
        ack = PULL_ACK
    else:
        return None
    return bytes([pkt.version]) + pkt.token + bytes([ack])


@dataclass
class PhyHeader:
    mtype: str
    devaddr: str | None = None   # hex, big-endian display order
    fcnt: int | None = None
    fields: dict[str, Any] = field(default_factory=dict)


def parse_phypayload(phy: bytes) -> PhyHeader:
    """Pull the cleartext MAC header out of a PHYPayload — no keys required.

    For data frames we read DevAddr (little-endian on the wire) and the 16-bit
    frame counter. For a join-request we expose the DevEUI/JoinEUI.
    """
    if not phy:
        return PhyHeader(mtype="empty")
    mtype_bits = phy[0] >> 5
    name = MTYPE_NAME.get(mtype_bits, "unknown")
    hdr = PhyHeader(mtype=name)
    if mtype_bits in _UP_DOWN_DATA and len(phy) >= 8:
        hdr.devaddr = phy[1:5][::-1].hex()        # LE on wire -> BE display
        hdr.fcnt = int.from_bytes(phy[6:8], "little")
    elif mtype_bits == 0 and len(phy) >= 19:       # join-request: AppEUI(8) DevEUI(8) DevNonce(2)
        hdr.fields["join_eui"] = phy[1:9][::-1].hex()
        hdr.fields["dev_eui"] = phy[9:17][::-1].hex()
    return hdr


def decode_data_b64(b64: str) -> bytes:
    return base64.b64decode(b64)
