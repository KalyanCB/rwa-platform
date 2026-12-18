import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ReadingItemOut, ReadingTemplateDetail, SocietyResponse } from '@rwa/api';

import { api } from './api';
import { Breadcrumb } from './Breadcrumb';
import { Button, Card, DateTimeField, ErrorText, Field } from './components';
import { nowIST, istLocalToIso } from './datetime';
import { GasTabs } from './GasTabs';
import { colors, radius, spacing } from './theme';

// Gas Pressure Log — manifold pressure at each point (kg/cm²) + basement supply-pipes check.
// Items tagged attrs.gas_role=pressure (role number) / basement (role options) by the seed.
export function GasPressureForm({ id, tid, society, tpl }: {
  id: string; tid: string; society: SocietyResponse | null; tpl: ReadingTemplateDetail;
}) {
  const router = useRouter();
  const [num, setNum] = useState<Record<string, string>>({});
  const [opt, setOpt] = useState<Record<string, string>>({});
  const [takenAt, setTakenAt] = useState(nowIST());
  const [reader, setReader] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { pressures, basement } = useMemo(() => {
    const ps: ReadingItemOut[] = [];
    let base: ReadingItemOut | undefined;
    for (const it of [...(tpl.items ?? [])].sort((a, b) => a.display_order - b.display_order)) {
      const r = (it.attrs || {}).gas_role;
      if (r === 'pressure') ps.push(it);
      else if (r === 'basement') base = it;
    }
    return { pressures: ps, basement: base };
  }, [tpl]);

  const submit = async () => {
    const entries: Array<{ template_item_id: string; value: number | null; notes?: string | null }> = [];
    for (const it of pressures) {
      const v = (num[it.id] ?? '').trim(); if (v === '') continue;
      entries.push({ template_item_id: it.id, value: Number(v) });
    }
    if (basement && opt[basement.id])
      entries.push({ template_item_id: basement.id, value: opt[basement.id] === 'OK' ? 1 : 0, notes: opt[basement.id] });
    if (!entries.length) return setError('Enter at least one pressure reading or the basement check.');
    setBusy(true); setError(null);
    try {
      await api.admin.submitReadingLog(id, tid, { taken_at: istLocalToIso(takenAt), reader: reader.trim() || null, entries });
      router.replace(`/society/${id}/gas` as never);
    } catch (e) { setError(e instanceof Error ? e.message : 'Submit failed'); setBusy(false); }
  };

  const basementOpts = (basement?.attrs?.options as string[]) ?? ['OK', 'Issue'];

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

      <Card>
        <Text style={styles.cardH}>Manifold pressure (kg/cm²)</Text>
        {pressures.map((it) => (
          <View key={it.id} style={styles.row}>
            <Text style={styles.rowName}>{it.label}</Text>
            <View style={styles.numInput}>
              <Field label="" value={num[it.id] ?? ''} keyboardType="numeric" placeholder={it.unit || 'kg/cm²'}
                onChangeText={(t) => setNum((v) => ({ ...v, [it.id]: t }))} />
            </View>
          </View>
        ))}
      </Card>

      {basement && (
        <Card>
          <Text style={styles.cardH}>{basement.label}</Text>
          <View style={styles.chips}>
            {basementOpts.map((o) => (
              <Pressable key={o} onPress={() => setOpt((s) => ({ ...s, [basement.id]: o }))}
                style={[styles.chip, opt[basement.id] === o && styles.chipOn]}>
                <Text style={[styles.chipTx, opt[basement.id] === o && styles.chipTxOn]}>{o}</Text>
              </Pressable>
            ))}
          </View>
        </Card>
      )}

      <View style={styles.submitRow}>
        <Button title="Submit pressure round" onPress={submit} loading={busy} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing(2), gap: spacing(1.5), maxWidth: 760, width: '100%', alignSelf: 'center' },
  h1: { fontSize: 22, fontWeight: '700', color: colors.textPrimary },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: -spacing(0.5) },
  cardH: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginBottom: spacing(0.5) },
  metaRow: { flexDirection: 'row', gap: spacing(1.5) },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(1), paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  rowName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', flex: 1 },
  numInput: { width: 150 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  chip: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(1.5), paddingVertical: spacing(0.75) },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipTx: { color: colors.textSecondary, fontSize: 14 },
  chipTxOn: { color: '#fff', fontWeight: '700' },
  submitRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(1) },
});
