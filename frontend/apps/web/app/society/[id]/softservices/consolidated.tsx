import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ConsolidatedGroup, ConsolidatedOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { dtIST } from '../../../../src/datetime';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

const STATUS_COLOR: Record<string, string> = {
  none: colors.border, open: colors.warning, live: colors.accent, verified: colors.positive,
};
const STATUS_LABEL: Record<string, string> = {
  none: 'Not started', open: 'In progress', live: 'Submitted', verified: 'Verified',
};
// "HK Supervisor" → "Supervisor", else the role as-is
const roleTag = (r: string | null): string => (r ? (/superv/i.test(r) ? 'Supervisor' : r) : '');

export default function ConsolidatedScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const role = me?.role ?? '';
  const canConfirm = privileged || ['HK Supervisor', 'AFM', 'ASO', 'Security Officer', 'FM', 'CRM', 'MC'].includes(role);
  const canVerify = privileged || ['AFM', 'FM', 'CRM'].includes(role);

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [data, setData] = useState<ConsolidatedOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.getConsolidated(id)])
      .then(([soc, d]) => { setSociety(soc); setData(d); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const toggleFloor = async (g: ConsolidatedGroup, key: string, confirmed: boolean) => {
    if (!id || !canConfirm) return;
    setBusyKey(key); setError(null);
    try {
      const next = await api.admin.confirmConsolidatedFloor(id, { key, confirmed, actor: me?.name ?? null },
        { clusterId: g.cluster_id ?? undefined });
      setData(next);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); }
    finally { setBusyKey(null); }
  };

  const verifyGroup = async (g: ConsolidatedGroup) => {
    if (!id || !canVerify) return;
    setBusyKey(`v:${g.cluster_id ?? 'common'}`); setError(null);
    try {
      const next = await api.admin.verifyConsolidated(id, { clusterId: g.cluster_id ?? undefined, actor: me?.name ?? undefined });
      setData(next);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); }
    finally { setBusyKey(null); }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services', href: `/society/${id}/softservices` }, { label: 'Consolidated' },
      ]} />
      <View style={styles.headRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Daily Consolidated Checklist</Text>
          {data ? (
            <Text style={styles.subtitle}>
              {data.day}{data.pending_signoff > 0
                ? ` · ${data.pending_signoff} sheet${data.pending_signoff > 1 ? 's' : ''} awaiting sign-off`
                : ' · all signed off ✓'}
            </Text>
          ) : null}
        </View>
        <Pressable onPress={load}><Text style={styles.refresh}>↻</Text></Pressable>
      </View>
      <ErrorText>{error}</ErrorText>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : data ? (
        data.groups.length === 0 ? (
          <Card><Text style={styles.muted}>No towers or common-area checklist set up yet.</Text></Card>
        ) : data.groups.map((g) => {
          const verified = g.verify_status === 'verified';
          const gkey = g.cluster_id ?? 'common';
          return (
            <Card key={gkey} style={styles.group}>
              <View style={styles.groupHead}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.groupName}>{g.name}</Text>
                  <Text style={styles.groupMeta}>{g.covered}/{g.total} covered · {g.rounds_done} rounds · {g.confirmed_count} confirmed</Text>
                </View>
                {verified ? (
                  <View style={styles.verifiedPill}>
                    <Text style={styles.verifiedTx}>✓ {g.verified_role ?? 'Verified'}</Text>
                  </View>
                ) : canVerify ? (
                  <Button title={busyKey === `v:${gkey}` ? '…' : 'Verify'} onPress={() => verifyGroup(g)} disabled={busyKey === `v:${gkey}`} />
                ) : (
                  <View style={styles.pendPill}><Text style={styles.pendTx}>Awaiting sign-off</Text></View>
                )}
              </View>
              {verified && (
                <Text style={styles.verifiedBy}>
                  Signed off{g.verified_by ? ` by ${g.verified_by}` : ''}{g.verified_at ? ` · ${dtIST(g.verified_at)}` : ''}
                </Text>
              )}

              <View style={styles.floors}>
                {g.floors.map((f) => {
                  const key = (f.sub_cluster_id ?? f.section_id) as string;
                  const busy = busyKey === key;
                  return (
                    <View key={key} style={styles.floorRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.floorName}>{f.name}</Text>
                        {f.has_round ? (
                          <Text style={styles.floorSub}>
                            {STATUS_LABEL[f.status]} · {f.completed}/{f.total}
                            {f.performer_role ? ` · ${roleTag(f.performer_role)} visited` : f.performer ? ` · ${f.performer}` : ''}
                            {f.observations_open > 0 ? ` · 🛠 ${f.observations_open}` : ''}
                          </Text>
                        ) : (
                          <Text style={styles.floorSub}>
                            {f.confirmed
                              ? `Confirmed with staff${f.confirmed_by ? ` · ${f.confirmed_by}` : ''}`
                              : 'No round — confirm with staff'}
                          </Text>
                        )}
                      </View>
                      {f.has_round ? (
                        <Pressable onPress={() => f.submission_id && router.push(`/society/${id}/softservices/submission/${f.submission_id}`)}>
                          <View style={[styles.statusDot, { backgroundColor: STATUS_COLOR[f.status] }]} />
                        </Pressable>
                      ) : (
                        <Pressable
                          disabled={!canConfirm || busy}
                          onPress={() => toggleFloor(g, key, !f.confirmed)}
                          style={[styles.confirmToggle, f.confirmed && styles.confirmOn, !canConfirm && { opacity: 0.5 }]}
                        >
                          <Text style={[styles.confirmTx, f.confirmed && styles.confirmTxOn]}>
                            {busy ? '…' : f.confirmed ? '✓ Confirmed' : 'Confirm'}
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  );
                })}
                {g.floors.length === 0 && <Text style={styles.muted}>No floors/spots.</Text>}
              </View>
            </Card>
          );
        })
      ) : null}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 900, width: '100%', alignSelf: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5) },
  refresh: { color: colors.accent, fontSize: 20, fontWeight: '800', paddingHorizontal: spacing(1) },
  muted: { color: colors.textMuted, fontSize: 13 },
  group: { marginTop: spacing(1.5), gap: spacing(1) },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  groupName: { color: colors.textPrimary, fontSize: 17, fontWeight: '800' },
  groupMeta: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  verifiedPill: { borderWidth: 1, borderColor: colors.positive, backgroundColor: colors.positive + '22', borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  verifiedTx: { color: colors.positive, fontSize: 12, fontWeight: '800' },
  pendPill: { borderWidth: 1, borderColor: colors.warning, borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  pendTx: { color: colors.warning, fontSize: 11, fontWeight: '700' },
  verifiedBy: { color: colors.textMuted, fontSize: 11 },
  floors: { gap: spacing(0.5), marginTop: spacing(0.5) },
  floorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingVertical: spacing(0.75), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  floorName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  floorSub: { color: colors.textSecondary, fontSize: 12, marginTop: 1 },
  statusDot: { width: 14, height: 14, borderRadius: 7 },
  confirmToggle: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.6) },
  confirmOn: { backgroundColor: colors.positive, borderColor: colors.positive },
  confirmTx: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  confirmTxOn: { color: '#0b1016', fontWeight: '800' },
});
