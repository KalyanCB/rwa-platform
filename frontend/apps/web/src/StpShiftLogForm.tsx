import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ReadingItemOut, ReadingTemplateDetail, SocietyResponse } from '@rwa/api';

import { api } from './api';
import { Breadcrumb } from './Breadcrumb';
import { Button, Card, DateTimeField, ErrorText, Field } from './components';
import { nowIST, istLocalToIso } from './datetime';
import { StpTabs } from './StpTabs';
import { colors, radius, spacing } from './theme';

// STP operator shift log — a bespoke capture over the Readings engine. Items are tagged
// (attrs.role / attrs.group) by the seed; this form renders each role with the right control:
//   tank      → value + %/KL toggle          backwash → Done/Not done + evidence photo
//   number    → numeric field                evidence → colour evidence photo + note
//   options   → single-select chips
// Shift (Morning/Afternoon/Night) is carried on every entry's attrs + the log notes.

type Photo = { key: string; preview: string };

function pickFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    if (Platform.OS !== 'web') return resolve([]);
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.click();
  });
}

const roleOf = (it: ReadingItemOut) => String(it.attrs?.role ?? 'number');
const groupOf = (it: ReadingItemOut) => String(it.attrs?.group ?? 'Readings');

export function StpShiftLogForm({ id, tid, society, tpl }: {
  id: string; tid: string; society: SocietyResponse | null; tpl: ReadingTemplateDetail;
}) {
  const router = useRouter();
  const shifts: string[] = (tpl.attrs?.shifts as string[]) ?? ['Morning', 'Afternoon', 'Night'];

  const [shift, setShift] = useState<string>(shifts[0] ?? 'Morning');
  const [takenAt, setTakenAt] = useState(nowIST());
  const [reader, setReader] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [num, setNum] = useState<Record<string, string>>({});          // tank value / chlorine / ph / tds
  const [unit, setUnit] = useState<Record<string, '%' | 'KL'>>({});    // tank unit toggle
  const [opt, setOpt] = useState<Record<string, string>>({});          // backwash / alum selection
  const [note, setNote] = useState<Record<string, string>>({});        // colour note
  const [photos, setPhotos] = useState<Record<string, Photo[]>>({});   // backwash + colour evidence

  const groups = useMemo(() => {
    const items = [...(tpl.items ?? [])].sort((a, b) => a.display_order - b.display_order);
    const order: string[] = [];
    const map: Record<string, ReadingItemOut[]> = {};
    for (const it of items) {
      const g = groupOf(it);
      if (!map[g]) { map[g] = []; order.push(g); }
      map[g].push(it);
    }
    return order.map((label) => ({ label, items: map[label]! }));
  }, [tpl]);

  const tankUnit = (iid: string) => unit[iid] ?? '%';

  const addPhotos = async (iid: string) => {
    const files = await pickFiles();
    if (!files.length) return;
    setError(null);
    try {
      const cur = photos[iid] ?? [];
      const room = Math.max(0, 3 - cur.length);
      const added: Photo[] = [];
      for (const f of files.slice(0, room)) {
        const { key } = await api.admin.uploadReadingPhoto(id, f);
        added.push({ key, preview: URL.createObjectURL(f) });
      }
      setPhotos((p) => ({ ...p, [iid]: [...cur, ...added] }));
    } catch (e) { setError(e instanceof Error ? e.message : 'Upload failed'); }
  };
  const dropPhoto = (iid: string, idx: number) =>
    setPhotos((p) => ({ ...p, [iid]: (p[iid] ?? []).filter((_, j) => j !== idx) }));

  const submit = async () => {
    const entries: Array<{ template_item_id: string; value: number | null; notes?: string | null; photos?: string[]; attrs?: Record<string, unknown> }> = [];
    const base = { shift };
    let finalTankTouched = false;

    for (const it of tpl.items) {
      const role = roleOf(it);
      if (role === 'tank') {
        const v = (num[it.id] ?? '').trim();
        if (v === '') continue;
        entries.push({ template_item_id: it.id, value: Number(v), attrs: { ...base, unit: tankUnit(it.id) } });
      } else if (role === 'backwash') {
        const s = opt[it.id];
        if (!s) continue;
        if (s === 'Done' && (photos[it.id]?.length ?? 0) < 1)
          return setError(`${it.label}: add an evidence photo when backwash is Done`);
        entries.push({ template_item_id: it.id, value: s === 'Done' ? 1 : 0, notes: s, photos: (photos[it.id] ?? []).map((p) => p.key), attrs: base });
      } else if (role === 'options') {
        const s = opt[it.id];
        if (!s) continue;
        finalTankTouched = true;
        entries.push({ template_item_id: it.id, value: s === 'Yes' ? 1 : 0, notes: s, attrs: base });
      } else if (role === 'evidence') {
        // colour evidence — handled after the loop so we can enforce it with final-tank readings
        continue;
      } else { // number
        const v = (num[it.id] ?? '').trim();
        if (v === '') continue;
        finalTankTouched = true;
        entries.push({ template_item_id: it.id, value: Number(v), attrs: base });
      }
    }

    const colour = tpl.items.find((i) => roleOf(i) === 'evidence');
    if (colour) {
      const pics = photos[colour.id] ?? [];
      const cnote = (note[colour.id] ?? '').trim();
      if (finalTankTouched && pics.length < 1)
        return setError('Add a final-tank colour evidence photo with the final-tank readings');
      if (pics.length || cnote)
        entries.push({ template_item_id: colour.id, value: null, notes: cnote || null, photos: pics.map((p) => p.key), attrs: base });
    }

    if (!entries.length) return setError('Enter at least one reading for this shift');
    setBusy(true); setError(null);
    try {
      await api.admin.submitReadingLog(id, tid, {
        taken_at: istLocalToIso(takenAt), reader: reader.trim() || null,
        notes: `Shift: ${shift}`, entries,
      });
      router.replace(`/society/${id}/stp` as never);
    } catch (e) { setError(e instanceof Error ? e.message : 'Submit failed'); setBusy(false); }
  };

  const Chips = ({ options, value, onSelect }: { options: string[]; value?: string; onSelect: (v: string) => void }) => (
    <View style={styles.chips}>
      {options.map((o) => (
        <Pressable key={o} onPress={() => onSelect(o)} style={[styles.chip, value === o && styles.chipOn]}>
          <Text style={[styles.chipTx, value === o && styles.chipTxOn]}>{o}</Text>
        </Pressable>
      ))}
    </View>
  );

  const PhotoStrip = ({ iid, label }: { iid: string; label: string }) => {
    const pics = photos[iid] ?? [];
    return (
      <>
        <Text style={styles.subLabel}>{label}</Text>
        <View style={styles.photos}>
          {pics.map((p, idx) => (
            <View key={p.key} style={styles.thumbWrap}>
              <Image source={{ uri: p.preview }} style={styles.thumb} />
              <Pressable onPress={() => dropPhoto(iid, idx)} style={styles.thumbX}><Text style={styles.thumbXTx}>×</Text></Pressable>
            </View>
          ))}
          {pics.length < 3 && (
            <Pressable onPress={() => addPhotos(iid)} style={styles.addPhoto}>
              <Text style={styles.addGlyph}>＋</Text><Text style={styles.addTx}>Add</Text>
            </Pressable>
          )}
        </View>
      </>
    );
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'STP', href: `/society/${id}/stp` }, { label: tpl.name }]} />
      <StpTabs id={id} active="form" activeTid={tid} />
      <Text style={styles.h1}>{tpl.name}</Text>
      {tpl.description ? <Text style={styles.sub}>{tpl.description}</Text> : null}
      <ErrorText>{error}</ErrorText>

      <Card>
        <Text style={styles.subLabel}>Shift</Text>
        <Chips options={shifts} value={shift} onSelect={setShift} />
        <View style={[styles.metaRow, { marginTop: spacing(1) }]}>
          <View style={{ flex: 1.4 }}><DateTimeField label="Taken at" value={takenAt} onChange={setTakenAt} /></View>
          <View style={{ flex: 1 }}><Field label="Operator" value={reader} onChangeText={setReader} placeholder="e.g. STP-1 / MEP" /></View>
        </View>
      </Card>

      {groups.map((g) => (
        <Card key={g.label}>
          <Text style={styles.cardH}>{g.label}</Text>
          {g.items.map((it) => {
            const role = roleOf(it);
            if (role === 'tank') {
              return (
                <View key={it.id} style={styles.row}>
                  <Text style={styles.rowName}>{it.label}</Text>
                  <View style={styles.tankRight}>
                    <View style={styles.tankInput}>
                      <Field label="" value={num[it.id] ?? ''} keyboardType="numeric" placeholder="level"
                        onChangeText={(t) => setNum((v) => ({ ...v, [it.id]: t }))} />
                    </View>
                    <View style={styles.unitToggle}>
                      {(['%', 'KL'] as const).map((u) => (
                        <Pressable key={u} onPress={() => setUnit((s) => ({ ...s, [it.id]: u }))}
                          style={[styles.unitBtn, tankUnit(it.id) === u && styles.unitBtnOn]}>
                          <Text style={[styles.unitTx, tankUnit(it.id) === u && styles.unitTxOn]}>{u}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                </View>
              );
            }
            if (role === 'backwash') {
              const s = opt[it.id];
              return (
                <View key={it.id} style={styles.block}>
                  <Text style={styles.rowName}>{it.label}</Text>
                  <Chips options={['Done', 'Not done']} value={s} onSelect={(v) => setOpt((o) => ({ ...o, [it.id]: v }))} />
                  {s === 'Done' && <PhotoStrip iid={it.id} label="Evidence photo (required)" />}
                </View>
              );
            }
            if (role === 'options') {
              const options = (it.attrs?.options as string[]) ?? ['Yes', 'No'];
              return (
                <View key={it.id} style={styles.block}>
                  <Text style={styles.rowName}>{it.label}</Text>
                  <Chips options={options} value={opt[it.id]} onSelect={(v) => setOpt((o) => ({ ...o, [it.id]: v }))} />
                </View>
              );
            }
            if (role === 'evidence') {
              return (
                <View key={it.id} style={styles.block}>
                  <Text style={styles.rowName}>{it.label}</Text>
                  <Field label="" value={note[it.id] ?? ''} placeholder="colour / clarity note (e.g. clear, slightly turbid)"
                    onChangeText={(t) => setNote((n) => ({ ...n, [it.id]: t }))} />
                  <PhotoStrip iid={it.id} label="Colour evidence photo" />
                </View>
              );
            }
            // number
            return (
              <View key={it.id} style={styles.row}>
                <Text style={styles.rowName}>{it.label}</Text>
                <View style={styles.numInput}>
                  <Field label="" value={num[it.id] ?? ''} keyboardType="numeric" placeholder={it.unit || 'value'}
                    onChangeText={(t) => setNum((v) => ({ ...v, [it.id]: t }))} />
                  {it.unit ? <Text style={styles.unitHint}>{it.unit}</Text> : null}
                </View>
              </View>
            );
          })}
        </Card>
      ))}

      <View style={styles.submitRow}>
        <Button title="Submit shift log" onPress={submit} loading={busy} />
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
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  rowName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', flex: 1 },
  block: { paddingVertical: spacing(1), borderTopWidth: 1, borderTopColor: colors.border, gap: spacing(0.75) },
  tankRight: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  tankInput: { width: 100 },
  numInput: { width: 150, flexDirection: 'row', alignItems: 'center', gap: spacing(0.75) },
  unitHint: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  unitToggle: { flexDirection: 'row', borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, overflow: 'hidden' },
  unitBtn: { paddingHorizontal: spacing(1.25), paddingVertical: 8, backgroundColor: colors.panel },
  unitBtnOn: { backgroundColor: colors.accent },
  unitTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  unitTxOn: { color: '#fff' },
  subLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  chip: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipTx: { color: colors.textSecondary, fontSize: 13 },
  chipTxOn: { color: '#fff', fontWeight: '700' },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1) },
  thumbWrap: { position: 'relative' },
  thumb: { width: 72, height: 72, borderRadius: radius.sm, backgroundColor: colors.panelElevated },
  thumbX: { position: 'absolute', top: -6, right: -6, backgroundColor: colors.negative, borderRadius: 10, width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  thumbXTx: { color: '#fff', fontSize: 14, fontWeight: '700', lineHeight: 16 },
  addPhoto: { width: 72, height: 72, borderRadius: radius.sm, borderColor: colors.border, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  addGlyph: { color: colors.accent, fontSize: 22, fontWeight: '700' },
  addTx: { color: colors.textMuted, fontSize: 11 },
  submitRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(1) },
});
