"""Passive Semtech UDP listener — the secondary LoRaWAN endpoint.

Binds UDP :1700, ACKs PUSH_DATA / PULL_DATA so the gateway keeps us as a live
secondary server, and persists every uplink / status / pull as a raw row. It
never transmits a downlink (PULL_RESP), so it cannot disturb the primary server,
device sessions, ACKs or joins.

Run:  python -m app.lorawan.listener         (host/port from env, see below)
Env:  LORAWAN_UDP_HOST (default 0.0.0.0), LORAWAN_UDP_PORT (default 1700)
"""
from __future__ import annotations

import asyncio
import logging
import os
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Any

from app.db.session import admin_session
from app.lorawan import semtech
from app.models.lorawan import LorawanPacket

log = logging.getLogger("lorawan.listener")


def _dec(v: Any) -> Decimal | None:
    if v is None:
        return None
    try:
        return Decimal(str(v))
    except (InvalidOperation, ValueError):
        return None


def _int(v: Any) -> int | None:
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def _rows_for(pkt: semtech.SemtechPacket, src_ip: str, src_port: int) -> list[LorawanPacket]:
    """Turn one parsed datagram into the row(s) to persist."""
    now = datetime.now(timezone.utc)
    base = dict(
        received_at=now, src_ip=src_ip, src_port=src_port,
        gateway_eui=pkt.gateway_eui, msg_type=pkt.msg_name,
        proto_version=pkt.version, token=pkt.token_int,
    )
    rows: list[LorawanPacket] = []

    if pkt.ptype == semtech.PULL_DATA:
        return [LorawanPacket(kind="pull", payload={}, **base)]

    if pkt.ptype == semtech.TX_ACK:
        return [LorawanPacket(kind="txack", payload=pkt.json_obj or {}, **base)]

    if pkt.ptype == semtech.PUSH_DATA:
        obj = pkt.json_obj or {}
        for rx in obj.get("rxpk", []) or []:
            mtype = devaddr = None
            fcnt = None
            b64 = rx.get("data")
            if b64:
                try:
                    hdr = semtech.parse_phypayload(semtech.decode_data_b64(b64))
                    mtype, devaddr, fcnt = hdr.mtype, hdr.devaddr, hdr.fcnt
                except Exception:  # never let a bad frame drop the packet
                    log.warning("phypayload parse failed", exc_info=True)
            rows.append(LorawanPacket(
                kind="rxpk", payload=rx, phy_b64=b64,
                mtype=mtype, devaddr=devaddr, fcnt=fcnt,
                freq=_dec(rx.get("freq")), datr=rx.get("datr"),
                rssi=_int(rx.get("rssi")), lsnr=_dec(rx.get("lsnr")), tmst=_int(rx.get("tmst")),
                **base,
            ))
        stat = obj.get("stat")
        if stat:
            rows.append(LorawanPacket(kind="stat", payload=stat, **base))
        if not rows:  # PUSH_DATA with neither rxpk nor stat
            rows.append(LorawanPacket(kind="raw", payload=obj, **base))
        return rows

    return [LorawanPacket(kind="raw", payload=pkt.json_obj or {}, **base)]


def _persist(rows: list[LorawanPacket]) -> None:
    if not rows:
        return
    with admin_session() as db:
        db.add_all(rows)


class SemtechProtocol(asyncio.DatagramProtocol):
    def __init__(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop
        self.transport: asyncio.DatagramTransport | None = None

    def connection_made(self, transport: asyncio.BaseTransport) -> None:
        self.transport = transport  # type: ignore[assignment]

    def datagram_received(self, data: bytes, addr: tuple[str, int]) -> None:
        src_ip, src_port = addr[0], addr[1]
        try:
            pkt = semtech.parse_packet(data)
        except ValueError:
            log.warning("unparseable datagram (%d bytes) from %s:%s", len(data), src_ip, src_port)
            return
        # 1) ACK first so the gateway stays happy regardless of DB latency.
        ack = semtech.build_ack(pkt)
        if ack and self.transport:
            self.transport.sendto(ack, addr)
        # 2) Persist off the event loop.
        try:
            rows = _rows_for(pkt, src_ip, src_port)
            self._loop.run_in_executor(None, _persist, rows)
        except Exception:
            log.exception("failed to build/persist rows from %s:%s", src_ip, src_port)


async def _serve(host: str, port: int) -> None:
    loop = asyncio.get_running_loop()
    transport, _ = await loop.create_datagram_endpoint(
        lambda: SemtechProtocol(loop), local_addr=(host, port),
    )
    log.info("Semtech UDP listener bound on %s:%d (passive secondary — no downlinks)", host, port)
    try:
        await asyncio.Event().wait()  # run forever
    finally:
        transport.close()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    host = os.environ.get("LORAWAN_UDP_HOST", "0.0.0.0")
    port = int(os.environ.get("LORAWAN_UDP_PORT", "1700"))
    asyncio.run(_serve(host, port))


if __name__ == "__main__":
    main()
