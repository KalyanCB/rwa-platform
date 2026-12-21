import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistEntryOut, ChecklistSubmissionDetail, ConsolidatedGroup, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../../src/components';
import { dtIST } from '../../../../../src/datetime';
import { useAuthStore } from '../../../../../src/store';
import { colors, radius, spacing } from '../../../../../src/theme';

const STATUS_LABEL: Record<string, string> = {
  not_started: 'Not started', in_progress: 'In progress', completed: 'Completed',
};

function PhotoThumb({ societyId, photoKey }: { societyId: string; photoKey: string }) {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api.admin.fetchReadingPhoto(societyId, photoKey)
      .then((b) => { if (alive) setUri(URL.createObjectURL(b)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [societyId, photoKey]);
  if (!uri) return <View style={styles.thumb}><Text style={styles.thumbTx}>📷</Text></View>;
  return <Image source={{ uri }} style={styles.thumb} resizeMode="cover" />;
}

// An entry is worth surfacing if it was NOT completed, or it carries a remark or a photo.
const isException = (e: ChecklistEntryOut): boolean =>
  e.status !== 'completed' || !!(e.remarks && e.remarks.trim()) || (e.photos?.length ?? 0) > 0;

export default function TowerReview() {
  const router = useRouter();
  const { id, key } = useLocalSearchParams<{ id: string; key: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const canVerify = privileged || ['AFM', 'FM', 'CRM'].includes(me?.role ?? '');

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [group, setGroup] = useState<ConsolidatedGroup | null>(null);
  const [details, setDetails] = useState<Record<string, ChecklistSubmissionDetail>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isCommon = key === 'common';

  const load = useCallback(() => {
    if (!id || !key) return;
    setLoading(true); setError(null);
    Promise.all([api.admin.getSociety(id), api.admin.getConsolidated(id)])
      .then(async ([soc, data]) => {
        setSociety(soc);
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

  const verify = async () => {
    if (!id || !canVerify) return;
    setBusy(true); setError(null);
    try {
      await api.admin.verifyConsolidated(id, { clusterId: isCommon ? undefined : key, actor: me?.name ?? undefined });
      load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Verify failed'); }
    finally { setBusy(false); }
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
  const cleanNames: string[] = [];
  for (const f of roundFloors) {
    const sub = details[f.submission_id as string];
    if (!sub) continue;
    const exc = sub.entries.filter(isException);
    const hasRound = !!(sub.notes && sub.notes.trim()) || (sub.photos?.length ?? 0) > 0;
    if (exc.length > 0 || hasRound || f.observations_open > 0) {
      exceptionFloors.push({ name: f.name, sub, obs: f.observations_open });
    } else {
      cleanNames.push(f.name);
    }
  }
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
      <Text style={styles.title}>{group.name}</Text>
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
              <Text style={styles.floorMeta}>
                {sub.performer ? `${sub.performer} · ` : ''}{sub.completed_count}/{sub.entry_count} done
                {obs > 0 ? ` · 🛠 ${obs} open fix${obs > 1 ? 'es' : ''}` : ''}
              </Text>

              {sub.notes && sub.notes.trim() ? (
                <View style={styles.noteBlock}><Text style={styles.noteLabel}>Round note</Text><Text style={styles.noteTx}>{sub.notes}</Text></View>
              ) : null}
              {(sub.photos?.length ?? 0) > 0 ? (
                <View style={styles.photoRow}>
                  {sub.photos.map((k) => <PhotoThumb key={k} societyId={id as string} photoKey={k} />)}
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
                      {e.photos.map((k) => <PhotoThumb key={k} societyId={id as string} photoKey={k} />)}
                    </View>
                  ) : null}
                </View>
              ))}
            </Card>
          );
        })
      )}

      {/* Clean floors collapse to one green line */}
      {cleanNames.length > 0 && (
        <Card style={styles.cleanCard}>
          <Text style={styles.cleanTx}>✓ All clear · {cleanNames.join(', ')}</Text>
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
      {!verified && canVerify && (
        <Button title={busy ? 'Signing off…' : 'Sign off & verify'} onPress={verify} loading={busy} disabled={busy} />
      )}
      {!verified && !canVerify && <Text style={styles.muted}>Review only — sign-off is done by FM / AFM / CRM.</Text>}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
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
  cleanCard: { marginBottom: spacing(1.5), backgroundColor: colors.positive + '10', borderWidth: 1, borderColor: colors.positive + '55' },
  cleanTx: { color: colors.positive, fontSize: 13, fontWeight: '700' },
  gapTx: { color: colors.textSecondary, fontSize: 12.5, marginBottom: spacing(0.5) },
  missTx: { color: colors.warning, fontSize: 12.5, marginBottom: spacing(0.5) },
});
