import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { PaymentRequestOut, SocietyResponse, WorkflowDefinitionOut } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

const STATUS_COLOR: Record<string, string> = {
  open: colors.textMuted, in_progress: colors.accent, approved: '#8e7cc3',
  paid: colors.positive, closed: colors.positive, rejected: colors.negative, cancelled: colors.textMuted,
};
const FILTERS = ['in_progress', 'paid', 'rejected', 'all'] as const;

export default function PaymentsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const canUse = privileged || me?.tier === 'management' || ['FM', 'AFM', 'CRM', 'MC', 'Accountant', 'Security Officer'].includes(me?.role ?? '');

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [defs, setDefs] = useState<WorkflowDefinitionOut[]>([]);
  const [reqs, setReqs] = useState<PaymentRequestOut[]>([]);
  const [filter, setFilter] = useState<string>('in_progress');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // create form
  const [showNew, setShowNew] = useState(false);
  const [nwCode, setNwCode] = useState('');
  const [nwTitle, setNwTitle] = useState('');
  const [nwVendor, setNwVendor] = useState('');
  const [nwDept, setNwDept] = useState('');
  const [nwAmount, setNwAmount] = useState('');
  const [nwNotes, setNwNotes] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([
      api.admin.getSociety(id),
      api.admin.listPaymentWorkflows(id),
      api.admin.listPaymentRequests(id, filter === 'all' ? undefined : { status: filter }),
    ])
      .then(([soc, ds, rs]) => { setSociety(soc); setDefs(ds.filter((d) => d.active)); setReqs(rs); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, filter]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const submit = async () => {
    if (!id || !nwCode || !nwTitle.trim()) { setError('Pick a workflow and enter a title'); return; }
    setCreating(true); setError(null);
    try {
      const r = await api.admin.createPaymentRequest(id, {
        workflow_code: nwCode, title: nwTitle.trim(), vendor: nwVendor.trim() || null,
        department: nwDept.trim() || null, amount: nwAmount.trim() ? Number(nwAmount) : null,
        notes: nwNotes.trim() || null, raised_by: me?.name ?? null,
      });
      setShowNew(false); setNwCode(''); setNwTitle(''); setNwVendor(''); setNwDept(''); setNwAmount(''); setNwNotes('');
      router.push(`/society/${id}/payments/${r.id}`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Create failed'); }
    finally { setCreating(false); }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Payments & Procurement' },
      ]} />
      <View style={styles.headRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Payments & Procurement</Text>
          <Text style={styles.sub}>Invoices, materials, repairs, projects, statutory & renewals.</Text>
        </View>
        {canUse && <Button title={showNew ? 'Close' : '+ New request'} onPress={() => setShowNew((v) => !v)} />}
      </View>
      <ErrorText>{error}</ErrorText>

      {showNew && canUse && (
        <Card style={styles.newCard}>
          <Text style={styles.miniHead}>Workflow</Text>
          {defs.length === 0 ? (
            <Text style={styles.muted}>No workflows configured. Ask the MC to seed them in Configuration → Payment Workflows.</Text>
          ) : (
            <View style={styles.wfRow}>
              {defs.map((d) => (
                <Pressable key={d.code} onPress={() => setNwCode(d.code)} style={[styles.wfChip, nwCode === d.code && styles.wfChipOn]}>
                  <Text style={[styles.wfTx, nwCode === d.code && styles.wfTxOn]}>{d.name}</Text>
                  {d.notes ? <Text style={[styles.wfHint, nwCode === d.code && styles.wfTxOn]}>{d.notes}</Text> : null}
                </Pressable>
              ))}
            </View>
          )}
          <TextInput style={styles.in} value={nwTitle} onChangeText={setNwTitle} placeholder="Title / description" placeholderTextColor={colors.textMuted} />
          <View style={styles.row2}>
            <TextInput style={styles.in} value={nwVendor} onChangeText={setNwVendor} placeholder="Vendor / agency" placeholderTextColor={colors.textMuted} />
            <TextInput style={styles.in} value={nwDept} onChangeText={setNwDept} placeholder="Dept (HK, MEP…)" placeholderTextColor={colors.textMuted} autoCapitalize="characters" />
          </View>
          <View style={styles.row2}>
            <TextInput style={styles.in} value={nwAmount} onChangeText={(v) => setNwAmount(v.replace(/[^0-9.]/g, ''))} keyboardType="numeric" placeholder="Amount ₹" placeholderTextColor={colors.textMuted} />
            <View style={{ flex: 1 }} />
          </View>
          <TextInput style={[styles.in, { minHeight: 56 }]} value={nwNotes} onChangeText={setNwNotes} placeholder="Notes (optional)" placeholderTextColor={colors.textMuted} multiline />
          <View style={{ alignItems: 'flex-end', marginTop: spacing(1) }}>
            <Button title={creating ? 'Raising…' : 'Raise request'} onPress={submit} disabled={creating} />
          </View>
        </Card>
      )}

      <View style={styles.filters}>
        {FILTERS.map((f) => (
          <Pressable key={f} onPress={() => setFilter(f)} style={[styles.fChip, filter === f && styles.fChipOn]}>
            <Text style={[styles.fTx, filter === f && styles.fTxOn]}>{f.replace('_', ' ')}</Text>
          </Pressable>
        ))}
      </View>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : (
        <>
          {reqs.length === 0 && <Card><Text style={styles.muted}>No requests{filter !== 'all' ? ` (${filter.replace('_', ' ')})` : ''}.</Text></Card>}
          {reqs.map((r) => (
            <Pressable key={r.id} onPress={() => router.push(`/society/${id}/payments/${r.id}`)}>
              <Card style={styles.reqCard}>
                <View style={styles.reqTop}>
                  <Text style={styles.reqTitle} numberOfLines={1}>{r.title}</Text>
                  <View style={[styles.stPill, { borderColor: STATUS_COLOR[r.status] ?? colors.border }]}>
                    <Text style={[styles.stTx, { color: STATUS_COLOR[r.status] ?? colors.textMuted }]}>{r.status.replace('_', ' ')}</Text>
                  </View>
                </View>
                <Text style={styles.reqMeta}>
                  {r.workflow_name}{r.vendor ? ` · ${r.vendor}` : ''}{r.department ? ` · ${r.department}` : ''}
                  {r.amount != null ? ` · ₹${r.amount.toLocaleString('en-IN')}` : ''}
                </Text>
                {r.current_stage && !['paid', 'closed', 'rejected', 'cancelled'].includes(r.status) && (
                  <Text style={styles.reqStage}>➡ {r.current_stage.name} ({r.current_stage.actor_role || '—'})</Text>
                )}
              </Card>
            </Pressable>
          ))}
        </>
      )}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 760, width: '100%', alignSelf: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing(1) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5) },
  muted: { color: colors.textMuted, fontSize: 13 },
  newCard: { marginTop: spacing(1.5), gap: spacing(0.75) },
  miniHead: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  wfRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75), marginBottom: spacing(0.5) },
  wfChip: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.75), maxWidth: 240 },
  wfChipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  wfTx: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  wfHint: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  wfTxOn: { color: '#0b1016', fontWeight: '800' },
  in: { color: colors.textPrimary, fontSize: 14, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.75), flex: 1 },
  row2: { flexDirection: 'row', gap: spacing(1) },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75), marginTop: spacing(2), marginBottom: spacing(1) },
  fChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.4) },
  fChipOn: { backgroundColor: colors.panelElevated, borderColor: colors.accent },
  fTx: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', textTransform: 'capitalize' },
  fTxOn: { color: colors.textPrimary },
  reqCard: { marginBottom: spacing(1) },
  reqTop: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  reqTitle: { flex: 1, color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  stPill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 1 },
  stTx: { fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  reqMeta: { color: colors.textSecondary, fontSize: 12.5, marginTop: 3 },
  reqStage: { color: colors.accent, fontSize: 12, marginTop: 3, fontWeight: '600' },
});
