import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { PaymentRequestOut } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { dtIST } from '../../../../src/datetime';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

const STATUS_COLOR: Record<string, string> = {
  open: colors.textMuted, in_progress: colors.accent, approved: '#8e7cc3',
  paid: colors.positive, closed: colors.positive, rejected: colors.negative, cancelled: colors.textMuted,
};
const TERMINAL = ['paid', 'closed', 'rejected', 'cancelled'];

function parseRule(rule: string | null): { offices: string[]; all: boolean; n: number } {
  if (!rule || !rule.includes(':')) return { offices: [], all: false, n: 0 };
  const left = rule.slice(0, rule.indexOf(':'));
  const right = rule.slice(rule.indexOf(':') + 1);
  const offices = right.split(',').map((o) => o.trim()).filter(Boolean);
  if (left.startsWith('ALL')) return { offices, all: true, n: offices.length };
  const m = left.match(/ANY(\d+)_OF/);
  return { offices, all: false, n: m ? parseInt(m[1] ?? '1', 10) : 1 };
}

export default function PaymentRequestScreen() {
  const router = useRouter();
  const { id, rid } = useLocalSearchParams<{ id: string; rid: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const canUse = privileged || me?.tier === 'management' || ['FM', 'AFM', 'CRM', 'MC', 'Accountant', 'Security Officer'].includes(me?.role ?? '');

  const [r, setR] = useState<PaymentRequestOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [sigs, setSigs] = useState<string[]>([]);

  const load = useCallback(() => {
    if (!id || !rid) return;
    setLoading(true);
    api.admin.getPaymentRequest(id, rid)
      .then((d) => { setR(d); setSigs([]); setNote(''); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, rid]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const act = async (decision: string) => {
    if (!id || !rid || !r) return;
    setBusy(true); setError(null);
    try {
      const next = await api.admin.actOnPaymentRequest(id, rid, { decision, note: note.trim() || null, actor: me?.name ?? null, signatories: sigs });
      setR(next); setNote(''); setSigs([]);
    } catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  };

  const doneSeqs = new Set((r?.events ?? []).filter((e) => e.seq >= 0 && e.decision !== 'rejected').map((e) => e.seq));
  const cur = r?.current_stage;
  const rule = cur ? parseRule(cur.signatory_rule) : { offices: [], all: false, n: 0 };
  const active = r && !TERMINAL.includes(r.status);
  const toggleSig = (o: string) => setSigs((s) => (s.includes(o) ? s.filter((x) => x !== o) : [...s, o]));

  const primaryLabel = cur
    ? cur.action === 'approve' ? 'Approve'
    : cur.action === 'sign' ? 'Record signatures'
    : cur.action === 'disburse' ? 'Mark disbursed'
    : cur.action === 'pay_direct' ? 'Mark paid'
    : 'Mark done'
    : 'Done';
  const primaryDecision = cur?.action === 'approve' ? 'approved' : cur?.action === 'sign' ? 'signed' : 'done';
  const signReady = cur?.action !== 'sign' || (rule.all ? rule.offices.every((o) => sigs.includes(o)) : sigs.length >= rule.n);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: 'Payments', href: `/society/${id}/payments` }, { label: r?.title ?? '…' },
      ]} />
      <ErrorText>{error}</ErrorText>
      {loading || !r ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : (
        <>
          <View style={styles.headRow}>
            <Text style={styles.title}>{r.title}</Text>
            <View style={[styles.stPill, { borderColor: STATUS_COLOR[r.status] ?? colors.border }]}>
              <Text style={[styles.stTx, { color: STATUS_COLOR[r.status] ?? colors.textMuted }]}>{r.status.replace('_', ' ')}</Text>
            </View>
          </View>
          <Text style={styles.meta}>
            {r.workflow_name}{r.vendor ? ` · ${r.vendor}` : ''}{r.department ? ` · ${r.department}` : ''}
            {r.amount != null ? ` · ₹${r.amount.toLocaleString('en-IN')}` : ''}{r.raised_by ? ` · by ${r.raised_by}` : ''}
          </Text>

          {/* stage chain */}
          <Card style={styles.chainCard}>
            <Text style={styles.sectionHead}>Workflow</Text>
            {r.stages.map((s) => {
              const done = doneSeqs.has(s.seq);
              const isCur = active && s.seq === r.current_seq;
              return (
                <View key={s.id} style={styles.chainRow}>
                  <View style={[styles.node, done ? styles.nodeDone : isCur ? styles.nodeCur : styles.nodePend]}>
                    <Text style={styles.nodeTx}>{done ? '✓' : s.seq}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.chainName, isCur && { color: colors.accent, fontWeight: '800' }]}>{s.name}</Text>
                    <Text style={styles.chainMeta}>{s.actor_role || '—'}{s.signatory_rule ? ` · ${s.signatory_rule}` : ''}</Text>
                  </View>
                </View>
              );
            })}
          </Card>

          {/* action */}
          {active && cur && canUse && (
            <Card style={styles.actCard}>
              <Text style={styles.sectionHead}>Current step — {cur.name}</Text>
              <Text style={styles.actWho}>For: {cur.actor_role || 'assigned role'}</Text>
              {cur.action === 'sign' && (
                <View style={styles.sigWrap}>
                  <Text style={styles.sigLbl}>Signatories {rule.all ? '(all required)' : `(any ${rule.n})`}</Text>
                  <View style={styles.sigRow}>
                    {rule.offices.map((o) => {
                      const holder = r.office_holders?.[o];
                      return (
                        <Pressable key={o} onPress={() => toggleSig(o)} style={[styles.sigChip, sigs.includes(o) && styles.sigChipOn]}>
                          <Text style={[styles.sigTx, sigs.includes(o) && styles.sigTxOn]}>{o}</Text>
                          {holder ? <Text style={[styles.sigName, sigs.includes(o) && styles.sigTxOn]}>{holder}</Text> : null}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}
              <TextInput style={styles.note} value={note} onChangeText={setNote} placeholder="Note (optional)" placeholderTextColor={colors.textMuted} multiline />
              <View style={styles.actBtns}>
                <Button title="Reject" variant="ghost" onPress={() => act('rejected')} disabled={busy} />
                <Button title={busy ? '…' : primaryLabel} onPress={() => act(primaryDecision)} disabled={busy || !signReady} />
              </View>
            </Card>
          )}
          {active && cur && !canUse && (
            <Card><Text style={styles.muted}>Waiting on {cur.actor_role || 'the assigned role'} — {cur.name}.</Text></Card>
          )}

          {/* timeline */}
          <Card style={styles.tlCard}>
            <Text style={styles.sectionHead}>History</Text>
            {r.events.length === 0 ? <Text style={styles.muted}>No events yet.</Text> : r.events.map((e) => (
              <View key={e.id} style={styles.tlRow}>
                <View style={[styles.tlDot, { backgroundColor: e.decision === 'rejected' ? colors.negative : colors.positive }]} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.tlName}>
                    {e.stage_code === 'created' ? 'Request raised' : (e.action ?? '')}
                    {e.decision && e.decision !== 'done' ? ` · ${e.decision}` : ''}
                  </Text>
                  <Text style={styles.tlMeta}>
                    {[e.actor, e.actor_role].filter(Boolean).join(' · ') || '—'}
                    {e.signatories.length ? ` · signed: ${e.signatories.join(', ')}` : ''} · {dtIST(e.at)}
                  </Text>
                  {e.note ? <Text style={styles.tlNote}>{e.note}</Text> : null}
                </View>
              </View>
            ))}
          </Card>
          <Pressable onPress={() => router.push(`/society/${id}/payments`)}><Text style={styles.back}>← All requests</Text></Pressable>
        </>
      )}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 720, width: '100%', alignSelf: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  title: { flex: 1, color: colors.textPrimary, fontSize: 21, fontWeight: '800' },
  stPill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 1 },
  stTx: { fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  meta: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1.5) },
  muted: { color: colors.textMuted, fontSize: 13 },
  sectionHead: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: spacing(1) },
  chainCard: { marginBottom: spacing(1.5) },
  chainRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing(1), paddingVertical: spacing(0.5) },
  node: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  nodeDone: { backgroundColor: colors.positive },
  nodeCur: { backgroundColor: colors.accent },
  nodePend: { backgroundColor: colors.panelElevated, borderWidth: 1, borderColor: colors.border },
  nodeTx: { color: '#0b1016', fontSize: 11, fontWeight: '800' },
  chainName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  chainMeta: { color: colors.textSecondary, fontSize: 11.5, marginTop: 1 },
  actCard: { marginBottom: spacing(1.5), gap: spacing(0.75), borderColor: colors.accent, borderWidth: 1 },
  actWho: { color: colors.textSecondary, fontSize: 12.5 },
  sigWrap: { marginTop: spacing(0.5) },
  sigLbl: { color: colors.textMuted, fontSize: 12, marginBottom: spacing(0.5) },
  sigRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  sigChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: spacing(1.5), paddingVertical: spacing(0.5), alignItems: 'center' },
  sigChipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  sigTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  sigName: { color: colors.textMuted, fontSize: 10.5, marginTop: 1 },
  sigTxOn: { color: '#0b1016' },
  note: { color: colors.textPrimary, fontSize: 14, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.75), minHeight: 48 },
  actBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing(1), marginTop: spacing(0.5) },
  tlCard: { marginBottom: spacing(1.5) },
  tlRow: { flexDirection: 'row', gap: spacing(1), paddingVertical: spacing(0.5) },
  tlDot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  tlName: { color: colors.textPrimary, fontSize: 13.5, fontWeight: '600', textTransform: 'capitalize' },
  tlMeta: { color: colors.textSecondary, fontSize: 11.5, marginTop: 1 },
  tlNote: { color: colors.textSecondary, fontSize: 12.5, marginTop: 2, fontStyle: 'italic' },
  back: { color: colors.accent, fontSize: 13, fontWeight: '700', marginTop: spacing(1) },
});
