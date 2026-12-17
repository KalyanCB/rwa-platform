import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistSubmissionOut, ChecklistTemplateOut, ConsolidatedOut, DayPlanItemOut, DayPlanOut, MemberOut, SocietyResponse } from '@rwa/api';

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

const CADENCE_ASSIGN_ROLES = ['HK Supervisor', 'AFM'];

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

  const initialTab: Tab =
    tabParam === 'staff' && canStaff ? 'staff'
    : tabParam === 'issues' ? 'issues'
    : tabParam === 'forms' && canManageForms ? 'forms'
    : 'routines';
  const [tab, setTab] = useState<Tab>(initialTab);

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [templates, setTemplates] = useState<ChecklistTemplateOut[]>([]);
  const [staffLayouts, setStaffLayouts] = useState<ChecklistTemplateOut[]>([]);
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
      api.admin.getDayPlan(id).catch(() => null),
      api.admin.getMembers(id).catch(() => []),
    ])
      .then(([soc, ts, ss, staff, cons, plan, mem]) => {
        setSociety(soc); setTemplates(ts); setSubs(ss); setStaffLayouts(staff);
        setConsolidated(cons); setDayPlan(plan); setMembers(mem);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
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

  // Assignee pool = HK Supervisors + AFM (the specific members).
  const assignOptions = members
    .filter((m) => CADENCE_ASSIGN_ROLES.includes(m.role ?? ''))
    .map((m) => ({ value: m.id, label: m.name }));

  // A plan row is identified by form + tower (tower-area forms expand to one row per tower).
  const planKey = (i: DayPlanItemOut) => `${i.template_id}:${i.cluster_id ?? ''}`;

  const patchPlanItem = (key: string, patch: Partial<DayPlanItemOut>) =>
    setDayPlan((dp) => {
      if (!dp) return dp;
      const fix = (arr: DayPlanItemOut[]) => arr.map((i) => (planKey(i) === key ? { ...i, ...patch } : i));
      return { ...dp, daily: fix(dp.daily), weekly: fix(dp.weekly), monthly: fix(dp.monthly) };
    });

  const updatePlan = async (item: DayPlanItemOut, body: { included?: boolean; assignee_membership_id?: string | null }) => {
    if (!id) return;
    setPlanBusy(planKey(item)); setError(null);
    const optimistic: Partial<DayPlanItemOut> = { ...body };
    if ('assignee_membership_id' in body) {
      optimistic.assignee_name = members.find((m) => m.id === body.assignee_membership_id)?.name ?? null;
    }
    patchPlanItem(planKey(item), optimistic);
    try {
      await api.admin.upsertDayPlan(id, { template_id: item.template_id, cluster_id: item.cluster_id, ...body, actor: me?.name ?? null });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update plan');
      api.admin.getDayPlan(id).then(setDayPlan).catch(() => {});
    } finally { setPlanBusy(null); }
  };

  const setFrozen = async (freeze: boolean) => {
    if (!id) return;
    setFreezing(true); setError(null);
    try {
      setDayPlan(freeze ? await api.admin.freezeDayPlan(id, me?.name ?? null) : await api.admin.unfreezeDayPlan(id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Freeze failed');
    } finally { setFreezing(false); }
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
              {staffLayouts.map((t) => (
                <Pressable key={t.id} onPress={() => router.push(`/society/${id}/softservices/staff/${t.id}`)}>
                  <Card style={styles.layoutCard}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.tplName}>{t.name}</Text>
                      <Text style={styles.muted}>{t.section_count} departments · {t.task_count} rows</Text>
                    </View>
                    <Text style={styles.openTx}>Fill today →</Text>
                  </Card>
                </Pressable>
              ))}
            </>
          ) : (
            <Card><Text style={styles.muted}>Staff Deployments is restricted to FM / AFM / Security Officer / CRM / MC.</Text></Card>
          ))}

          {/* ── Daily Routines (checklists) ── */}
          {tab === 'routines' && (
            <>
              <View style={styles.sectHeadRow}>
                <Text style={styles.subtitle}>Pick a location, run the round, then FM/AFM verify.</Text>
                <View style={styles.navRow}>
                  <Pressable onPress={() => router.push(`/society/${id}/softservices/board`)} style={styles.navChip}>
                    <Text style={styles.navTx}>📋 Checklist</Text>
                  </Pressable>
                  {canFill && <Button title="+ Log a round" onPress={() => router.push(`/society/${id}/softservices/start`)} />}
                </View>
              </View>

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
              {!dayPlan || (dayPlan.daily.length + dayPlan.weekly.length + dayPlan.monthly.length) === 0 ? (
                <Card><Text style={styles.muted}>No checklist forms to plan yet.</Text></Card>
              ) : (['daily', 'weekly', 'monthly'] as const).map((cad) => {
                const items = dayPlan[cad];
                if (items.length === 0) return null;
                const label = cad === 'daily' ? 'Daily — mandatory' : cad === 'weekly' ? 'Weekly' : 'Monthly';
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
                            ? <WebSelect value={item.assignee_membership_id} onChange={(mid) => updatePlan(item, { assignee_membership_id: mid })} options={assignOptions} disabled={busy} />
                            : <Text numberOfLines={1} style={styles.rowAssignee}>{item.assignee_name ?? 'unassigned'}</Text>}
                        </View>
                      );
                    })}
                  </View>
                );
              })}
              {canPlan && !dayPlan?.frozen && assignOptions.length === 0 && (
                <Text style={styles.hint}>No HK Supervisor / AFM members found to assign — add them in People &amp; Access.</Text>
              )}

              {/* ── Checklists to do today ── the weekly/monthly forms switched on in the plan, as fillable rounds */}
              {(() => {
                const activeWM = dayPlan ? [...dayPlan.weekly, ...dayPlan.monthly].filter((i) => i.included) : [];
                if (activeWM.length === 0) return null;
                const today = nowIST().slice(0, 10);
                const subFor = (tplId: string) => subs.find((su) => su.template_id === tplId && isoToIstLocal(su.performed_at).slice(0, 10) === today);
                return (
                  <>
                    <Text style={styles.section}>Checklists to do today</Text>
                    {activeWM.map((item) => {
                      const sub = subFor(item.template_id);
                      const st = sub?.status;
                      const label = st === 'verified' ? 'DONE' : st === 'open' ? 'CONTINUE' : st ? 'SUBMITTED' : 'TO DO';
                      const badge = st === 'verified' ? styles.stVerified : st === 'open' ? styles.stOpen : st ? styles.stLive : styles.stTodo;
                      return (
                        <Pressable
                          key={item.template_id}
                          onPress={() => (sub && sub.status !== 'open'
                            ? router.push(`/society/${id}/softservices/submission/${sub.id}`)
                            : router.push(`/society/${id}/softservices/fill/${item.template_id}`))}
                          style={({ pressed }) => [pressed && { opacity: 0.85 }]}
                        >
                          <Card style={styles.subCard}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.subName}>{item.name}</Text>
                              <Text style={styles.muted}>{item.cadence}{item.assignee_name ? ` · ${item.assignee_name}` : ' · unassigned'}</Text>
                            </View>
                            <View style={[styles.statusBadge, badge]}>
                              <Text style={styles.statusTx}>{label}</Text>
                            </View>
                          </Card>
                        </Pressable>
                      );
                    })}
                  </>
                );
              })()}

              <Text style={styles.section}>Today's consolidated checklists</Text>
              {!consolidated || consolidated.groups.length === 0 ? (
                <Card><Text style={styles.muted}>No consolidated checklist for today yet.</Text></Card>
              ) : consolidated.groups.map((g) => {
                const key = g.cluster_id ?? 'common';
                const verified = g.verify_status === 'verified';
                const badgeStyle = verified ? styles.stVerified : styles.stLive;
                const badgeLabel = verified ? 'VERIFIED' : 'OPEN';
                return (
                  <Pressable key={key} onPress={() => router.push(`/society/${id}/softservices/board`)} style={({ pressed }) => [pressed && { opacity: 0.85 }]}>
                    <Card style={styles.subCard}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.subName}>{g.name}</Text>
                        <Text style={styles.muted}>
                          {g.covered}/{g.total} covered · {g.rounds_done} rounds · {g.confirmed_count} confirmed
                          {verified && g.verified_by ? ` · by ${g.verified_by}` : ''}
                        </Text>
                      </View>
                      <View style={[styles.statusBadge, badgeStyle]}>
                        <Text style={styles.statusTx}>{badgeLabel}</Text>
                      </View>
                    </Card>
                  </Pressable>
                );
              })}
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

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1100, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800', marginBottom: spacing(1) },
  sectHeadRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2), flexWrap: 'wrap', marginBottom: spacing(1) },
  subtitle: { color: colors.textSecondary, fontSize: 13, flex: 1, minWidth: 180 },
  navRow: { flexDirection: 'row', gap: spacing(1), flexWrap: 'wrap', alignItems: 'center' },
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
  subName: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  statusBadge: { borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  stOpen: { backgroundColor: colors.warning },
  stLive: { backgroundColor: colors.accent },
  stVerified: { backgroundColor: colors.positive },
  stTodo: { backgroundColor: colors.textMuted },
  statusTx: { color: '#0b1016', fontSize: 11, fontWeight: '800' },
});
