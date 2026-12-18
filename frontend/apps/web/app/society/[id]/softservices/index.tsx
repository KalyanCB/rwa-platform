import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistSubmissionOut, ChecklistTemplateOut, ConsolidatedOut, DayPlanItemOut, DayPlanOut, MemberOut, SocietyResponse, StaffDeployHistoryOut, StaffDeploySummaryOut } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { fmtIST, isoToIstLocal, nowIST } from '../../../../src/datetime';
import { IconTabBar } from '../../../../src/IconTabBar';
import type { IconName } from '../../../../src/icons';
import { IssueBoard } from '../../../../src/softservices/IssueBoard';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

type Tab = 'staff' | 'routines' | 'issues' | 'forms';

// Which member roles can be the assignee(s) for a department's checklists.
const ASSIGN_ROLES_BY_DEPT: Record<string, string[]> = {
  HK: ['HK Supervisor', 'AFM'],
  MEP: ['MEP', 'MEP Supervisor', 'Plumber', 'Electrician'],
};
// A staff member's own department (one-department staff land straight on it).
// MEP moved to its own MEP area — Soft Services is Housekeeping only here.
const DEPT_FOR_ROLE: Record<string, string> = {
  Housekeeping: 'HK', 'HK Supervisor': 'HK',
};

// Web-only app → use native <select>/<checkbox> directly (same approach as DateField).
function WebSelect({ value, onChange, options, disabled }: {
  value: string | null; onChange: (v: string | null) => void;
  options: { value: string; label: string }[]; disabled?: boolean;
}) {
  return React.createElement('select', {
    value: value ?? '', disabled,
    onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange(e.target.value || null),
    style: {
      background: colors.inputBg, color: colors.textPrimary, border: `1px solid ${colors.border}`,
      borderRadius: 7, padding: '3px 4px', fontSize: 11.5, width: 96, minWidth: 96, maxWidth: 96,
      opacity: disabled ? 0.6 : 1,
    },
  }, [
    React.createElement('option', { key: '_', value: '' }, '— assignee —'),
    ...options.map((o) => React.createElement('option', { key: o.value, value: o.value }, o.label)),
  ]);
}

// Multi-assignee picker (MEP: one or more of MEP Supervisor / Plumber / Electrician).
function WebMultiSelect({ values, onChange, options, disabled }: {
  values: string[]; onChange: (v: string[]) => void;
  options: { value: string; label: string }[]; disabled?: boolean;
}) {
  const sel = new Set(values);
  return React.createElement('select', {
    multiple: true, disabled,
    value: values,
    onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
      onChange(Array.from(e.target.selectedOptions).map((o) => o.value)),
    title: options.filter((o) => sel.has(o.value)).map((o) => o.label).join(', ') || 'assignees',
    style: {
      background: colors.inputBg, color: colors.textPrimary, border: `1px solid ${colors.border}`,
      borderRadius: 7, padding: '2px 4px', fontSize: 11.5, width: 120, minWidth: 120, maxWidth: 120,
      height: 46, opacity: disabled ? 0.6 : 1,
    },
  }, options.map((o) => React.createElement('option', { key: o.value, value: o.value }, o.label)));
}

function WebToggle({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return React.createElement('input', {
    type: 'checkbox', checked: on, disabled,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.checked),
    style: { width: 18, height: 18, accentColor: colors.accent, cursor: disabled ? 'default' : 'pointer' },
  });
}

export default function SoftServicesHome() {
  const router = useRouter();
  const { id, tab: tabParam } = useLocalSearchParams<{ id: string; tab?: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  // The checklist + issues are open to the whole ops chain (HK/AFM/FM/CRM/MC).
  const canFill = privileged || ['HK Supervisor', 'AFM', 'Security Officer', 'FM', 'CRM', 'MC'].includes(me?.role ?? '');
  // Staff Deployments is restricted to the ops leads only (FM/AFM/SO/CRM/MC) — not HK/ASO.
  const canStaff = privileged || ['FM', 'AFM', 'Security Officer', 'CRM', 'MC'].includes(me?.role ?? '');
  // FM/AFM own the day plan (what's done today + who owns each checklist).
  const canPlan = privileged || ['FM', 'AFM', 'MC'].includes(me?.role ?? '');
  // Only MC (committee) + app management build/edit the FORMS (checklist AND staff layouts).
  const canManageForms = privileged;
  // FM / management / committee can switch departments; one-department staff are pinned to theirs.
  const canSelectDept = privileged || ['FM', 'AFM', 'CRM', 'MC', 'Project Supervisor'].includes(me?.role ?? '');
  const [dept, setDept] = useState<string>(DEPT_FOR_ROLE[me?.role ?? ''] ?? 'HK');

  const initialTab: Tab =
    tabParam === 'staff' && canStaff ? 'staff'
    : tabParam === 'issues' ? 'issues'
    : tabParam === 'forms' && canManageForms ? 'forms'
    : 'routines';
  const [tab, setTab] = useState<Tab>(initialTab);

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [templates, setTemplates] = useState<ChecklistTemplateOut[]>([]);
  const [staffLayouts, setStaffLayouts] = useState<ChecklistTemplateOut[]>([]);
  const [staffSummary, setStaffSummary] = useState<StaffDeploySummaryOut[]>([]);
  const [staffHistory, setStaffHistory] = useState<StaffDeployHistoryOut[]>([]);
  const [subs, setSubs] = useState<ChecklistSubmissionOut[]>([]);
  const [consolidated, setConsolidated] = useState<ConsolidatedOut | null>(null);
  const [dayPlan, setDayPlan] = useState<DayPlanOut | null>(null);
  const [members, setMembers] = useState<MemberOut[]>([]);
  const [planBusy, setPlanBusy] = useState<string | null>(null);
  const [freezing, setFreezing] = useState(false);
  // Collapsible cadence groups — Daily open, Weekly/Monthly collapsed by default (mobile).
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ daily: true, weekly: false, monthly: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [creatingStaff, setCreatingStaff] = useState(false);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([
      api.admin.getSociety(id),
      api.admin.listChecklistTemplates(id),
      api.admin.listChecklistSubmissions(id),
      api.admin.listChecklistTemplates(id, undefined, 'staff').catch(() => []),
      api.admin.getConsolidated(id).catch(() => null),
      api.admin.getDayPlan(id, undefined, dept).catch(() => null),
      api.admin.getMembers(id).catch(() => []),
      api.admin.getStaffDeploymentsSummary(id).catch(() => []),
      api.admin.getStaffDeploymentsHistory(id, 60).catch(() => []),
    ])
      .then(([soc, ts, ss, staff, cons, plan, mem, sum, hist]) => {
        setSociety(soc); setTemplates(ts); setSubs(ss); setStaffLayouts(staff);
        setConsolidated(cons); setDayPlan(plan); setMembers(mem);
        setStaffSummary(sum); setStaffHistory(hist);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, dept]);
  useEffect(() => { load(); }, [load]);

  const goToSub = (sub: ChecklistSubmissionOut) => {
    if (sub.status === 'open' && sub.template_id) {
      const p = new URLSearchParams();
      if (sub.cluster_id) p.set('cluster_id', sub.cluster_id);
      if (sub.sub_cluster_id) p.set('sub_cluster_id', sub.sub_cluster_id);
      if (sub.section_id) p.set('section_id', sub.section_id);
      if (sub.location_label) p.set('loc', sub.location_label);
      const qs = p.toString();
      router.push(`/society/${id}/softservices/fill/${sub.template_id}${qs ? `?${qs}` : ''}`);
    } else {
      router.push(`/society/${id}/softservices/submission/${sub.id}`);
    }
  };

  // Assignee pool depends on the department (HK Supervisors+AFM / MEP roles). MEP allows multiple.
  const assignRoles = ASSIGN_ROLES_BY_DEPT[dept] ?? [];
  const assignOptions = members
    .filter((m) => assignRoles.includes(m.role ?? ''))
    .map((m) => ({ value: m.id, label: m.name }));
  const multiAssign = dept === 'MEP';

  // A plan row is identified by form + tower (tower-area forms expand to one row per tower).
  const planKey = (i: DayPlanItemOut) => `${i.template_id}:${i.cluster_id ?? ''}`;

  const patchPlanItem = (key: string, patch: Partial<DayPlanItemOut>) =>
    setDayPlan((dp) => {
      if (!dp) return dp;
      const fix = (arr: DayPlanItemOut[]) => arr.map((i) => (planKey(i) === key ? { ...i, ...patch } : i));
      return { ...dp, daily: fix(dp.daily), weekly: fix(dp.weekly), monthly: fix(dp.monthly) };
    });

  const updatePlan = async (
    item: DayPlanItemOut,
    body: { included?: boolean; assignee_membership_id?: string | null; assignee_membership_ids?: string[] },
  ) => {
    if (!id) return;
    setPlanBusy(planKey(item)); setError(null);
    const optimistic: Partial<DayPlanItemOut> = { ...body };
    if ('assignee_membership_id' in body) {
      optimistic.assignee_name = members.find((m) => m.id === body.assignee_membership_id)?.name ?? null;
    }
    if ('assignee_membership_ids' in body) {
      const ids = body.assignee_membership_ids ?? [];
      optimistic.assignee_ids = ids;
      optimistic.assignee_labels = ids.map((i) => members.find((m) => m.id === i)?.name ?? '?');
    }
    patchPlanItem(planKey(item), optimistic);
    try {
      await api.admin.upsertDayPlan(id, { template_id: item.template_id, cluster_id: item.cluster_id, ...body, actor: me?.name ?? null }, undefined, dept);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update plan');
      api.admin.getDayPlan(id, undefined, dept).then(setDayPlan).catch(() => {});
    } finally { setPlanBusy(null); }
  };

  const setFrozen = async (freeze: boolean) => {
    if (!id) return;
    setFreezing(true); setError(null);
    try {
      setDayPlan(freeze
        ? await api.admin.freezeDayPlan(id, me?.name ?? null, undefined, dept)
        : await api.admin.unfreezeDayPlan(id, undefined, dept));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Freeze failed');
    } finally { setFreezing(false); }
  };

  // A planned activity → its checklist. Today's round if one exists, else open a fresh fill.
  const todayISO = nowIST().slice(0, 10);
  const subForItem = (item: DayPlanItemOut) => subs.find((su) =>
    su.template_id === item.template_id &&
    (item.cluster_id ? su.cluster_id === item.cluster_id : true) &&
    isoToIstLocal(su.performed_at).slice(0, 10) === todayISO);
  const goChecklist = (item: DayPlanItemOut) => {
    // HK daily rounds (towers + common area) are per floor/location → open the consolidated board
    // so the right floor is picked there. Everything else (weekly/monthly, and all non-HK forms
    // like MEP pump logs) opens its fill directly.
    if (dept === 'HK' && item.mandatory) { router.push(`/society/${id}/softservices/board?focus=${item.cluster_id ?? 'common'}`); return; }
    const sub = subForItem(item);
    if (sub && sub.status !== 'open') { router.push(`/society/${id}/softservices/submission/${sub.id}`); return; }
    router.push(`/society/${id}/softservices/fill/${item.template_id}`);
  };

  const newChecklist = async () => {
    if (!id) return;
    setCreating(true); setError(null);
    try {
      const t = await api.admin.createChecklistTemplate(id, { name: 'New checklist', kind: 'checklist', area: 'common_area' });
      router.push(`/society/${id}/softservices/edit/${t.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Create failed');
    } finally { setCreating(false); }
  };

  const newStaffLayout = async () => {
    if (!id) return;
    setCreatingStaff(true); setError(null);
    try {
      const t = await api.admin.createChecklistTemplate(id, { name: 'New staff layout', kind: 'staff', area: 'common_area' });
      router.push(`/society/${id}/softservices/edit/${t.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Create failed');
    } finally { setCreatingStaff(false); }
  };

  const TABS: { key: Tab; label: string; icon: IconName; show: boolean }[] = [
    { key: 'staff', label: 'Staff Deployments', icon: 'users', show: canStaff },
    { key: 'routines', label: 'Daily Routines', icon: 'checklist', show: true },
    { key: 'issues', label: 'Issue Trackers', icon: 'tool', show: true },
    { key: 'forms', label: 'Build Forms', icon: 'edit', show: canManageForms },
  ];

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services' },
      ]} />
      <Text style={styles.title}>Soft Services</Text>

      {/* tab bar — active tab shows icon + label, the rest icon-only (hover/select expands) */}
      <IconTabBar tabs={TABS.filter((t) => t.show).map((t) => ({
        key: t.key, label: t.label, icon: t.icon, active: tab === t.key, onPress: () => setTab(t.key),
      }))} />

      <ErrorText>{error}</ErrorText>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : (
        <>
          {/* ── Staff Deployments ── */}
          {tab === 'staff' && (canStaff ? (
            <>
              <Text style={styles.subtitle}>Daily staff deployment sheets. Pick a layout to fill today's numbers.</Text>
              {staffLayouts.length === 0 && (
                <Card><Text style={styles.muted}>No staff layouts yet.{canManageForms ? ' Build one in the “Build Forms” tab (departments → rows).' : ' Ask MC/management to set one up in Build Forms.'}</Text></Card>
              )}
              {staffLayouts.map((t) => {
                const sm = staffSummary.find((x) => x.template_id === t.id);
                const shiftBits = sm ? Object.entries(sm.shifts).filter(([, n]) => n > 0) : [];
                return (
                  <Pressable key={t.id} onPress={() => router.push(`/society/${id}/softservices/staff/${t.id}`)}>
                    <Card style={styles.layoutCard}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.tplName}>{t.name}</Text>
                        {/* today's summary */}
                        {sm && sm.filled ? (
                          <View style={styles.sumRow}>
                            <Text style={styles.sumNum}>{sm.total}</Text>
                            <Text style={styles.sumLabel}>on duty today</Text>
                            <Text style={styles.sumMf}>· M{sm.male} / F{sm.female}</Text>
                            <View style={[styles.statusPill, pillStyle(sm.status)]}>
                              <Text style={styles.statusPillTx}>{statusLabel(sm.status)}</Text>
                            </View>
                          </View>
                        ) : (
                          <Text style={styles.notFilled}>Not filled today</Text>
                        )}
                        {shiftBits.length > 1 && (
                          <Text style={styles.muted}>{shiftBits.map(([k, n]) => `${shiftTitle(k)} ${n}`).join(' · ')}</Text>
                        )}
                        <Text style={styles.layoutMeta}>{t.section_count} departments · {t.task_count} rows</Text>
                      </View>
                      <Text style={styles.openTx}>Fill today →</Text>
                    </Card>
                  </Pressable>
                );
              })}

              {/* ── Past submitted deployments ── */}
              {staffHistory.length > 0 && (
                <View style={styles.histWrap}>
                  <Text style={styles.histHead}>Past deployments</Text>
                  <View style={styles.histTable}>
                    <View style={[styles.histRow, styles.histHeadRow]}>
                      <Text style={[styles.hCell, styles.hDate]}>Date</Text>
                      <Text style={[styles.hCell, styles.hDept]}>Layout</Text>
                      <Text style={[styles.hCell, styles.hShift]}>Shift</Text>
                      <Text style={[styles.hCell, styles.hNum]}>Total</Text>
                      <Text style={[styles.hCell, styles.hNum]}>M</Text>
                      <Text style={[styles.hCell, styles.hNum]}>F</Text>
                      <Text style={[styles.hCell, styles.hStatus]}>Status</Text>
                    </View>
                    {staffHistory.map((h, i) => (
                      <View key={`${h.template_id}-${h.deploy_date}-${h.shift}-${i}`} style={styles.histRow}>
                        <Text style={[styles.hCell, styles.hDate]}>{h.deploy_date}</Text>
                        <Text style={[styles.hCell, styles.hDept]} numberOfLines={1}>{h.template_name ?? '—'}</Text>
                        <Text style={[styles.hCell, styles.hShift]}>{h.shift ? shiftTitle(h.shift) : '—'}</Text>
                        <Text style={[styles.hCell, styles.hNum, styles.hNumStrong]}>{h.total}</Text>
                        <Text style={[styles.hCell, styles.hNum]}>{h.male}</Text>
                        <Text style={[styles.hCell, styles.hNum]}>{h.female}</Text>
                        <Text style={[styles.hCell, styles.hStatus, h.status === 'verified' ? styles.histVerified : styles.histSubmitted]}>
                          {h.status === 'verified' ? `✓ ${h.verified_by ?? 'Verified'}` : 'Submitted'}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}
            </>
          ) : (
            <Card><Text style={styles.muted}>Staff Deployments is restricted to FM / AFM / Security Officer / CRM / MC.</Text></Card>
          ))}

          {/* ── Daily Routines (checklists) ── */}
          {tab === 'routines' && (
            <>
              <View style={styles.sectHeadRow}>
                <Text style={styles.subtitle}>
                  {dept === 'HK'
                    ? 'Pick a location, run the round, then FM/AFM verify.'
                    : 'Assign each checklist, run it, then FM verifies.'}
                </Text>
                {/* The consolidated board + round logging are HK tower/floor rounds — HK only. */}
                {dept === 'HK' && (
                  <View style={styles.navRow}>
                    <Pressable onPress={() => router.push(`/society/${id}/softservices/board`)} style={styles.navChip}>
                      <Text style={styles.navTx}>📋 Checklist</Text>
                    </Pressable>
                    {canFill && <Button title="+ Log a round" onPress={() => router.push(`/society/${id}/softservices/start`)} />}
                  </View>
                )}
              </View>

              {/* Department picker — MEP has moved to its own MEP area, so Soft Services hides it. */}
              {canSelectDept && dayPlan && dayPlan.departments.filter((d) => d.code !== 'MEP').length > 1 && (
                <View style={styles.deptRow}>
                  {dayPlan!.departments.filter((d) => d.code !== 'MEP').map((d) => {
                    const on = d.code === dept;
                    return (
                      <Pressable key={d.code} onPress={() => setDept(d.code)}
                        style={StyleSheet.flatten([styles.deptChip, on && styles.deptChipOn])}>
                        <Text style={StyleSheet.flatten([styles.deptChipTx, on && styles.deptChipTxOn])}>{d.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              {/* ── My checklists today ── role-first: the activities assigned to the logged-in person,
                   tap-to-fill. Most useful for supervisors; shown to anyone who has assignments today. */}
              {(() => {
                const mine = dayPlan
                  ? [...dayPlan.daily, ...dayPlan.weekly, ...dayPlan.monthly]
                      .filter((i) => i.included && !!me?.membership_id && (i.assignee_ids?.includes(me.membership_id) || i.assignee_membership_id === me.membership_id))
                  : [];
                if (mine.length === 0) return null;
                return (
                  <>
                    <Text style={styles.section}>My checklists today</Text>
                    {mine.map((item) => {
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
                );
              })()}

              {/* ── Planned for Today ── daily (mandatory) + weekly/monthly opt-in, each with a primary assignee.
                   Compact one-row-per-item. Editable by AFM & above; HK supervisors view-only; FM/AFM freeze. */}
              <View style={styles.planHeadRow}>
                <Text style={[styles.section, { marginTop: 0 }]}>Planned for Today</Text>
                {canPlan && dayPlan && (dayPlan.frozen
                  ? <Button title={freezing ? '…' : 'Unfreeze'} variant="ghost" onPress={() => setFrozen(false)} disabled={freezing} />
                  : <Button title={freezing ? '…' : 'Freeze plan'} onPress={() => setFrozen(true)} disabled={freezing} />)}
              </View>
              {dayPlan?.frozen && (
                <View style={styles.frozenBar}>
                  <Text style={styles.frozenTx}>🔒 Frozen{dayPlan.frozen_by ? ` by ${dayPlan.frozen_by}` : ''} — view only. Unfreeze to edit.</Text>
                </View>
              )}
              {!dayPlan || (dayPlan.daily.length + dayPlan.weekly.length + dayPlan.monthly.length + dayPlan.quarterly.length) === 0 ? (
                <Card><Text style={styles.muted}>No checklist forms to plan yet.</Text></Card>
              ) : (['daily', 'weekly', 'monthly', 'quarterly'] as const).map((cad) => {
                const items = dayPlan[cad];
                if (items.length === 0) return null;
                const label = cad === 'daily' ? 'Daily — mandatory' : cad === 'weekly' ? 'Weekly' : cad === 'monthly' ? 'Monthly' : 'Quarterly';
                const editable = canPlan && !dayPlan.frozen;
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
                            ? (multiAssign
                                ? <WebMultiSelect values={item.assignee_ids ?? []} onChange={(ids) => updatePlan(item, { assignee_membership_ids: ids })} options={assignOptions} disabled={busy} />
                                : <WebSelect value={item.assignee_membership_id} onChange={(mid) => updatePlan(item, { assignee_membership_id: mid })} options={assignOptions} disabled={busy} />)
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
              {canPlan && !dayPlan?.frozen && assignOptions.length === 0 && (
                <Text style={styles.hint}>No {dept === 'MEP' ? 'MEP / MEP Supervisor / Plumber / Electrician' : 'HK Supervisor / AFM'} members found to assign — add them in People &amp; Access.</Text>
              )}
              {dept === 'MEP' && <Text style={styles.hint}>MEP pump checklists can be assigned to one or more of MEP Supervisor / Plumber / Electrician, and are verified by FM.</Text>}

              <Text style={styles.hint}>Tap the 📋 on any activity to run its checklist (✓ = done today).{dept === 'HK' ? ' Full coverage & verification is in the 📋 Checklist board above.' : ''}</Text>
            </>
          )}

          {/* ── Build Forms (mgmt/MC only) ── */}
          {tab === 'forms' && (canManageForms ? (
            <>
              <Text style={styles.subtitle}>Build the checklist forms (daily rounds) and the staff deployment layouts here. Everyone fills them from the other tabs.</Text>

              <Pressable onPress={() => router.push(`/society/${id}/config/service-contracts`)} style={styles.navChip}>
                <Text style={styles.navTx}>👥 Agreed Capacity → Service Contracts (Configuration)</Text>
              </Pressable>

              <View style={styles.tplHeadRow}>
                <Text style={styles.section}>Checklist forms</Text>
                <Button title={creating ? '…' : '+ New form'} variant="ghost" onPress={newChecklist} disabled={creating} />
              </View>
              {templates.length === 0 && <Card><Text style={styles.muted}>No checklists yet. Tap “+ New form” to build one.</Text></Card>}
              {templates.map((t) => (
                <Card key={t.id} style={styles.tplCard}>
                  <View style={styles.tplHead}>
                    <Text style={styles.tplName}>{t.name}</Text>
                    <View style={[styles.areaBadge, t.area === 'tower' ? styles.areaTower : styles.areaCommon]}>
                      <Text style={styles.areaTx}>{t.area === 'tower' ? 'TOWER' : 'COMMON AREA'}</Text>
                    </View>
                    {!t.active && <View style={styles.badgeOff}><Text style={styles.badgeOffTx}>inactive</Text></View>}
                  </View>
                  <Text style={styles.muted}>{t.section_count} sections · {t.task_count} tasks</Text>
                  <View style={styles.tplActions}>
                    <Button title="Edit" variant="ghost" onPress={() => router.push(`/society/${id}/softservices/edit/${t.id}`)} />
                  </View>
                </Card>
              ))}

              <View style={styles.tplHeadRow}>
                <Text style={styles.section}>Staff layouts</Text>
                <Button title={creatingStaff ? '…' : '+ New layout'} variant="ghost" onPress={newStaffLayout} disabled={creatingStaff} />
              </View>
              {staffLayouts.length === 0 && <Card><Text style={styles.muted}>No staff layouts yet. Tap “+ New layout” — sections become departments (name one “Security” for shifts), rows become areas/posts.</Text></Card>}
              {staffLayouts.map((t) => (
                <Card key={t.id} style={styles.tplCard}>
                  <View style={styles.tplHead}>
                    <Text style={styles.tplName}>{t.name}</Text>
                    <View style={[styles.areaBadge, styles.areaStaff]}>
                      <Text style={styles.areaTx}>STAFF</Text>
                    </View>
                    {!t.active && <View style={styles.badgeOff}><Text style={styles.badgeOffTx}>inactive</Text></View>}
                  </View>
                  <Text style={styles.muted}>{t.section_count} departments · {t.task_count} rows</Text>
                  <View style={styles.tplActions}>
                    <Button title="Edit" variant="ghost" onPress={() => router.push(`/society/${id}/softservices/edit/${t.id}`)} />
                  </View>
                </Card>
              ))}
            </>
          ) : null)}

          {/* ── Issue Trackers (HK Issues Kanban) ── */}
          {tab === 'issues' && id && <IssueBoard societyId={id} />}
        </>
      )}
    </ScrollView>
  );
}

function statusLabel(s: string): string {
  return s === 'verified' ? '✓ Verified' : s === 'submitted' ? 'Submitted' : s === 'draft' ? 'Draft' : '—';
}
function shiftTitle(k: string): string {
  return k ? k.charAt(0).toUpperCase() + k.slice(1) : '';
}
function pillStyle(s: string): object {
  return s === 'verified' ? styles.pillVerified : s === 'submitted' ? styles.pillSubmitted : styles.pillDraft;
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1100, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800', marginBottom: spacing(1) },
  sectHeadRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2), flexWrap: 'wrap', marginBottom: spacing(1) },
  subtitle: { color: colors.textSecondary, fontSize: 13, flex: 1, minWidth: 180 },
  navRow: { flexDirection: 'row', gap: spacing(1), flexWrap: 'wrap', alignItems: 'center' },
  deptRow: { flexDirection: 'row', gap: spacing(1), flexWrap: 'wrap', marginBottom: spacing(1.5) },
  deptChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingVertical: spacing(0.75), paddingHorizontal: spacing(1.75) },
  deptChipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  deptChipTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  deptChipTxOn: { color: '#fff' },
  navChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingVertical: spacing(0.75), paddingHorizontal: spacing(1.5) },
  navTx: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  hint: { color: colors.textMuted, fontSize: 12, marginTop: spacing(1) },
  section: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginTop: spacing(3), marginBottom: spacing(1) },
  muted: { color: colors.textMuted, fontSize: 13 },
  openTx: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  layoutCard: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), marginBottom: spacing(1) },
  tplHeadRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tplCard: { marginBottom: spacing(1.5) },
  tplHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  areaBadge: { borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 2 },
  areaCommon: { backgroundColor: '#1d3a2e' },
  areaTower: { backgroundColor: '#1d2e3a' },
  areaStaff: { backgroundColor: '#3a2e1d' },
  areaTx: { color: colors.textSecondary, fontSize: 10, fontWeight: '800' },
  tplName: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  layoutMeta: { color: colors.textMuted, fontSize: 12, marginTop: spacing(0.5) },
  // today summary on the tile
  sumRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing(0.75), flexWrap: 'wrap', marginTop: spacing(0.5) },
  sumNum: { color: colors.textPrimary, fontSize: 20, fontWeight: '800' },
  sumLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  sumMf: { color: colors.textMuted, fontSize: 12 },
  notFilled: { color: colors.warning, fontSize: 13, fontWeight: '700', marginTop: spacing(0.5) },
  statusPill: { borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 2, borderWidth: 1 },
  statusPillTx: { fontSize: 11, fontWeight: '700', color: colors.textPrimary },
  pillDraft: { borderColor: colors.border, backgroundColor: 'transparent' },
  pillSubmitted: { borderColor: colors.warning, backgroundColor: colors.warning + '22' },
  pillVerified: { borderColor: colors.positive, backgroundColor: colors.positive + '22' },
  // history table
  histWrap: { marginTop: spacing(3) },
  histHead: { color: colors.textPrimary, fontSize: 15, fontWeight: '800', marginBottom: spacing(1) },
  histTable: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, overflow: 'hidden' },
  histRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing(1), paddingHorizontal: spacing(1), borderBottomWidth: 1, borderBottomColor: colors.border },
  histHeadRow: { backgroundColor: colors.panelElevated },
  hCell: { color: colors.textSecondary, fontSize: 12 },
  hDate: { width: 92 },
  hDept: { flex: 1, paddingRight: spacing(1), color: colors.textPrimary },
  hShift: { width: 72 },
  hNum: { width: 40, textAlign: 'right', color: colors.textPrimary },
  hNumStrong: { fontWeight: '800' },
  hStatus: { width: 110, textAlign: 'right', fontWeight: '700' },
  histVerified: { color: colors.positive },
  histSubmitted: { color: colors.warning },
  tplActions: { flexDirection: 'row', gap: spacing(1), marginTop: spacing(1.5) },
  badgeOff: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: spacing(1) },
  badgeOffTx: { color: colors.textMuted, fontSize: 11 },
  subCard: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), marginBottom: spacing(1) },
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
  rowAssignee: { color: colors.textSecondary, fontSize: 11.5, maxWidth: 96, textAlign: 'right' },
  rowGo: { paddingHorizontal: spacing(0.5), paddingVertical: spacing(0.25) },
  rowGoTx: { fontSize: 16, color: colors.accent },
  subName: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  statusBadge: { borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  stOpen: { backgroundColor: colors.warning },
  stLive: { backgroundColor: colors.accent },
  stVerified: { backgroundColor: colors.positive },
  stTodo: { backgroundColor: colors.textMuted },
  statusTx: { color: '#0b1016', fontSize: 11, fontWeight: '800' },
});
