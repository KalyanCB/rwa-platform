import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ReadingTemplateDetail, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { Button, Card, ErrorText, Field } from '../../../../../src/components';
import { colors, spacing } from '../../../../../src/theme';

// local "YYYY-MM-DD HH:MM" for the taken-at field
function nowLocal(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function toIso(local: string): string {
  const d = new Date(local.replace(' ', 'T'));
  return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}
const num = (s: string | null) => (s == null ? null : Number(s).toLocaleString());

export default function CaptureScreen() {
  const router = useRouter();
  const { id, tid } = useLocalSearchParams<{ id: string; tid: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tpl, setTpl] = useState<ReadingTemplateDetail | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [takenAt, setTakenAt] = useState(nowLocal());
  const [reader, setReader] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id || !tid) return;
    Promise.all([api.admin.getSociety(id), api.admin.getReadingTemplate(id, tid)])
      .then(([soc, t]) => {
        setSociety(soc); setTpl(t);
        setVals(Object.fromEntries(t.items.map((i) => [i.id, i.last_value ?? ''])));  // prefill last value
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id, tid]);

  const outOfRange = (v: string, min: string | null, max: string | null) => {
    if (!v.trim()) return false;
    const n = Number(v);
    return (min != null && n < Number(min)) || (max != null && n > Number(max));
  };

  const submit = async () => {
    if (!id || !tid || !tpl) return;
    setBusy(true); setError(null);
    try {
      const entries = tpl.items.map((i) => ({ template_item_id: i.id, value: vals[i.id]?.trim() ? Number(vals[i.id]) : null }));
      const log = await api.admin.submitReadingLog(id, tid, { taken_at: toIso(takenAt), reader: reader.trim() || null, entries });
      router.replace(`/society/${id}/readings/log/${log.id}`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Submit failed'); } finally { setBusy(false); }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Readings', href: `/society/${id}/readings` },
        { label: tpl?.name ?? '…', href: `/society/${id}/readings/template/${tid}` }, { label: 'Take reading' },
      ]} />

      {!tpl ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <>
          <Text style={styles.title}>Take reading · {tpl.name}</Text>
          <Card style={styles.metaCard}>
            <View style={styles.rangeRow}>
              <View style={{ flex: 1.4 }}><Field label="Taken at" value={takenAt} onChangeText={setTakenAt} placeholder="YYYY-MM-DD HH:MM" /></View>
              <View style={{ flex: 1 }}><Field label="Reader" value={reader} onChangeText={setReader} placeholder="e.g. HK-2" /></View>
            </View>
          </Card>
          <ErrorText>{error}</ErrorText>

          <View style={styles.list}>
            <View style={[styles.row, styles.headRow]}>
              <Text style={[styles.cSub, styles.headText]}>Subject</Text>
              <Text style={[styles.cLast, styles.headText]}>Last</Text>
              <Text style={[styles.cInput, styles.headText]}>New value</Text>
              <Text style={[styles.cUnit, styles.headText]}> </Text>
            </View>
            {tpl.items.map((i) => {
              const bad = outOfRange(vals[i.id] ?? '', i.min_value, i.max_value);
              return (
                <View key={i.id} style={styles.row}>
                  <View style={styles.cSub}>
                    <Text style={styles.subLabel} numberOfLines={2}>{i.subject_label}</Text>
                    <Text style={styles.metricTag}>{i.metric}</Text>
                  </View>
                  <Text style={styles.cLast}>{num(i.last_value) ?? '—'}</Text>
                  <View style={styles.cInput}>
                    <Field label="" value={vals[i.id] ?? ''} onChangeText={(t) => setVals((v) => ({ ...v, [i.id]: t }))} keyboardType="numeric" />
                    {bad && <Text style={styles.rangeWarn}>out of range {num(i.min_value) ?? ''}–{num(i.max_value) ?? ''}</Text>}
                  </View>
                  <Text style={styles.cUnit}>{i.unit}</Text>
                </View>
              );
            })}
            {tpl.items.length === 0 && <Text style={styles.empty}>This template has no reading points yet.</Text>}
          </View>

          <View style={styles.submitRow}>
            <Button title="Submit round" onPress={submit} loading={busy} nativeID="submit-round" />
          </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 760, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '700', marginBottom: spacing(1.5) },
  metaCard: { marginBottom: spacing(1.5) },
  rangeRow: { flexDirection: 'row', gap: spacing(1.5) },
  list: { borderColor: colors.border, borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing(0.75), paddingHorizontal: spacing(1.25), borderTopColor: colors.border, borderTopWidth: 1, gap: spacing(1) },
  headRow: { borderTopWidth: 0, backgroundColor: colors.panelElevated, paddingVertical: spacing(1) },
  headText: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  cSub: { flex: 2.4 },
  subLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  metricTag: { color: colors.textMuted, fontWeight: '400', fontSize: 11, marginTop: 1 },
  cLast: { flex: 0.8, color: colors.textMuted, fontSize: 13, textAlign: 'right' },
  cInput: { flex: 1.3 },
  cUnit: { flex: 0.45, color: colors.textSecondary, fontWeight: '600', fontSize: 13 },
  rangeWarn: { color: colors.negative, fontSize: 11, marginTop: 2 },
  empty: { color: colors.textMuted, fontSize: 13, padding: spacing(2) },
  submitRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(2) },
});
