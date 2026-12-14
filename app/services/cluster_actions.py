"""The 6 cluster / sub-cluster commands behind maker-checker (docs/05 §5).

`summarize` reads current state for a human, blast-radius-aware review line; `apply`
reuses the existing admin handlers so there is a single source of truth for the mutation.
"""
import uuid

from sqlalchemy import func, select

from app.db.session import tenant_session
from app.models import Asset, Cluster, Location, SubCluster

VALID_ACTIONS = {
    "cluster.create", "cluster.update", "cluster.delete",
    "sub_cluster.create", "sub_cluster.update", "sub_cluster.delete",
}


def _cluster_counts(db, cluster_id) -> tuple[int, int]:
    subs = db.scalar(select(func.count()).select_from(SubCluster).where(SubCluster.cluster_id == cluster_id)) or 0
    assets = db.scalar(
        select(func.count()).select_from(Asset).join(Location, Location.id == Asset.location_id)
        .where(Location.cluster_id == cluster_id)
    ) or 0
    return subs, assets


def _subcluster_assets(db, sub_id) -> int:
    return db.scalar(
        select(func.count()).select_from(Asset).join(Location, Location.id == Asset.location_id)
        .where(Location.sub_cluster_id == sub_id)
    ) or 0


def _diff(before: dict, changes: dict) -> str:
    return ", ".join(f"{k}: {before.get(k)!r} → {v!r}" for k, v in changes.items()) or "(no changes)"


def summarize(society_id, action: str, payload: dict) -> tuple[str, dict | None, str | None]:
    """Returns (human summary, before-snapshot, target_ref)."""
    if action not in VALID_ACTIONS:
        raise ValueError(f"unknown action {action}")
    with tenant_session(society_id) as db:
        if action == "cluster.create":
            return f"Create cluster {payload.get('code')} — {payload.get('name')}", None, payload.get("code")
        if action == "cluster.update":
            c = db.get(Cluster, uuid.UUID(str(payload["cluster_id"])))
            if c is None:
                raise ValueError("cluster not found")
            subs, assets = _cluster_counts(db, c.id)
            before = {"code": c.code, "name": c.name, "kind": c.kind, "level_min": c.level_min, "level_max": c.level_max}
            changes = {k: v for k, v in payload.items() if k != "cluster_id"}
            return f"Edit cluster {c.code} ({subs} sub-clusters, {assets} assets) — {_diff(before, changes)}", before, c.code
        if action == "cluster.delete":
            c = db.get(Cluster, uuid.UUID(str(payload["cluster_id"])))
            if c is None:
                raise ValueError("cluster not found")
            subs, assets = _cluster_counts(db, c.id)
            return (f"DELETE cluster {c.code} — removes {subs} sub-clusters and {assets} assets underneath",
                    {"code": c.code, "name": c.name}, c.code)
        if action == "sub_cluster.create":
            c = db.get(Cluster, uuid.UUID(str(payload["cluster_id"])))
            return f"Create sub-cluster {payload.get('code')} — {payload.get('name')} under {c.code if c else '?'}", None, payload.get("code")
        if action == "sub_cluster.update":
            sc = db.get(SubCluster, uuid.UUID(str(payload["sub_cluster_id"])))
            if sc is None:
                raise ValueError("sub-cluster not found")
            assets = _subcluster_assets(db, sc.id)
            before = {"code": sc.code, "name": sc.name, "level_index": sc.level_index, "kind": sc.kind}
            changes = {k: v for k, v in payload.items() if k != "sub_cluster_id"}
            return f"Edit sub-cluster {sc.code} ({assets} assets) — {_diff(before, changes)}", before, sc.code
        # sub_cluster.delete
        sc = db.get(SubCluster, uuid.UUID(str(payload["sub_cluster_id"])))
        if sc is None:
            raise ValueError("sub-cluster not found")
        assets = _subcluster_assets(db, sc.id)
        return f"DELETE sub-cluster {sc.code} — removes {assets} assets underneath", {"code": sc.code, "name": sc.name}, sc.code


def apply(society_id, action: str, payload: dict) -> dict:
    """Execute the mutation by reusing the existing admin handler (single source of truth)."""
    from app.api.v1 import admin
    from app.schemas.spatial import ClusterCreate, ClusterUpdate, SubClusterCreate, SubClusterUpdate

    def _rest(exclude: str) -> dict:
        return {k: v for k, v in payload.items() if k != exclude}

    if action == "cluster.create":
        r = admin.create_cluster(society_id, ClusterCreate(**payload))
        return {"cluster_id": str(r.id)}
    if action == "cluster.update":
        r = admin.update_cluster(society_id, uuid.UUID(str(payload["cluster_id"])), ClusterUpdate(**_rest("cluster_id")))
        return {"cluster_id": str(r.id)}
    if action == "cluster.delete":
        admin.delete_cluster(society_id, uuid.UUID(str(payload["cluster_id"])))
        return {"deleted": True}
    if action == "sub_cluster.create":
        r = admin.add_sub_cluster(society_id, uuid.UUID(str(payload["cluster_id"])), SubClusterCreate(**_rest("cluster_id")))
        return {"sub_cluster_id": str(r.id)}
    if action == "sub_cluster.update":
        r = admin.update_sub_cluster(society_id, uuid.UUID(str(payload["sub_cluster_id"])), SubClusterUpdate(**_rest("sub_cluster_id")))
        return {"sub_cluster_id": str(r.id)}
    if action == "sub_cluster.delete":
        admin.delete_sub_cluster(society_id, uuid.UUID(str(payload["sub_cluster_id"])))
        return {"deleted": True}
    raise ValueError(f"unknown action {action}")
