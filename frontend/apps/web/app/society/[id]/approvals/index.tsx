import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChangeRequestOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';

const dt = (s: string | null) => (s ? s.slice(0, 16).replace('T', ' ') : '—');
const STATUS_STYLE: Record<string, [string, string]> = {
  pending: ['rgba(255,159,10,0.15)', colors.warning],
  applied: ['rgba(52,199,89,0.15)', colors.positive],
  rejected: ['rgba(255,69,58,0.12)', colors.negative],
  failed: ['rgba(255,69,58,0.12)', colors.negative],
};

export default function ApprovalsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [rows, setRows] = useState<ChangeRequestOut[]>([]);
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    if (!id) return;
    api.admin.getChangeRequests(id, filter === 'pending' ? 'pending' : undefined).then(setRows).catch(() => {});
  };
  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.getChangeRequests(id, filter === 'pending' ? 'pending' : undefined)])
      .then(([soc, rs]) => { if (active) { setSociety(soc); setRows(rs); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id, filter]);

  const act = async (cr: ChangeRequestOut, kind: 'approve' | 'reject') => {
    if (!id) return;
    setBusy(cr.id); setError(null);
    try {
      if (kind === 'approve') await api.admin.approveChange(id, cr.id);
      else await api.admin.rejectChange(id, cr.id, 'Rejected by reviewer');
      load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); } finally { setBusy(null); }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Approvals' }]} />
      <Text style={styles.title}>Approvals</Text>
      <Text style={styles.subtitle}>Cluster & sub-cluster changes proposed by committee members, awaiting a second approval.</Text>
      <ErrorText>{error}</ErrorText>

      <View style={styles.filterRow}>
        {(['pending', 'all'] as const).map((f) => (
          <Text key={f} onPress={() => setFilter(f)} style={[styles.fchip, filter === f && styles.fchipOn]}>{f === 'pending' ? 'Pending' : 'All'}</Text>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : rows.length === 0 ? (
        <Text style={styles.empty}>Nothing {filter === 'pending' ? 'pending' : 'here'} — no committee changes awaiting approval.</Text>
      ) : (
        rows.map((cr) => {
          const [bg, fg] = STATUS_STYLE[cr.status] ?? [colors.panelElevated, colors.textMuted];
          return (
            <Card key={cr.id} style={styles.card}>
              <View style={styles.cardHead}>
                <View style={[styles.pill, { backgroundColor: bg }]}><Text style={[styles.pillTxt, { color: fg }]}>{cr.status}</Text></View>
                <Text style={styles.action}>{cr.action}</Text>
                <Text style={styles.when}>{dt(cr.created_at)}</Text>
              </View>
              <Text style={styles.summary}>{cr.summary}</Text>
              <Text style={styles.meta}>Proposed by {cr.actor_label ?? 'a committee member'}{cr.approver_label ? ` · decided by ${cr.approver_label}` : ''}{cr.reason ? ` · ${cr.reason}` : ''}</Text>
              {cr.status === 'pending' && (
                <View style={styles.actions}>
                  <Button title="Reject" variant="ghost" onPress={() => act(cr, 'reject')} loading={busy === cr.id} />
                  <Button title="Approve & apply" onPress={() => act(cr, 'approve')} loading={busy === cr.id} nativeID={`approve-${cr.id}`} />
                </View>
              )}
            </Card>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5), marginBottom: spacing(2) },
  filterRow: { flexDirection: 'row', gap: spacing(0.75), marginBottom: spacing(2) },
  fchip: { color: colors.textSecondary, fontSize: 13, fontWeight: '600', borderColor: colors.border, borderWidth: 1, borderRadius: 999, paddingHorizontal: spacing(1.5), paddingVertical: spacing(0.5), overflow: 'hidden' },
  fchipOn: { backgroundColor: colors.accent, borderColor: colors.accent, color: colors.accentText },
  empty: { color: colors.textMuted, fontSize: 14, marginTop: spacing(3) },
  card: { marginBottom: spacing(1.5) },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(1) },
  pill: { borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: spacing(0.25) },
  pillTxt: { fontSize: 11, fontWeight: '700', textTransform: 'capitalize' },
  action: { color: colors.textMuted, fontSize: 12, fontFamily: 'monospace', flex: 1 },
  when: { color: colors.textMuted, fontSize: 12 },
  summary: { color: colors.textPrimary, fontSize: 15, fontWeight: '600', lineHeight: 21 },
  meta: { color: colors.textSecondary, fontSize: 12, marginTop: spacing(0.75) },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing(1), marginTop: spacing(1.5) },
});
