import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { LiftStatusRow, LiftsStatusOut } from '@rwa/api';

import { api } from './api';
import { Button, Card, DateTimeField, ErrorText, Field } from './components';
import { fmtISTTime, istLocalToIso, nowIST } from './datetime';
import { useAuthStore } from './store';
import { colors, radius, spacing } from './theme';

// Mirrors backend require_softservice_fill (Readers + FM/AFM + committee/admin).
const FILL_ROLES = new Set([
  'Housekeeping', 'HK Supervisor', 'AFM', 'ASO', 'Security Officer', 'FM', 'CRM', 'MC',
  'MEP', 'MEP Supervisor', 'Plumber', 'Electrician', 'STP Operator', 'Gas Operator', 'Fire Operator',
]);

const winOk = (s: string) => /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s.trim());
const minutesBetween = (a: string, b: string) =>
  Math.round((new Date(istLocalToIso(b)).getTime() - new Date(istLocalToIso(a)).getTime()) / 60000);
const fmtDur = (m: number | null | undefined) =>
  m == null ? '' : m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}m` : `${Math.round(m)}m`;

/** Lift status board over the 28 lift assets + a down-event logger. A lift shows 'down' while an
 * open/overlapping breakdown event covers now. Logging and restoring are gated to Readers+FM/AFM. */
export function LiftStatusPanel({ id }: { id: string }) {
  const me = useAuthStore((s) => s.me);
  const canLog = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee'
    || FILL_ROLES.has(me?.role ?? '');

  const [d, setD] = useState<LiftsStatusOut | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<LiftStatusRow | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [reader, setReader] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!id) return;
    api.admin.liftsStatus(id).then(setD).catch((e: any) => setErr(e?.message ?? 'Failed to load'));
  }, [id]);
  useEffect(load, [load]);

  const openDown = (l: LiftStatusRow) => { setSel(l); setFrom(nowIST()); setTo(''); setReason(''); setErr(null); };

  const submit = async () => {
    if (!sel || !d?.template_id) return setErr('Lift form not ready yet — reload.');
    if (!winOk(from)) return setErr('Enter when the lift went down.');
    if (to && !winOk(to)) return setErr('Restored time looks invalid (YYYY-MM-DD HH:MM).');
    const mins = to ? minutesBetween(from, to) : 0;
    if (to && mins <= 0) return setErr('Restored must be after the down time.');
    setBusy(true); setErr(null);
    try {
      const tpl = await api.admin.getReadingTemplate(id, d.template_id);
      const item = tpl.items.find((i) => i.attrs?.lift_role === 'breakdown') ?? tpl.items[0];
      if (!item) throw new Error('Lift breakdown item not configured.');
      await api.admin.submitReadingLog(id, d.template_id, {
        taken_at: istLocalToIso(from), reader: reader.trim() || null,
        entries: [{
          template_item_id: item.id, value: mins,
          attrs: {
            lift_id: sel.asset_id, lift_name: sel.name, kind: sel.kind,
            off_at: istLocalToIso(from), on_at: to ? istLocalToIso(to) : null,
            reason: reason.trim() || null,
          },
          notes: reason.trim() || undefined,
        }],
      });
      setSel(null); load();
    } catch (e: any) { setErr(e?.message ?? 'Submit failed'); } finally { setBusy(false); }
  };

  const restore = async (l: LiftStatusRow) => {
    const ev = d?.active.find((e) => e.lift_id === l.asset_id);
    if (!ev) return;
    setBusy(true); setErr(null);
    try { await api.admin.restoreLift(id, ev.id); load(); }
    catch (e: any) { setErr(e?.message ?? 'Restore failed'); } finally { setBusy(false); }
  };

  if (!d) return <ActivityIndicator color={colors.accent} style={{ marginVertical: spacing(2) }} />;

  const group = (title: string, rows: LiftStatusRow[], c: LiftsStatusOut['passenger']) => (
    <Card style={styles.card}>
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.cardCount}><Text style={styles.ok}>{c.working}</Text> / {c.total} working{c.down > 0 ? <Text style={styles.bad}>  ·  {c.down} down</Text> : null}</Text>
      </View>
      <View style={styles.grid}>
        {rows.map((l) => (
          <View key={l.asset_id} style={[styles.lift, l.status === 'down' && styles.liftDown]}>
            <View style={[styles.dot, { backgroundColor: l.status === 'down' ? colors.negative : colors.positive }]} />
            <View style={{ flex: 1 }}>
              <Text style={styles.liftName} numberOfLines={1}>{l.position ?? l.name}</Text>
              {l.status === 'down'
                ? <Text style={styles.downMeta} numberOfLines={1}>down {fmtISTTime(l.down_since)}{l.reason ? ` · ${l.reason}` : ''}</Text>
                : <Text style={styles.okMeta}>working</Text>}
            </View>
            {canLog && (l.status === 'down'
              ? <Pressable disabled={busy} onPress={() => restore(l)} style={styles.restoreBtn}><Text style={styles.restoreTx}>Restore</Text></Pressable>
              : <Pressable disabled={busy} onPress={() => openDown(l)} style={styles.downBtn}><Text style={styles.downTx}>Log down</Text></Pressable>)}
          </View>
        ))}
      </View>
    </Card>
  );

  return (
    <View style={{ gap: spacing(1.5) }}>
      <ErrorText>{err}</ErrorText>
      {group('Passenger lifts', d.lifts.filter((l) => l.kind === 'passenger'), d.passenger)}
      {group('Service lifts', d.lifts.filter((l) => l.kind === 'service'), d.service)}

      {d.recent.length > 0 && (
        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Recent breakdowns</Text>
          {d.recent.slice(0, 12).map((e) => (
            <View key={e.id} style={styles.hist}>
              <Text style={styles.histLift} numberOfLines={1}>{e.lift_name}</Text>
              <Text style={styles.histWin} numberOfLines={1}>
                {fmtISTTime(e.down_from)} → {e.ongoing ? 'ongoing' : fmtISTTime(e.down_to)}{e.minutes ? ` (${fmtDur(e.minutes)})` : ''}
                {e.reason ? ` · ${e.reason}` : ''}
              </Text>
              {e.ongoing && <View style={styles.ongoing}><Text style={styles.ongoingTx}>DOWN</Text></View>}
            </View>
          ))}
        </Card>
      )}

      <Modal visible={!!sel} transparent animationType="fade" onRequestClose={() => setSel(null)}>
        <View style={styles.backdrop}>
          <Card style={styles.modal}>
            <Text style={styles.modalTitle}>Log lift down</Text>
            <Text style={styles.modalLift}>{sel?.name}</Text>
            <ErrorText>{err}</ErrorText>
            <ScrollView style={styles.modalBody} contentContainerStyle={{ gap: spacing(1) }}>
              <DateTimeField label="Down from" value={from} onChange={setFrom} />
              <DateTimeField label="Restored (leave blank if still down)" value={to} onChange={setTo} />
              <Field label="Reason" value={reason} onChangeText={setReason} placeholder="e.g. Motor fault / door sensor" />
              <Field label="Recorded by" value={reader} onChangeText={setReader} placeholder="e.g. MEP-1 / Lift vendor" />
            </ScrollView>
            <View style={styles.modalBtns}>
              <Button title="Cancel" onPress={() => setSel(null)} variant="ghost" />
              <Button title="Save" onPress={submit} loading={busy} />
            </View>
          </Card>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing(1) },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  cardCount: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  ok: { color: colors.positive, fontWeight: '800' },
  bad: { color: colors.negative, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1) },
  lift: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), width: 240, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingVertical: spacing(0.75), paddingHorizontal: spacing(1) },
  liftDown: { borderColor: colors.negative, backgroundColor: 'rgba(255,80,80,0.06)' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  liftName: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  okMeta: { color: colors.textMuted, fontSize: 11 },
  downMeta: { color: colors.negative, fontSize: 11 },
  downBtn: { paddingHorizontal: spacing(1), paddingVertical: spacing(0.5), borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border },
  downTx: { color: colors.accent, fontSize: 12, fontWeight: '600' },
  restoreBtn: { paddingHorizontal: spacing(1), paddingVertical: spacing(0.5), borderRadius: radius.sm, backgroundColor: colors.positive },
  restoreTx: { color: '#07131f', fontSize: 12, fontWeight: '700' },
  hist: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingVertical: spacing(0.75), borderTopWidth: 1, borderTopColor: colors.border },
  histLift: { color: colors.textPrimary, fontSize: 13, fontWeight: '600', width: 190 },
  histWin: { color: colors.textSecondary, fontSize: 12, flex: 1 },
  ongoing: { backgroundColor: colors.negative, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 1 },
  ongoingTx: { color: '#fff', fontSize: 10, fontWeight: '800' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: spacing(2) },
  modal: { width: '100%', maxWidth: 440, maxHeight: '85%', gap: spacing(1) },
  modalBody: { flexGrow: 0 },
  modalTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  modalLift: { color: colors.accent, fontSize: 14, fontWeight: '700', marginTop: -spacing(0.5) },
  modalBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing(1), marginTop: spacing(1) },
});
