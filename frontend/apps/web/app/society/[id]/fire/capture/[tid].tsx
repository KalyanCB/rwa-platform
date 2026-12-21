import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ReadingItemOut, ReadingTemplateDetail, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { FireTabs } from '../../../../../src/FireTabs';
import { nowIST, istLocalToIso } from '../../../../../src/datetime';
import { Button, Card, DateTimeField, ErrorText, Field } from '../../../../../src/components';
import { colors, radius, spacing } from '../../../../../src/theme';

const RED = '#e5484d';
const GREEN = '#30a46c';

type AlarmType = '' | 'false_alarm' | 'sensor' | 'drill';
type Impact = '' | 'none' | 'evacuation' | 'disruption';
type BlockState = {
  status: 'normal' | 'activated';
  floor: string; flat: string;
  alarmType: AlarmType; impact: Impact; impactNote: string;
};

const ALARM_TYPES: { key: AlarmType; label: string }[] = [
  { key: 'false_alarm', label: 'False alarm' },
  { key: 'sensor', label: 'Sensor detected' },
  { key: 'drill', label: 'Drill / Test' },
];
const IMPACTS: { key: Impact; label: string }[] = [
  { key: 'none', label: 'No impact' },
  { key: 'evacuation', label: 'Evacuation' },
  { key: 'disruption', label: 'Disruption' },
];
const ALARM_LABEL: Record<string, string> = { false_alarm: 'False alarm', sensor: 'Sensor detected', drill: 'Drill / Test' };
const IMPACT_LABEL: Record<string, string> = { none: 'No impact', evacuation: 'Evacuation', disruption: 'Disruption' };

export default function FireCapture() {
  const { id, tid } = useLocalSearchParams<{ id: string; tid: string }>();
  const router = useRouter();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tpl, setTpl] = useState<ReadingTemplateDetail | null>(null);
  const [st, setSt] = useState<Record<string, BlockState>>({});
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
        // default every block to Normal; MEP flips only the exceptions
        setSt(Object.fromEntries(detail.items.map((i) => [i.id, { status: 'normal', floor: '', flat: '', alarmType: '', impact: '', impactNote: '' } as BlockState])));
      } catch (e: any) {
        setErr(e?.message ?? 'Failed to load');
      } finally {
        setLoading(false);
      }
    })();
  }, [id, tid]);

  const set = (itemId: string, patch: Partial<BlockState>) =>
    setSt((m) => ({ ...m, [itemId]: { ...m[itemId]!, ...patch } }));

  const blockName = (it: ReadingItemOut) =>
    String(it.attrs?.block_name ?? (it.label ?? '').replace(/\s*—\s*Fire Alarm\s*$/i, ''));

  const submit = async () => {
    if (!tpl || !id || !tid) return;
    setBusy(true);
    setErr(null);
    try {
      const entries = tpl.items.map((i) => {
        const b = st[i.id]!;
        const on = b.status === 'activated';
        if (!on) return { template_item_id: i.id, value: 0, notes: null, attrs: {} };
        const where = `Floor ${b.floor.trim() || '?'}, Flat ${b.flat.trim() || '?'}`;
        const parts = [where];
        if (b.alarmType) parts.push(ALARM_LABEL[b.alarmType]!);
        if (b.impact) parts.push(`Impact: ${IMPACT_LABEL[b.impact]}${b.impactNote.trim() ? ` — ${b.impactNote.trim()}` : ''}`);
        const attrs: Record<string, string> = { floor: b.floor.trim(), flat: b.flat.trim() };
        if (b.alarmType) attrs.alarm_type = b.alarmType;   // false_alarm | sensor | drill
        if (b.impact) attrs.impact = b.impact;             // none | evacuation | disruption
        if (b.impactNote.trim()) attrs.impact_note = b.impactNote.trim();
        return { template_item_id: i.id, value: 1, notes: parts.join(' · '), attrs };
      });
      await api.admin.submitReadingLog(id, tid, { taken_at: istLocalToIso(takenAt), reader: reader.trim() || null, entries });
      router.replace(`/society/${id}/fire` as never);
    } catch (e: any) {
      setErr(e?.message ?? 'Failed to submit');
      setBusy(false);
    }
  };

  const activatedCount = Object.values(st).filter((b) => b.status === 'activated').length;

  const Toggle = ({ itemId }: { itemId: string }) => {
    const cur = st[itemId]?.status ?? 'normal';
    return (
      <View style={styles.seg}>
        <Pressable onPress={() => set(itemId, { status: 'normal' })} style={[styles.segBtn, cur === 'normal' && { backgroundColor: GREEN, borderColor: GREEN }]}>
          <Text style={[styles.segTxt, cur === 'normal' && styles.segTxtOn]}>Normal</Text>
        </Pressable>
        <Pressable onPress={() => set(itemId, { status: 'activated' })} style={[styles.segBtn, cur === 'activated' && { backgroundColor: RED, borderColor: RED }]}>
          <Text style={[styles.segTxt, cur === 'activated' && styles.segTxtOn]}>Activated</Text>
        </Pressable>
      </View>
    );
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Fire', href: `/society/${id}/fire` }, { label: tpl?.name ?? 'Alarm Status' }]} />
      <FireTabs id={id ?? ''} active="form" activeTid={tid} />
      <Text style={styles.h1}>{tpl?.name ?? 'Fire Alarm Status'}</Text>
      {tpl?.description ? <Text style={styles.sub}>{tpl.description}</Text> : null}

      {err && <ErrorText>{err}</ErrorText>}
      {loading && <ActivityIndicator style={{ marginTop: spacing(2) }} color={colors.accent} />}

      {!loading && tpl && (
        <>
          <Card>
            <View style={styles.metaRow}>
              <View style={{ flex: 1.4 }}><DateTimeField label="Taken at" value={takenAt} onChange={setTakenAt} /></View>
              <View style={{ flex: 1 }}><Field label="Checked by" value={reader} onChangeText={setReader} placeholder="e.g. MEP-1 / Electrician" /></View>
            </View>
          </Card>

          <Card>
            <Text style={styles.cardH}>Block-wise status{activatedCount > 0 ? ` · ${activatedCount} activated` : ''}</Text>
            {[...tpl.items].sort((a, b) => a.display_order - b.display_order).map((it) => {
              const b = st[it.id];
              const on = b?.status === 'activated';
              return (
                <View key={it.id} style={styles.blockRow}>
                  <View style={styles.blockTop}>
                    <Text style={styles.blockName}>{blockName(it)}</Text>
                    <Toggle itemId={it.id} />
                  </View>
                  {on && (
                    <>
                      <View style={styles.whereRow}>
                        <View style={{ flex: 1 }}><Field label="Floor" value={b?.floor ?? ''} keyboardType="numeric" placeholder="e.g. 5" onChangeText={(t) => set(it.id, { floor: t })} /></View>
                        <View style={{ flex: 1 }}><Field label="Flat no." value={b?.flat ?? ''} placeholder="e.g. 503" onChangeText={(t) => set(it.id, { flat: t })} /></View>
                      </View>
                      <Text style={styles.miniLabel}>What triggered it?</Text>
                      <View style={styles.chipWrap}>
                        {ALARM_TYPES.map((a) => {
                          const sel = b?.alarmType === a.key;
                          return (
                            <Pressable key={a.key} onPress={() => set(it.id, { alarmType: sel ? '' : a.key })}
                              style={[styles.pick, sel && { backgroundColor: RED, borderColor: RED }]}>
                              <Text style={[styles.pickTx, sel && styles.pickTxOn]}>{a.label}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      <Text style={styles.miniLabel}>Impact for residents</Text>
                      <View style={styles.chipWrap}>
                        {IMPACTS.map((im) => {
                          const sel = b?.impact === im.key;
                          const c = im.key === 'none' ? GREEN : RED;
                          return (
                            <Pressable key={im.key} onPress={() => set(it.id, { impact: sel ? '' : im.key })}
                              style={[styles.pick, sel && { backgroundColor: c, borderColor: c }]}>
                              <Text style={[styles.pickTx, sel && styles.pickTxOn]}>{im.label}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      {(b?.impact === 'evacuation' || b?.impact === 'disruption') && (
                        <Field label="Impact note (optional)" value={b?.impactNote ?? ''} placeholder="e.g. 5th floor evacuated, smoke in lobby"
                          onChangeText={(t) => set(it.id, { impactNote: t })} />
                      )}
                    </>
                  )}
                </View>
              );
            })}
          </Card>

          <View style={styles.submitRow}>
            <Button title="Submit status" onPress={submit} loading={busy} />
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
  blockRow: { paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border, gap: spacing(1) },
  blockTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(1), flexWrap: 'wrap' },
  blockName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  seg: { flexDirection: 'row', borderRadius: radius.sm, overflow: 'hidden', gap: 6 },
  segBtn: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  segTxt: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  segTxtOn: { color: '#ffffff' },
  whereRow: { flexDirection: 'row', gap: spacing(1.5) },
  miniLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginTop: spacing(0.5) },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pick: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  pickTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  pickTxOn: { color: '#ffffff' },
  submitRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(1) },
});
