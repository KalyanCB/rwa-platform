import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ReadingTemplateDetail } from '@rwa/api';

import { api } from './api';
import { captureWarnings } from './captureGuards';
import { Button, Card, DateTimeField, ErrorText, Field } from './components';
import { nowIST, istLocalToIso } from './datetime';
import { colors, spacing } from './theme';

const num = (s: string | null) => (s == null ? null : Number(s).toLocaleString());
const plain = (s: string | null) => (s == null || s === '' ? '' : String(Number(s)));
// water level (KL) inputs: digits only, max 4 integer digits + 1 optional decimal
const capKL = (t: string): string => {
  let s = t.replace(/[^\d.]/g, '');
  const dot = s.indexOf('.');
  if (dot !== -1) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '');
  const [intp = '', dec] = s.split('.');
  const i4 = intp.slice(0, 4);
  return dec !== undefined ? `${i4}.${dec.slice(0, 1)}` : i4;
};
const isLevel = (metric: string, unit: string) => unit.toUpperCase() === 'KL' || metric === 'level';

/**
 * Popup capture of a reading round (Daily / Hourly). On submit it saves the round and calls
 * onSaved (so the Consumption Logs list refreshes) then closes — no page navigation.
 */
export function CaptureModal({ id, tid, title, onClose, onSaved }: {
  id: string; tid: string; title?: string; onClose: () => void; onSaved: () => void;
}) {
  const [tpl, setTpl] = useState<ReadingTemplateDetail | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [starts, setStarts] = useState<Record<string, string>>({});
  const [takenAt, setTakenAt] = useState(nowIST());
  const [reader, setReader] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id || !tid) return;
    api.admin.getReadingTemplate(id, tid)
      .then((t) => { setTpl(t); setVals(Object.fromEntries(t.items.map((i) => [i.id, plain(i.last_value)]))); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id, tid]);

  const outOfRange = (v: string, min: string | null, max: string | null) => {
    if (!v.trim()) return false;
    const n = Number(v);
    return (min != null && n < Number(min)) || (max != null && n > Number(max));
  };

  // A cumulative meter on its first-ever capture: no prior reading to diff against, so we let the
  // reader also enter the opening reading (seeds the baseline → day-1 consumption is available).
  const needsStart = (i: ReadingTemplateDetail['items'][number]) =>
    i.attrs?.is_diff === true && (i.last_value == null || i.last_value === '');

  const submit = async () => {
    if (!id || !tid || !tpl) return;
    const warn = captureWarnings(tpl.items, vals);
    if (warn && typeof window !== 'undefined' && !window.confirm(warn)) return;
    setBusy(true); setError(null);
    try {
      const entries = tpl.items.map((i) => ({
        template_item_id: i.id,
        value: vals[i.id]?.trim() ? Number(vals[i.id]) : null,
        ...(needsStart(i) && starts[i.id]?.trim() ? { start: Number(starts[i.id]) } : {}),
      }));
      await api.admin.submitReadingLog(id, tid, { taken_at: istLocalToIso(takenAt), reader: reader.trim() || null, entries });
      onSaved();
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : 'Submit failed'); } finally { setBusy(false); }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Card style={styles.modal}>
          <Text style={styles.title}>{title ?? tpl?.name ?? 'Take reading'}</Text>
          {!tpl ? (
            <ActivityIndicator color={colors.accent} style={{ marginVertical: spacing(4) }} />
          ) : (
            <>
              <View style={styles.metaRow}>
                <View style={{ flex: 1.4 }}><DateTimeField label="Taken at" value={takenAt} onChange={setTakenAt} /></View>
                <View style={{ flex: 1 }}><Field label="Reader" value={reader} onChangeText={setReader} placeholder="e.g. HK-2" /></View>
              </View>
              <ScrollView style={styles.scroll}>
                <View style={styles.list}>
                  <View style={[styles.row, styles.headRow]}>
                    <Text style={[styles.cSub, styles.headText]}>Subject</Text>
                    <Text style={[styles.cLast, styles.headText]}>Last</Text>
                    <Text style={[styles.cInput, styles.headText]}>New value</Text>
                    <Text style={[styles.cUnit, styles.headText]}> </Text>
                  </View>
                  {tpl.items.some(needsStart) && (
                    <Text style={styles.openingHint}>
                      First reading for these meters — enter the opening value too so consumption can be tracked.
                    </Text>
                  )}
                  {tpl.items.map((i) => {
                    const bad = outOfRange(vals[i.id] ?? '', i.min_value, i.max_value);
                    // Prefer the item's own label (the real meter/point name, e.g. "HT Main — Energy (kWh)",
                    // "DG-1 kWh meter"); the subject is often a shared generic location ("Electrical Metering").
                    const name = (i.label && i.label.trim()) || i.subject_label;
                    const section = typeof i.attrs?.section === 'string' ? i.attrs.section : '';
                    const sub = section || ((i.label && i.label.trim()) ? '' : i.metric);
                    return (
                      <View key={i.id} style={styles.row}>
                        <View style={styles.cSub}>
                          <Text style={styles.subLabel} numberOfLines={2}>{name}</Text>
                          {sub ? <Text style={styles.metricTag}>{sub}</Text> : null}
                        </View>
                        {needsStart(i) ? (
                          <View style={styles.cLast}>
                            <Field label="" value={starts[i.id] ?? ''} keyboardType="numeric" placeholder="opening"
                              onChangeText={(t) => setStarts((v) => ({ ...v, [i.id]: t }))} />
                          </View>
                        ) : (
                          <Text style={styles.cLast}>{num(i.last_value) ?? '—'}</Text>
                        )}
                        <View style={styles.cInput}>
                          <Field label="" value={vals[i.id] ?? ''} keyboardType="numeric"
                            maxLength={isLevel(i.metric, i.unit) ? 6 : undefined}
                            onChangeText={(t) => setVals((v) => ({ ...v, [i.id]: isLevel(i.metric, i.unit) ? capKL(t) : t }))} />
                          {bad && <Text style={styles.rangeWarn}>out of range {num(i.min_value) ?? ''}–{num(i.max_value) ?? ''}</Text>}
                        </View>
                        <Text style={styles.cUnit}>{i.unit}</Text>
                      </View>
                    );
                  })}
                  {tpl.items.length === 0 && <Text style={styles.empty}>This template has no reading points yet.</Text>}
                </View>
              </ScrollView>
            </>
          )}
          <ErrorText>{error}</ErrorText>
          <View style={styles.actions}>
            <Button title="Cancel" variant="ghost" onPress={onClose} nativeID="capture-cancel" />
            <Button title="Submit round" onPress={submit} loading={busy} nativeID="capture-submit" />
          </View>
        </Card>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'fixed' as 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing(3),
  },
  modal: { width: '100%', maxWidth: 640, maxHeight: '90%' },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: '700', marginBottom: spacing(1.5) },
  metaRow: { flexDirection: 'row', gap: spacing(1.5), marginBottom: spacing(1) },
  scroll: { flexShrink: 1 },
  list: { borderColor: colors.border, borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing(0.75), paddingHorizontal: spacing(1.25), borderTopColor: colors.border, borderTopWidth: 1, gap: spacing(1) },
  headRow: { borderTopWidth: 0, backgroundColor: colors.panelElevated, paddingVertical: spacing(1) },
  headText: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  openingHint: { color: colors.textSecondary, fontSize: 11.5, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.75), backgroundColor: colors.panelElevated },
  cSub: { flex: 2.1 },
  subLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  metricTag: { color: colors.textMuted, fontWeight: '400', fontSize: 11, marginTop: 1 },
  cLast: { flex: 1.0, color: colors.textMuted, fontSize: 13, textAlign: 'right' },
  cInput: { flex: 1.3 },
  cUnit: { flex: 0.45, color: colors.textSecondary, fontWeight: '600', fontSize: 13 },
  rangeWarn: { color: colors.negative, fontSize: 11, marginTop: 2 },
  empty: { color: colors.textMuted, fontSize: 13, padding: spacing(2) },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing(1), marginTop: spacing(2) },
});
