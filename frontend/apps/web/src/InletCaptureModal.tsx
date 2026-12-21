import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { InletSupplier, ReadingTemplateDetail } from '@rwa/api';

import { api } from './api';
import { Button, Card, DateTimeField, ErrorText, Field } from './components';
import { nowIST, istLocalToIso } from './datetime';
import { pickImages } from './pickImages';
import { colors, radius, spacing } from './theme';

const toIso = istLocalToIso;
const fmt = (s: string | null) => (s == null ? '—' : Number(s).toLocaleString());

type Photo = { key: string; preview: string };
type ItemState = { end: string; tds: string; ph: string; tanker_no: string; supplier: string; recvStart: string; recvEnd: string; photos: Photo[] };
const EMPTY: ItemState = { end: '', tds: '', ph: '', tanker_no: '', supplier: '', recvStart: '', recvEnd: '', photos: [] };

function winOk(s: string): boolean { return s.trim() === '' || /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s.trim()); }

/**
 * Popup capture of an inlet round (meter reading / tanker delivery) with evidence photos,
 * supplier chips, TDS/pH and the long-fill receiving window. On submit it saves and calls
 * onSaved (so the records list refreshes) then closes — no page navigation.
 */
export function InletCaptureModal({ id, tid, title, source, onClose, onSaved }: {
  id: string; tid: string; title?: string; source?: string; onClose: () => void; onSaved: () => void;
}) {
  const [tpl, setTpl] = useState<ReadingTemplateDetail | null>(null);
  const [st, setSt] = useState<Record<string, ItemState>>({});
  const [takenAt, setTakenAt] = useState(nowIST());
  const [reader, setReader] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const suppliers: InletSupplier[] = (tpl?.attrs?.suppliers as InletSupplier[]) ?? [];
  // When launched for a specific source (Manjeera / Borewell / Tanker), capture only that meter.
  const items = (tpl?.items ?? []).filter(
    (i) => !source || String(i.attrs?.source_type ?? '').toLowerCase() === source.toLowerCase());

  useEffect(() => {
    if (!id || !tid) return;
    api.admin.getReadingTemplate(id, tid)
      .then((t) => { setTpl(t); setSt(Object.fromEntries(t.items.map((i) => [i.id, { ...EMPTY }]))); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id, tid]);

  const upd = (iid: string, patch: Partial<ItemState>) =>
    setSt((s) => ({ ...s, [iid]: { ...(s[iid] ?? EMPTY), ...patch } }));

  const addPhotos = async (iid: string, camera: boolean) => {
    if (!id) return;
    const files = await pickImages({ camera });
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
    for (const i of items) {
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
      onSaved();
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : 'Submit failed'); } finally { setBusy(false); }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Card style={styles.modal}>
          <Text style={styles.title}>{title ? `Record · ${title}` : tpl?.name ? `Record · ${tpl.name}` : 'Record inlet'}</Text>
          {!tpl ? (
            <ActivityIndicator color={colors.accent} style={{ marginVertical: spacing(4) }} />
          ) : (
            <>
              <View style={styles.metaRow}>
                <View style={{ flex: 1.4 }}><DateTimeField label="Taken at" value={takenAt} onChange={setTakenAt} /></View>
                <View style={{ flex: 1 }}><Field label="Recorded by" value={reader} onChangeText={setReader} placeholder="e.g. FM" /></View>
              </View>
              <ScrollView style={styles.scroll}>
                {items.map((i) => {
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
                          <>
                            <Pressable onPress={() => addPhotos(i.id, true)} style={styles.addPhoto} nativeID={`add-photo-cam-${i.id}`}>
                              <Text style={styles.addPhotoGlyph}>📷</Text>
                              <Text style={styles.addPhotoText}>Camera</Text>
                            </Pressable>
                            <Pressable onPress={() => addPhotos(i.id, false)} style={styles.addPhoto} nativeID={`add-photo-gal-${i.id}`}>
                              <Text style={styles.addPhotoGlyph}>🖼</Text>
                              <Text style={styles.addPhotoText}>Gallery</Text>
                            </Pressable>
                          </>
                        )}
                      </View>
                    </Card>
                  );
                })}
              </ScrollView>
            </>
          )}
          <ErrorText>{error}</ErrorText>
          <View style={styles.actions}>
            <Button title="Cancel" variant="ghost" onPress={onClose} nativeID="inlet-cancel" />
            <Button title="Submit" onPress={submit} loading={busy} nativeID="submit-inlet" />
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
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing(1), marginTop: spacing(2) },
});
