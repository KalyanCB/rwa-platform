import { useLocalSearchParams, useRouter } from 'expo-router';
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

const SHIFTS = ['morning', 'evening'] as const;
const isSecurity = (name: string, attrs: Record<string, unknown> | undefined) =>
  !!(attrs && attrs.shift) || /secur|guard/i.test(name);

type Cell = { male: string; female: string; equipment: string; deep_clean: boolean };
const emptyCell = (): Cell => ({ male: '', female: '', equipment: '', deep_clean: false });
const digits = (s: string) => s.replace(/[^0-9]/g, '');
const n = (s: string) => parseInt(s || '0', 10) || 0;

export default function StaffFill() {
  const router = useRouter();
  const { id, tid } = useLocalSearchParams<{ id: string; tid: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const canEdit = privileged || ['FM', 'AFM', 'Security Officer', 'CRM', 'MC'].includes(me?.role ?? '');

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tpl, setTpl] = useState<ChecklistTemplateDetail | null>(null);
  const [cells, setCells] = useState<Record<string, Cell>>({});
  const [notes, setNotes] = useState('');
  const [insights, setInsights] = useState<StaffInsightsOut | null>(null);
  const [deployDate, setDeployDate] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // key per row (+shift for security): taskId|shift
  const ck = (taskId: string, shift?: string) => `${taskId}|${shift ?? ''}`;

  const load = useCallback(() => {
    if (!id || !tid) return;
    setLoading(true);
    Promise.all([
      api.admin.getSociety(id),
      api.admin.getChecklistTemplate(id, tid),
      api.admin.getStaffDeployment(id, tid),
      api.admin.getStaffInsights(id, tid).catch(() => null),
    ])
      .then(([soc, t, dep, ins]) => {
        setSociety(soc); setTpl(t); setNotes(dep.notes ?? ''); setDeployDate(dep.deploy_date);
        setInsights(ins);
        const next: Record<string, Cell> = {};
        for (const ln of dep.lines) {
          if (!ln.task_id) continue;
          next[ck(ln.task_id, ln.shift ?? undefined)] = {
            male: ln.male_count ? String(ln.male_count) : '',
            female: ln.female_count ? String(ln.female_count) : '',
            equipment: ln.equipment ?? '',
            deep_clean: ln.deep_clean,
          };
        }
        setCells(next);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, tid]);
  useEffect(() => { load(); }, [load]);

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
        const sec_security = isSecurity(sec.name, sec.attrs);
        for (const task of sec.tasks) {
          const shifts = sec_security ? SHIFTS : [undefined];
          for (const sh of shifts) {
            const c = cells[ck(task.id, sh)];
            if (!c) continue;
            const male = n(c.male), female = n(c.female);
            if (male === 0 && female === 0 && !c.deep_clean && !c.equipment.trim()) continue;
            lines.push({
              task_id: task.id, section_id: sec.id, area_label: task.text,
              tower_label: sec_security ? null : task.text,
              shift: sh ?? null, male_count: male, female_count: female,
              equipment: c.equipment.trim() || null, deep_clean: c.deep_clean, display_order: order++,
            });
          }
        }
      }
      await api.admin.saveStaffDeployment(id, tid, { notes: notes.trim() || null, actor: me?.name ?? null, lines });
      const ins = await api.admin.getStaffInsights(id, tid).catch(() => null);
      setInsights(ins);
      setSavedAt(new Date().toLocaleTimeString());
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); }
    finally { setSaving(false); }
  };

  const numInput = (key: string, field: 'male' | 'female', placeholder: string, fill = false) => (
    <TextInput
      editable={canEdit}
      value={cells[key]?.[field] ?? ''}
      onChangeText={(v) => setCell(key, { [field]: digits(v) })}
      placeholder={placeholder} placeholderTextColor={colors.textMuted}
      keyboardType="number-pad" style={[styles.num, fill && styles.numFill]}
    />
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
          <Text style={styles.subtitle}>Daily staff deployment{deployDate ? ` · ${deployDate}` : ''}. Fill the headcount per area/post.</Text>
        </View>
        {canEdit && <Button title={saving ? 'Saving…' : 'Save'} onPress={save} disabled={saving || loading} />}
      </View>
      <ErrorText>{error}</ErrorText>
      {savedAt && <Text style={styles.saved}>Saved at {savedAt}</Text>}

      {/* totals */}
      <Card style={styles.totals}>
        <View style={styles.totCell}><Text style={styles.totNum}>{totals.total}</Text><Text style={styles.totLabel}>Total</Text></View>
        <View style={styles.totCell}><Text style={styles.totNum}>{totals.male}</Text><Text style={styles.totLabel}>Male</Text></View>
        <View style={styles.totCell}><Text style={styles.totNum}>{totals.female}</Text><Text style={styles.totLabel}>Female</Text></View>
      </Card>

      {/* deep-clean compliance */}
      {insights && insights.towers.length > 0 && (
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
        tpl?.sections.length ? tpl.sections.map((sec) => {
          const sec_security = isSecurity(sec.name, sec.attrs);
          return (
            <View key={sec.id} style={styles.section}>
              <Text style={styles.secHead}>{sec.name}{sec_security ? '  · by shift' : ''}</Text>
              {sec.tasks.length === 0 && <Text style={styles.muted}>No rows — add them in the form builder.</Text>}
              {sec.tasks.map((task) => sec_security ? (
                <Card key={task.id} style={styles.row}>
                  <Text style={styles.rowName}>{task.text}</Text>
                  {SHIFTS.map((sh) => (
                    <View key={sh} style={styles.shiftRow}>
                      <Text style={styles.shiftLabel}>{sh === 'morning' ? '🌅 Morning' : '🌆 Evening'}</Text>
                      {numInput(ck(task.id, sh), 'male', 'M')}
                      {numInput(ck(task.id, sh), 'female', 'F')}
                    </View>
                  ))}
                </Card>
              ) : (
                <Card key={task.id} style={styles.row}>
                  <Text style={styles.rowName}>{task.text}</Text>
                  {/* 1) deployed count — Male / Female / Total */}
                  <View style={styles.countsRow}>
                    <View style={styles.countField}>
                      <Text style={styles.countLabel}>Male</Text>
                      {numInput(ck(task.id), 'male', '0', true)}
                    </View>
                    <View style={styles.countField}>
                      <Text style={styles.countLabel}>Female</Text>
                      {numInput(ck(task.id), 'female', '0', true)}
                    </View>
                    <View style={styles.countField}>
                      <Text style={styles.countLabel}>Total</Text>
                      <Text style={styles.rowTotal}>{n(cells[ck(task.id)]?.male ?? '') + n(cells[ck(task.id)]?.female ?? '')}</Text>
                    </View>
                  </View>
                  {/* 2) machine / equipment info */}
                  <TextInput
                    editable={canEdit}
                    value={cells[ck(task.id)]?.equipment ?? ''}
                    onChangeText={(v) => setCell(ck(task.id), { equipment: v })}
                    placeholder="Machine / equipment info (e.g. Auto scrubber)" placeholderTextColor={colors.textMuted}
                    style={styles.equipFull}
                  />
                  {/* 3) deep-clean toggle */}
                  <Pressable
                    disabled={!canEdit}
                    onPress={() => setCell(ck(task.id), { deep_clean: !(cells[ck(task.id)]?.deep_clean) })}
                    style={[styles.dcToggleFull, cells[ck(task.id)]?.deep_clean && styles.dcToggleOn]}
                  >
                    <Text style={[styles.dcToggleTx, cells[ck(task.id)]?.deep_clean && styles.dcToggleTxOn]}>
                      {cells[ck(task.id)]?.deep_clean ? '✓ Deep clean scheduled' : 'Mark deep clean'}
                    </Text>
                  </Pressable>
                </Card>
              ))}
            </View>
          );
        }) : (
          <Card><Text style={styles.muted}>This layout has no departments/rows yet. {privileged ? 'Add them in the form builder.' : 'Ask MC/management to set it up.'}</Text></Card>
        )
      )}

      <Text style={styles.secHead}>Notes</Text>
      <TextInput
        editable={canEdit}
        value={notes} onChangeText={setNotes} multiline
        placeholder="Day notes (optional)" placeholderTextColor={colors.textMuted} style={styles.notes}
      />
      {canEdit && <Button title={saving ? 'Saving…' : 'Save deployment'} onPress={save} disabled={saving || loading} />}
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
  shiftRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginTop: spacing(0.75) },
  shiftLabel: { color: colors.textSecondary, fontSize: 13, flex: 1 },
  num: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, color: colors.textPrimary, backgroundColor: colors.inputBg, width: 64, textAlign: 'center', paddingVertical: spacing(0.75), fontSize: 16 },
  numFill: { width: '100%' },
  equipFull: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, color: colors.textPrimary, backgroundColor: colors.inputBg, paddingHorizontal: spacing(1), paddingVertical: spacing(0.85), fontSize: 13, marginTop: spacing(1) },
  dcToggleFull: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingVertical: spacing(1), alignItems: 'center', marginTop: spacing(0.75) },
  dcToggleOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  dcToggleTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  dcToggleTxOn: { color: '#0b1016' },
  notes: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, color: colors.textPrimary, backgroundColor: colors.inputBg, padding: spacing(1), minHeight: 60, marginBottom: spacing(1.5) },
});
