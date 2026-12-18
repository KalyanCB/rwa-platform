import { useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';

import type { ChecklistTemplateDetail, SocietyResponse, StaffInsightsOut, StaffLineIn } from '@rwa/api';

import { api } from '../../../../../src/api';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../../src/components';
import { useAuthStore } from '../../../../../src/store';
import { colors, radius, spacing } from '../../../../../src/theme';

const DEFAULT_SHIFTS = ['morning', 'evening'];
const isSecurity = (name: string, attrs: Record<string, unknown> | undefined) =>
  !!(attrs && attrs.shift) || /secur|guard/i.test(name);
const shiftName = (s: string) => (s === 'morning' ? 'Morning' : s === 'evening' ? 'Evening' : s);
const shiftLabel = (s: string) => (s === 'morning' ? '🌅 Morning' : s === 'evening' ? '🌆 Evening' : s);

type Cell = { male: string; female: string; equipment: string; deep_clean: boolean };
const emptyCell = (): Cell => ({ male: '', female: '', equipment: '', deep_clean: false });
const digits = (s: string) => s.replace(/[^0-9]/g, '');
const n = (s: string) => parseInt(s || '0', 10) || 0;

export default function StaffFill() {
  const { id, tid } = useLocalSearchParams<{ id: string; tid: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  // Maker-checker: FM/AFM fill & submit, CRM / Security Officer verify.
  // Policy: field + supervisor staff ENTER the deployment sheet; FM/AFM and above VERIFY.
  const canSubmit = privileged || ['FM', 'AFM', 'MC', 'Security Officer', 'ASO',
    'HK Supervisor', 'MEP Supervisor', 'MEP', 'Plumber', 'Electrician',
    'STP Operator', 'Gas Operator', 'Fire Operator'].includes(me?.role ?? '');
  const canVerify = privileged || ['FM', 'AFM'].includes(me?.role ?? '');
  const canEdit = canSubmit;  // editing the sheet = (re)submitting it

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tpl, setTpl] = useState<ChecklistTemplateDetail | null>(null);
  const [cells, setCells] = useState<Record<string, Cell>>({});
  const [notes, setNotes] = useState('');
  const [insights, setInsights] = useState<StaffInsightsOut | null>(null);
  const [deployDate, setDeployDate] = useState('');
  const [shift, setShift] = useState('');
  const [status, setStatus] = useState('draft');
  const [verifiedBy, setVerifiedBy] = useState<string | null>(null);
  const [verifiedAt, setVerifiedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Shift set for this layout: an explicit attrs.shifts list (e.g. MEP's A/B/C/General) wins;
  // otherwise a Security department implies the morning/evening default; otherwise single-fill.
  const shifts = useMemo<string[]>(() => {
    const a = (tpl?.attrs as Record<string, unknown> | undefined)?.shifts;
    if (Array.isArray(a) && a.length) return a.map(String);
    if (tpl?.sections.some((s) => isSecurity(s.name, s.attrs))) return DEFAULT_SHIFTS;
    return [];
  }, [tpl]);
  const shiftMode = shifts.length > 0;
  const effShift = shiftMode ? shift : '';
  useEffect(() => { if (shifts.length && !shifts.includes(shift)) setShift(shifts[0] ?? ''); }, [shifts, shift]);

  // Load the template + insights once.
  useEffect(() => {
    if (!id || !tid) return;
    setLoading(true);
    Promise.all([
      api.admin.getSociety(id),
      api.admin.getChecklistTemplate(id, tid),
      api.admin.getStaffInsights(id, tid).catch(() => null),
    ])
      .then(([soc, t, ins]) => { setSociety(soc); setTpl(t); setInsights(ins); })
      .catch((e: unknown) => { setError(e instanceof Error ? e.message : 'Failed to load'); setLoading(false); });
  }, [id, tid]);

  // Load the deployment sheet for the current shift (reloads when shift changes).
  const loadDeployment = useCallback((sh: string) => {
    if (!id || !tid) return;
    setLoading(true); setError(null);
    api.admin.getStaffDeployment(id, tid, undefined, sh)
      .then((dep) => {
        setNotes(dep.notes ?? ''); setDeployDate(dep.deploy_date);
        setStatus(dep.status); setVerifiedBy(dep.verified_by); setVerifiedAt(dep.verified_at);
        const next: Record<string, Cell> = {};
        for (const ln of dep.lines) {
          if (!ln.task_id) continue;
          next[ln.task_id] = {
            male: ln.male_count ? String(ln.male_count) : '',
            female: ln.female_count ? String(ln.female_count) : '',
            equipment: ln.equipment ?? '',
            deep_clean: ln.deep_clean,
          };
        }
        setCells(next);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load sheet'))
      .finally(() => setLoading(false));
  }, [id, tid]);

  useEffect(() => { if (tpl) loadDeployment(effShift); }, [tpl, effShift, loadDeployment]);

  const setCell = (key: string, patch: Partial<Cell>) =>
    setCells((c) => ({ ...c, [key]: { ...(c[key] ?? emptyCell()), ...patch } }));

  const totals = useMemo(() => {
    let male = 0, female = 0;
    for (const c of Object.values(cells)) { male += n(c.male); female += n(c.female); }
    return { male, female, total: male + female };
  }, [cells]);

  const save = async () => {
    if (!id || !tid || !tpl) return;
    setSaving(true); setError(null);
    try {
      const lines: StaffLineIn[] = [];
      let order = 0;
      for (const sec of tpl.sections) {
        for (const task of sec.tasks) {
          const c = cells[task.id];
          if (!c) continue;
          const male = n(c.male), female = n(c.female);
          const hasEquip = !shiftMode && !!c.equipment.trim();
          const hasDeep = !shiftMode && c.deep_clean;
          if (male === 0 && female === 0 && !hasEquip && !hasDeep) continue;
          lines.push({
            task_id: task.id, section_id: sec.id, area_label: task.text,
            tower_label: shiftMode ? null : task.text,
            shift: shiftMode ? shift : null, male_count: male, female_count: female,
            equipment: hasEquip ? c.equipment.trim() : null, deep_clean: hasDeep, display_order: order++,
          });
        }
      }
      const dep = await api.admin.saveStaffDeployment(id, tid, { notes: notes.trim() || null, actor: me?.name ?? null, lines }, undefined, effShift);
      setStatus(dep.status); setVerifiedBy(dep.verified_by); setVerifiedAt(dep.verified_at);
      if (!shiftMode) setInsights(await api.admin.getStaffInsights(id, tid).catch(() => null));
      setSavedAt(new Date().toLocaleTimeString());
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); }
    finally { setSaving(false); }
  };

  const verify = async () => {
    if (!id || !tid) return;
    setSaving(true); setError(null);
    try {
      const dep = await api.admin.verifyStaffDeployment(id, tid, { actor: me?.name ?? null }, undefined, effShift);
      setStatus(dep.status); setVerifiedBy(dep.verified_by); setVerifiedAt(dep.verified_at);
      setSavedAt(new Date().toLocaleTimeString());
    } catch (e) { setError(e instanceof Error ? e.message : 'Verify failed'); }
    finally { setSaving(false); }
  };

  const numInput = (key: string, field: 'male' | 'female') => (
    <TextInput
      editable={canEdit}
      value={cells[key]?.[field] ?? ''}
      onChangeText={(v) => setCell(key, { [field]: digits(v) })}
      placeholder="0" placeholderTextColor={colors.textMuted}
      keyboardType="number-pad" style={styles.num}
    />
  );

  const countsRow = (key: string) => (
    <View style={styles.countsRow}>
      <View style={styles.countField}><Text style={styles.countLabel}>Male</Text>{numInput(key, 'male')}</View>
      <View style={styles.countField}><Text style={styles.countLabel}>Female</Text>{numInput(key, 'female')}</View>
      <View style={styles.countField}>
        <Text style={styles.countLabel}>Total</Text>
        <Text style={styles.rowTotal}>{n(cells[key]?.male ?? '') + n(cells[key]?.female ?? '')}</Text>
      </View>
    </View>
  );

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services', href: `/society/${id}/softservices` }, { label: tpl?.name ?? 'Staff Deployment' },
      ]} />
      <View style={styles.titleRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{tpl?.name ?? 'Staff Deployment'}</Text>
          <Text style={styles.subtitle}>
            Daily staff deployment{deployDate ? ` · ${deployDate}` : ''}
            {shiftMode ? ` · ${shiftName(shift)} shift` : ''}.
          </Text>
        </View>
        {canEdit && <Button title={saving ? 'Saving…' : status === 'verified' ? 'Re-submit' : 'Save'} onPress={save} disabled={saving || loading} />}
      </View>

      {/* maker-checker status + verify */}
      <View style={styles.statusRow}>
        <View style={[styles.statusChip,
          status === 'verified' ? styles.chipVerified : status === 'submitted' ? styles.chipSubmitted : styles.chipDraft]}>
          <Text style={styles.statusChipTx}>
            {status === 'verified' ? `✓ Verified${verifiedBy ? ` · ${verifiedBy}` : ''}` : status === 'submitted' ? 'Submitted — awaiting verify' : 'Draft'}
          </Text>
        </View>
        {canVerify && status === 'submitted' && (
          <Button title={saving ? '…' : 'Verify'} onPress={verify} disabled={saving || loading} />
        )}
      </View>

      <ErrorText>{error}</ErrorText>
      {savedAt && <Text style={styles.saved}>Saved at {savedAt}</Text>}

      {/* shift selector — the sheet is filled once per shift */}
      {shiftMode && (
        <>
          <View style={styles.shiftBar}>
            {shifts.map((sh) => (
              <Pressable key={sh} onPress={() => setShift(sh)} style={[styles.shiftBtn, shift === sh && styles.shiftBtnOn]}>
                <Text style={[styles.shiftBtnTx, shift === sh && styles.shiftBtnTxOn]}>{shiftLabel(sh)}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.shiftHint}>Fill and Save each shift separately — each shift is its own sheet.</Text>
        </>
      )}

      {/* totals */}
      <Card style={styles.totals}>
        <View style={styles.totCell}><Text style={styles.totNum}>{totals.total}</Text><Text style={styles.totLabel}>Total</Text></View>
        <View style={styles.totCell}><Text style={styles.totNum}>{totals.male}</Text><Text style={styles.totLabel}>Male</Text></View>
        <View style={styles.totCell}><Text style={styles.totNum}>{totals.female}</Text><Text style={styles.totLabel}>Female</Text></View>
      </Card>

      {/* deep-clean compliance (housekeeping only) */}
      {!shiftMode && insights && insights.towers.length > 0 && (
        <Card style={styles.insight}>
          <Text style={styles.insightHead}>
            Deep-clean (last {insights.window_days}d){insights.overdue_count ? ` · ${insights.overdue_count} overdue` : ' · all on track'}
          </Text>
          <View style={styles.chipWrap}>
            {insights.towers.map((t) => (
              <View key={t.tower_label} style={[styles.dcChip, t.compliant ? styles.dcOk : styles.dcBad]}>
                <Text style={styles.dcTx}>{t.compliant ? '✓' : '⚠'} {t.tower_label}{t.days_ago != null ? ` · ${t.days_ago}d` : ''}</Text>
              </View>
            ))}
          </View>
        </Card>
      )}

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : (
        tpl?.sections.length ? tpl.sections.map((sec) => (
          <View key={sec.id} style={styles.section}>
            <Text style={styles.secHead}>{sec.name}</Text>
            {sec.tasks.length === 0 && <Text style={styles.muted}>No rows — add them in Build Forms.</Text>}
            {sec.tasks.map((task) => (
              <Card key={task.id} style={styles.row}>
                <Text style={styles.rowName}>{task.text}</Text>
                {countsRow(task.id)}
                {!shiftMode && (
                  <>
                    <TextInput
                      editable={canEdit}
                      value={cells[task.id]?.equipment ?? ''}
                      onChangeText={(v) => setCell(task.id, { equipment: v })}
                      placeholder="Machine / equipment info (e.g. Auto scrubber)" placeholderTextColor={colors.textMuted}
                      style={styles.equipFull}
                    />
                    <Pressable
                      disabled={!canEdit}
                      onPress={() => setCell(task.id, { deep_clean: !(cells[task.id]?.deep_clean) })}
                      style={[styles.dcToggleFull, cells[task.id]?.deep_clean && styles.dcToggleOn]}
                    >
                      <Text style={[styles.dcToggleTx, cells[task.id]?.deep_clean && styles.dcToggleTxOn]}>
                        {cells[task.id]?.deep_clean ? '✓ Deep clean scheduled' : 'Mark deep clean'}
                      </Text>
                    </Pressable>
                  </>
                )}
              </Card>
            ))}
          </View>
        )) : (
          <Card><Text style={styles.muted}>This layout has no departments/rows yet. {privileged ? 'Add them in Build Forms.' : 'Ask MC/management to set it up.'}</Text></Card>
        )
      )}

      <Text style={styles.secHead}>Notes</Text>
      <TextInput
        editable={canEdit}
        value={notes} onChangeText={setNotes} multiline
        placeholder="Day notes (optional)" placeholderTextColor={colors.textMuted} style={styles.notes}
      />
      {canEdit && <Button title={saving ? 'Saving…' : `Save ${shiftMode ? shiftName(shift) + ' shift' : 'deployment'}`} onPress={save} disabled={saving || loading} />}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 900, width: '100%', alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2), marginBottom: spacing(1) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5) },
  saved: { color: colors.positive, fontSize: 12, marginBottom: spacing(1) },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(1) },
  statusChip: { borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.4), borderWidth: 1 },
  statusChipTx: { fontSize: 12, fontWeight: '700', color: colors.textPrimary },
  chipDraft: { borderColor: colors.border, backgroundColor: 'transparent' },
  chipSubmitted: { borderColor: colors.warning, backgroundColor: colors.warning + '22' },
  chipVerified: { borderColor: colors.positive, backgroundColor: colors.positive + '22' },
  shiftBar: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1), marginTop: spacing(1) },
  shiftBtn: { flexGrow: 1, flexBasis: 90, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingVertical: spacing(1), alignItems: 'center' },
  shiftBtnOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  shiftBtnTx: { color: colors.textSecondary, fontSize: 14, fontWeight: '700' },
  shiftBtnTxOn: { color: '#0b1016' },
  shiftHint: { color: colors.textMuted, fontSize: 12, marginTop: spacing(0.5), marginBottom: spacing(0.5) },
  totals: { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: spacing(1.5), marginVertical: spacing(1) },
  totCell: { alignItems: 'center' },
  totNum: { color: colors.textPrimary, fontSize: 26, fontWeight: '800' },
  totLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '700', textTransform: 'uppercase' },
  insight: { marginBottom: spacing(1.5) },
  insightHead: { color: colors.textSecondary, fontSize: 13, fontWeight: '800', marginBottom: spacing(0.75) },
  chipWrap: { flexDirection: 'row', gap: spacing(0.75), flexWrap: 'wrap' },
  dcChip: { borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 3, borderWidth: 1 },
  dcOk: { borderColor: colors.positive, backgroundColor: colors.positive + '18' },
  dcBad: { borderColor: colors.negative, backgroundColor: colors.negative + '18' },
  dcTx: { color: colors.textPrimary, fontSize: 12, fontWeight: '600' },
  section: { marginTop: spacing(1.5) },
  secHead: { color: colors.textPrimary, fontSize: 15, fontWeight: '800', marginTop: spacing(2), marginBottom: spacing(0.75) },
  muted: { color: colors.textMuted, fontSize: 13 },
  row: { marginBottom: spacing(1) },
  rowName: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginBottom: spacing(0.75) },
  countsRow: { flexDirection: 'row', gap: spacing(1), alignItems: 'flex-end' },
  countField: { flex: 1 },
  countLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', marginBottom: 2 },
  rowTotal: { color: colors.textPrimary, fontSize: 18, fontWeight: '800', paddingVertical: spacing(0.5), textAlign: 'center' },
  num: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, color: colors.textPrimary, backgroundColor: colors.inputBg, width: '100%', textAlign: 'center', paddingVertical: spacing(0.75), fontSize: 16 },
  equipFull: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, color: colors.textPrimary, backgroundColor: colors.inputBg, paddingHorizontal: spacing(1), paddingVertical: spacing(0.85), fontSize: 13, marginTop: spacing(1) },
  dcToggleFull: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingVertical: spacing(1), alignItems: 'center', marginTop: spacing(0.75) },
  dcToggleOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  dcToggleTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  dcToggleTxOn: { color: '#0b1016' },
  notes: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, color: colors.textPrimary, backgroundColor: colors.inputBg, padding: spacing(1), minHeight: 60, marginBottom: spacing(1.5) },
});
