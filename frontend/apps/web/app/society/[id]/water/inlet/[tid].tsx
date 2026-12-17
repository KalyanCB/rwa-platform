import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { InletSupplier, ReadingTemplateDetail, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { Button, Card, ErrorText, Field } from '../../../../../src/components';
import { colors, radius, spacing } from '../../../../../src/theme';
import { nowIST, istLocalToIso } from '../../../../../src/datetime';

// taken-at field is IST wall-clock (India app): default = now in IST, submit = IST → UTC
const nowLocal = nowIST;
const toIso = istLocalToIso;
const fmt = (s: string | null) => (s == null ? '—' : Number(s).toLocaleString());

type Photo = { key: string; preview: string };
type ItemState = { end: string; tds: string; ph: string; tanker_no: string; supplier: string; recvStart: string; recvEnd: string; photos: Photo[] };
const EMPTY: ItemState = { end: '', tds: '', ph: '', tanker_no: '', supplier: '', recvStart: '', recvEnd: '', photos: [] };

// picker value "YYYY-MM-DDTHH:MM" (IST) valid? blank → ok; bad → false
function winOk(s: string): boolean { return s.trim() === '' || /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s.trim()); }

// Native date+time picker (web). India-only → value is IST wall-clock.
function DateTimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={styles.subLabel}>{label}</Text>
      {React.createElement('input', {
        type: 'datetime-local',
        value,
        onChange: (e: { target: { value: string } }) => onChange(e.target.value),
        style: { height: 38, background: colors.inputBg, color: colors.textPrimary, border: `1px solid ${colors.border}`, borderRadius: 4, padding: '0 10px', fontSize: 14, width: '100%', boxSizing: 'border-box', colorScheme: 'dark' },
      })}
    </View>
  );
}

// Web-only file picker → returns the chosen File(s).
function pickFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    if (Platform.OS !== 'web') return resolve([]);
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    // No `capture` attr: mobile then offers both the camera AND the gallery/files
    // ("Take Photo" / "Photo Library" / "Choose File"), instead of forcing the camera.
    input.multiple = true;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.click();
  });
}

export default function InletCaptureScreen() {
  const router = useRouter();
  const { id, tid } = useLocalSearchParams<{ id: string; tid: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tpl, setTpl] = useState<ReadingTemplateDetail | null>(null);
  const [st, setSt] = useState<Record<string, ItemState>>({});
  const [takenAt, setTakenAt] = useState(nowLocal());
  const [reader, setReader] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const suppliers: InletSupplier[] = (tpl?.attrs?.suppliers as InletSupplier[]) ?? [];

  useEffect(() => {
    if (!id || !tid) return;
    Promise.all([api.admin.getSociety(id), api.admin.getReadingTemplate(id, tid)])
      .then(([soc, t]) => {
        setSociety(soc); setTpl(t);
        setSt(Object.fromEntries(t.items.map((i) => [i.id, { ...EMPTY }])));
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id, tid]);

  const upd = (iid: string, patch: Partial<ItemState>) =>
    setSt((s) => ({ ...s, [iid]: { ...(s[iid] ?? EMPTY), ...patch } }));

  const addPhotos = async (iid: string) => {
    if (!id) return;
    const files = await pickFiles();
    if (!files.length) return;
    setError(null);
    try {
      const cur = st[iid]?.photos ?? [];
      const room = Math.max(0, 3 - cur.length);
      const added: Photo[] = [];
      for (const f of files.slice(0, room)) {
        const { key } = await api.admin.uploadReadingPhoto(id, f);
        added.push({ key, preview: URL.createObjectURL(f) });
      }
      upd(iid, { photos: [...cur, ...added] });
    } catch (e) { setError(e instanceof Error ? e.message : 'Upload failed'); }
  };

  const addSupplier = async () => {
    if (!id || !tid) return;
    const name = (typeof window !== 'undefined' ? window.prompt('New supplier name') : '')?.trim();
    if (!name) return;
    try {
      const t = await api.admin.addReadingSupplier(id, tid, name);
      setTpl((p) => (p ? { ...p, attrs: t.attrs } : p));
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not add supplier'); }
  };

  const submit = async () => {
    if (!id || !tid || !tpl) return;
    const entries = [];
    for (const i of tpl.items) {
      const s = st[i.id];
      if (!s || !s.end.trim()) continue;  // only captured items
      const isTanker = i.attrs?.source_type === 'tanker';
      if (s.photos.length < 1) return setError(`${i.subject_label}: add at least 1 evidence photo`);
      if (isTanker && (!s.supplier || !s.tds.trim() || !s.ph.trim()))
        return setError(`${i.subject_label}: supplier, TDS and pH are required for tanker deliveries`);
      const attrs: Record<string, unknown> = {};
      if (isTanker) {
        attrs.supplier = s.supplier; attrs.tds = Number(s.tds); attrs.ph = Number(s.ph);
        if (s.tanker_no.trim()) attrs.tanker_no = s.tanker_no.trim();
      }
      if (!winOk(s.recvStart) || !winOk(s.recvEnd))
        return setError(`${i.subject_label}: use "YYYY-MM-DD HH:MM" for the receiving times`);
      if ((s.recvStart.trim() && !s.recvEnd.trim()) || (s.recvEnd.trim() && !s.recvStart.trim()))
        return setError(`${i.subject_label}: enter both a start and an end time (or leave both blank)`);
      if (s.recvStart.trim() && s.recvEnd.trim()) {
        if (toIso(s.recvEnd) <= toIso(s.recvStart))
          return setError(`${i.subject_label}: receiving end must be after start`);
        attrs.recv_start = toIso(s.recvStart); attrs.recv_end = toIso(s.recvEnd);
      }
      entries.push({ template_item_id: i.id, value: Number(s.end), photos: s.photos.map((p) => p.key), attrs });
    }
    if (!entries.length) return setError('Enter at least one end reading');
    setBusy(true); setError(null);
    try {
      await api.admin.submitReadingLog(id, tid, { taken_at: toIso(takenAt), reader: reader.trim() || null, entries });
      router.replace(`/society/${id}/water/inlets`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Submit failed'); } finally { setBusy(false); }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Water', href: `/society/${id}/water` },
        { label: 'Inlets', href: `/society/${id}/water/inlets` }, { label: tpl?.name ?? '…' },
      ]} />
      {!tpl ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <>
          <Text style={styles.title}>Record · {tpl.name}</Text>
          <Card style={{ marginBottom: spacing(1.5) }}>
            <View style={styles.metaRow}>
              <View style={{ flex: 1.4 }}><Field label="Taken at" value={takenAt} onChangeText={setTakenAt} placeholder="YYYY-MM-DD HH:MM" /></View>
              <View style={{ flex: 1 }}><Field label="Recorded by" value={reader} onChangeText={setReader} placeholder="e.g. FM" /></View>
            </View>
          </Card>
          <ErrorText>{error}</ErrorText>

          {tpl.items.map((i) => {
            const s = st[i.id]; if (!s) return null;
            const isTanker = i.attrs?.source_type === 'tanker';
            return (
              <Card key={i.id} style={styles.itemCard}>
                <View style={styles.itemHead}>
                  <Text style={styles.itemName}>{i.subject_label}</Text>
                  {i.attrs?.source_type ? <Text style={styles.srcBadge}>{String(i.attrs.source_type)}</Text> : null}
                </View>
                <View style={styles.readRow}>
                  <View style={styles.startBox}>
                    <Text style={styles.startLabel}>Previous (start)</Text>
                    <Text style={styles.startVal}>{fmt(i.last_value)} <Text style={styles.unit}>{i.unit}</Text></Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Field label={`End reading (${i.unit})`} value={s.end} onChangeText={(t) => upd(i.id, { end: t })} keyboardType="numeric" placeholder="meter now" />
                  </View>
                </View>

                <Text style={styles.subLabel}>Receiving window — long fills (optional)</Text>
                <View style={styles.qualityRow}>
                  <DateTimeField label="Started" value={s.recvStart} onChange={(t) => upd(i.id, { recvStart: t })} />
                  <DateTimeField label="Stopped" value={s.recvEnd} onChange={(t) => upd(i.id, { recvEnd: t })} />
                </View>
                <Text style={styles.windowHint}>If the supply ran over a span (Manjeera line or a slow tanker), pick when it started and stopped — the volume spreads across those hours instead of one. Leave blank for an instant delivery.</Text>

                {isTanker && (
                  <>
                    <Text style={styles.subLabel}>Supplier</Text>
                    <View style={styles.chips}>
                      {suppliers.filter((sup) => sup.active !== false).map((sup) => (
                        <Pressable key={sup.id} onPress={() => upd(i.id, { supplier: sup.name })}
                          style={[styles.chip, s.supplier === sup.name && styles.chipActive]}>
                          <Text style={[styles.chipText, s.supplier === sup.name && styles.chipTextActive]}>{sup.name}</Text>
                        </Pressable>
                      ))}
                      <Pressable onPress={addSupplier} style={[styles.chip, styles.chipAdd]}>
                        <Text style={styles.chipAddText}>+ Add</Text>
                      </Pressable>
                    </View>
                    <View style={styles.qualityRow}>
                      <View style={{ flex: 1 }}><Field label="TDS (ppm)" value={s.tds} onChangeText={(t) => upd(i.id, { tds: t })} keyboardType="numeric" placeholder="e.g. 180" /></View>
                      <View style={{ flex: 1 }}><Field label="pH" value={s.ph} onChangeText={(t) => upd(i.id, { ph: t })} keyboardType="numeric" placeholder="e.g. 7.2" /></View>
                      <View style={{ flex: 1.2 }}><Field label="Tanker no." value={s.tanker_no} onChangeText={(t) => upd(i.id, { tanker_no: t })} placeholder="optional" /></View>
                    </View>
                  </>
                )}

                <Text style={styles.subLabel}>Evidence photos (1–3, required)</Text>
                <View style={styles.photos}>
                  {s.photos.map((p, idx) => (
                    <View key={p.key} style={styles.thumbWrap}>
                      <Image source={{ uri: p.preview }} style={styles.thumb} />
                      <Pressable onPress={() => upd(i.id, { photos: s.photos.filter((_, j) => j !== idx) })} style={styles.thumbX}>
                        <Text style={styles.thumbXText}>×</Text>
                      </Pressable>
                    </View>
                  ))}
                  {s.photos.length < 3 && (
                    <Pressable onPress={() => addPhotos(i.id)} style={styles.addPhoto} nativeID={`add-photo-${i.id}`}>
                      <Text style={styles.addPhotoGlyph}>＋</Text>
                      <Text style={styles.addPhotoText}>Add</Text>
                    </Pressable>
                  )}
                </View>
              </Card>
            );
          })}

          <View style={styles.submitRow}>
            <Button title="Submit" onPress={submit} loading={busy} nativeID="submit-inlet" />
          </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 760, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '700', marginBottom: spacing(1.5) },
  metaRow: { flexDirection: 'row', gap: spacing(1.5) },
  itemCard: { marginBottom: spacing(1.5), gap: spacing(1) },
  itemHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  itemName: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  srcBadge: { color: colors.accent, backgroundColor: colors.panelElevated, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', paddingHorizontal: spacing(1), paddingVertical: 2, borderRadius: radius.sm, letterSpacing: 0.5 },
  readRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing(1.5) },
  startBox: { flex: 1, backgroundColor: colors.panelElevated, borderRadius: radius.sm, padding: spacing(1.25) },
  startLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  startVal: { color: colors.textPrimary, fontSize: 18, fontWeight: '700', marginTop: 2 },
  unit: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  subLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: spacing(0.5) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  chip: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.textSecondary, fontSize: 13 },
  chipTextActive: { color: '#fff', fontWeight: '700' },
  chipAdd: { borderStyle: 'dashed' },
  chipAddText: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  qualityRow: { flexDirection: 'row', gap: spacing(1) },
  windowHint: { color: colors.textMuted, fontSize: 11, marginTop: 2, fontStyle: 'italic' },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1) },
  thumbWrap: { position: 'relative' },
  thumb: { width: 72, height: 72, borderRadius: radius.sm, backgroundColor: colors.panelElevated },
  thumbX: { position: 'absolute', top: -6, right: -6, backgroundColor: colors.negative, borderRadius: 10, width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  thumbXText: { color: '#fff', fontSize: 14, fontWeight: '700', lineHeight: 16 },
  addPhoto: { width: 72, height: 72, borderRadius: radius.sm, borderColor: colors.border, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  addPhotoGlyph: { color: colors.accent, fontSize: 22, fontWeight: '700' },
  addPhotoText: { color: colors.textMuted, fontSize: 11 },
  submitRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(2) },
});
