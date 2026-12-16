import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import type { SocietyResponse, WorkflowDefinitionOut } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

const ACTION_LABEL: Record<string, string> = {
  raise: 'Raise', gather_quotes: 'Gather quotes', verify_attendance: 'Verify attendance',
  approve: 'MC approve', prepare_voucher: 'Voucher', prepare_cheque: 'Cheque', sign: 'Sign',
  work_order: 'Work order', verify_work: 'Verify work', disburse: 'Disburse', pay_direct: 'Pay direct',
  acknowledge: 'Acknowledge',
};
const CAT: Record<string, string> = { payment: '#4a90d9', agreement: '#8e7cc3', statutory: '#d4a017', other: '#888' };

export default function PaymentWorkflowsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const canManage = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [defs, setDefs] = useState<WorkflowDefinitionOut[]>([]);
  const [thresholds, setThresholds] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.listPaymentWorkflows(id)])
      .then(([soc, ds]) => {
        setSociety(soc); setDefs(ds);
        setThresholds(Object.fromEntries(ds.map((d) => [d.code, d.petty_cash_threshold != null ? String(d.petty_cash_threshold) : ''])));
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const seed = async () => {
    if (!id) return;
    setBusy('seed'); setError(null);
    try { const ds = await api.admin.seedPaymentWorkflows(id); setDefs(ds);
      setThresholds(Object.fromEntries(ds.map((d) => [d.code, d.petty_cash_threshold != null ? String(d.petty_cash_threshold) : '']))); }
    catch (e) { setError(e instanceof Error ? e.message : 'Seed failed'); }
    finally { setBusy(null); }
  };

  const saveDef = async (d: WorkflowDefinitionOut, patch: Partial<WorkflowDefinitionOut>) => {
    if (!id) return;
    setBusy(d.code); setError(null);
    const t = thresholds[d.code];
    try {
      const next = await api.admin.upsertPaymentWorkflow(id, {
        code: d.code, name: patch.name ?? d.name, category: d.category,
        petty_cash_threshold: t != null && t !== '' ? Number(t) : null,
        display_order: d.display_order, active: patch.active ?? d.active, notes: d.notes,
        // no stages → engine preserves them
      });
      setDefs((ds) => ds.map((x) => (x.code === d.code ? next : x)));
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); }
    finally { setBusy(null); }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Configuration', href: `/society/${id}/config` }, { label: 'Payment Workflows' },
      ]} />
      <Text style={styles.title}>Payment & Procurement Workflows</Text>
      <Text style={styles.sub}>
        The approval/payment flows requests run through. Seed the Lansum defaults, then tune per society.
        Managed by the MC. (Stage-level editing is API-ready; UI editor coming next.)
      </Text>
      <ErrorText>{error}</ErrorText>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : (
        <>
          {defs.length === 0 && (
            <Card>
              <Text style={styles.muted}>No workflows yet.</Text>
              {canManage && <View style={{ marginTop: spacing(1) }}><Button title={busy === 'seed' ? 'Seeding…' : 'Seed default flows'} onPress={seed} disabled={busy === 'seed'} /></View>}
            </Card>
          )}

          {defs.map((d) => (
            <Card key={d.code} style={styles.def}>
              <View style={styles.defHead}>
                <View style={{ flex: 1 }}>
                  <View style={styles.defTitleRow}>
                    <Text style={styles.defName}>{d.name}</Text>
                    <View style={[styles.catPill, { backgroundColor: (CAT[d.category] ?? '#888') + '22', borderColor: CAT[d.category] ?? '#888' }]}>
                      <Text style={[styles.catTx, { color: CAT[d.category] ?? '#888' }]}>{d.category}</Text>
                    </View>
                  </View>
                  <Text style={styles.defCode}>{d.code} · {d.stages.length} stages</Text>
                </View>
                {canManage && (
                  <View style={styles.activeRow}>
                    <Switch value={d.active} onValueChange={(v) => saveDef(d, { active: v })} disabled={busy === d.code}
                      trackColor={{ true: colors.accent, false: colors.border }} />
                  </View>
                )}
              </View>

              {d.petty_cash_threshold != null || canManage ? (
                <View style={styles.pettyRow}>
                  <Text style={styles.pettyLbl}>Petty-cash threshold ₹</Text>
                  {canManage ? (
                    <>
                      <TextInput style={styles.pettyIn} value={thresholds[d.code] ?? ''} keyboardType="numeric"
                        placeholder="—" placeholderTextColor={colors.textMuted}
                        onChangeText={(v) => setThresholds((t) => ({ ...t, [d.code]: v.replace(/[^0-9.]/g, '') }))} />
                      <Button title={busy === d.code ? '…' : 'Save'} variant="ghost" onPress={() => saveDef(d, {})} disabled={busy === d.code} />
                    </>
                  ) : <Text style={styles.pettyVal}>{d.petty_cash_threshold ?? '—'}</Text>}
                </View>
              ) : null}

              {/* stage chain (read-only) */}
              <View style={styles.stages}>
                {d.stages.map((s) => {
                  const band = s.amount_max != null && s.amount_min == null ? `≤₹${s.amount_max}`
                    : s.amount_min != null && s.amount_max == null ? `>₹${Math.floor(s.amount_min)}` : null;
                  return (
                    <View key={s.id} style={styles.stageRow}>
                      <Text style={styles.stageSeq}>{s.seq}</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.stageName}>{s.name}</Text>
                        <Text style={styles.stageMeta}>
                          {s.actor_role || '—'} · {ACTION_LABEL[s.action] ?? s.action}
                          {s.signatory_rule ? ` · ${s.signatory_rule}` : ''}{band ? ` · ${band}` : ''}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            </Card>
          ))}
        </>
      )}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 760, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800', marginTop: spacing(1) },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1.5) },
  muted: { color: colors.textMuted, fontSize: 13 },
  def: { marginBottom: spacing(1.5), gap: spacing(0.75) },
  defHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  defTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), flexWrap: 'wrap' },
  defName: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  defCode: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  catPill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 1 },
  catTx: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  activeRow: { flexDirection: 'row', alignItems: 'center' },
  pettyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  pettyLbl: { color: colors.textSecondary, fontSize: 12.5 },
  pettyVal: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  pettyIn: { color: colors.textPrimary, fontSize: 13, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.4), minWidth: 90 },
  stages: { marginTop: spacing(0.5), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing(0.75) },
  stageRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing(1), paddingVertical: spacing(0.4) },
  stageSeq: { color: colors.textMuted, fontSize: 11, width: 18, textAlign: 'center', marginTop: 1 },
  stageName: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  stageMeta: { color: colors.textSecondary, fontSize: 11.5, marginTop: 1 },
});
