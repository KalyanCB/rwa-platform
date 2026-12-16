import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistSubmissionOut, ChecklistTemplateOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { fmtIST } from '../../../../src/datetime';
import { IssueBoard } from '../../../../src/softservices/IssueBoard';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

type Tab = 'staff' | 'routines' | 'issues' | 'forms';

export default function SoftServicesHome() {
  const router = useRouter();
  const { id, tab: tabParam } = useLocalSearchParams<{ id: string; tab?: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  // The checklist + issues are open to the whole ops chain (HK/AFM/FM/CRM/MC).
  const canFill = privileged || ['HK Supervisor', 'AFM', 'Security Officer', 'FM', 'CRM', 'MC'].includes(me?.role ?? '');
  // Staff Deployments is restricted to the ops leads only (FM/AFM/SO/CRM/MC) — not HK/ASO.
  const canStaff = privileged || ['FM', 'AFM', 'Security Officer', 'CRM', 'MC'].includes(me?.role ?? '');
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
    ])
      .then(([soc, ts, ss, staff]) => { setSociety(soc); setTemplates(ts); setSubs(ss); setStaffLayouts(staff); })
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

  const TABS: { key: Tab; label: string; show: boolean }[] = [
    { key: 'staff', label: 'Staff Deployments', show: canStaff },
    { key: 'routines', label: 'Daily Routines', show: true },
    { key: 'issues', label: 'Issue Trackers', show: true },
    { key: 'forms', label: 'Build Forms', show: canManageForms },
  ];

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services' },
      ]} />
      <Text style={styles.title}>Soft Services</Text>

      {/* tab bar — horizontally scrollable so all tabs stay reachable on mobile */}
      <View style={styles.tabBarWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabBar}>
          {TABS.filter((t) => t.show).map((t) => (
            <Pressable key={t.key} onPress={() => setTab(t.key)} style={[styles.tab, tab === t.key && styles.tabOn]}>
              <Text numberOfLines={1} style={[styles.tabTx, tab === t.key && styles.tabTxOn]}>{t.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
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
                  {canFill && (
                    <Pressable onPress={() => router.push(`/society/${id}/softservices/board`)} style={styles.navChip}>
                      <Text style={styles.navTx}>📊 Live coverage</Text>
                    </Pressable>
                  )}
                  {canFill && <Button title="+ Log a round" onPress={() => router.push(`/society/${id}/softservices/start`)} />}
                </View>
              </View>

              <Text style={styles.section}>Recent submissions</Text>
              {subs.length === 0 && <Card><Text style={styles.muted}>No submissions yet.</Text></Card>}
              {subs.map((sub) => {
                const open = sub.status === 'open';
                const badgeStyle = sub.status === 'verified' ? styles.stVerified : open ? styles.stOpen : styles.stLive;
                const badgeLabel = sub.status === 'verified' ? 'VERIFIED' : open ? 'OPEN' : 'SUBMITTED';
                return (
                  <Pressable key={sub.id} onPress={() => goToSub(sub)} style={({ pressed }) => [pressed && { opacity: 0.85 }]}>
                    <Card style={styles.subCard}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.subName}>{sub.location_label ?? sub.template_name ?? 'Checklist'}</Text>
                        <Text style={styles.muted}>
                          {fmtIST(sub.performed_at)} · {sub.performer ?? '—'} · {sub.completed_count}/{sub.entry_count} done
                          {open ? ' · tap to continue' : ''}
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
  tabBarWrap: { borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: spacing(2) },
  tabBar: { flexDirection: 'row', gap: spacing(0.5) },
  tab: { flexShrink: 0, paddingVertical: spacing(1), paddingHorizontal: spacing(1.75), borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: colors.accent },
  tabTx: { color: colors.textSecondary, fontSize: 14, fontWeight: '700' },
  tabTxOn: { color: colors.textPrimary },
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
  subName: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  statusBadge: { borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  stOpen: { backgroundColor: colors.warning },
  stLive: { backgroundColor: colors.accent },
  stVerified: { backgroundColor: colors.positive },
  statusTx: { color: '#0b1016', fontSize: 11, fontWeight: '800' },
});
