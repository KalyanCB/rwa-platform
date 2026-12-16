import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistObservationOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Card, ErrorText } from '../../../../src/components';
import { fmtIST } from '../../../../src/datetime';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

const SEV_COLOR: Record<string, string> = { low: colors.textMuted, normal: colors.accent, high: colors.negative };
const TABS: { key: string; label: string }[] = [
  { key: 'open', label: 'To fix' },
  { key: 'fixed', label: 'Fixed' },
  { key: 'verified', label: 'Verified' },
  { key: '', label: 'All' },
];

export default function Fixes() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const canVerify = privileged || ['AFM', 'Security Officer', 'FM'].includes(me?.role ?? '');
  const canFill = privileged || ['HK Supervisor', 'AFM', 'Security Officer', 'FM', 'CRM', 'MC'].includes(me?.role ?? '');

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tab, setTab] = useState('open');
  const [rows, setRows] = useState<ChecklistObservationOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([
      api.admin.getSociety(id),
      api.admin.listChecklistObservations(id, tab ? { status: tab } : undefined),
    ])
      .then(([soc, r]) => { setSociety(soc); setRows(r); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, tab]);
  useEffect(() => { load(); }, [load]);

  const markFixed = async (o: ChecklistObservationOut) => {
    if (!id) return;
    setBusyId(o.id); setError(null);
    try { await api.admin.fixChecklistObservation(id, o.id, { fixed_by: me?.name || null }); load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed'); }
    finally { setBusyId(null); }
  };

  const verify = async (o: ChecklistObservationOut) => {
    if (!id) return;
    setBusyId(o.id); setError(null);
    try { await api.admin.verifyChecklistObservation(id, o.id, { verified_by: me?.name || null }); load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed'); }
    finally { setBusyId(null); }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services', href: `/society/${id}/softservices` }, { label: 'Fixes' },
      ]} />
      <Text style={styles.title}>Fix-list</Text>
      <Text style={styles.subtitle}>FM/AFM observations → HK fixes. Separate from the Action Tracker.</Text>
      <ErrorText>{error}</ErrorText>

      <View style={styles.tabs}>
        {TABS.map((t) => (
          <Pressable key={t.key} onPress={() => setTab(t.key)} style={[styles.tab, tab === t.key && styles.tabOn]}>
            <Text style={[styles.tabTx, tab === t.key && styles.tabTxOn]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : (
        <>
          {rows.length === 0 && <Card><Text style={styles.muted}>Nothing here.</Text></Card>}
          {rows.map((o) => (
            <Card key={o.id} style={styles.card}>
              <View style={styles.cardHead}>
                <View style={[styles.sevBadge, { backgroundColor: SEV_COLOR[o.severity] + '22', borderColor: SEV_COLOR[o.severity] }]}>
                  <Text style={[styles.sevTx, { color: SEV_COLOR[o.severity] }]}>{o.severity.toUpperCase()}</Text>
                </View>
                {o.location_label ? <Text style={styles.loc}>📍 {o.location_label}</Text> : null}
              </View>
              <Text style={styles.text}>{o.text}</Text>
              <Text style={styles.meta}>
                {o.raised_by ? `raised by ${o.raised_by}` : 'raised'}
                {o.created_at ? ` · ${fmtIST(o.created_at)}` : ''}
                {o.assigned_to ? ` · → ${o.assigned_to}` : ''}
              </Text>
              {o.status === 'fixed' && o.fix_note ? <Text style={styles.fixNote}>✓ {o.fix_note}{o.fixed_by ? ` — ${o.fixed_by}` : ''}</Text> : null}
              {o.status === 'verified' ? <Text style={styles.verified}>✓ Verified{o.verified_by ? ` by ${o.verified_by}` : ''}</Text> : null}

              <View style={styles.actions}>
                {o.status === 'open' && canFill && (
                  <Pressable onPress={() => markFixed(o)} disabled={busyId === o.id} style={[styles.btn, styles.btnFix]}>
                    <Text style={styles.btnFixTx}>{busyId === o.id ? '…' : 'Mark fixed'}</Text>
                  </Pressable>
                )}
                {o.status === 'fixed' && canVerify && (
                  <Pressable onPress={() => verify(o)} disabled={busyId === o.id} style={[styles.btn, styles.btnVerify]}>
                    <Text style={styles.btnVerifyTx}>{busyId === o.id ? '…' : 'Verify'}</Text>
                  </Pressable>
                )}
              </View>
            </Card>
          ))}
          <View style={{ height: spacing(6) }} />
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1.5) },
  tabs: { flexDirection: 'row', gap: spacing(0.75), marginBottom: spacing(2) },
  tab: { paddingVertical: spacing(0.75), paddingHorizontal: spacing(1.5), borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  tabOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  tabTx: { color: colors.textSecondary, fontSize: 12.5, fontWeight: '600' },
  tabTxOn: { color: '#0b1016', fontWeight: '800' },
  card: { marginBottom: spacing(1.5) },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(0.75), flexWrap: 'wrap' },
  sevBadge: { borderWidth: 1, borderRadius: radius.sm, paddingVertical: 2, paddingHorizontal: spacing(0.75) },
  sevTx: { fontSize: 10, fontWeight: '800' },
  loc: { color: colors.accent, fontSize: 12.5, fontWeight: '600' },
  text: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  meta: { color: colors.textMuted, fontSize: 12, marginTop: spacing(0.5) },
  fixNote: { color: colors.positive, fontSize: 13, marginTop: spacing(0.75) },
  verified: { color: colors.positive, fontSize: 13, marginTop: spacing(0.75), fontWeight: '700' },
  actions: { flexDirection: 'row', gap: spacing(1), marginTop: spacing(1.25) },
  btn: { borderRadius: radius.sm, paddingVertical: spacing(1), paddingHorizontal: spacing(2) },
  btnFix: { backgroundColor: colors.positive },
  btnFixTx: { color: '#0b1016', fontWeight: '800', fontSize: 13 },
  btnVerify: { backgroundColor: colors.accent },
  btnVerifyTx: { color: '#0b1016', fontWeight: '800', fontSize: 13 },
  muted: { color: colors.textMuted, fontSize: 13 },
});
