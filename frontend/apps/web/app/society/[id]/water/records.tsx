import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native';

import type { ReadingOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { WaterTabs } from '../../../../src/WaterTabs';
import { Button, Card, DateField, DateTimeField, ErrorText } from '../../../../src/components';
import { fmtISTDate, fmtISTTime } from '../../../../src/datetime';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

const SRC_COLOR: Record<string, string> = { manjeera: colors.accent, borewell: colors.positive, tanker: colors.warning };
const SOURCES = ['all', 'manjeera', 'borewell', 'tanker'] as const;
const num = (v: unknown) => (v == null || v === '' ? '—' : Number(v).toLocaleString());

export default function RecordsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isPhone = width < 560;
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const canEdit = privileged || ['AFM', 'Security Officer', 'FM', 'CRM'].includes(me?.role ?? '');
  const canVerify = privileged || ['Security Officer', 'ASO'].includes(me?.role ?? '');
  const canOpen = canEdit || canVerify;

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [rows, setRows] = useState<ReadingOut[]>([]);
  const [source, setSource] = useState<(typeof SOURCES)[number]>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<ReadingOut | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([
      api.admin.getSociety(id),
      api.admin.inletHistory(id, {
        source: source === 'all' ? undefined : source,
        from: from.trim() || undefined, to: to.trim() || undefined,
      }),
    ])
      .then(([soc, rs]) => { setSociety(soc); setRows(rs); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, source, from, to]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const exportCsv = async () => {
    if (!id) return;
    try {
      const blob = await api.admin.exportInlets(id, {
        source: source === 'all' ? undefined : source,
        from: from.trim() || undefined, to: to.trim() || undefined,
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = `tankers_${from || 'all'}_${to || 'all'}.csv`;
      document.body.appendChild(link); link.click(); link.remove();
      URL.revokeObjectURL(url);
    } catch (e) { setError(e instanceof Error ? e.message : 'Export failed'); }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Water', href: `/society/${id}/water` }, { label: 'Records' },
      ]} />
      {id && <WaterTabs id={id} active="records" />}
      <Text style={styles.title}>Inlet & Tanker Records</Text>
      <Text style={styles.subtitle}>Every captured inlet reading & tanker delivery. {canEdit ? 'Tap a record to correct it.' : 'Read-only.'}</Text>
      <ErrorText>{error}</ErrorText>

      {/* filters */}
      <View style={styles.filters}>
        <View style={styles.chipRow}>
          {SOURCES.map((s) => (
            <Pressable key={s} onPress={() => setSource(s)} style={[styles.chip, source === s && styles.chipOn]}>
              {s !== 'all' && <View style={[styles.dot, { backgroundColor: SRC_COLOR[s] }]} />}
              <Text style={[styles.chipTx, source === s && styles.chipTxOn]}>{s === 'all' ? 'All sources' : s}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.dateRow}>
          <View style={{ flex: 1 }}><DateField label="From" value={from} onChange={setFrom} /></View>
          <View style={{ flex: 1 }}><DateField label="To" value={to} onChange={setTo} /></View>
          <Button title="Apply" onPress={load} />
          <Button title="⬇ Export CSV" variant="ghost" onPress={exportCsv} />
        </View>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : rows.length === 0 ? (
        <Card><Text style={styles.empty}>No records for this filter.</Text></Card>
      ) : isPhone ? (
        <View style={styles.mList}>
          {rows.map((r) => {
            const a = r.attrs ?? {};
            const src = String(a.source_type ?? '—');
            return (
              <Pressable key={r.id} onPress={() => canOpen && setEdit(r)} style={({ pressed }) => [pressed && canOpen && { opacity: 0.7 }]}>
                <Card style={styles.mCard}>
                  <View style={styles.mTop}>
                    <View>
                      <Text style={styles.tdMain}>{fmtISTDate(r.taken_at)}</Text>
                      <Text style={styles.tdSub}>{fmtISTTime(r.taken_at)}</Text>
                    </View>
                    <View style={[styles.srcBadge, { borderColor: SRC_COLOR[src] ?? colors.border }]}>
                      {src !== '—' && <View style={[styles.dot, { backgroundColor: SRC_COLOR[src] ?? colors.border }]} />}
                      <Text style={[styles.srcBadgeTx, { color: SRC_COLOR[src] ?? colors.textSecondary }]}>{src}</Text>
                    </View>
                  </View>
                  <Text style={styles.mWho} numberOfLines={1}>{a.supplier ? String(a.supplier) : r.subject_label}</Text>
                  <View style={styles.mMetaRow}>
                    <Text style={styles.mMeta}>Vol <Text style={styles.mMetaVal}>{num(a.volume)}</Text></Text>
                    <Text style={styles.mMeta}>meter <Text style={styles.mMetaVal}>{num(r.value)} {r.unit}</Text></Text>
                    {src === 'tanker' && <Text style={styles.mMeta}>TDS/pH <Text style={styles.mMetaVal}>{num(a.tds)}/{num(a.ph)}</Text></Text>}
                    {(r.photos?.length ?? 0) > 0 && <Text style={styles.mMeta}>📷 {r.photos?.length}</Text>}
                  </View>
                  {src === 'tanker' && (
                    <Text style={a.receipt_no ? styles.vfOk : styles.vfPend}>
                      {a.receipt_no ? `✓ Verified · ${String(a.receipt_no)}` : '⏳ Pending verification'}
                    </Text>
                  )}
                </Card>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View style={styles.table}>
          <View style={[styles.tr, styles.trHead]}>
            <Text style={[styles.th, styles.cWhen]}>When</Text>
            <Text style={[styles.th, styles.cSrc]}>Source</Text>
            <Text style={[styles.th, styles.cWho]}>Supplier / meter</Text>
            <Text style={[styles.th, styles.cNum]}>Vol</Text>
            <Text style={[styles.th, styles.cNum]}>TDS/pH</Text>
            <Text style={[styles.th, styles.cPh]}>📷</Text>
          </View>
          {rows.map((r) => {
            const a = r.attrs ?? {};
            const src = String(a.source_type ?? '—');
            return (
              <Pressable key={r.id} onPress={() => canOpen && setEdit(r)} style={({ pressed }) => [styles.tr, pressed && canOpen && { opacity: 0.7 }]}>
                <View style={styles.cWhen}>
                  <Text style={styles.tdMain}>{fmtISTDate(r.taken_at)}</Text>
                  <Text style={styles.tdSub}>{fmtISTTime(r.taken_at)}</Text>
                </View>
                <Text style={[styles.td, styles.cSrc, { color: SRC_COLOR[src] ?? colors.textSecondary, fontWeight: '700', textTransform: 'capitalize' }]}>{src}</Text>
                <View style={styles.cWho}>
                  <Text style={styles.tdMain} numberOfLines={1}>{a.supplier ? String(a.supplier) : r.subject_label}</Text>
                  <Text style={styles.tdSub}>meter {num(r.value)} {r.unit}</Text>
                  {src === 'tanker' && (
                    <Text style={a.receipt_no ? styles.vfOk : styles.vfPend}>
                      {a.receipt_no ? `✓ ${String(a.receipt_no)}` : '⏳ Pending'}
                    </Text>
                  )}
                </View>
                <Text style={[styles.td, styles.cNum]}>{num(a.volume)}</Text>
                <Text style={[styles.td, styles.cNum]}>{src === 'tanker' ? `${num(a.tds)}/${num(a.ph)}` : '—'}</Text>
                <Text style={[styles.td, styles.cPh]}>{r.photos?.length ?? 0}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {edit && id && (
        <EditModal societyId={id} rec={edit} canEdit={canEdit} canVerify={canVerify} verifierName={me?.name ?? null}
          onReceipt={(rid) => router.push(`/society/${id}/water/receipt/${rid}`)}
          onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />
      )}
    </ScrollView>
  );
}

// "2026-12-16T23:00" (picker value, IST) → "2026-12-16T23:00:00+05:30"; blank → null; bad → undefined
function toIstIso(s: string): string | null | undefined {
  const t = s.trim();
  if (!t) return null;
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+05:30` : undefined;
}
// stored IST ISO → "YYYY-MM-DDTHH:MM" for a datetime-local picker
function fmtWin(iso?: string | null): string {
  const m = iso ? String(iso).match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/) : null;
  return m ? `${m[1]}T${m[2]}` : '';
}


function EditModal({ societyId, rec, canEdit, canVerify, verifierName, onReceipt, onClose, onSaved }: {
  societyId: string; rec: ReadingOut; canEdit: boolean; canVerify: boolean; verifierName: string | null;
  onReceipt: (readingId: string) => void; onClose: () => void; onSaved: () => void;
}) {
  const a = rec.attrs ?? {};
  const isTanker = a.source_type === 'tanker';
  const receiptNo = a.receipt_no ? String(a.receipt_no) : null;
  const [verifying, setVerifying] = useState(false);
  const [value, setValue] = useState(rec.value != null ? String(rec.value) : '');
  const [supplier, setSupplier] = useState(a.supplier ? String(a.supplier) : '');
  const [tds, setTds] = useState(a.tds != null ? String(a.tds) : '');
  const [ph, setPh] = useState(a.ph != null ? String(a.ph) : '');
  const [tankerNo, setTankerNo] = useState(a.tanker_no ? String(a.tanker_no) : '');
  const [recvStart, setRecvStart] = useState(fmtWin(a.recv_start as string | undefined));
  const [recvEnd, setRecvEnd] = useState(fmtWin(a.recv_end as string | undefined));
  const [reason, setReason] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let urls: string[] = [];
    (async () => {
      for (const key of rec.photos ?? []) {
        try {
          const blob = await api.admin.fetchReadingPhoto(societyId, key);
          const u = URL.createObjectURL(blob);
          urls = [...urls, u]; setPhotos((p) => [...p, u]);
        } catch { /* ignore */ }
      }
    })();
    return () => { urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [rec.id]);

  const save = async () => {
    if (!reason.trim()) { setErr('Add a reason for the correction'); return; }
    const rs = toIstIso(recvStart), re = toIstIso(recvEnd);
    if (rs === undefined || re === undefined) { setErr('Use "YYYY-MM-DD HH:MM" for the receiving times'); return; }
    if ((rs && !re) || (re && !rs)) { setErr('Enter both a start and an end time (or leave both blank)'); return; }
    if (rs && re && re <= rs) { setErr('End time must be after start time'); return; }
    setBusy(true); setErr(null);
    try {
      await api.admin.correctInlet(societyId, rec.id, {
        value: value.trim() === '' ? null : Number(value),
        supplier: isTanker ? (supplier.trim() || null) : null,
        tds: isTanker && tds.trim() !== '' ? Number(tds) : null,
        ph: isTanker && ph.trim() !== '' ? Number(ph) : null,
        tanker_no: isTanker ? (tankerNo.trim() || null) : null,
        recv_start: rs, recv_end: re,
        reason: reason.trim(),
      });
      onSaved();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Save failed'); setBusy(false); }
  };

  const verify = async () => {
    if (typeof window !== 'undefined' &&
        !window.confirm(`Verify this ${num(a.volume)} KL delivery from ${a.supplier ? String(a.supplier) : 'the vendor'}? This issues the receipt and authenticates the record.`)) return;
    setVerifying(true); setErr(null);
    try { await api.admin.verifyTanker(societyId, rec.id, { verified_by: verifierName }); onSaved(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Verify failed'); setVerifying(false); }
  };

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <ScrollView>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>{isTanker ? 'Tanker delivery' : 'Correct record'}</Text>
              <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8}><Text style={styles.closeTx}>✕</Text></Pressable>
            </View>
            <Text style={styles.sheetMeta}>{String(a.source_type ?? '')} · {fmtISTDate(rec.taken_at)} {fmtISTTime(rec.taken_at)}</Text>

            {isTanker && (
              <View style={styles.verifyBox}>
                {receiptNo ? (
                  <>
                    <Text style={styles.vbOk}>✓ Verified · {receiptNo}</Text>
                    {a.verified_by ? <Text style={styles.vbSub}>by {String(a.verified_by)}</Text> : null}
                    <Button title="🧾 Print receipt" onPress={() => onReceipt(rec.id)} />
                  </>
                ) : canVerify ? (
                  <>
                    <Text style={styles.vbPend}>Awaiting Security Officer / ASO verification.</Text>
                    <Button title={verifying ? 'Verifying…' : 'Verify & issue receipt'} onPress={verify} disabled={verifying} />
                  </>
                ) : (
                  <Text style={styles.vbPend}>Awaiting Security Officer / ASO verification.</Text>
                )}
              </View>
            )}

            {photos.length > 0 && (
              <ScrollView horizontal style={{ marginVertical: spacing(1) }} showsHorizontalScrollIndicator={false}>
                {photos.map((u) => <Image key={u} source={{ uri: u }} style={styles.thumb} />)}
              </ScrollView>
            )}

            {!canEdit && (
              <View style={styles.actions}>
                <Button title="Close" variant="ghost" onPress={onClose} />
              </View>
            )}

            {canEdit && (<>
            <Lbl t={`Meter reading (${rec.unit})`} />
            <TextInput value={value} onChangeText={setValue} keyboardType="numeric" placeholder="meter value" placeholderTextColor={colors.textMuted} style={styles.input} />
            <Text style={styles.hint}>Volume is recomputed as this minus the previous meter.</Text>

            <Lbl t="Receiving window — long fills (optional)" />
            <View style={styles.row2}>
              <DateTimeField label="Started" value={recvStart} onChange={setRecvStart} />
              <DateTimeField label="Stopped" value={recvEnd} onChange={setRecvEnd} />
            </View>
            <Text style={styles.hint}>If the supply ran over a span (Manjeera line or a slow tanker), pick when it started and stopped — the volume is spread across those hours instead of landing in one. Leave blank for an instant delivery.</Text>

            {isTanker && (
              <>
                <Lbl t="Supplier" />
                <TextInput value={supplier} onChangeText={setSupplier} placeholder="supplier" placeholderTextColor={colors.textMuted} style={styles.input} />
                <View style={styles.row2}>
                  <View style={{ flex: 1 }}><Lbl t="TDS (ppm)" /><TextInput value={tds} onChangeText={setTds} keyboardType="numeric" placeholder="e.g. 180" placeholderTextColor={colors.textMuted} style={styles.input} /></View>
                  <View style={{ flex: 1 }}><Lbl t="pH" /><TextInput value={ph} onChangeText={setPh} keyboardType="numeric" placeholder="e.g. 7.2" placeholderTextColor={colors.textMuted} style={styles.input} /></View>
                </View>
                <Lbl t="Tanker no." />
                <TextInput value={tankerNo} onChangeText={setTankerNo} placeholder="optional" placeholderTextColor={colors.textMuted} style={styles.input} />
              </>
            )}

            <Lbl t="Reason for correction (required)" />
            <TextInput value={reason} onChangeText={setReason} placeholder="e.g. wrong supplier entered" placeholderTextColor={colors.textMuted} style={[styles.input, { height: 56 }]} multiline />
            <ErrorText>{err}</ErrorText>
            <View style={styles.actions}>
              <Button title="Cancel" variant="ghost" onPress={onClose} />
              <Button title={busy ? 'Saving…' : 'Save correction'} onPress={save} loading={busy} disabled={busy} />
            </View>
            </>)}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function Lbl({ t }: { t: string }) { return <Text style={styles.lbl}>{t}</Text>; }

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 980, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1.5) },
  filters: { gap: spacing(1), marginBottom: spacing(1.5) },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  chip: { flexDirection: 'row', alignItems: 'center', gap: spacing(0.5), borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipTx: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', textTransform: 'capitalize' },
  chipTxOn: { color: colors.accentText, fontWeight: '800' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dateRow: { flexDirection: 'row', gap: spacing(1), alignItems: 'center', flexWrap: 'wrap' },
  dateInput: { backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border, borderRadius: 8, color: colors.textPrimary, paddingHorizontal: spacing(1.25), paddingVertical: spacing(1), fontSize: 13, minWidth: 150 },
  empty: { color: colors.textMuted, fontSize: 14, textAlign: 'center', paddingVertical: spacing(2) },
  table: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingHorizontal: spacing(1.5), paddingVertical: spacing(1.25), borderBottomWidth: 1, borderBottomColor: colors.border },
  trHead: { backgroundColor: colors.panelElevated },
  th: { color: colors.textMuted, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  td: { color: colors.textPrimary, fontSize: 13 },
  tdMain: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  tdSub: { color: colors.textMuted, fontSize: 11 },
  cWhen: { width: 96 },
  cSrc: { width: 78 },
  cWho: { flex: 1 },
  cNum: { width: 64, textAlign: 'right' },
  cPh: { width: 34, textAlign: 'right', color: colors.textMuted },
  // mobile cards
  mList: { gap: spacing(1) },
  mCard: { gap: spacing(0.75) },
  mTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  srcBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing(0.5), borderWidth: 1, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: spacing(0.25) },
  srcBadgeTx: { fontSize: 11, fontWeight: '800', textTransform: 'capitalize' },
  mWho: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  mMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1.5) },
  mMeta: { color: colors.textMuted, fontSize: 12 },
  mMetaVal: { color: colors.textSecondary, fontWeight: '700' },
  // modal
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: spacing(2) },
  sheet: { backgroundColor: colors.panel, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: spacing(2.5), width: '100%', maxWidth: 480, maxHeight: '88%' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '800' },
  sheetMeta: { color: colors.textSecondary, fontSize: 13, marginTop: 2, textTransform: 'capitalize' },
  closeBtn: { width: 28, height: 28, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border },
  closeTx: { color: colors.textSecondary, fontSize: 14, fontWeight: '800' },
  thumb: { width: 84, height: 84, borderRadius: radius.sm, backgroundColor: colors.panelElevated, marginRight: spacing(1) },
  lbl: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4, marginTop: spacing(1), marginBottom: spacing(0.5) },
  input: { backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border, borderRadius: 8, color: colors.textPrimary, paddingHorizontal: spacing(1.25), paddingVertical: spacing(1), fontSize: 14 },
  hint: { color: colors.textMuted, fontSize: 11, marginTop: 2, fontStyle: 'italic' },
  vfOk: { color: colors.positive, fontSize: 12, fontWeight: '700', marginTop: spacing(0.5) },
  vfPend: { color: colors.warning, fontSize: 12, fontWeight: '700', marginTop: spacing(0.5) },
  verifyBox: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing(1.5), marginTop: spacing(1), gap: spacing(1) },
  vbOk: { color: colors.positive, fontSize: 15, fontWeight: '800' },
  vbPend: { color: colors.warning, fontSize: 13, fontWeight: '600' },
  vbSub: { color: colors.textSecondary, fontSize: 12 },
  subLbl: { color: colors.textSecondary, fontSize: 11, marginBottom: spacing(0.25) },
  row2: { flexDirection: 'row', gap: spacing(1) },
  actions: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing(2) },
});
