import { useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput,
  useWindowDimensions, View,
} from 'react-native';

import type {
  ChecklistObservationDetail, ChecklistObservationOut, SocietyResponse,
} from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Card, ErrorText } from '../../../../src/components';
import { fmtIST } from '../../../../src/datetime';
import { PhotoThumb } from '../../../../src/PhotoThumb';
import { pickImages } from '../../../../src/pickImages';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';
import { DragItem, DropZone } from '../../../../src/WebDnd';

type Photo = { key: string; preview: string };

const COLUMNS = [
  { key: 'open', label: 'To fix' },
  { key: 'fixed', label: 'Fixed' },
  { key: 'verified', label: 'Verified' },
] as const;
const SEV_COLOR: Record<string, string> = { low: colors.textMuted, normal: colors.accent, high: colors.negative };
const ASSIGN_ROLES = ['FM', 'AFM', 'HK Supervisor', 'CRM', 'ASO', 'Security Officer'];

export default function Fixes() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const { width } = useWindowDimensions();
  const isPhone = width < 760;
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const canVerify = privileged || ['AFM', 'Security Officer', 'FM'].includes(me?.role ?? '');
  const canFill = privileged || ['HK Supervisor', 'AFM', 'ASO', 'Security Officer', 'FM', 'CRM', 'MC'].includes(me?.role ?? '');

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [rows, setRows] = useState<ChecklistObservationOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // card popup
  const [sel, setSel] = useState<ChecklistObservationDetail | null>(null);
  const [selLoading, setSelLoading] = useState(false);
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState<Photo[]>([]);
  const [posting, setPosting] = useState(false);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.listChecklistObservations(id)])
      .then(([soc, r]) => { setSociety(soc); setRows(r); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const byStatus = useMemo(() => {
    const m: Record<string, ChecklistObservationOut[]> = { open: [], fixed: [], verified: [] };
    for (const o of rows) (m[o.status] ??= []).push(o);
    return m;
  }, [rows]);

  const refreshSel = async (obsId: string) => {
    if (!id) return;
    const d = await api.admin.getChecklistObservation(id, obsId);
    setSel(d);
    setRows((rs) => rs.map((r) => (r.id === d.id ? d : r)));
  };

  const openCard = async (obsId: string) => {
    if (!id) return;
    setSelLoading(true); setNote(''); setDraft([]); setError(null);
    try { await refreshSel(obsId); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to open'); }
    finally { setSelLoading(false); }
  };
  const closeCard = () => { setSel(null); setNote(''); setDraft([]); };

  // upload picked files → keys + local previews
  const pickUpload = async (camera: boolean): Promise<Photo[]> => {
    const files = await pickImages({ camera });
    const out: Photo[] = [];
    for (const f of files.slice(0, 4)) {
      const { key } = await api.admin.uploadReadingPhoto(id!, f);
      out.push({ key, preview: URL.createObjectURL(f) });
    }
    return out;
  };

  const addDraftPhotos = async (camera: boolean) => {
    setError(null);
    try { const got = await pickUpload(camera); setDraft((d) => [...d, ...got].slice(0, 4)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Upload failed'); }
  };

  const postUpdate = async () => {
    if (!id || !sel) return;
    if (!note.trim() && draft.length === 0) { setError('Add a comment or a photo'); return; }
    setPosting(true); setError(null);
    try {
      await api.admin.updateChecklistObservation(id, sel.id, {
        note: note.trim() || null, photos: draft.map((p) => p.key), actor: me?.name ?? null,
      });
      setNote(''); setDraft([]);
      await refreshSel(sel.id);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to post'); }
    finally { setPosting(false); }
  };

  // mark fixed — a photo of the fix is MANDATORY (captured here)
  const markFixed = async (obsId: string, camera: boolean) => {
    if (!id) return;
    setBusyId(obsId); setError(null);
    try {
      const got = await pickUpload(camera);
      if (got.length === 0) { setError('A photo of the fix is required to mark it fixed.'); return; }
      await api.admin.fixChecklistObservation(id, obsId, {
        fixed_by: me?.name || null, fix_note: null, fix_photos: got.map((p) => p.key),
      });
      load();
      if (sel?.id === obsId) await refreshSel(obsId);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); }
    finally { setBusyId(null); }
  };

  const verify = async (obsId: string) => {
    if (!id) return;
    setBusyId(obsId); setError(null);
    try {
      await api.admin.verifyChecklistObservation(id, obsId, { verified_by: me?.name || null });
      load();
      if (sel?.id === obsId) await refreshSel(obsId);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); }
    finally { setBusyId(null); }
  };

  const reassign = async (role: string) => {
    if (!id || !sel) return;
    setError(null);
    try {
      await api.admin.updateChecklistObservation(id, sel.id, { assigned_to: role, actor: me?.name ?? null });
      load();
      await refreshSel(sel.id);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); }
  };

  // drag a card into a column → the matching transition (photo-gated for Fixed)
  const onDrop = (obsId: string, target: string) => {
    const o = rows.find((r) => r.id === obsId);
    if (!o) return;
    if (target === 'fixed' && o.status === 'open' && canFill) markFixed(obsId, true);
    else if (target === 'verified' && o.status === 'fixed' && canVerify) verify(obsId);
  };

  const card = (o: ChecklistObservationOut) => (
    <DragItem key={o.id} id={o.id} disabled={o.status === 'verified'}>
      <Pressable onPress={() => openCard(o.id)}>
        <Card style={styles.card}>
          <View style={styles.cardHead}>
            <View style={[styles.sevBadge, { backgroundColor: SEV_COLOR[o.severity] + '22', borderColor: SEV_COLOR[o.severity] }]}>
              <Text style={[styles.sevTx, { color: SEV_COLOR[o.severity] }]}>{o.severity.toUpperCase()}</Text>
            </View>
            {o.assigned_to ? <Text style={styles.assignee}>→ {o.assigned_to}</Text> : null}
          </View>
          {o.location_label ? <Text style={styles.loc}>📍 {o.location_label}</Text> : null}
          <Text style={styles.text} numberOfLines={3}>{o.text}</Text>
          {(o.photos?.length || o.fix_photos?.length) ? (
            <View style={styles.thumbRow}>
              {(o.status === 'open' ? o.photos : o.fix_photos)?.slice(0, 4).map((k) => (
                <PhotoThumb key={k} societyId={id} photoKey={k} size={34} />
              ))}
            </View>
          ) : null}
          <Text style={styles.meta}>
            {o.raised_by ? `raised by ${o.raised_by}` : 'raised'}{o.created_at ? ` · ${fmtIST(o.created_at)}` : ''}
          </Text>
        </Card>
      </Pressable>
    </DragItem>
  );

  const column = (c: (typeof COLUMNS)[number]) => {
    const items = byStatus[c.key] ?? [];
    return (
      <DropZone key={c.key} onDropId={(obsId) => onDrop(obsId, c.key)} style={{ flex: isPhone ? undefined : 1 }}>
        <View style={styles.col}>
          <Text style={styles.colHead}>{c.label} <Text style={styles.colCount}>{items.length}</Text></Text>
          {items.length === 0 && <Text style={styles.colEmpty}>—</Text>}
          {items.map(card)}
        </View>
      </DropZone>
    );
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services', href: `/society/${id}/softservices` }, { label: 'HK Issues' },
      ]} />
      <Text style={styles.title}>HK Issues</Text>
      <Text style={styles.subtitle}>FM/AFM observations → HK fixes. Drag a card, or tap it to update. Separate from the Action Tracker.</Text>
      <ErrorText>{error}</ErrorText>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : (
        <View style={[styles.board, isPhone && styles.boardPhone]}>
          {COLUMNS.map(column)}
        </View>
      )}

      <Modal visible={!!sel} transparent animationType="fade" onRequestClose={closeCard}>
        <Pressable style={styles.backdrop} onPress={closeCard}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <ScrollView contentContainerStyle={{ padding: spacing(2.5) }}>
              {selLoading || !sel ? <ActivityIndicator color={colors.accent} /> : (
                <>
                  <View style={styles.cardHead}>
                    <View style={[styles.sevBadge, { backgroundColor: SEV_COLOR[sel.severity] + '22', borderColor: SEV_COLOR[sel.severity] }]}>
                      <Text style={[styles.sevTx, { color: SEV_COLOR[sel.severity] }]}>{sel.severity.toUpperCase()}</Text>
                    </View>
                    <Text style={styles.statusPill}>{COLUMNS.find((c) => c.key === sel.status)?.label ?? sel.status}</Text>
                    <Pressable onPress={closeCard} style={styles.closeBtn}><Text style={styles.closeTx}>✕</Text></Pressable>
                  </View>
                  {sel.location_label ? <Text style={styles.loc}>📍 {sel.location_label}</Text> : null}
                  <Text style={styles.sheetText}>{sel.text}</Text>
                  {sel.photos?.length ? (
                    <View style={styles.thumbRow}>{sel.photos.map((k) => <PhotoThumb key={k} societyId={id} photoKey={k} size={56} />)}</View>
                  ) : null}
                  <Text style={styles.meta}>{sel.raised_by ? `raised by ${sel.raised_by}` : 'raised'}{sel.created_at ? ` · ${fmtIST(sel.created_at)}` : ''}</Text>

                  {/* assignee */}
                  {canFill && (
                    <>
                      <Text style={styles.sectionLabel}>Assign to</Text>
                      <View style={styles.chipWrap}>
                        {ASSIGN_ROLES.map((r) => (
                          <Pressable key={r} onPress={() => reassign(r)} style={[styles.chip, sel.assigned_to === r && styles.chipOn]}>
                            <Text style={[styles.chipTx, sel.assigned_to === r && styles.chipTxOn]}>{r}</Text>
                          </Pressable>
                        ))}
                      </View>
                    </>
                  )}

                  {/* actions */}
                  <View style={styles.actions}>
                    {sel.status === 'open' && canFill && (
                      <>
                        <Pressable onPress={() => markFixed(sel.id, true)} disabled={busyId === sel.id} style={[styles.btn, styles.btnFix]}>
                          <Text style={styles.btnFixTx}>{busyId === sel.id ? '…' : '📷 Mark fixed (camera)'}</Text>
                        </Pressable>
                        <Pressable onPress={() => markFixed(sel.id, false)} disabled={busyId === sel.id} style={[styles.btn, styles.btnFixAlt]}>
                          <Text style={styles.btnFixTx}>🖼 Gallery</Text>
                        </Pressable>
                      </>
                    )}
                    {sel.status === 'fixed' && canVerify && (
                      <Pressable onPress={() => verify(sel.id)} disabled={busyId === sel.id} style={[styles.btn, styles.btnVerify]}>
                        <Text style={styles.btnVerifyTx}>{busyId === sel.id ? '…' : 'Verify'}</Text>
                      </Pressable>
                    )}
                  </View>

                  {/* update composer */}
                  {canFill && (
                    <View style={styles.composer}>
                      <Text style={styles.sectionLabel}>Add update</Text>
                      <TextInput
                        value={note} onChangeText={setNote} placeholder="Comment…" placeholderTextColor={colors.textMuted}
                        multiline style={styles.input}
                      />
                      <View style={styles.thumbRow}>
                        {draft.map((p) => <PhotoThumb key={p.key} uri={p.preview} size={40} />)}
                        {draft.length < 4 && (
                          <>
                            <Pressable onPress={() => addDraftPhotos(true)} style={styles.addPhoto}><Text style={styles.addPhotoTx}>📷 Camera</Text></Pressable>
                            <Pressable onPress={() => addDraftPhotos(false)} style={styles.addPhoto}><Text style={styles.addPhotoTx}>🖼 Gallery</Text></Pressable>
                          </>
                        )}
                      </View>
                      <Pressable onPress={postUpdate} disabled={posting} style={[styles.btn, styles.btnPost]}>
                        <Text style={styles.btnPostTx}>{posting ? 'Posting…' : 'Post update'}</Text>
                      </Pressable>
                    </View>
                  )}

                  {/* update log (newest → oldest) */}
                  <Text style={styles.sectionLabel}>Update log</Text>
                  {sel.events.length === 0 && <Text style={styles.meta}>No updates yet.</Text>}
                  {sel.events.map((e) => (
                    <View key={e.id} style={styles.logRow}>
                      <Text style={styles.logMeta}>
                        {e.actor ?? 'someone'}{e.created_at ? ` · ${fmtIST(e.created_at)}` : ''}
                        {e.status_to ? `  ·  ${e.status_from ?? '?'} → ${e.status_to}` : ''}
                      </Text>
                      {e.note ? <Text style={styles.logNote}>{e.note}</Text> : null}
                      {e.photos?.length ? (
                        <View style={styles.thumbRow}>{e.photos.map((k) => <PhotoThumb key={k} societyId={id} photoKey={k} size={40} />)}</View>
                      ) : null}
                    </View>
                  ))}
                  <View style={{ height: spacing(4) }} />
                </>
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1100, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1.5) },
  board: { flexDirection: 'row', gap: spacing(1.5), alignItems: 'flex-start' },
  boardPhone: { flexDirection: 'column' },
  col: { backgroundColor: colors.panel, borderRadius: radius.md, padding: spacing(1), minHeight: 80, borderWidth: 1, borderColor: colors.border },
  colHead: { color: colors.textSecondary, fontSize: 13, fontWeight: '800', paddingHorizontal: spacing(0.5), paddingVertical: spacing(0.75) },
  colCount: { color: colors.textMuted, fontWeight: '700' },
  colEmpty: { color: colors.textMuted, fontSize: 12, padding: spacing(1) },
  card: { marginBottom: spacing(1) },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(0.5), flexWrap: 'wrap' },
  sevBadge: { borderWidth: 1, borderRadius: radius.sm, paddingVertical: 2, paddingHorizontal: spacing(0.75) },
  sevTx: { fontSize: 10, fontWeight: '800' },
  assignee: { color: colors.accent, fontSize: 12, fontWeight: '700' },
  loc: { color: colors.accent, fontSize: 12.5, fontWeight: '600', marginBottom: spacing(0.5) },
  text: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  sheetText: { color: colors.textPrimary, fontSize: 16, fontWeight: '600', marginVertical: spacing(1) },
  thumbRow: { flexDirection: 'row', gap: spacing(0.75), flexWrap: 'wrap', marginTop: spacing(0.75) },
  meta: { color: colors.textMuted, fontSize: 11.5, marginTop: spacing(0.5) },
  // popup
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: spacing(2) },
  sheet: { backgroundColor: colors.panelElevated, borderRadius: radius.lg, maxWidth: 560, width: '100%', alignSelf: 'center', maxHeight: '88%', borderWidth: 1, borderColor: colors.border },
  statusPill: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', backgroundColor: colors.border, paddingHorizontal: spacing(1), paddingVertical: 2, borderRadius: 999 },
  closeBtn: { marginLeft: 'auto', padding: spacing(0.5) },
  closeTx: { color: colors.textSecondary, fontSize: 16, fontWeight: '800' },
  sectionLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '800', marginTop: spacing(1.75), marginBottom: spacing(0.75), textTransform: 'uppercase', letterSpacing: 0.4 },
  chipWrap: { flexDirection: 'row', gap: spacing(0.75), flexWrap: 'wrap' },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipTx: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  chipTxOn: { color: '#0b1016', fontWeight: '800' },
  actions: { flexDirection: 'row', gap: spacing(1), marginTop: spacing(1.5), flexWrap: 'wrap' },
  btn: { borderRadius: radius.sm, paddingVertical: spacing(1), paddingHorizontal: spacing(2), alignItems: 'center' },
  btnFix: { backgroundColor: colors.positive },
  btnFixAlt: { backgroundColor: colors.positive + 'cc' },
  btnFixTx: { color: '#0b1016', fontWeight: '800', fontSize: 13 },
  btnVerify: { backgroundColor: colors.accent },
  btnVerifyTx: { color: '#0b1016', fontWeight: '800', fontSize: 13 },
  composer: { marginTop: spacing(1) },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, color: colors.textPrimary, padding: spacing(1), minHeight: 44, backgroundColor: colors.inputBg },
  addPhoto: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1.25), height: 40, justifyContent: 'center' },
  addPhotoTx: { color: colors.accent, fontSize: 12.5, fontWeight: '600' },
  btnPost: { backgroundColor: colors.accent, marginTop: spacing(1), alignSelf: 'flex-start' },
  btnPostTx: { color: '#0b1016', fontWeight: '800', fontSize: 13 },
  logRow: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: spacing(1) },
  logMeta: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600' },
  logNote: { color: colors.textPrimary, fontSize: 13.5, marginTop: spacing(0.25) },
});
