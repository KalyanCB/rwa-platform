import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistTemplateOut, SocietyResponse, StaffDeployHistoryOut, StaffDeploySummaryOut } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Card, ErrorText } from '../../../../src/components';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

// Staff Deployments — its own area (moved out of Soft Services). Daily headcount sheets:
// FM / AFM / Security Officer / CRM / MC enter & verify; everyone else is read-blocked.
export default function StaffHome() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const canStaff = privileged || ['FM', 'AFM', 'Security Officer', 'CRM', 'MC', 'Garden Supervisor'].includes(me?.role ?? '');
  // Staff layouts are built under Soft Services → Build Forms (MC / management only).
  const canManageForms = privileged;

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [staffLayouts, setStaffLayouts] = useState<ChecklistTemplateOut[]>([]);
  const [staffSummary, setStaffSummary] = useState<StaffDeploySummaryOut[]>([]);
  const [staffHistory, setStaffHistory] = useState<StaffDeployHistoryOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([
      api.admin.getSociety(id),
      api.admin.listChecklistTemplates(id, undefined, 'staff').catch(() => []),
      api.admin.getStaffDeploymentsSummary(id).catch(() => []),
      api.admin.getStaffDeploymentsHistory(id, 60).catch(() => []),
    ])
      .then(([soc, staff, sum, hist]) => {
        setSociety(soc); setStaffLayouts(staff); setStaffSummary(sum); setStaffHistory(hist);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
  useEffect(() => { load(); }, [load]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Staff' },
      ]} />
      <Text style={styles.title}>Staff Deployment</Text>
      <ErrorText>{error}</ErrorText>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : (
        canStaff ? (
          <>
            <Text style={styles.subtitle}>Daily staff deployment sheets. Pick a layout to fill today's numbers.</Text>
            {staffLayouts.length === 0 && (
              <Card><Text style={styles.muted}>No staff layouts yet.{canManageForms ? ' Build one under Soft Services → “Build Forms” (departments → rows).' : ' Ask MC/management to set one up under Soft Services → Build Forms.'}</Text></Card>
            )}
            {staffLayouts.map((t) => {
              const sm = staffSummary.find((x) => x.template_id === t.id);
              const shiftBits = sm ? Object.entries(sm.shifts).filter(([, n]) => n > 0) : [];
              return (
                <Pressable key={t.id} onPress={() => router.push(`/society/${id}/staff/${t.id}`)}>
                  <Card style={styles.layoutCard}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.tplName}>{t.name}</Text>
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

            {/* Past submitted deployments */}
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
          <Card><Text style={styles.muted}>Staff Deployment is restricted to FM / AFM / Security Officer / CRM / MC.</Text></Card>
        )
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
  subtitle: { color: colors.textSecondary, fontSize: 13, marginBottom: spacing(1) },
  muted: { color: colors.textMuted, fontSize: 13 },
  openTx: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  layoutCard: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), marginBottom: spacing(1) },
  tplName: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  layoutMeta: { color: colors.textMuted, fontSize: 12, marginTop: spacing(0.5) },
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
});
