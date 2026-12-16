import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistSubmissionOut, ChecklistTemplateOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { fmtIST } from '../../../../src/datetime';
import { useAuthStore } from '../../../../src/store';
import { colors, spacing } from '../../../../src/theme';

export default function SoftServicesHome() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  // The whole section is open to the ops chain (HK/AFM/FM/CRM/MC) to view + submit.
  const canFill = privileged || ['HK Supervisor', 'AFM', 'Security Officer', 'FM', 'CRM', 'MC'].includes(me?.role ?? '');
  const canVerify = privileged || ['AFM', 'Security Officer', 'FM'].includes(me?.role ?? '');
  // Only the Managing Committee (MC) + app management can build/edit the checklist forms.
  const canManageForms = privileged;

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [templates, setTemplates] = useState<ChecklistTemplateOut[]>([]);
  const [subs, setSubs] = useState<ChecklistSubmissionOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([
      api.admin.getSociety(id),
      api.admin.listChecklistTemplates(id),
      api.admin.listChecklistSubmissions(id),
    ])
      .then(([soc, ts, ss]) => { setSociety(soc); setTemplates(ts); setSubs(ss); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => { load(); }, [load]);

  // An OPEN round resumes into the fill screen (log as you go); a submitted/verified
  // round opens the read-only detail. Resume relies on open-round being idempotent for
  // the same template+location+day.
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
      const t = await api.admin.createChecklistTemplate(id, { name: 'New checklist', area: 'common_area' });
      router.push(`/society/${id}/softservices/edit/${t.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Create failed');
    } finally { setCreating(false); }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services' },
      ]} />
      <View style={styles.titleRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Soft Services · Housekeeping</Text>
          <Text style={styles.subtitle}>Pick a location, run the round, then FM/AFM verify.</Text>
        </View>
        {canFill && <Button title="+ Log a round" onPress={() => router.push(`/society/${id}/softservices/start`)} />}
      </View>
      <View style={styles.navRow}>
        {canFill && (
          <Pressable onPress={() => router.push(`/society/${id}/softservices/board`)} style={styles.navChip}>
            <Text style={styles.navTx}>📊 Live coverage</Text>
          </Pressable>
        )}
        <Pressable onPress={() => router.push(`/society/${id}/softservices/fixes`)} style={styles.navChip}>
          <Text style={styles.navTx}>🛠 Fixes</Text>
        </Pressable>
      </View>
      <ErrorText>{error}</ErrorText>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <>
          {canManageForms && (
            <>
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
            </>
          )}

          <Text style={styles.section}>Recent submissions</Text>
          {subs.length === 0 && <Card><Text style={styles.muted}>No submissions yet.</Text></Card>}
          {subs.map((sub) => {
            const open = sub.status === 'open';
            const badgeStyle = sub.status === 'verified' ? styles.stVerified : open ? styles.stOpen : styles.stLive;
            const badgeLabel = sub.status === 'verified' ? 'VERIFIED' : open ? 'OPEN' : 'SUBMITTED';
            return (
              <Pressable key={sub.id} onPress={() => goToSub(sub)}
                style={({ pressed }) => [pressed && { opacity: 0.85 }]}>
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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2), marginBottom: spacing(1) },
  navRow: { flexDirection: 'row', gap: spacing(1), marginBottom: spacing(1.5), flexWrap: 'wrap' },
  navChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingVertical: spacing(0.75), paddingHorizontal: spacing(1.5) },
  navTx: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5) },
  section: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginTop: spacing(3), marginBottom: spacing(1) },
  muted: { color: colors.textMuted, fontSize: 13 },
  tplHeadRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tplCard: { marginBottom: spacing(1.5) },
  tplHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  areaBadge: { borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 2 },
  areaCommon: { backgroundColor: '#1d3a2e' },
  areaTower: { backgroundColor: '#1d2e3a' },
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
