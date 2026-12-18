import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ReadingTemplateDetail, SocietyResponse } from '@rwa/api';

import { api } from './api';
import { Breadcrumb } from './Breadcrumb';
import { ElectricityTabs } from './ElectricityTabs';
import { Button, Card, DateTimeField, ErrorText, Field } from './components';
import { istLocalToIso } from './datetime';
import { colors, radius, spacing } from './theme';

type Row = { off: string; on: string; note: string };
const EMPTY: Row = { off: '', on: '', note: '' };

// picker value "YYYY-MM-DDTHH:MM" (IST)? blank → not ok here (both required)
const winOk = (s: string) => /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s.trim());
const minutesBetween = (off: string, on: string): number =>
  Math.round((new Date(istLocalToIso(on)).getTime() - new Date(istLocalToIso(off)).getTime()) / 60000);
const fmtDur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);

/** Power Failure & DG Running — one row per outage window (power-off → power-restored). The DG
 * runs that whole window 'hand in hand'; DG units are logged on the separate DG Units form. */
export function PowerFailureForm({ id, tid, society, tpl }: { id: string; tid: string; society: SocietyResponse | null; tpl: ReadingTemplateDetail }) {
  const router = useRouter();
  const item = tpl.items.find((i) => i.attrs?.ele_role === 'power_outage') ?? tpl.items[0];
  const [rows, setRows] = useState<Row[]>([{ ...EMPTY }]);
  const [reader, setReader] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const upd = (idx: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  const addRow = () => setRows((rs) => [...rs, { ...EMPTY }]);
  const delRow = (idx: number) => setRows((rs) => (rs.length > 1 ? rs.filter((_, i) => i !== idx) : rs));

  const submit = async () => {
    if (!item) return setErr('This form has no outage item configured.');
    const filled = rows.filter((r) => r.off.trim() || r.on.trim());
    if (!filled.length) return setErr('Add at least one outage window.');
    const entries = [];
    for (const r of filled) {
      if (!winOk(r.off) || !winOk(r.on))
        return setErr('Each outage needs a Power-off and a Power-restored time (YYYY-MM-DD HH:MM).');
      const mins = minutesBetween(r.off, r.on);
      if (mins <= 0) return setErr('Power-restored must be after Power-off.');
      entries.push({
        template_item_id: item.id, value: mins,
        attrs: { off_at: istLocalToIso(r.off), on_at: istLocalToIso(r.on) },
        notes: r.note.trim() || undefined,
      });
    }
    // log taken_at = earliest outage start, so the rows land on the right day
    const takenAt = istLocalToIso([...filled].sort((a, b) => a.off.localeCompare(b.off))[0]!.off);
    setBusy(true); setErr(null);
    try {
      await api.admin.submitReadingLog(id, tid, { taken_at: takenAt, reader: reader.trim() || null, entries });
      router.replace(`/society/${id}/electricity` as never);
    } catch (e: any) { setErr(e?.message ?? 'Submit failed'); setBusy(false); }
  };

  const totalMin = rows.reduce((a, r) => a + (winOk(r.off) && winOk(r.on) ? Math.max(0, minutesBetween(r.off, r.on)) : 0), 0);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Electricity', href: `/society/${id}/electricity` }, { label: tpl.name }]} />
      <ElectricityTabs id={id} active="form" activeTid={tid} />
      <Text style={styles.h1}>{tpl.name}</Text>
      <Text style={styles.sub}>One row per power cut. When power fails the DG switches on and runs this whole window — DG units are logged on the DG Units form.</Text>
      <ErrorText>{err}</ErrorText>

      <Card>
        <Field label="Recorded by" value={reader} onChangeText={setReader} placeholder="e.g. MEP-1 / Electrician" />
      </Card>

      {rows.map((r, idx) => {
        const valid = winOk(r.off) && winOk(r.on);
        const mins = valid ? minutesBetween(r.off, r.on) : null;
        return (
          <Card key={idx} style={styles.rowCard}>
            <View style={styles.rowHead}>
              <Text style={styles.rowTitle}>Outage {idx + 1}</Text>
              {mins != null && mins > 0 && <Text style={styles.dur}>{fmtDur(mins)}</Text>}
              {rows.length > 1 && (
                <Pressable onPress={() => delRow(idx)} style={styles.del}><Text style={styles.delX}>Remove</Text></Pressable>
              )}
            </View>
            <View style={styles.timeRow}>
              <View style={{ flex: 1 }}><DateTimeField label="Power off" value={r.off} onChange={(t) => upd(idx, { off: t })} /></View>
              <View style={{ flex: 1 }}><DateTimeField label="Power restored" value={r.on} onChange={(t) => upd(idx, { on: t })} /></View>
            </View>
            <Field label="Note (optional)" value={r.note} onChangeText={(t) => upd(idx, { note: t })} placeholder="e.g. DG tripped before power returned" />
          </Card>
        );
      })}

      <Pressable onPress={addRow} style={styles.addRow}><Text style={styles.addRowTx}>＋ Add another outage</Text></Pressable>

      {totalMin > 0 && <Text style={styles.total}>Total power-cut today: <Text style={styles.totalV}>{fmtDur(totalMin)}</Text></Text>}

      <View style={styles.submitRow}>
        <Button title="Submit outages" onPress={submit} loading={busy} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing(2), gap: spacing(1.5), maxWidth: 760, width: '100%', alignSelf: 'center' },
  h1: { fontSize: 22, fontWeight: '700', color: colors.textPrimary },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: -spacing(0.5) },
  rowCard: { gap: spacing(1) },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  rowTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', flex: 1 },
  dur: { color: colors.warning, fontSize: 13, fontWeight: '700' },
  del: { paddingHorizontal: spacing(1), paddingVertical: 2 },
  delX: { color: colors.negative, fontSize: 13, fontWeight: '600' },
  timeRow: { flexDirection: 'row', gap: spacing(1) },
  addRow: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.accent, borderRadius: radius.md, padding: spacing(1.25), alignItems: 'center' },
  addRowTx: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  total: { color: colors.textSecondary, fontSize: 14, textAlign: 'right' },
  totalV: { color: colors.textPrimary, fontWeight: '800' },
  submitRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(1) },
});
