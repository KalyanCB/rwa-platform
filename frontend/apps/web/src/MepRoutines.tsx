import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { ChecklistSubmissionOut, ChecklistTemplateOut, DayPlanItemOut, DayPlanOut, MemberOut } from '@rwa/api';

import { api } from './api';
import { Button, Card, ErrorText } from './components';
import { isoToIstLocal, nowIST } from './datetime';
import { useAuthStore } from './store';
import { colors, radius, spacing } from './theme';

const DEPT = 'MEP';
const ASSIGN_ROLES = ['MEP', 'MEP Supervisor', 'Plumber', 'Electrician', 'STP Operator', 'Gas Operator', 'Fire Operator'];

// Web-only app → native controls (same approach as the Soft Services day plan).
function WebMultiSelect({ values, onChange, options, disabled }: {
  values: string[]; onChange: (v: string[]) => void; options: { value: string; label: string }[]; disabled?: boolean;
}) {
  return React.createElement('select', {
    multiple: true, disabled, value: values,
    onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange(Array.from(e.target.selectedOptions).map((o) => o.value)),
    style: { background: colors.inputBg, color: colors.textPrimary, border: `1px solid ${colors.border}`, borderRadius: 7, padding: '2px 4px', fontSize: 11.5, width: 128, minWidth: 128, maxWidth: 128, height: 46, opacity: disabled ? 0.6 : 1 },
  }, options.map((o) => React.createElement('option', { key: o.value, value: o.value }, o.label)));
}
function WebToggle({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return React.createElement('input', {
    type: 'checkbox', checked: on, disabled,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.checked),
    style: { width: 18, height: 18, accentColor: colors.accent, cursor: disabled ? 'default' : 'pointer' },
  });
}

/**
 * MEP daily-routines engine for one discipline (Water / STP / Electricity / Fire / Lifts).
 * Reuses the dept='MEP' day plan (assign · Planned for Today · freeze · fill) but shows only the
 * checklists whose ChecklistTemplate attrs.group is in `groups`.
 */
export function MepRoutines({ id, groups }: { id: string; groups: string[] }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const canPlan = privileged || ['FM', 'AFM', 'MC'].includes(me?.role ?? '');

  const [templates, setTemplates] = useState<ChecklistTemplateOut[]>([]);
  const [subs, setSubs] = useState<ChecklistSubmissionOut[]>([]);
  const [dayPlan, setDayPlan] = useState<DayPlanOut | null>(null);
  const [members, setMembers] = useState<MemberOut[]>([]);
  const [planBusy, setPlanBusy] = useState<string | null>(null);
  const [freezing, setFreezing] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ daily: true, weekly: false, monthly: false, quarterly: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([
      api.admin.listChecklistTemplates(id, undefined, 'checklist', DEPT).catch(() => []),
      api.admin.listChecklistSubmissions(id).catch(() => []),
      api.admin.getDayPlan(id, undefined, DEPT).catch(() => null),
      api.admin.getMembers(id).catch(() => []),
    ])
      .then(([ts, ss, plan, mem]) => { setTemplates(ts); setSubs(ss); setDayPlan(plan); setMembers(mem); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const groupById = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of templates) m.set(t.id, String(t.attrs?.group ?? '').toLowerCase());
    return m;
  }, [templates]);
  const mine = (arr: DayPlanItemOut[]) => arr.filter((i) => groups.includes(groupById.get(i.template_id) ?? ''));

  const assignOptions = members.filter((m) => ASSIGN_ROLES.includes(m.role ?? '')).map((m) => ({ value: m.id, label: m.name }));

  const planKey = (i: DayPlanItemOut) => `${i.template_id}:${i.cluster_id ?? ''}`;
  const patchPlanItem = (key: string, patch: Partial<DayPlanItemOut>) =>
    setDayPlan((dp) => {
      if (!dp) return dp;
      const fix = (arr: DayPlanItemOut[]) => arr.map((i) => (planKey(i) === key ? { ...i, ...patch } : i));
      return { ...dp, daily: fix(dp.daily), weekly: fix(dp.weekly), monthly: fix(dp.monthly), quarterly: fix(dp.quarterly) };
    });

  const updatePlan = async (item: DayPlanItemOut, body: { included?: boolean; assignee_membership_ids?: string[] }) => {
    if (!id) return;
    setPlanBusy(planKey(item)); setError(null);
    const optimistic: Partial<DayPlanItemOut> = { ...body };
    if ('assignee_membership_ids' in body) {
      const ids = body.assignee_membership_ids ?? [];
      optimistic.assignee_ids = ids;
      optimistic.assignee_labels = ids.map((i) => members.find((m) => m.id === i)?.name ?? '?');
    }
    patchPlanItem(planKey(item), optimistic);
    try {
      await api.admin.upsertDayPlan(id, { template_id: item.template_id, cluster_id: item.cluster_id, ...body, actor: me?.name ?? null }, undefined, DEPT);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update plan');
      api.admin.getDayPlan(id, undefined, DEPT).then(setDayPlan).catch(() => {});
    } finally { setPlanBusy(null); }
  };

  const setFrozen = async (freeze: boolean) => {
    if (!id) return;
    setFreezing(true); setError(null);
    try {
      setDayPlan(freeze
        ? await api.admin.freezeDayPlan(id, me?.name ?? null, undefined, DEPT)
        : await api.admin.unfreezeDayPlan(id, undefined, DEPT));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Freeze failed');
    } finally { setFreezing(false); }
  };

  const todayISO = nowIST().slice(0, 10);
  const subForItem = (item: DayPlanItemOut) => subs.find((su) =>
    su.template_id === item.template_id &&
    (item.cluster_id ? su.cluster_id === item.cluster_id : true) &&
    isoToIstLocal(su.performed_at).slice(0, 10) === todayISO);
  const goChecklist = (item: DayPlanItemOut) => {
    const sub = subForItem(item);
    if (sub && sub.status !== 'open') { router.push(`/society/${id}/softservices/submission/${sub.id}`); return; }
    // Tower-scoped checklists (e.g. per-tower fire pump room) carry the cluster so the round is
    // recorded against the right tower and the fill screen shows which one.
    const q = item.cluster_id
      ? `?cluster_id=${item.cluster_id}&loc=${encodeURIComponent(item.cluster_label ?? '')}`
      : '';
    router.push(`/society/${id}/softservices/fill/${item.template_id}${q}`);
  };

  if (loading) return <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />;

  const myItems = dayPlan
    ? mine([...dayPlan.daily, ...dayPlan.weekly, ...dayPlan.monthly, ...dayPlan.quarterly])
        .filter((i) => i.included && !!me?.membership_id && (i.assignee_ids?.includes(me.membership_id) || i.assignee_membership_id === me.membership_id))
    : [];
  const totalForDiscipline = dayPlan
    ? mine(dayPlan.daily).length + mine(dayPlan.weekly).length + mine(dayPlan.monthly).length + mine(dayPlan.quarterly).length
    : 0;

  return (
    <View>
      <ErrorText>{error}</ErrorText>

      {myItems.length > 0 && (
        <>
          <Text style={styles.section}>My checklists today</Text>
          {myItems.map((item) => {
            const done = !!subForItem(item);
            return (
              <Pressable key={planKey(item)} onPress={() => goChecklist(item)} style={({ pressed }) => [pressed && { opacity: 0.85 }]}>
                <Card style={styles.subCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.subName}>{item.cluster_label ?? item.name}</Text>
                    <Text style={styles.muted}>{item.cluster_label ? `${item.name} · ` : ''}{item.cadence}</Text>
                  </View>
                  <View style={[styles.statusBadge, done ? styles.stVerified : styles.stTodo]}>
                    <Text style={styles.statusTx}>{done ? 'DONE' : 'TO DO'}</Text>
                  </View>
                </Card>
              </Pressable>
            );
          })}
        </>
      )}

      <View style={styles.planHeadRow}>
        <Text style={[styles.section, { marginTop: 0 }]}>Planned for Today</Text>
        {canPlan && dayPlan && (dayPlan.frozen
          ? <Button title={freezing ? '…' : 'Unfreeze'} variant="ghost" onPress={() => setFrozen(false)} disabled={freezing} />
          : <Button title={freezing ? '…' : 'Freeze MEP plan'} onPress={() => setFrozen(true)} disabled={freezing} />)}
      </View>
      {dayPlan?.frozen && (
        <View style={styles.frozenBar}>
          <Text style={styles.frozenTx}>🔒 MEP plan frozen{dayPlan.frozen_by ? ` by ${dayPlan.frozen_by}` : ''} — view only. Unfreeze to edit.</Text>
        </View>
      )}

      {totalForDiscipline === 0 ? (
        <Card><Text style={styles.muted}>No checklists configured for this discipline yet.</Text></Card>
      ) : (['daily', 'weekly', 'monthly', 'quarterly'] as const).map((cad) => {
        const items = dayPlan ? mine(dayPlan[cad]) : [];
        if (items.length === 0) return null;
        const label = cad === 'daily' ? 'Daily — mandatory' : cad === 'weekly' ? 'Weekly' : cad === 'monthly' ? 'Monthly' : 'Quarterly';
        const editable = canPlan && !dayPlan!.frozen;
        const open = openGroups[cad] ?? (cad === 'daily');
        const onCount = items.filter((i) => i.included).length;
        return (
          <View key={cad} style={styles.planGroupBox}>
            <Pressable onPress={() => setOpenGroups((g) => ({ ...g, [cad]: !open }))} style={styles.planGroupHead}>
              <Text style={styles.planGroup}>{label}</Text>
              <View style={styles.planHeadRight}>
                <Text style={styles.planCount}>{cad === 'daily' ? `${items.length}` : `${onCount}/${items.length} on`}</Text>
                <Text style={styles.planChevron}>{open ? '▾' : '▸'}</Text>
              </View>
            </Pressable>
            {open && items.map((item) => {
              const off = !item.mandatory && !item.included;
              const busy = planBusy === planKey(item);
              return (
                <View key={planKey(item)} style={StyleSheet.flatten([styles.planRow, off && { opacity: 0.5 }])}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={styles.rowName}>{item.cluster_label ?? item.name}</Text>
                    {item.cluster_label ? <Text numberOfLines={1} style={styles.rowSub}>{item.name}</Text> : null}
                  </View>
                  {!item.mandatory && (editable
                    ? <WebToggle on={item.included} onChange={(v) => updatePlan(item, { included: v })} disabled={busy} />
                    : <Text style={styles.rowFlag}>{item.included ? '✓' : '○'}</Text>)}
                  {editable
                    ? <WebMultiSelect values={item.assignee_ids ?? []} onChange={(ids) => updatePlan(item, { assignee_membership_ids: ids })} options={assignOptions} disabled={busy} />
                    : <Text numberOfLines={1} style={styles.rowAssignee}>{(item.assignee_labels && item.assignee_labels.length ? item.assignee_labels.join(', ') : item.assignee_name) ?? 'unassigned'}</Text>}
                  <Pressable onPress={() => goChecklist(item)} style={styles.rowGo} hitSlop={6}>
                    <Text style={StyleSheet.flatten([styles.rowGoTx, !!subForItem(item) && { color: colors.positive }])}>{subForItem(item) ? '✓' : '📋'}</Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        );
      })}
      {canPlan && !dayPlan?.frozen && assignOptions.length === 0 && totalForDiscipline > 0 && (
        <Text style={styles.hint}>No MEP / MEP Supervisor / Plumber / Electrician members found to assign — add them in People &amp; Access.</Text>
      )}
      <Text style={styles.hint}>Tap the 📋 on any checklist to run it (✓ = done today). Assignees are MEP Supervisor / Plumber / Electrician; FM verifies. Freeze locks the whole MEP plan for the day.</Text>
      <View style={{ height: spacing(6) }} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginTop: spacing(3), marginBottom: spacing(1) },
  muted: { color: colors.textMuted, fontSize: 13 },
  hint: { color: colors.textMuted, fontSize: 12, marginTop: spacing(1) },
  subCard: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), marginBottom: spacing(1) },
  subName: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  planHeadRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(2), marginTop: spacing(3), marginBottom: spacing(1) },
  frozenBar: { backgroundColor: colors.warning + '22', borderRadius: radius.sm, paddingVertical: spacing(0.75), paddingHorizontal: spacing(1.25), marginBottom: spacing(1) },
  frozenTx: { color: colors.textSecondary, fontSize: 12.5, fontWeight: '600' },
  planGroupBox: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, marginBottom: spacing(1.25), overflow: 'hidden' },
  planGroupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.panel, paddingVertical: spacing(0.75), paddingHorizontal: spacing(1.25) },
  planGroup: { color: colors.textSecondary, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  planHeadRight: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  planCount: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  planChevron: { color: colors.textSecondary, fontSize: 12, width: 14, textAlign: 'center' },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingVertical: spacing(0.75), paddingHorizontal: spacing(1.25), borderTopWidth: 1, borderTopColor: colors.border },
  rowName: { color: colors.textPrimary, fontSize: 13.5, fontWeight: '600' },
  rowSub: { color: colors.textMuted, fontSize: 10.5 },
  rowFlag: { color: colors.textMuted, fontSize: 14, width: 16, textAlign: 'center' },
  rowAssignee: { color: colors.textSecondary, fontSize: 11.5, maxWidth: 110, textAlign: 'right' },
  rowGo: { paddingHorizontal: spacing(0.5), paddingVertical: spacing(0.25) },
  rowGoTx: { fontSize: 16, color: colors.accent },
  statusBadge: { borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  stVerified: { backgroundColor: colors.positive },
  stTodo: { backgroundColor: colors.textMuted },
  statusTx: { color: '#0b1016', fontSize: 11, fontWeight: '800' },
});
