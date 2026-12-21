import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistEntryOut, ChecklistSubmissionDetail, ConsolidatedGroup, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../../src/components';
import { dtIST } from '../../../../../src/datetime';
import { openChecklistReport, towerChecklistHtml, type TowerChecklistFloor } from '../../../../../src/towerChecklistHtml';
import { useAuthStore } from '../../../../../src/store';
import { colors, radius, spacing } from '../../../../../src/theme';

const STATUS_LABEL: Record<string, string> = {
  not_started: 'Not started', in_progress: 'In progress', completed: 'Completed',
};

function PhotoThumb({ societyId, photoKey, onOpen }: { societyId: string; photoKey: string; onOpen?: (uri: string) => void }) {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api.admin.fetchReadingPhoto(societyId, photoKey)
      .then((b) => { if (alive) setUri(URL.createObjectURL(b)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [societyId, photoKey]);
  if (!uri) return <View style={styles.thumb}><Text style={styles.thumbTx}>📷</Text></View>;
  return (
    <Pressable onPress={() => onOpen?.(uri)}>
      <Image source={{ uri }} style={styles.thumb} resizeMode="cover" />
    </Pressable>
  );
}

// An entry is worth surfacing if it was NOT completed, or it carries a remark or a photo.
const isException = (e: ChecklistEntryOut): boolean =>
  e.status !== 'completed' || !!(e.remarks && e.remarks.trim()) || (e.photos?.length ?? 0) > 0;

const blobToDataUrl = (b: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onloadend = () => resolve(r.result as string);
    r.onerror = reject;
    r.readAsDataURL(b);
  });

export default function TowerReview() {
  const router = useRouter();
  const { id, key } = useLocalSearchParams<{ id: string; key: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  // Two independent sign-offs: a whole-tower roll-up (FM/AFM/CRM) and per-floor verify of a
  // single round (AFM/FM only — matches the backend gates).
  const canVerifyTower = privileged || ['AFM', 'FM', 'CRM'].includes(me?.role ?? '');
  const canVerifyFloor = privileged || ['AFM', 'FM'].includes(me?.role ?? '');

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [group, setGroup] = useState<ConsolidatedGroup | null>(null);
  const [details, setDetails] = useState<Record<string, ChecklistSubmissionDetail>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [floorBusy, setFloorBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);   // enlarged photo uri
  const [day, setDay] = useState<string>('');
  const [printing, setPrinting] = useState(false);

  const isCommon = key === 'common';

  const load = useCallback(() => {
    if (!id || !key) return;
    setLoading(true); setError(null);
    Promise.all([api.admin.getSociety(id), api.admin.getConsolidated(id)])
      .then(async ([soc, data]) => {
        setSociety(soc);
        setDay(data.day);
        const g = data.groups.find((x) => (isCommon ? x.cluster_id === null : x.cluster_id === key)) ?? null;
        setGroup(g);
        if (g) {
          const withRound = g.floors.filter((f) => f.has_round && f.submission_id);
          const subs = await Promise.all(
            withRound.map((f) => api.admin.getChecklistSubmission(id, f.submission_id as string)),
          );
          const map: Record<string, ChecklistSubmissionDetail> = {};
          withRound.forEach((f, i) => { map[f.submission_id as string] = subs[i] as ChecklistSubmissionDetail; });
          setDetails(map);
        }
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, key, isCommon]);
  useEffect(() => { load(); }, [load]);

  const verifyTower = async () => {
    if (!id || !canVerifyTower) return;
    setBusy(true); setError(null);
    try {
      await api.admin.verifyConsolidated(id, { clusterId: isCommon ? undefined : key, actor: me?.name ?? undefined });
      load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Verify failed'); }
    finally { setBusy(false); }
  };

  const verifyFloor = async (submissionId: string) => {
    if (!id || !canVerifyFloor) return;
    setFloorBusy(submissionId); setError(null);
    try {
      await api.admin.verifyChecklistSubmission(id, submissionId, { verified_by: me?.name ?? null });
      load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Verify failed'); }
    finally { setFloorBusy(null); }
  };

  // End-of-day printable / shareable checklist for the whole tower (or common area).
  // Photos are fetched and embedded as data URIs so the standalone report tab shows them
  // (a bare <img> to the authed upload endpoint would 401). Deduped per floor.
  const printReport = async () => {
    if (!group || printing) return;
    setPrinting(true); setError(null);
    try {
      const withRound = group.floors.filter(
        (f) => f.has_round && f.submission_id && details[f.submission_id as string],
      );
      const floors: TowerChecklistFloor[] = await Promise.all(
        withRound.map(async (f) => {
          const sub = details[f.submission_id as string] as ChecklistSubmissionDetail;
          const keys = Array.from(new Set<string>([
            ...(sub.photos ?? []),
            ...sub.entries.flatMap((e) => e.photos ?? []),
          ]));
          const photoUris = (await Promise.all(
            keys.map((k) =>
              api.admin.fetchReadingPhoto(id as string, k).then(blobToDataUrl).catch(() => null)),
          )).filter((u): u is string => !!u);
          return {
            name: f.name, status: sub.status, performer: sub.performer,
            done: sub.completed_count, total: sub.entry_count, note: sub.notes,
            obs: f.observations_open, photos: sub.photos?.length ?? 0,
            remarks: sub.entries.map((e) => ({
              task: e.task_text ?? 'Task', status: e.status, remark: e.remarks, photos: e.photos?.length ?? 0,
            })),
            photoUris,
          };
        }),
      );
      const nv = group.floors.filter((f) => !f.has_round);
      openChecklistReport(towerChecklistHtml({
        societyName: society?.name ?? 'Society', groupName: group.name, day,
        covered: group.covered, total: group.total, roundsDone: group.rounds_done,
        verified: group.verify_status === 'verified', verifiedBy: group.verified_by,
        verifiedAt: group.verified_at ? dtIST(group.verified_at) : null,
        floors,
        confirmed: nv.filter((f) => f.confirmed).map((f) => f.name),
        missing: nv.filter((f) => !f.confirmed).map((f) => f.name),
        takenBy: me?.name ?? null,
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not build the report');
    } finally {
      setPrinting(false);
    }
  };

  if (loading) {
    return <View style={styles.container}><ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /></View>;
  }
  if (!group) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <ErrorText>{error ?? 'Nothing to review here.'}</ErrorText>
      </ScrollView>
    );
  }

  const verified = group.verify_status === 'verified';
  const roundFloors = group.floors.filter((f) => f.has_round && f.submission_id);
  // Exception floors: a round with something to look at. Clean floors: a round, all done, nothing flagged.
  const exceptionFloors: { name: string; sub: ChecklistSubmissionDetail; obs: number }[] = [];
  const cleanFloors: { name: string; sub: ChecklistSubmissionDetail }[] = [];
  for (const f of roundFloors) {
    const sub = details[f.submission_id as string];
    if (!sub) continue;
    const exc = sub.entries.filter(isException);
    const hasRound = !!(sub.notes && sub.notes.trim()) || (sub.photos?.length ?? 0) > 0;
    if (exc.length > 0 || hasRound || f.observations_open > 0) {
      exceptionFloors.push({ name: f.name, sub, obs: f.observations_open });
    } else {
      cleanFloors.push({ name: f.name, sub });
    }
  }
  // Per-floor sign-off control: ✓ pill when the round is already verified, a Verify button
  // for AFM/FM while it's still live.
  const floorVerify = (sub: ChecklistSubmissionDetail) => {
    if (sub.status === 'verified') return <View style={styles.floorPill}><Text style={styles.floorPillTx}>✓ Verified</Text></View>;
    if (!canVerifyFloor) return null;
    return (
      <Pressable onPress={() => verifyFloor(sub.id)} disabled={floorBusy === sub.id} style={styles.floorVerifyBtn}>
        <Text style={styles.floorVerifyTx}>{floorBusy === sub.id ? '…' : 'Verify floor'}</Text>
      </Pressable>
    );
  };
  const notVisited = group.floors.filter((f) => !f.has_round);
  const confirmedNames = notVisited.filter((f) => f.confirmed).map((f) => f.name);
  const missingNames = notVisited.filter((f) => !f.confirmed).map((f) => f.name);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services', href: `/society/${id}/softservices` },
        { label: 'Checklist', href: `/society/${id}/softservices/board` }, { label: 'Review' },
      ]} />
      <View style={styles.titleRow}>
        <Text style={styles.title}>{group.name}</Text>
        <Pressable onPress={printReport} disabled={printing} style={styles.printBtn}>
          <Text style={styles.printTx}>{printing ? '… building' : '🖨 Print / Share'}</Text>
        </Pressable>
      </View>
      <Text style={styles.subtitle}>
        {group.covered}/{group.total} covered · {group.rounds_done} rounds
        {verified ? ' · ✓ signed off' : ` · ${exceptionFloors.length} to review`}
      </Text>
      <ErrorText>{error}</ErrorText>

      {verified && (
        <View style={styles.verifiedBanner}>
          <Text style={styles.verifiedTx}>
            ✓ Signed off{group.verified_by ? ` by ${group.verified_by}` : ''}{group.verified_at ? ` · ${dtIST(group.verified_at)}` : ''}
          </Text>
        </View>
      )}

      {/* Exceptions first — everything that needs an eye before sign-off */}
      {exceptionFloors.length === 0 ? (
        <Card style={styles.okCard}><Text style={styles.okTx}>No remarks, photos or flags on any round. Nothing outstanding.</Text></Card>
      ) : (
        exceptionFloors.map(({ name, sub, obs }) => {
          const exc = sub.entries.filter(isException);
          return (
            <Card key={sub.id} style={styles.floorCard}>
              <Pressable style={styles.floorHead} onPress={() => router.push(`/society/${id}/softservices/submission/${sub.id}`)}>
                <Text style={styles.floorName}>{name}</Text>
                <Text style={styles.openTx}>Open ›</Text>
              </Pressable>
              <View style={styles.metaRow}>
                <Text style={styles.floorMeta}>
                  {sub.performer ? `${sub.performer} · ` : ''}{sub.completed_count}/{sub.entry_count} done
                  {obs > 0 ? ` · 🛠 ${obs} open fix${obs > 1 ? 'es' : ''}` : ''}
                </Text>
                {floorVerify(sub)}
              </View>

              {sub.notes && sub.notes.trim() ? (
                <View style={styles.noteBlock}><Text style={styles.noteLabel}>Round note</Text><Text style={styles.noteTx}>{sub.notes}</Text></View>
              ) : null}
              {(sub.photos?.length ?? 0) > 0 ? (
                <View style={styles.photoRow}>
                  {sub.photos.map((k) => <PhotoThumb key={k} societyId={id as string} photoKey={k} onOpen={setLightbox} />)}
                </View>
              ) : null}

              {exc.map((e) => (
                <View key={e.id} style={styles.entry}>
                  <View style={styles.entryHead}>
                    <View style={[styles.dot, e.status === 'completed' ? styles.dotOk : styles.dotOpen]} />
                    <Text style={styles.entryText}>{e.task_text ?? 'Task'}</Text>
                    <Text style={styles.entryStatus}>{STATUS_LABEL[e.status] ?? e.status}</Text>
                  </View>
                  {e.remarks && e.remarks.trim() ? <Text style={styles.entryRemark}>“{e.remarks}”</Text> : null}
                  {(e.photos?.length ?? 0) > 0 ? (
                    <View style={styles.photoRow}>
                      {e.photos.map((k) => <PhotoThumb key={k} societyId={id as string} photoKey={k} onOpen={setLightbox} />)}
                    </View>
                  ) : null}
                </View>
              ))}
            </Card>
          );
        })
      )}

      {/* Clean floors — compact rows, each still individually sign-off-able */}
      {cleanFloors.length > 0 && (
        <Card style={styles.cleanCard}>
          <Text style={styles.cleanHead}>✓ All clear ({cleanFloors.length})</Text>
          {cleanFloors.map(({ name, sub }) => (
            <View key={sub.id} style={styles.cleanRow}>
              <Pressable style={styles.cleanNameWrap} onPress={() => router.push(`/society/${id}/softservices/submission/${sub.id}`)}>
                <Text style={styles.cleanName}>{name}</Text>
              </Pressable>
              {floorVerify(sub)}
            </View>
          ))}
        </Card>
      )}

      {/* Coverage gaps */}
      {confirmedNames.length > 0 && (
        <Text style={styles.gapTx}>Confirmed with staff (no round): {confirmedNames.join(', ')}</Text>
      )}
      {missingNames.length > 0 && (
        <Text style={styles.missTx}>Not visited: {missingNames.join(', ')}</Text>
      )}

      <View style={{ height: spacing(2) }} />
      {!verified && canVerifyTower && (
        <>
          <Button title={busy ? 'Signing off…' : 'Sign off whole tower'} onPress={verifyTower} loading={busy} disabled={busy} />
          <Text style={styles.muted}>Stamps the whole {isCommon ? 'common area' : 'tower'} for the day. Or verify floors one at a time above.</Text>
        </>
      )}
      {!verified && !canVerifyTower && <Text style={styles.muted}>Review only — sign-off is done by FM / AFM / CRM.</Text>}

      {/* Tap a photo → full-screen; tap anywhere / ✕ to close */}
      <Modal visible={!!lightbox} transparent animationType="fade" onRequestClose={() => setLightbox(null)}>
        <Pressable style={styles.lightboxBackdrop} onPress={() => setLightbox(null)}>
          {lightbox ? <Image source={{ uri: lightbox }} style={styles.lightboxImg} resizeMode="contain" /> : null}
          <View style={styles.lightboxClose}><Text style={styles.lightboxCloseTx}>✕</Text></View>
        </Pressable>
      </Modal>

      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(1) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800', flex: 1 },
  printBtn: { borderWidth: 1, borderColor: colors.accent, borderRadius: radius.sm, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.6) },
  printTx: { color: colors.accent, fontSize: 12.5, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1.5) },
  muted: { color: colors.textMuted, fontSize: 13, textAlign: 'center', marginTop: spacing(1) },
  verifiedBanner: { borderWidth: 1, borderColor: colors.positive, backgroundColor: colors.positive + '18', borderRadius: radius.sm, padding: spacing(1.5), marginBottom: spacing(1.5) },
  verifiedTx: { color: colors.positive, fontSize: 13.5, fontWeight: '700' },
  okCard: { marginBottom: spacing(1.5) },
  okTx: { color: colors.textSecondary, fontSize: 14 },
  floorCard: { marginBottom: spacing(1.5), gap: spacing(0.75) },
  floorHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  floorName: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  openTx: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(1) },
  floorVerifyBtn: { borderWidth: 1, borderColor: colors.accent, borderRadius: radius.sm, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.6) },
  floorVerifyTx: { color: colors.accent, fontSize: 12, fontWeight: '700' },
  floorPill: { borderWidth: 1, borderColor: colors.positive, backgroundColor: colors.positive + '22', borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  floorPillTx: { color: colors.positive, fontSize: 11.5, fontWeight: '800' },
  floorMeta: { color: colors.textMuted, fontSize: 12 },
  noteBlock: { backgroundColor: colors.panelElevated, borderRadius: radius.sm, padding: spacing(1) },
  noteLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  noteTx: { color: colors.textPrimary, fontSize: 13.5, marginTop: 2 },
  entry: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing(1) },
  entryHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  dot: { width: 9, height: 9, borderRadius: 5 },
  dotOk: { backgroundColor: colors.positive },
  dotOpen: { backgroundColor: colors.warning },
  entryText: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', flex: 1 },
  entryStatus: { color: colors.textMuted, fontSize: 11.5, fontWeight: '700' },
  entryRemark: { color: colors.textSecondary, fontSize: 13, fontStyle: 'italic', marginTop: spacing(0.5), marginLeft: spacing(2) },
  photoRow: { flexDirection: 'row', gap: spacing(1), flexWrap: 'wrap', marginTop: spacing(0.5), marginLeft: spacing(2) },
  thumb: { width: 52, height: 52, borderRadius: radius.sm, backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  thumbTx: { fontSize: 18 },
  lightboxBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center', padding: spacing(2) },
  lightboxImg: { width: '100%', height: '100%' },
  lightboxClose: { position: 'absolute', top: spacing(4), right: spacing(3), width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  lightboxCloseTx: { color: '#fff', fontSize: 20, fontWeight: '800' },
  cleanCard: { marginBottom: spacing(1.5), backgroundColor: colors.positive + '10', borderWidth: 1, borderColor: colors.positive + '55', gap: spacing(0.75) },
  cleanHead: { color: colors.positive, fontSize: 13, fontWeight: '800' },
  cleanRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(1), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.positive + '33', paddingTop: spacing(0.75) },
  cleanNameWrap: { flex: 1 },
  cleanName: { color: colors.textPrimary, fontSize: 13.5, fontWeight: '600' },
  gapTx: { color: colors.textSecondary, fontSize: 12.5, marginBottom: spacing(0.5) },
  missTx: { color: colors.warning, fontSize: 12.5, marginBottom: spacing(0.5) },
});
