import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ReadingItemOut, ReadingTemplateDetail, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { captureWarnings } from '../../../../../src/captureGuards';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { DieselReceiptForm } from '../../../../../src/DieselReceiptForm';
import { ElectricityTabs } from '../../../../../src/ElectricityTabs';
import { PowerFailureForm } from '../../../../../src/PowerFailureForm';
import { nowIST, istLocalToIso } from '../../../../../src/datetime';
import { Button, Card, DateTimeField, ErrorText, Field } from '../../../../../src/components';
import { colors, spacing } from '../../../../../src/theme';

const plain = (s: string | null) => (s == null || s === '' ? '' : String(Number(s)));
const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const isDiff = (it: ReadingItemOut) => it.attrs?.is_diff !== false;
// First-ever capture of a cumulative meter → also let the reader enter the opening reading.
const needsStart = (it: ReadingItemOut) => it.attrs?.is_diff === true && (it.last_value == null || it.last_value === '');
const sectionOf = (it: ReadingItemOut) => String(it.attrs?.section ?? 'Readings');

// Defined at module scope (NOT inside the screen) so it is a STABLE component type: an inline
// component is a fresh type on every render, which remounts each <Field> on every keystroke and
// drops typed characters — the bug that let a reading fall back to its prefilled previous value.
function CaptureRow({ it, curStr, startStr, onChangeVal, onChangeStart }: {
  it: ReadingItemOut; curStr: string; startStr: string;
  onChangeVal: (t: string) => void; onChangeStart: (t: string) => void;
}) {
  const last = it.last_value != null && it.last_value !== '' ? Number(it.last_value) : null;
  const cur = curStr.trim() !== '' ? Number(curStr) : null;
  const delta = isDiff(it) && last != null && cur != null ? cur - last : null;
  const label = (it.label ?? '').replace(/\s*\(k?W?V?A?h?L?\)\s*$/i, '');
  const startNew = needsStart(it);
  return (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowName}>{label}</Text>
        <Text style={styles.rowSub}>
          {startNew ? `first reading — enter opening + current ${it.unit}` : isDiff(it) ? `last ${last == null ? '—' : fmt(last)} ${it.unit}` : `${it.unit}`}
          {delta != null && (<Text style={[styles.delta, delta < 0 && styles.deltaBad]}>{'   '}{delta < 0 ? '▼ below last reading' : `▲ +${fmt(delta)} ${it.unit}`}</Text>)}
        </Text>
      </View>
      {startNew && (
        <View style={styles.inputWrap}>
          <Field label="" value={startStr} keyboardType="numeric" placeholder="opening" onChangeText={onChangeStart} />
        </View>
      )}
      <View style={styles.inputWrap}>
        <Field label="" value={curStr} keyboardType="numeric" placeholder={startNew ? 'current' : isDiff(it) ? 'reading' : 'value'}
          onChangeText={onChangeVal} />
      </View>
    </View>
  );
}

export default function ElectricityCapture() {
  const { id, tid } = useLocalSearchParams<{ id: string; tid: string }>();
  const router = useRouter();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tpl, setTpl] = useState<ReadingTemplateDetail | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [starts, setStarts] = useState<Record<string, string>>({});
  const [takenAt, setTakenAt] = useState(nowIST());
  const [reader, setReader] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!id || !tid) return;
    (async () => {
      try {
        const [s, detail] = await Promise.all([api.admin.getSociety(id), api.admin.getReadingTemplate(id, tid)]);
        setSociety(s);
        setTpl(detail);
        setVals(Object.fromEntries(detail.items.map((i) => [i.id, plain(i.last_value)])));
      } catch (e: any) {
        setErr(e?.message ?? 'Failed to load');
      } finally {
        setLoading(false);
      }
    })();
  }, [id, tid]);

  // group items into sections, preserving first-seen order by display_order
  const sections = useMemo(() => {
    const items = [...(tpl?.items ?? [])].sort((a, b) => a.display_order - b.display_order);
    const order: string[] = [];
    const map: Record<string, ReadingItemOut[]> = {};
    for (const it of items) {
      const sec = sectionOf(it);
      if (!map[sec]) { map[sec] = []; order.push(sec); }
      map[sec].push(it);
    }
    return order.map((label) => ({ label, items: map[label]! }));
  }, [tpl]);

  const submit = async () => {
    if (!tpl || !id || !tid) return;
    setBusy(true);
    setErr(null);
    try {
      const entries = tpl.items
        .filter((i) => (vals[i.id] ?? '').trim() !== '')
        .map((i) => ({
          template_item_id: i.id,
          value: Number(vals[i.id]),
          ...(needsStart(i) && (starts[i.id] ?? '').trim() ? { start: Number(starts[i.id]) } : {}),
        }));
      if (entries.length === 0) { setErr('Enter at least one reading.'); setBusy(false); return; }
      const warn = captureWarnings(tpl.items, vals);
      if (warn && typeof window !== 'undefined' && !window.confirm(warn)) { setBusy(false); return; }
      await api.admin.submitReadingLog(id, tid, { taken_at: istLocalToIso(takenAt), reader: reader.trim() || null, entries });
      router.replace(`/society/${id}/electricity` as never);
    } catch (e: any) {
      setErr(e?.message ?? 'Failed to submit');
      setBusy(false);
    }
  };

  if (!loading && tpl?.attrs?.form === 'power_failure')
    return <PowerFailureForm id={id ?? ''} tid={tid ?? ''} society={society} tpl={tpl} />;
  if (!loading && tpl?.attrs?.form === 'diesel_receipt')
    return <DieselReceiptForm id={id ?? ''} tid={tid ?? ''} society={society} tpl={tpl} />;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Electricity', href: `/society/${id}/electricity` }, { label: tpl?.name ?? 'Reading' }]} />
      <ElectricityTabs id={id ?? ''} active="form" activeTid={tid} />
      <Text style={styles.h1}>{tpl?.name ?? 'Reading'}</Text>
      {tpl?.description ? <Text style={styles.sub}>{tpl.description}</Text> : null}

      {err && <ErrorText>{err}</ErrorText>}
      {loading && <ActivityIndicator style={{ marginTop: spacing(2) }} color={colors.accent} />}

      {!loading && tpl && (
        <>
          <Card>
            <View style={styles.metaRow}>
              <View style={{ flex: 1.4 }}><DateTimeField label="Taken at" value={takenAt} onChange={setTakenAt} /></View>
              <View style={{ flex: 1 }}><Field label="Reader" value={reader} onChangeText={setReader} placeholder="e.g. MEP-1 / Electrician" /></View>
            </View>
          </Card>

          {sections.map((sec) => (
            <Card key={sec.label}>
              <Text style={styles.cardH}>{sec.label}</Text>
              {sec.items.map((it) => (
                <CaptureRow key={it.id} it={it} curStr={vals[it.id] ?? ''} startStr={starts[it.id] ?? ''}
                  onChangeVal={(t) => setVals((v) => ({ ...v, [it.id]: t }))}
                  onChangeStart={(t) => setStarts((v) => ({ ...v, [it.id]: t }))} />
              ))}
            </Card>
          ))}

          <View style={styles.submitRow}>
            <Button title="Submit reading" onPress={submit} loading={busy} />
          </View>
        </>
      )}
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
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  rowName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  rowSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  delta: { color: colors.positive, fontSize: 12, fontWeight: '600' },
  deltaBad: { color: colors.negative },
  inputWrap: { width: 130 },
  submitRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(1) },
});
