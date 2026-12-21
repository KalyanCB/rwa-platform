import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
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
const roleTag = (r: string | null): string => (r ? (/superv/i.test(r) ? 'Supervisor' : r) : '');
const floorShort = (name: string): string => name.replace(/^Floor\s*/i, '');

export default function LiveBoard() {
  const router = useRouter();
  const { id, focus } = useLocalSearchParams<{ id: string; focus?: string }>();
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

  // Deep-link from Planned for Today: expand the focused group and scroll it into view.
  useEffect(() => { if (focus) setExpanded((e) => ({ ...e, [focus]: true })); }, [focus]);
  useEffect(() => {
    if (!focus || loading || !data || typeof document === 'undefined') return;
    const t = setTimeout(() => document.getElementById(`grp-${focus}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    return () => clearTimeout(t);
  }, [focus, loading, data]);

  // MEP-department templates (e.g. a quarterly equipment PM) share area='common_area' but
  // belong to MEP, not the HK daily round — keep them out of this consolidation flow.
  const isHk = (t: ChecklistTemplateOut) => (t.attrs as { department?: string })?.department !== 'MEP';
  const towerTpls = templates.filter((t) => t.area === 'tower' && t.active && isHk(t));
  const towerTpl = towerTpls.length === 1 ? towerTpls[0] : null;
  // The common group's spots come from the HK daily living round (department=HK, no cadence) —
  // matching the backend consolidation. A fresh common round must target THAT template, not a
  // scheduled HK sheet (e.g. 'B1 Monthly Dusting'), or its section_id won't belong to the form.
  const tplCadence = (t: ChecklistTemplateOut) => String((t.attrs as { cadence?: string })?.cadence ?? '').trim();
  const tplDept = (t: ChecklistTemplateOut) => (t.attrs as { department?: string })?.department;
  const commonActive = templates.filter((t) => t.area === 'common_area' && t.active)
    .sort((a, b) => a.display_order - b.display_order);
  const commonTpl =
    commonActive.find((t) => tplDept(t) === 'HK' && !tplCadence(t))
    ?? commonActive.find((t) => tplDept(t) !== 'MEP' && !tplCadence(t))
    ?? commonActive.find((t) => tplDept(t) !== 'MEP')
    ?? null;

  const goFill = (tplId: string, q: Record<string, string>) => {
    const qs = new URLSearchParams(q).toString();
    router.push(`/society/${id}/softservices/fill/${tplId}${qs ? `?${qs}` : ''}`);
  };
  // Tap a floor → its round: open the existing one (in-progress / submitted), else start a
  // fresh round there (not-visited).
  const goRound = (g: ConsolidatedGroup, f: ConsolidatedFloor) => {
    if (f.has_round && f.submission_id) { router.push(`/society/${id}/softservices/submission/${f.submission_id}`); return; }
    const loc = `${g.name} · ${f.name}`;
    if (g.cluster_id && f.sub_cluster_id) {
      if (towerTpl) { goFill(towerTpl.id, { cluster_id: g.cluster_id, sub_cluster_id: f.sub_cluster_id, loc }); return; }
    } else if (!g.cluster_id && f.section_id && commonTpl) {
      goFill(commonTpl.id, { section_id: f.section_id, loc }); return;
    }
    router.push(`/society/${id}/softservices/start`);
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
  const goReview = (g: ConsolidatedGroup) =>
    router.push(`/society/${id}/softservices/review/${g.cluster_id ?? 'common'}`);

  const obsOpen = (data?.groups ?? []).reduce((n, g) => n + g.floors.reduce((m, f) => m + f.observations_open, 0), 0);

  const floorRow = (g: ConsolidatedGroup, f: ConsolidatedFloor) => {
    const key = (f.sub_cluster_id ?? f.section_id) as string;
    const busy = busyKey === key;
    return (
      <View key={key} style={styles.floorRow}>
        <Pressable style={styles.floorMain} onPress={() => goRound(g, f)}>
          {f.has_round && <View style={[styles.statusDot, { backgroundColor: STATUS_COLOR[f.status] }]} />}
          <View style={{ flex: 1 }}>
            <Text style={styles.floorName}>{f.name}</Text>
            {f.has_round ? (
              <>
                <Text style={styles.floorSub}>
                  {STATUS_LABEL[f.status]} · {f.completed}/{f.total}
                  {f.performer_role ? ` · ${roleTag(f.performer_role)} visited` : f.performer ? ` · ${f.performer}` : ''}
                  {f.observations_open > 0 ? ` · 🛠 ${f.observations_open}` : ''}
                </Text>
                {f.rounds_count > 1 ? (
                  <Text style={styles.roundsNote}>
                    Round {f.rounds_count}
                    {f.prior_verified ? ' · earlier round ✓ verified — re-cleaned' : ` · ${f.rounds_count} rounds today`}
                  </Text>
                ) : null}
              </>
            ) : (
              <Text style={styles.floorSub}>
                {f.confirmed
                  ? `Confirmed with staff${f.confirmed_by ? ` · ${f.confirmed_by}` : ''}`
                  : 'Not visited — tap to take a round, or confirm with staff'}
              </Text>
            )}
          </View>
          <Text style={styles.chevRow}>›</Text>
        </Pressable>
        {!f.has_round && (
          <Pressable disabled={!canConfirm || busy} onPress={() => toggleFloor(g, key, !f.confirmed)}
            style={[styles.confirmToggle, f.confirmed && styles.confirmOn, !canConfirm && { opacity: 0.5 }]}>
            <Text style={[styles.confirmTx, f.confirmed && styles.confirmTxOn]}>
              {busy ? '…' : f.confirmed ? '✓ Confirmed' : 'Confirm'}
            </Text>
          </Pressable>
        )}
      </View>
    );
  };

  const signoff = (g: ConsolidatedGroup) => {
    if (g.verify_status === 'verified') {
      return (
        <Pressable onPress={() => goReview(g)}>
          <View style={styles.verifiedPill}><Text style={styles.verifiedTx}>✓ {g.verified_role ?? 'Verified'}</Text></View>
        </Pressable>
      );
    }
    // Review & sign off now happens on a dedicated sheet that rolls up every floor's remarks,
    // photos and flags — so the verifier reads the evidence before concluding (not blind).
    return <Button title={canVerify ? 'Review & sign off' : 'Review'} onPress={() => goReview(g)} />;
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services', href: `/society/${id}/softservices` }, { label: 'Checklist' },
      ]} />
      <View style={styles.headRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Daily checklist</Text>
          {data ? (
            <Text style={styles.subtitle}>
              {data.day} · live coverage & sign-off
              {data.pending_signoff > 0 ? ` · ${data.pending_signoff} awaiting sign-off` : ' · all signed off ✓'}
            </Text>
          ) : null}
        </View>
        <Pressable onPress={load}><Text style={styles.refresh}>↻ Refresh</Text></Pressable>
      </View>
      <ErrorText>{error}</ErrorText>

      {/* legend */}
      <View style={styles.legend}>
        {(['none', 'open', 'live', 'verified'] as const).map((k) => (
          <View key={k} style={styles.legItem}>
            <View style={[styles.dot, { backgroundColor: STATUS_COLOR[k] }]} />
            <Text style={styles.legTx}>{STATUS_LABEL[k]}</Text>
          </View>
        ))}
      </View>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : data ? (
        <>
          {obsOpen > 0 && (
            <Pressable onPress={() => router.push(`/society/${id}/softservices/fixes`)}>
              <Card style={styles.obsBanner}>
                <Text style={styles.obsTx}>🛠  {obsOpen} open fix{obsOpen > 1 ? 'es' : ''} for HK — tap to view</Text>
              </Card>
            </Pressable>
          )}

          {data.groups.length === 0 && <Card><Text style={styles.muted}>No towers or common-area checklist set up yet.</Text></Card>}

          {data.groups.map((g) => {
            const gkey = g.cluster_id ?? 'common';
            const open = !!expanded[gkey];
            return (
              <View key={gkey} nativeID={`grp-${gkey}`}>
              <Card style={styles.tower}>
                <View style={styles.towerHead}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.towerName}>{g.name}</Text>
                    <Text style={styles.towerMeta}>{g.covered}/{g.total} covered · {g.rounds_done} rounds · {g.confirmed_count} confirmed</Text>
                  </View>
                  {signoff(g)}
                </View>
                {g.verify_status === 'verified' && (
                  <Text style={styles.verifiedBy}>
                    Signed off{g.verified_by ? ` by ${g.verified_by}` : ''}{g.verified_at ? ` · ${dtIST(g.verified_at)}` : ''}
                  </Text>
                )}

                {/* live status chips — towers (floor numbers) AND common area (sub-areas); tap a chip → round */}
                {g.floors.length > 0 && (
                  <View style={styles.grid}>
                    {g.floors.map((f) => (
                      <Pressable key={f.sub_cluster_id ?? f.section_id} onPress={() => goRound(g, f)}
                        style={[styles.chip, { borderColor: STATUS_COLOR[f.status], backgroundColor: f.status === 'none' ? 'transparent' : STATUS_COLOR[f.status] + '22' }]}>
                        <Text style={[styles.chipTx, { color: f.status === 'none' ? colors.textMuted : colors.textPrimary }]}>{floorShort(f.name)}</Text>
                        {(f.observations_open > 0 || (f.confirmed && !f.has_round)) ? <View style={[styles.pin, f.confirmed && !f.has_round && { backgroundColor: colors.positive }]} /> : null}
                      </Pressable>
                    ))}
                  </View>
                )}

                {/* checklist link → inline full sheet */}
                <Pressable onPress={() => setExpanded((e) => ({ ...e, [gkey]: !e[gkey] }))} style={styles.checklistLink}>
                  <Text style={styles.checklistTx}>{open ? '▾ Hide checklist' : '📋 Checklist'}</Text>
                  {!open && <Text style={styles.checklistChev}>›</Text>}
                </Pressable>

                {open && (
                  <View style={styles.floors}>
                    {g.floors.map((f) => floorRow(g, f))}
                    {g.floors.length === 0 && <Text style={styles.muted}>No floors/spots.</Text>}
                  </View>
                )}
              </Card>
              </View>
            );
          })}
        </>
      ) : null}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing(1) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  refresh: { color: colors.accent, fontSize: 13, fontWeight: '600', paddingTop: spacing(0.5) },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1) },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1.5), marginBottom: spacing(1.5) },
  legItem: { flexDirection: 'row', alignItems: 'center', gap: spacing(0.5) },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legTx: { color: colors.textMuted, fontSize: 11.5 },
  muted: { color: colors.textMuted, fontSize: 13 },
  obsBanner: { backgroundColor: colors.warning + '18', borderWidth: 1, borderColor: colors.warning, marginBottom: spacing(2) },
  obsTx: { color: colors.warning, fontSize: 13.5, fontWeight: '700' },
  tower: { marginBottom: spacing(1.5), gap: spacing(1) },
  towerHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  towerName: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  towerMeta: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  verifiedPill: { borderWidth: 1, borderColor: colors.positive, backgroundColor: colors.positive + '22', borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  verifiedTx: { color: colors.positive, fontSize: 12, fontWeight: '800' },
  pendPill: { borderWidth: 1, borderColor: colors.warning, borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  pendTx: { color: colors.warning, fontSize: 11, fontWeight: '700' },
  verifiedBy: { color: colors.textMuted, fontSize: 11 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  chip: { minWidth: 34, height: 30, paddingHorizontal: spacing(0.75), borderWidth: 1.5, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  chipTx: { fontSize: 12, fontWeight: '700' },
  pin: { position: 'absolute', top: -3, right: -3, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.warning },
  checklistLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing(1), marginTop: spacing(0.5) },
  checklistTx: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  checklistChev: { color: colors.accent, fontSize: 20, fontWeight: '400' },
  floors: { gap: spacing(0.5) },
  floorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingVertical: spacing(0.75), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  floorMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  floorName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  floorSub: { color: colors.textSecondary, fontSize: 12, marginTop: 1 },
  roundsNote: { color: '#b7791f', fontSize: 11, marginTop: 2, fontWeight: '600' },
  statusDot: { width: 14, height: 14, borderRadius: 7 },
  chevRow: { color: colors.textMuted, fontSize: 20, fontWeight: '400' },
  confirmToggle: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.6) },
  confirmOn: { backgroundColor: colors.positive, borderColor: colors.positive },
  confirmTx: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  confirmTxOn: { color: '#0b1016', fontWeight: '800' },
});
