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

type BlockState = { status: 'normal' | 'activated'; floor: string; flat: string };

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
        setSt(Object.fromEntries(detail.items.map((i) => [i.id, { status: 'normal', floor: '', flat: '' } as BlockState])));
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
        const note = on
          ? `Floor ${b.floor.trim() || '?'}, Flat ${b.flat.trim() || '?'}`
          : null;
        return { template_item_id: i.id, value: on ? 1 : 0, notes: note };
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
                    <View style={styles.whereRow}>
                      <View style={{ flex: 1 }}><Field label="Floor" value={b?.floor ?? ''} keyboardType="numeric" placeholder="e.g. 5" onChangeText={(t) => set(it.id, { floor: t })} /></View>
                      <View style={{ flex: 1 }}><Field label="Flat no." value={b?.flat ?? ''} placeholder="e.g. 503" onChangeText={(t) => set(it.id, { flat: t })} /></View>
                    </View>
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
  submitRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(1) },
});
