import { useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { ReadingLogDetail, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { dtIST, fmtISTTime } from '../../../../../src/datetime';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { ErrorText } from '../../../../../src/components';
import { useAuthStore } from '../../../../../src/store';
import { colors, radius, spacing } from '../../../../../src/theme';

const dt = dtIST;
const num = (s: string | null | undefined) => (s == null ? '—' : Number(s).toLocaleString());

// Mirrors backend require_softservice_fill (Readers + FM/AFM + committee/admin).
const FILL_ROLES = new Set([
  'Housekeeping', 'HK Supervisor', 'AFM', 'ASO', 'Security Officer', 'FM', 'CRM', 'MC',
  'MEP', 'MEP Supervisor', 'Plumber', 'Electrician', 'STP Operator', 'Gas Operator', 'Fire Operator',
]);

export default function LogDetailScreen() {
  const { id, lid } = useLocalSearchParams<{ id: string; lid: string }>();
  const me = useAuthStore((s) => s.me);
  const canEdit = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee'
    || FILL_ROLES.has(me?.role ?? '');
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [log, setLog] = useState<ReadingLogDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  // inline correction
  const [editId, setEditId] = useState<string | null>(null);
  const [editVal, setEditVal] = useState('');
  const [saving, setSaving] = useState(false);

  const loadLog = useCallback(() => {
    if (!id || !lid) return;
    api.admin.getReadingLog(id, lid).then(setLog).catch((e: unknown) =>
      setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id, lid]);

  useEffect(() => {
    if (!id || !lid) return;
    Promise.all([api.admin.getSociety(id), api.admin.getReadingLog(id, lid)])
      .then(([soc, l]) => { setSociety(soc); setLog(l); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id, lid]);

  const startEdit = (rid: string, value: string | null) => { setEditId(rid); setEditVal(value ?? ''); setError(null); };
  const cancelEdit = () => { setEditId(null); setEditVal(''); };
  const saveEdit = async (rid: string) => {
    if (!id || !lid) return;
    setSaving(true); setError(null);
    try {
      await api.admin.correctReading(id, lid, rid, { value: editVal.trim() === '' ? null : editVal.trim() });
      cancelEdit();
      loadLog();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Correction failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Readings', href: `/society/${id}/readings` }, { label: log?.template_name ?? 'Log' },
      ]} />

      {!log ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{log.template_name ?? 'Reading log'}</Text>
              <Text style={styles.subtitle}>{dt(log.taken_at)}{log.reader ? ` · ${log.reader}` : ''} · {log.reading_count} readings</Text>
              {log.submitted_by ? (
                <Text style={styles.submitted}>📝 submitted by {log.submitted_by}{log.submitted_by_login ? ` (${log.submitted_by_login})` : ''}</Text>
              ) : null}
            </View>
            <View style={styles.statusBadge}><Text style={styles.statusText}>{log.status}</Text></View>
          </View>
          <ErrorText>{error}</ErrorText>

          <View style={styles.table}>
            <View style={[styles.row, styles.headRow]}>
              <Text style={[styles.cSub, styles.headText]}>Subject</Text>
              <Text style={[styles.cVal, styles.headText]}>Value</Text>
              <Text style={[styles.cCons, styles.headText]}>Consumption</Text>
              <Text style={[styles.cTime, styles.headText]}>Time</Text>
              {canEdit && <Text style={[styles.cAct, styles.headText]} />}
            </View>
            {log.readings.map((r) => {
              const editing = editId === r.id;
              const superseded = r.superseded_by != null;
              return (
                <View key={r.id} style={[styles.row, superseded && styles.supersededRow]}>
                  <View style={styles.cSub}>
                    <Text style={styles.subLabel} numberOfLines={2}>{r.subject_label}</Text>
                    <Text style={styles.subMetric} numberOfLines={1}>{r.metric}{superseded ? ' · superseded' : ''}</Text>
                  </View>
                  {editing ? (
                    <TextInput
                      style={styles.input} value={editVal} onChangeText={setEditVal}
                      keyboardType="numeric" autoFocus placeholder="new value"
                      placeholderTextColor={colors.textMuted}
                    />
                  ) : (
                    <Text style={styles.cVal} numberOfLines={2}>{num(r.value)} <Text style={styles.unit}>{r.unit}</Text></Text>
                  )}
                  <Text style={styles.cCons} numberOfLines={1}>
                    {r.consumption == null ? '—' : <>{num(r.consumption)} <Text style={styles.unit}>{r.unit}</Text></>}
                  </Text>
                  <Text style={styles.cTime}>{fmtISTTime(r.taken_at)}</Text>
                  {canEdit && (
                    <View style={styles.cAct}>
                      {editing ? (
                        <View style={styles.editBtns}>
                          <Pressable disabled={saving} onPress={() => saveEdit(r.id)} style={styles.saveBtn}>
                            <Text style={styles.saveTxt}>{saving ? '…' : 'Save'}</Text>
                          </Pressable>
                          <Pressable disabled={saving} onPress={cancelEdit} style={styles.cancelBtn}>
                            <Text style={styles.cancelTxt}>Cancel</Text>
                          </Pressable>
                        </View>
                      ) : !superseded ? (
                        <Pressable onPress={() => startEdit(r.id, r.value)} style={styles.editBtn}>
                          <Text style={styles.editTxt}>Edit</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  )}
                </View>
              );
            })}
          </View>
          {canEdit && <Text style={styles.hint}>Corrections keep the original (shown dimmed as “superseded”); the new value takes over.</Text>}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(2) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5) },
  submitted: { color: colors.textMuted, fontSize: 12, marginTop: spacing(0.5), fontWeight: '600' },
  statusBadge: { backgroundColor: colors.panelElevated, borderRadius: 999, paddingHorizontal: spacing(1.5), paddingVertical: spacing(0.5) },
  statusText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', textTransform: 'capitalize' },
  table: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing(1), paddingHorizontal: spacing(1.25), borderTopColor: colors.border, borderTopWidth: 1, gap: spacing(1) },
  headRow: { borderTopWidth: 0, backgroundColor: colors.panelElevated },
  supersededRow: { opacity: 0.45 },
  headText: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  cSub: { flex: 2.2 },
  subLabel: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  subMetric: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
  cVal: { flex: 1.3, color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  cCons: { flex: 1.3, color: colors.accent, fontSize: 13, fontWeight: '600' },
  unit: { color: colors.textSecondary, fontWeight: '400' },
  cTime: { flex: 0.8, color: colors.textMuted, fontSize: 12, textAlign: 'right' },
  cAct: { flex: 1.1, alignItems: 'flex-end' },
  input: { flex: 1.3, color: colors.textPrimary, fontSize: 13, backgroundColor: colors.panelElevated, borderColor: colors.accent, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.5) },
  editBtn: { paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5), borderRadius: radius.sm, borderColor: colors.border, borderWidth: 1 },
  editTxt: { color: colors.accent, fontSize: 12, fontWeight: '600' },
  editBtns: { flexDirection: 'row', gap: spacing(0.75) },
  saveBtn: { paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5), borderRadius: radius.sm, backgroundColor: colors.accent },
  saveTxt: { color: '#07131f', fontSize: 12, fontWeight: '700' },
  cancelBtn: { paddingHorizontal: spacing(1), paddingVertical: spacing(0.5), borderRadius: radius.sm, borderColor: colors.border, borderWidth: 1 },
  cancelTxt: { color: colors.textSecondary, fontSize: 12 },
  hint: { color: colors.textMuted, fontSize: 12, marginTop: spacing(1.5) },
});
