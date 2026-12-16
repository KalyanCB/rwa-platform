import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistTemplateOut, ConsolidatedFloor, ConsolidatedGroup, ConsolidatedOut, SocietyResponse } from '@rwa/api';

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
  const [templates, setTemplates] = useState<ChecklistTemplateOut[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.getConsolidated(id), api.admin.listChecklistTemplates(id)])
      .then(([soc, d, ts]) => { setSociety(soc); setData(d); setTemplates(ts); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Which form to open a fresh round with: the single active tower form, and the first
  // active common form (matches how the server builds the common group's sections).
  const towerTpls = templates.filter((t) => t.area === 'tower' && t.active);
  const commonTpl = templates.filter((t) => t.area === 'common_area' && t.active)
    .sort((a, b) => a.display_order - b.display_order)[0] ?? null;
  const towerTpl = towerTpls.length === 1 ? towerTpls[0] : null;

  const goFill = (tplId: string, q: Record<string, string>) => {
    const qs = new URLSearchParams(q).toString();
    router.push(`/society/${id}/softservices/fill/${tplId}${qs ? `?${qs}` : ''}`);
  };

  // Navigate to a floor/spot's round: open the existing one, or start a round there.
  const goRound = (g: ConsolidatedGroup, f: ConsolidatedFloor) => {
    if (f.has_round && f.submission_id) { router.push(`/society/${id}/softservices/submission/${f.submission_id}`); return; }
    const loc = `${g.name} · ${f.name}`;
    if (g.cluster_id && f.sub_cluster_id) {
      if (towerTpl) { goFill(towerTpl.id, { cluster_id: g.cluster_id, sub_cluster_id: f.sub_cluster_id, loc }); return; }
    } else if (!g.cluster_id && f.section_id && commonTpl) {
      goFill(commonTpl.id, { section_id: f.section_id, loc }); return;
    }
    router.push(`/society/${id}/softservices/start`); // ambiguous form → let them pick
  };

  const allExpanded = (data?.groups.length ?? 0) > 0 && data!.groups.every((g) => expanded[g.cluster_id ?? 'common']);
  const toggleAll = () => {
    if (!data) return;
    const next = !allExpanded;
    setExpanded(Object.fromEntries(data.groups.map((g) => [g.cluster_id ?? 'common', next])));
  };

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
        {data && data.groups.length > 0 && (
          <Pressable onPress={toggleAll} style={styles.expandAll}>
            <Text style={styles.expandAllTx}>{allExpanded ? 'Collapse all' : 'Expand all'}</Text>
          </Pressable>
        )}
        <Pressable onPress={load}><Text style={styles.refresh}>↻</Text></Pressable>
      </View>
      <ErrorText>{error}</ErrorText>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : data ? (
        data.groups.length === 0 ? (
          <Card><Text style={styles.muted}>No towers or common-area checklist set up yet.</Text></Card>
        ) : data.groups.map((g) => {
          const verified = g.verify_status === 'verified';
          const gkey = g.cluster_id ?? 'common';
          const open = !!expanded[gkey];
          return (
            <Card key={gkey} style={styles.group}>
              {/* summary header — tap to expand the full sheet */}
              <View style={styles.groupHead}>
                <Pressable onPress={() => setExpanded((e) => ({ ...e, [gkey]: !e[gkey] }))} style={styles.groupSummary}>
                  <Text style={styles.caret}>{open ? '▾' : '▸'}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.groupName}>{g.name}</Text>
                    <Text style={styles.groupMeta}>{g.covered}/{g.total} covered · {g.rounds_done} rounds · {g.confirmed_count} confirmed</Text>
                  </View>
                </Pressable>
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

              {open && (
                <View style={styles.floors}>
                  {g.floors.map((f) => {
                    const key = (f.sub_cluster_id ?? f.section_id) as string;
                    const busy = busyKey === key;
                    return (
                      <View key={key} style={styles.floorRow}>
                        <Pressable style={styles.floorMain} onPress={() => goRound(g, f)}>
                          {f.has_round && <View style={[styles.statusDot, { backgroundColor: STATUS_COLOR[f.status] }]} />}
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
                                  : 'No round — tap to run, or confirm with staff'}
                              </Text>
                            )}
                          </View>
                          <Text style={styles.chevRow}>›</Text>
                        </Pressable>
                        {!f.has_round && (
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
              )}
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
  expandAll: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  expandAllTx: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  muted: { color: colors.textMuted, fontSize: 13 },
  group: { marginTop: spacing(1.5), gap: spacing(1) },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  groupSummary: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  caret: { color: colors.textMuted, fontSize: 14, width: 14 },
  groupName: { color: colors.textPrimary, fontSize: 17, fontWeight: '800' },
  groupMeta: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  verifiedPill: { borderWidth: 1, borderColor: colors.positive, backgroundColor: colors.positive + '22', borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  verifiedTx: { color: colors.positive, fontSize: 12, fontWeight: '800' },
  pendPill: { borderWidth: 1, borderColor: colors.warning, borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  pendTx: { color: colors.warning, fontSize: 11, fontWeight: '700' },
  verifiedBy: { color: colors.textMuted, fontSize: 11 },
  floors: { gap: spacing(0.5), marginTop: spacing(0.5) },
  floorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingVertical: spacing(0.75), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  floorMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  floorName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  floorSub: { color: colors.textSecondary, fontSize: 12, marginTop: 1 },
  statusDot: { width: 14, height: 14, borderRadius: 7 },
  chevRow: { color: colors.textMuted, fontSize: 20, fontWeight: '400' },
  confirmToggle: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.6) },
  confirmOn: { backgroundColor: colors.positive, borderColor: colors.positive },
  confirmTx: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  confirmTxOn: { color: '#0b1016', fontWeight: '800' },
});
