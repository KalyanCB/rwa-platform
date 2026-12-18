import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ReadingItemOut, ReadingTemplateDetail, SocietyResponse } from '@rwa/api';

import { api } from './api';
import { Breadcrumb } from './Breadcrumb';
import { Button, Card, DateTimeField, ErrorText, Field } from './components';
import { nowIST, istLocalToIso } from './datetime';
import { GasTabs } from './GasTabs';
import { colors, spacing } from './theme';

const COUNTS: Array<{ key: string; label: string }> = [
  { key: 'active', label: 'Active' }, { key: 'standby', label: 'Standby' },
  { key: 'full', label: 'Full' }, { key: 'empty', label: 'Empty' },
];

// Gas Bank Report — a grid of banks × (Active/Standby/Full/Empty) with a live per-bank total,
// plus cylinders purchased today. Items are tagged attrs.gas_role=bank_count (+bank,+count) /
// purchased by the seed.
export function GasBankForm({ id, tid, society, tpl }: {
  id: string; tid: string; society: SocietyResponse | null; tpl: ReadingTemplateDetail;
}) {
  const router = useRouter();
  const [vals, setVals] = useState<Record<string, string>>({});
  const [takenAt, setTakenAt] = useState(nowIST());
  const [reader, setReader] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // group bank_count items by bank → {count: item}; find purchased item
  const { banks, purchased } = useMemo(() => {
    const byBank: Record<string, Record<string, ReadingItemOut>> = {};
    const order: string[] = [];
    let purchasedItem: ReadingItemOut | undefined;
    for (const it of [...(tpl.items ?? [])].sort((a, b) => a.display_order - b.display_order)) {
      const a = it.attrs || {};
      if (a.gas_role === 'bank_count') {
        const b = String(a.bank); const c = String(a.count);
        if (!byBank[b]) { byBank[b] = {}; order.push(b); }
        byBank[b]![c] = it;
      } else if (a.gas_role === 'purchased') {
        purchasedItem = it;
      }
    }
    return { banks: order.map((b) => ({ bank: b, counts: byBank[b]! })), purchased: purchasedItem };
  }, [tpl]);

  const total = (counts: Record<string, ReadingItemOut>) =>
    COUNTS.reduce((sum, c) => {
      const v = counts[c.key] ? vals[counts[c.key]!.id] : '';
      const n = v && v.trim() !== '' ? Number(v) : 0;
      return sum + (Number.isFinite(n) ? n : 0);
    }, 0);

  const anyFilled = (counts: Record<string, ReadingItemOut>) =>
    COUNTS.some((c) => counts[c.key] && (vals[counts[c.key]!.id] ?? '').trim() !== '');

  const submit = async () => {
    const entries: Array<{ template_item_id: string; value: number }> = [];
    for (const { counts } of banks) {
      for (const c of COUNTS) {
        const it = counts[c.key]; if (!it) continue;
        const v = (vals[it.id] ?? '').trim(); if (v === '') continue;
        entries.push({ template_item_id: it.id, value: Number(v) });
      }
    }
    if (purchased && (vals[purchased.id] ?? '').trim() !== '')
      entries.push({ template_item_id: purchased.id, value: Number(vals[purchased.id]) });
    if (!entries.length) return setError('Enter at least one cylinder count.');
    setBusy(true); setError(null);
    try {
      await api.admin.submitReadingLog(id, tid, { taken_at: istLocalToIso(takenAt), reader: reader.trim() || null, entries });
      router.replace(`/society/${id}/gas` as never);
    } catch (e) { setError(e instanceof Error ? e.message : 'Submit failed'); setBusy(false); }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Gas Bank', href: `/society/${id}/gas` }, { label: tpl.name }]} />
      <GasTabs id={id} active="form" activeTid={tid} />
      <Text style={styles.h1}>{tpl.name}</Text>
      {tpl.description ? <Text style={styles.sub}>{tpl.description}</Text> : null}
      <ErrorText>{error}</ErrorText>

      <Card>
        <View style={styles.metaRow}>
          <View style={{ flex: 1.4 }}><DateTimeField label="Taken at" value={takenAt} onChange={setTakenAt} /></View>
          <View style={{ flex: 1 }}><Field label="Technician" value={reader} onChangeText={setReader} placeholder="e.g. Gas tech" /></View>
        </View>
      </Card>

      {banks.map(({ bank, counts }) => (
        <Card key={bank}>
          <View style={styles.bankHead}>
            <Text style={styles.cardH}>{bank}</Text>
            <Text style={styles.totalPill}>Total {anyFilled(counts) ? total(counts).toLocaleString() : '—'}</Text>
          </View>
          <View style={styles.grid}>
            {COUNTS.map((c) => {
              const it = counts[c.key];
              return (
                <View key={c.key} style={styles.cell}>
                  <Text style={styles.cellLabel}>{c.label}</Text>
                  <Field label="" value={it ? (vals[it.id] ?? '') : ''} keyboardType="numeric" placeholder="0"
                    onChangeText={(t) => it && setVals((v) => ({ ...v, [it.id]: t }))} />
                </View>
              );
            })}
          </View>
        </Card>
      ))}

      {purchased && (
        <Card>
          <View style={styles.row}>
            <Text style={styles.rowName}>Cylinders purchased today</Text>
            <View style={styles.numInput}>
              <Field label="" value={vals[purchased.id] ?? ''} keyboardType="numeric" placeholder="qty"
                onChangeText={(t) => setVals((v) => ({ ...v, [purchased.id]: t }))} />
            </View>
          </View>
        </Card>
      )}

      <View style={styles.submitRow}>
        <Button title="Submit bank report" onPress={submit} loading={busy} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing(2), gap: spacing(1.5), maxWidth: 760, width: '100%', alignSelf: 'center' },
  h1: { fontSize: 22, fontWeight: '700', color: colors.textPrimary },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: -spacing(0.5) },
  cardH: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  metaRow: { flexDirection: 'row', gap: spacing(1.5) },
  bankHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing(1) },
  totalPill: { color: colors.accent, fontSize: 13, fontWeight: '700', backgroundColor: colors.panelElevated, paddingHorizontal: spacing(1), paddingVertical: 2, borderRadius: 999 },
  grid: { flexDirection: 'row', gap: spacing(1), flexWrap: 'wrap' },
  cell: { flex: 1, minWidth: 70 },
  cellLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', marginBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(1) },
  rowName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', flex: 1 },
  numInput: { width: 150 },
  submitRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(1) },
});
