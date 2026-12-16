import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistTemplateDetail, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { Button, Card, ErrorText, Field } from '../../../../../src/components';
import { istLocalToIso, nowIST } from '../../../../../src/datetime';
import { useAuthStore } from '../../../../../src/store';
import { colors, radius, spacing } from '../../../../../src/theme';

type Photo = { key: string; preview: string };
type TaskState = { status: string; checked: boolean; remarks: string; photos: Photo[] };
const EMPTY: TaskState = { status: 'not_started', checked: false, remarks: '', photos: [] };
const STATUSES: { key: string; label: string }[] = [
  { key: 'not_started', label: 'Not started' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'completed', label: 'Completed' },
];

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

export default function FillChecklist() {
  const router = useRouter();
  const { id, tid, cluster_id, sub_cluster_id, section_id, loc } = useLocalSearchParams<{
    id: string; tid: string; cluster_id?: string; sub_cluster_id?: string; section_id?: string; loc?: string;
  }>();
  const me = useAuthStore((s) => s.me);

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tpl, setTpl] = useState<ChecklistTemplateDetail | null>(null);
  const [st, setSt] = useState<Record<string, TaskState>>({});
  const [takenAt, setTakenAt] = useState(nowIST());
  const [performer, setPerformer] = useState('');
  const [workers, setWorkers] = useState('');
  const [timeIn, setTimeIn] = useState('');
  const [timeOut, setTimeOut] = useState('');
  const [notes, setNotes] = useState('');
  const [roundPhotos, setRoundPhotos] = useState<Photo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id || !tid) return;
    Promise.all([api.admin.getSociety(id), api.admin.getChecklistTemplate(id, tid)])
      .then(([soc, t]) => {
        setSociety(soc); setTpl(t);
        const init: Record<string, TaskState> = {};
        t.sections
          .filter((s) => !section_id || s.id === section_id)
          .forEach((s) => s.tasks.forEach((tk) => { init[tk.id] = { ...EMPTY }; }));
        setSt(init);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id, tid]);

  useEffect(() => { if (me?.name) setPerformer(me.name); }, [me?.name]);

  const upd = (taskId: string, patch: Partial<TaskState>) =>
    setSt((s) => ({ ...s, [taskId]: { ...(s[taskId] ?? EMPTY), ...patch } }));

  const uploadMany = async (existing: Photo[]): Promise<Photo[]> => {
    const files = await pickFiles();
    if (!files.length) return existing;
    const room = Math.max(0, 4 - existing.length);
    const added: Photo[] = [];
    for (const f of files.slice(0, room)) {
      const { key } = await api.admin.uploadReadingPhoto(id!, f);
      added.push({ key, preview: URL.createObjectURL(f) });
    }
    return [...existing, ...added];
  };

  const addPhotos = async (taskId: string) => {
    if (!id) return;
    setError(null);
    try { upd(taskId, { photos: await uploadMany(st[taskId]?.photos ?? []) }); }
    catch (e) { setError(e instanceof Error ? e.message : 'Upload failed'); }
  };

  const addRoundPhotos = async () => {
    if (!id) return;
    setError(null);
    try { setRoundPhotos(await uploadMany(roundPhotos)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Upload failed'); }
  };

  const submit = async () => {
    if (!id || !tid || !tpl) return;
    setBusy(true); setError(null);
    try {
      const entries = Object.entries(st).map(([task_id, s]) => ({
        task_id,
        status: s.status,
        checked: s.checked || s.status === 'completed',
        remarks: s.remarks.trim() || null,
        photos: s.photos.map((p) => p.key),
      }));
      const w = parseInt(workers, 10);
      const sub = await api.admin.submitChecklist(id, tid, {
        performed_at: istLocalToIso(takenAt),
        performer: performer.trim() || null,
        cluster_id: (cluster_id as string) || null,
        sub_cluster_id: (sub_cluster_id as string) || null,
        location_label: (loc as string) || null,
        workers_attended: Number.isFinite(w) ? w : null,
        time_in: timeIn.trim() ? istLocalToIso(timeIn) : null,
        time_out: timeOut.trim() ? istLocalToIso(timeOut) : null,
        notes: notes.trim() || null,
        photos: roundPhotos.map((p) => p.key),
        entries,
      });
      router.replace(`/society/${id}/softservices/submission/${sub.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Submit failed');
    } finally { setBusy(false); }
  };

  if (!tpl) {
    return (
      <View style={styles.container}>
        <ErrorText>{error}</ErrorText>
        {!error && <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />}
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services', href: `/society/${id}/softservices` }, { label: tpl.name },
      ]} />
      <Text style={styles.title}>{tpl.name}</Text>
      {loc ? <View style={styles.locBanner}><Text style={styles.locTx}>📍 {loc}</Text></View> : null}
      <Text style={styles.subtitle}>Run the round, then FM/AFM verifies it.</Text>
      <ErrorText>{error}</ErrorText>

      <Card style={{ marginBottom: spacing(2) }}>
        <View style={styles.metaRow}>
          <View style={{ flex: 1.4 }}><Field label="Performed at" value={takenAt} onChangeText={setTakenAt} placeholder="YYYY-MM-DD HH:MM" /></View>
          <View style={{ flex: 1 }}><Field label="Performer" value={performer} onChangeText={setPerformer} placeholder="e.g. HK Supervisor" /></View>
        </View>
        <View style={styles.metaRow}>
          <View style={{ flex: 1 }}><Field label="Workers attended" value={workers} onChangeText={setWorkers} placeholder="e.g. 3" keyboardType="number-pad" /></View>
          <View style={{ flex: 1 }}><Field label="Time in" value={timeIn} onChangeText={setTimeIn} placeholder="YYYY-MM-DD HH:MM" /></View>
          <View style={{ flex: 1 }}><Field label="Time out" value={timeOut} onChangeText={setTimeOut} placeholder="YYYY-MM-DD HH:MM" /></View>
        </View>
      </Card>

      {tpl.sections.filter((sec) => !section_id || sec.id === section_id).map((sec) => (
        <View key={sec.id} style={{ marginBottom: spacing(2) }}>
          <Text style={styles.secName}>{sec.name}</Text>
          {sec.tasks.length === 0 && <Text style={styles.muted}>No tasks.</Text>}
          {sec.tasks.map((tk) => {
            const s = st[tk.id] ?? EMPTY;
            return (
              <Card key={tk.id} style={styles.taskCard}>
                <Text style={styles.taskText}>{tk.text}{tk.requires_photo ? '  📷' : ''}</Text>
                <View style={styles.segRow}>
                  {STATUSES.map((opt) => {
                    const on = s.status === opt.key;
                    return (
                      <Pressable key={opt.key} onPress={() => upd(tk.id, { status: opt.key })}
                        style={[styles.seg, on && styles.segOn]}>
                        <Text style={[styles.segTx, on && styles.segTxOn]}>{opt.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <View style={styles.chkRow}>
                  <Pressable onPress={() => upd(tk.id, { checked: !s.checked })} style={styles.chkBox}>
                    <View style={[styles.box, s.checked && styles.boxOn]}>{s.checked && <Text style={styles.tick}>✓</Text>}</View>
                    <Text style={styles.chkLabel}>Checked / verified on floor</Text>
                  </Pressable>
                </View>
                <Field label="Remarks" value={s.remarks} onChangeText={(t) => upd(tk.id, { remarks: t })} placeholder="Optional note" />
                <View style={styles.photoRow}>
                  {s.photos.map((p) => (
                    <View key={p.key} style={styles.thumb}><Text style={styles.thumbTx}>📷</Text></View>
                  ))}
                  {s.photos.length < 4 && (
                    <Pressable onPress={() => addPhotos(tk.id)} style={styles.addPhoto}>
                      <Text style={styles.addPhotoTx}>{s.photos.length ? '+ Photo' : '📷 Add photo'}</Text>
                    </Pressable>
                  )}
                </View>
              </Card>
            );
          })}
        </View>
      ))}

      <Card style={{ marginBottom: spacing(2) }}>
        <Text style={styles.roundHead}>Round remarks & attachments</Text>
        <Field label="Remarks (optional)" value={notes} onChangeText={setNotes} placeholder="Observations for the whole round — anything to flag for FM/AFM" multiline />
        <Text style={styles.photoLabel}>Attachments</Text>
        <View style={styles.photoRow}>
          {roundPhotos.map((p) => (
            <View key={p.key} style={styles.thumb}><Text style={styles.thumbTx}>📷</Text></View>
          ))}
          {roundPhotos.length < 4 && (
            <Pressable onPress={addRoundPhotos} style={styles.addPhoto}>
              <Text style={styles.addPhotoTx}>{roundPhotos.length ? '+ Photo' : '📷 Camera / gallery'}</Text>
            </Pressable>
          )}
        </View>
      </Card>

      <Button title={busy ? 'Submitting…' : 'Submit checklist'} onPress={submit} loading={busy} disabled={busy} />
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1) },
  locBanner: { backgroundColor: colors.panelElevated, borderRadius: radius.sm, paddingVertical: spacing(1), paddingHorizontal: spacing(1.5), marginTop: spacing(1), alignSelf: 'flex-start' },
  locTx: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  roundHead: { color: colors.textPrimary, fontSize: 14, fontWeight: '700', marginBottom: spacing(1) },
  photoLabel: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(1), marginBottom: spacing(0.5) },
  metaRow: { flexDirection: 'row', gap: spacing(1.5) },
  secName: { color: colors.accent, fontSize: 15, fontWeight: '800', marginBottom: spacing(1), textTransform: 'uppercase', letterSpacing: 0.5 },
  muted: { color: colors.textMuted, fontSize: 13 },
  taskCard: { marginBottom: spacing(1.5) },
  taskText: { color: colors.textPrimary, fontSize: 15, fontWeight: '600', marginBottom: spacing(1.25) },
  segRow: { flexDirection: 'row', gap: spacing(0.75), marginBottom: spacing(1.25) },
  seg: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingVertical: spacing(1), alignItems: 'center' },
  segOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  segTx: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  segTxOn: { color: '#0b1016', fontWeight: '800' },
  chkRow: { marginBottom: spacing(1) },
  chkBox: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  box: { width: 22, height: 22, borderRadius: 5, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.positive, borderColor: colors.positive },
  tick: { color: '#0b1016', fontSize: 14, fontWeight: '900' },
  chkLabel: { color: colors.textSecondary, fontSize: 13 },
  photoRow: { flexDirection: 'row', gap: spacing(1), flexWrap: 'wrap', marginTop: spacing(0.5) },
  thumb: { width: 44, height: 44, borderRadius: radius.sm, backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  thumbTx: { fontSize: 18 },
  addPhoto: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1.5), height: 44, justifyContent: 'center' },
  addPhotoTx: { color: colors.accent, fontSize: 13, fontWeight: '600' },
});
