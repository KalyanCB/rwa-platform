import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistTemplateDetail, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { Button, Card, DateTimeField, ErrorText, Field } from '../../../../../src/components';
import { isoToIstLocal, istLocalToIso, nowIST } from '../../../../../src/datetime';
import { PhotoThumb } from '../../../../../src/PhotoThumb';
import { pickImages } from '../../../../../src/pickImages';
import { useAuthStore } from '../../../../../src/store';
import { colors, radius, spacing } from '../../../../../src/theme';

type Photo = { key: string; preview: string };
type TaskState = { status: string; checked: boolean; remarks: string; photos: Photo[]; value: string };
const EMPTY: TaskState = { status: 'not_started', checked: false, remarks: '', photos: [], value: '' };

// A task becomes a typed field when its attrs carry options (single-select) or input:'number'.
const taskOptions = (attrs: Record<string, unknown> | undefined): string[] | null => {
  const o = attrs?.options;
  return Array.isArray(o) && o.length ? (o as unknown[]).map(String) : null;
};
const taskIsNumber = (attrs: Record<string, unknown> | undefined): boolean => attrs?.input === 'number';
const taskUnit = (attrs: Record<string, unknown> | undefined): string =>
  typeof attrs?.unit === 'string' ? (attrs.unit as string) : '';

export default function FillChecklist() {
  const router = useRouter();
  const { id, tid, cluster_id, sub_cluster_id, section_id, loc } = useLocalSearchParams<{
    id: string; tid: string; cluster_id?: string; sub_cluster_id?: string; section_id?: string; loc?: string;
  }>();
  const me = useAuthStore((s) => s.me);

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tpl, setTpl] = useState<ChecklistTemplateDetail | null>(null);
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [st, setSt] = useState<Record<string, TaskState>>({});
  const [performer, setPerformer] = useState('');
  const [workers, setWorkers] = useState('');
  const [timeIn, setTimeIn] = useState('');
  const [timeOut, setTimeOut] = useState('');
  const [notes, setNotes] = useState('');
  const [roundPhotos, setRoundPhotos] = useState<Photo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  useEffect(() => {
    if (!id || !tid) return;
    Promise.all([
      api.admin.getSociety(id),
      api.admin.getChecklistTemplate(id, tid),
      api.admin.openChecklistRound(id, {
        template_id: tid,
        cluster_id: (cluster_id as string) || null,
        sub_cluster_id: (sub_cluster_id as string) || null,
        section_id: (section_id as string) || null,
        location_label: (loc as string) || null,
        performer: me?.name || null,
      }),
    ])
      .then(([soc, t, round]) => {
        setSociety(soc); setTpl(t); setSubmissionId(round.id);
        // seed task states from the (possibly resumed) round's entries
        const init: Record<string, TaskState> = {};
        for (const e of round.entries) {
          if (!e.task_id) continue;
          init[e.task_id] = {
            status: e.status, checked: e.checked, remarks: e.remarks ?? '',
            photos: (e.photos ?? []).map((k) => ({ key: k, preview: '' })),
            value: typeof (e.attrs as { value?: unknown } | undefined)?.value === 'string'
              ? String((e.attrs as { value?: unknown }).value) : '',
          };
        }
        setSt(init);
        if (round.performer) setPerformer(round.performer);
        else if (me?.name) setPerformer(me.name);
        if (round.workers_attended != null) setWorkers(String(round.workers_attended));
        // Time in / out default to now (IST), editable; a resumed round keeps its saved times.
        setTimeIn(round.time_in ? isoToIstLocal(round.time_in) : nowIST());
        setTimeOut(round.time_out ? isoToIstLocal(round.time_out) : nowIST());
        if (round.notes) setNotes(round.notes);
        setRoundPhotos((round.photos ?? []).map((k) => ({ key: k, preview: '' })));
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id, tid]);

  const [noteOpen, setNoteOpen] = useState<Record<string, boolean>>({});

  const upd = (taskId: string, patch: Partial<TaskState>) => {
    setSt((s) => ({ ...s, [taskId]: { ...(s[taskId] ?? EMPTY), ...patch } }));
    setSavedAt(null);
  };

  // One tap closes a clean floor: mark every plain (yes/no) task done. Typed tasks
  // (readings / single-select) still need a real value, so they're left untouched.
  const markAllClean = () => {
    if (!tpl) return;
    const secs = tpl.sections.filter((sec) => !section_id || sec.id === section_id);
    setSt((prev) => {
      const next = { ...prev };
      for (const sec of secs) for (const tk of sec.tasks) {
        if (taskOptions(tk.attrs) || taskIsNumber(tk.attrs)) continue;
        next[tk.id] = { ...(next[tk.id] ?? EMPTY), status: 'completed', checked: true };
      }
      return next;
    });
    setSavedAt(null);
  };

  const uploadMany = async (existing: Photo[], camera: boolean): Promise<Photo[]> => {
    const files = await pickImages({ camera });
    if (!files.length) return existing;
    const room = Math.max(0, 4 - existing.length);
    const added: Photo[] = [];
    for (const f of files.slice(0, room)) {
      const { key } = await api.admin.uploadReadingPhoto(id!, f);
      added.push({ key, preview: URL.createObjectURL(f) });
    }
    return [...existing, ...added];
  };

  const addPhotos = async (taskId: string, camera: boolean) => {
    if (!id) return;
    setError(null);
    try { upd(taskId, { photos: await uploadMany(st[taskId]?.photos ?? [], camera) }); }
    catch (e) { setError(e instanceof Error ? e.message : 'Upload failed'); }
  };

  const addRoundPhotos = async (camera: boolean) => {
    if (!id) return;
    setError(null);
    try { setRoundPhotos(await uploadMany(roundPhotos, camera)); setSavedAt(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Upload failed'); }
  };

  const removeTaskPhoto = (taskId: string, key: string) =>
    upd(taskId, { photos: (st[taskId]?.photos ?? []).filter((p) => p.key !== key) });
  const removeRoundPhoto = (key: string) => {
    setRoundPhotos((ps) => ps.filter((p) => p.key !== key)); setSavedAt(null);
  };

  const buildBody = () => {
    const entries = Object.entries(st).map(([task_id, s]) => ({
      task_id,
      status: s.status,
      checked: s.checked || s.status === 'completed',
      remarks: s.remarks.trim() || null,
      photos: s.photos.map((p) => p.key),
      value: s.value.trim() || null,
    }));
    const w = parseInt(workers, 10);
    return {
      performer: performer.trim() || null,
      workers_attended: Number.isFinite(w) ? w : null,
      time_in: timeIn.trim() ? istLocalToIso(timeIn) : null,
      time_out: timeOut.trim() ? istLocalToIso(timeOut) : null,
      notes: notes.trim() || null,
      photos: roundPhotos.map((p) => p.key),
      entries,
    };
  };

  const saveProgress = async () => {
    if (!id || !submissionId) return;
    setSaving(true); setError(null);
    try {
      await api.admin.updateChecklistRound(id, submissionId, buildBody());
      setSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally { setSaving(false); }
  };

  const submit = async () => {
    if (!id || !submissionId) return;
    setBusy(true); setError(null);
    try {
      await api.admin.updateChecklistRound(id, submissionId, buildBody());
      const fin = await api.admin.finalizeChecklistRound(id, submissionId);
      router.replace(`/society/${id}/softservices/submission/${fin.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Submit failed');
    } finally { setBusy(false); }
  };

  if (!tpl || !submissionId) {
    return (
      <View style={styles.container}>
        <ErrorText>{error}</ErrorText>
        {!error && <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />}
      </View>
    );
  }

  const scoped = tpl.sections.filter((sec) => !section_id || sec.id === section_id);
  const allTasks = scoped.flatMap((s) => s.tasks);
  const doneCount = allTasks.filter((tk) => (st[tk.id]?.status) === 'completed').length;

  // Breadcrumb reflects the checklist's own home: MEP checklists sit under MEP / <discipline>
  // (derived from attrs.group), everything else under Soft Services.
  const isMep = String(tpl.attrs?.department ?? '') === 'MEP';
  const grp = String(tpl.attrs?.group ?? '').toLowerCase();
  const mepDisc = grp === 'water' ? { key: 'water', label: 'Water' }
    : grp === 'stp' ? { key: 'stp', label: 'STP' }
    : grp === 'dg_set' ? { key: 'electricity', label: 'Electricity' }
    : grp === 'lift' ? { key: 'lift', label: 'Lifts' }
    : grp.startsWith('fire') ? { key: 'fire', label: 'Fire' }
    : null;
  const parentCrumbs = isMep
    ? [
        { label: 'MEP', href: `/society/${id}/mep` },
        ...(mepDisc ? [{ label: mepDisc.label, href: `/society/${id}/mep/${mepDisc.key}` }] : []),
      ]
    : [{ label: 'Soft Services', href: `/society/${id}/softservices` }];

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        ...parentCrumbs, { label: tpl.name },
      ]} />
      <Text style={styles.title}>{tpl.name}</Text>
      {loc ? <View style={styles.locBanner}><Text style={styles.locTx}>📍 {loc}</Text></View> : null}
      <View style={styles.liveRow}>
        <View style={styles.liveDot} />
        <Text style={styles.liveTx}>Open round · log as you go. Auto-submits 4:45 PM if you don't.</Text>
      </View>
      <Text style={styles.progress}>{doneCount}/{allTasks.length} completed</Text>
      <ErrorText>{error}</ErrorText>

      <Card style={{ marginBottom: spacing(2) }}>
        <View style={styles.metaRow}>
          <View style={{ flex: 1 }}><Field label="Performer" value={performer} onChangeText={(t) => { setPerformer(t); setSavedAt(null); }} placeholder="e.g. HK Supervisor" /></View>
          <View style={{ flex: 1 }}><Field label="Workers attended" value={workers} onChangeText={(t) => { setWorkers(t); setSavedAt(null); }} placeholder="e.g. 3" keyboardType="number-pad" /></View>
        </View>
        <View style={styles.metaRow}>
          <View style={{ flex: 1 }}><DateTimeField label="Time in" value={timeIn} onChange={(t) => { setTimeIn(t); setSavedAt(null); }} /></View>
          <View style={{ flex: 1 }}><DateTimeField label="Time out" value={timeOut} onChange={(t) => { setTimeOut(t); setSavedAt(null); }} /></View>
        </View>
      </Card>

      {doneCount < allTasks.length && (
        <Pressable onPress={markAllClean} style={styles.allClean}>
          <Text style={styles.allCleanTx}>✓  Mark floor all-clean</Text>
          <Text style={styles.allCleanSub}>Flags everything done — then just fix the exceptions below</Text>
        </Pressable>
      )}

      {scoped.map((sec) => (
        <View key={sec.id} style={{ marginBottom: spacing(2) }}>
          <Text style={styles.secName}>{sec.name}</Text>
          {sec.tasks.length === 0 && <Text style={styles.muted}>No tasks.</Text>}
          {sec.tasks.map((tk) => {
            const s = st[tk.id] ?? EMPTY;
            const opts = taskOptions(tk.attrs);
            const isNum = taskIsNumber(tk.attrs);
            const unit = taskUnit(tk.attrs);
            const done = s.status === 'completed';
            // Exception-first: a clean, done task collapses its note/photo behind a small
            // link so the eye only lands on what still needs attention.
            const hasNote = !!s.remarks.trim() || s.photos.length > 0;
            const showNote = !done || hasNote || !!noteOpen[tk.id] || !!tk.requires_photo;
            return (
              <Card key={tk.id} style={[styles.taskCard, done && !opts && !isNum && styles.taskCardDone]}>
                <Text style={styles.taskText}>{tk.text}{tk.requires_photo ? '  📷' : ''}</Text>
                {opts ? (
                  // Typed single-select: one chip per option; choosing it records the value + marks done.
                  <View style={styles.segRow}>
                    {opts.map((opt) => {
                      const on = s.value === opt;
                      return (
                        <Pressable key={opt} onPress={() => upd(tk.id, { value: opt, status: 'completed' })}
                          style={[styles.seg, on && styles.segOn]}>
                          <Text style={[styles.segTx, on && styles.segTxOn]}>{opt}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : isNum ? (
                  <Field label={unit ? `Reading (${unit})` : 'Reading'} value={s.value}
                    onChangeText={(t) => upd(tk.id, { value: t, status: t.trim() ? 'completed' : 'not_started' })}
                    placeholder={unit ? `e.g. 2.5 ${unit}` : 'Enter value'} keyboardType="decimal-pad" />
                ) : (
                  // Plain checklist item: one Done toggle (tap on = done, tap again = reopen).
                  <Pressable onPress={() => upd(tk.id, { status: done ? 'not_started' : 'completed', checked: !done })}
                    style={[styles.doneBtn, done && styles.doneBtnOn]}>
                    <View style={[styles.doneBox, done && styles.doneBoxOn]}>{done && <Text style={styles.tick}>✓</Text>}</View>
                    <Text style={[styles.doneTx, done && styles.doneTxOn]}>{done ? 'Done' : 'Mark done'}</Text>
                  </Pressable>
                )}
                {showNote ? (
                  <>
                    <Field label="Remarks" value={s.remarks} onChangeText={(t) => upd(tk.id, { remarks: t })} placeholder="Optional note" />
                    <View style={styles.photoRow}>
                      {s.photos.map((p) => (
                        <View key={p.key} style={styles.thumbWrap}>
                          <PhotoThumb uri={p.preview || undefined} societyId={id} photoKey={p.key} />
                          <Pressable onPress={() => removeTaskPhoto(tk.id, p.key)} style={styles.removeBtn} hitSlop={6}>
                            <Text style={styles.removeTx}>✕</Text>
                          </Pressable>
                        </View>
                      ))}
                      {s.photos.length < 4 && (
                        <>
                          <Pressable onPress={() => addPhotos(tk.id, true)} style={styles.addPhoto}>
                            <Text style={styles.addPhotoTx}>📷 Camera</Text>
                          </Pressable>
                          <Pressable onPress={() => addPhotos(tk.id, false)} style={styles.addPhoto}>
                            <Text style={styles.addPhotoTx}>🖼 Gallery</Text>
                          </Pressable>
                        </>
                      )}
                    </View>
                  </>
                ) : (
                  <Pressable onPress={() => setNoteOpen((n) => ({ ...n, [tk.id]: true }))} style={styles.noteAdd}>
                    <Text style={styles.noteAddTx}>＋ note / photo</Text>
                  </Pressable>
                )}
              </Card>
            );
          })}
        </View>
      ))}

      <Card style={{ marginBottom: spacing(2) }}>
        <Text style={styles.roundHead}>Round remarks & attachments</Text>
        <Field label="Remarks (optional)" value={notes} onChangeText={(t) => { setNotes(t); setSavedAt(null); }} placeholder="Observations for the whole round — anything to flag for FM/AFM" multiline />
        <Text style={styles.photoLabel}>Attachments</Text>
        <View style={styles.photoRow}>
          {roundPhotos.map((p) => (
            <View key={p.key} style={styles.thumbWrap}>
              <PhotoThumb uri={p.preview || undefined} societyId={id} photoKey={p.key} />
              <Pressable onPress={() => removeRoundPhoto(p.key)} style={styles.removeBtn} hitSlop={6}>
                <Text style={styles.removeTx}>✕</Text>
              </Pressable>
            </View>
          ))}
          {roundPhotos.length < 4 && (
            <>
              <Pressable onPress={() => addRoundPhotos(true)} style={styles.addPhoto}>
                <Text style={styles.addPhotoTx}>📷 Camera</Text>
              </Pressable>
              <Pressable onPress={() => addRoundPhotos(false)} style={styles.addPhoto}>
                <Text style={styles.addPhotoTx}>🖼 Gallery</Text>
              </Pressable>
            </>
          )}
        </View>
      </Card>

      <View style={styles.actions}>
        <View style={{ flex: 1 }}>
          <Button title={saving ? 'Saving…' : 'Save progress'} onPress={saveProgress} loading={saving} disabled={saving || busy} variant="ghost" />
        </View>
        <View style={{ flex: 1 }}>
          <Button title={busy ? 'Submitting…' : 'Submit checklist'} onPress={submit} loading={busy} disabled={busy || saving} />
        </View>
      </View>
      {savedAt ? <Text style={styles.savedTx}>Saved at {savedAt} — you can leave and come back.</Text> : null}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  locBanner: { backgroundColor: colors.panelElevated, borderRadius: radius.sm, paddingVertical: spacing(1), paddingHorizontal: spacing(1.5), marginTop: spacing(1), alignSelf: 'flex-start' },
  locTx: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginTop: spacing(1) },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.positive },
  liveTx: { color: colors.textSecondary, fontSize: 12.5 },
  progress: { color: colors.textMuted, fontSize: 12, marginTop: spacing(0.5), marginBottom: spacing(1) },
  roundHead: { color: colors.textPrimary, fontSize: 14, fontWeight: '700', marginBottom: spacing(1) },
  photoLabel: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(1), marginBottom: spacing(0.5) },
  metaRow: { flexDirection: 'row', gap: spacing(1.5) },
  secName: { color: colors.accent, fontSize: 15, fontWeight: '800', marginBottom: spacing(1), textTransform: 'uppercase', letterSpacing: 0.5 },
  muted: { color: colors.textMuted, fontSize: 13 },
  taskCard: { marginBottom: spacing(1.5) },
  taskCardDone: { opacity: 0.72 },
  taskText: { color: colors.textPrimary, fontSize: 15, fontWeight: '600', marginBottom: spacing(1.25) },
  segRow: { flexDirection: 'row', gap: spacing(0.75), marginBottom: spacing(1.25) },
  seg: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingVertical: spacing(1), alignItems: 'center' },
  segOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  segTx: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  segTxOn: { color: '#0b1016', fontWeight: '800' },
  doneBtn: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingVertical: spacing(1.25), paddingHorizontal: spacing(1.5), marginBottom: spacing(1) },
  doneBtnOn: { backgroundColor: colors.positive + '22', borderColor: colors.positive },
  doneBox: { width: 22, height: 22, borderRadius: 5, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  doneBoxOn: { backgroundColor: colors.positive, borderColor: colors.positive },
  tick: { color: '#0b1016', fontSize: 14, fontWeight: '900' },
  doneTx: { color: colors.textSecondary, fontSize: 14, fontWeight: '700' },
  doneTxOn: { color: colors.positive, fontWeight: '800' },
  allClean: { borderWidth: 1, borderColor: colors.positive, backgroundColor: colors.positive + '14', borderRadius: radius.sm, paddingVertical: spacing(1.5), paddingHorizontal: spacing(2), alignItems: 'center', marginBottom: spacing(2) },
  allCleanTx: { color: colors.positive, fontSize: 15, fontWeight: '800' },
  allCleanSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  noteAdd: { paddingVertical: spacing(0.5) },
  noteAddTx: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  photoRow: { flexDirection: 'row', gap: spacing(1), flexWrap: 'wrap', marginTop: spacing(0.5) },
  thumb: { width: 44, height: 44, borderRadius: radius.sm, backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  thumbTx: { fontSize: 18 },
  thumbWrap: { position: 'relative', padding: 5 },
  removeBtn: { position: 'absolute', top: 0, right: 0, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.negative, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.panel, zIndex: 2, elevation: 2 },
  removeTx: { color: '#fff', fontSize: 11, fontWeight: '800', lineHeight: 13 },
  addPhoto: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1.5), height: 44, justifyContent: 'center' },
  addPhotoTx: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: spacing(1.5) },
  savedTx: { color: colors.positive, fontSize: 12, marginTop: spacing(1), textAlign: 'center' },
});
