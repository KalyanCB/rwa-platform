"""Migration-0 acceptance gate: prove Row-Level Security isolates tenants (P-6).

The app connects as a non-superuser role that is SUBJECT to RLS. With no Supabase,
these guarantees are ours to prove — this test is the proof.
"""
from sqlalchemy import select
from sqlalchemy.exc import DBAPIError

from app.db.session import get_session_factory, tenant_session
from app.models import Membership, Person, Society


def test_tenant_sees_only_its_own_memberships(seeded):
    with tenant_session(seeded["alpha"]) as s:
        rows = s.execute(select(Membership)).scalars().all()
        assert len(rows) == 1
        assert {m.society_id for m in rows} == {seeded["alpha"]}

    with tenant_session(seeded["beta"]) as s:
        rows = s.execute(select(Membership)).scalars().all()
        assert len(rows) == 2
        assert {m.society_id for m in rows} == {seeded["beta"]}


def test_no_tenant_context_denies_all(seeded):
    # App-role session with no app.society_id set → default-deny (zero rows), not a leak.
    session = get_session_factory()()
    try:
        assert session.execute(select(Membership)).scalars().all() == []
        assert session.execute(select(Society)).scalars().all() == []
        assert session.execute(select(Person)).scalars().all() == []
    finally:
        session.close()


def test_society_row_is_scoped(seeded):
    with tenant_session(seeded["alpha"]) as s:
        socs = s.execute(select(Society)).scalars().all()
        assert {x.id for x in socs} == {seeded["alpha"]}


def test_person_visibility_follows_membership(seeded):
    # Alpha only sees the shared person (has a membership there), not Beta-only Q.
    with tenant_session(seeded["alpha"]) as s:
        ids = {x.id for x in s.execute(select(Person)).scalars().all()}
        assert seeded["p"] in ids
        assert seeded["q"] not in ids

    # Beta sees both.
    with tenant_session(seeded["beta"]) as s:
        ids = {x.id for x in s.execute(select(Person)).scalars().all()}
        assert {seeded["p"], seeded["q"]} <= ids


def test_write_check_blocks_cross_tenant_insert(seeded):
    # Scoped to Alpha, attempt to insert a membership for Beta → WITH CHECK violation.
    raised = False
    try:
        with tenant_session(seeded["alpha"]) as s:
            s.add(
                Membership(society_id=seeded["beta"], person_id=seeded["p"],
                           tier="field", employer="association", department="hk")
            )
            s.flush()
    except DBAPIError:
        raised = True
    assert raised, "RLS WITH CHECK should have blocked the cross-tenant insert"
