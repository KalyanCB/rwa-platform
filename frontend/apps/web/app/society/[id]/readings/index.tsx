import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ReadingLogOut, ReadingTemplateOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { FormModal } from '../../../../src/FormModal';
import { Button, Card, ErrorText } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';

const dt = (s: string | null) => (s ? s.slice(0, 16).replace('T', ' ') : '—');

export default function ReadingsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [templates, setTemplates] = useState<ReadingTemplateOut[]>([]);
  const [logs, setLogs] = useState<ReadingLogOut[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const reload = () => {
    if (!id) return;
    Promise.all([api.admin.listReadingTemplates(id), api.admin.listReadingLogs(id)])
      .then(([ts, ls]) => { setTemplates(ts); setLogs(ls); }).catch(() => {});
  };

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.listReadingTemplates(id), api.admin.listReadingLogs(id)])
      .then(([soc, ts, ls]) => { if (active) { setSociety(soc); setTemplates(ts); setLogs(ls); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Readings / Reports' }]} />

      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Readings / Reports</Text>
          <Text style={styles.subtitle}>Build a template, take a round, review the logs</Text>
        </View>
        <Button title="+ New template" onPress={() => setAdding(true)} />
      </View>
      <ErrorText>{error}</ErrorText>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <>
          <Text style={styles.sectionTitle}>Templates</Text>
          <View style={styles.table}>
            <View style={[styles.tr, styles.thead]}>
              <Text style={[styles.th, styles.colName]}>TEMPLATE</Text>
              <Text style={[styles.th, styles.colCadence]}>CADENCE</Text>
              <Text style={[styles.th, styles.colPoints]}>POINTS</Text>
              <Text style={[styles.th, styles.colStatus]}>STATUS</Text>
              <Text style={[styles.th, styles.colAction]} />
            </View>
            {templates.map((t) => (
              <View key={t.id} style={styles.tr}>
                <Pressable style={styles.colName} onPress={() => router.push(`/society/${id}/readings/template/${t.id}`)}>
                  <Text style={styles.tName}>{t.name}</Text>
                </Pressable>
                <View style={styles.colCadence}>
                  {t.cadence ? <View style={styles.badge}><Text style={styles.badgeText}>{t.cadence}</Text></View> : <Text style={styles.tdMuted}>—</Text>}
                </View>
                <Text style={[styles.td, styles.colPoints]}>{t.item_count}</Text>
                <View style={styles.colStatus}>
                  <View style={[styles.statusPill, t.active ? styles.pillActive : styles.pillInactive]}>
                    <Text style={[styles.pillText, t.active ? styles.pillTextActive : styles.pillTextInactive]}>{t.active ? 'Active' : 'Inactive'}</Text>
                  </View>
                </View>
                <Pressable style={styles.colAction} onPress={() => router.push(`/society/${id}/readings/capture/${t.id}`)}>
                  <Text style={styles.takeText}>Take reading →</Text>
                </Pressable>
              </View>
            ))}
            {templates.length === 0 && <Text style={[styles.subtitle, { padding: spacing(1.5) }]}>No templates yet — create one above.</Text>}
          </View>

          <Text style={styles.sectionTitle}>Recent logs</Text>
          <View style={styles.logList}>
            {logs.map((lg) => (
              <Pressable key={lg.id} onPress={() => router.push(`/society/${id}/readings/log/${lg.id}`)} style={({ pressed }) => [styles.logRow, pressed && styles.pressed]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.logName}>{lg.template_name ?? 'Reading'}</Text>
                  <Text style={styles.meta}>{dt(lg.taken_at)}{lg.reader ? ` · ${lg.reader}` : ''} · {lg.reading_count} readings</Text>
                </View>
                <View style={styles.statusBadge}><Text style={styles.statusText}>{lg.status}</Text></View>
              </Pressable>
            ))}
            {logs.length === 0 && <Text style={styles.subtitle}>No readings logged yet.</Text>}
          </View>
        </>
      )}

      {adding && id && (
        <FormModal
          title="New reading template"
          fields={[
            { key: 'name', label: 'Name', placeholder: 'e.g. Daily Water Reading' },
            { key: 'cadence', label: 'Cadence', placeholder: 'daily / 2-4h / weekly', initial: 'daily' },
          ]}
          onSubmit={async (v) => {
            const t = await api.admin.createReadingTemplate(id, { name: (v.name ?? '').trim(), cadence: (v.cadence ?? '').trim() || null });
            router.push(`/society/${id}/readings/template/${t.id}`);
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1000, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2), marginBottom: spacing(2) },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5) },
  sectionTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700', marginTop: spacing(2.5), marginBottom: spacing(1.5) },
  pressed: { opacity: 0.85 },
  table: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), paddingHorizontal: spacing(1.5), paddingVertical: spacing(1.25), borderTopColor: colors.border, borderTopWidth: 1 },
  thead: { borderTopWidth: 0, backgroundColor: colors.panelElevated },
  th: { color: colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  td: { color: colors.textSecondary, fontSize: 14 },
  tdMuted: { color: colors.textMuted, fontSize: 14 },
  colName: { flex: 1, minWidth: 160 },
  colCadence: { width: 96 },
  colPoints: { width: 60, textAlign: 'right' },
  colStatus: { width: 88 },
  colAction: { width: 128, alignItems: 'flex-end' },
  tName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  badge: { alignSelf: 'flex-start', backgroundColor: colors.panelElevated, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: spacing(0.25) },
  badgeText: { color: colors.accent, fontSize: 11, fontWeight: '600' },
  statusPill: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: spacing(0.25) },
  pillActive: { backgroundColor: 'rgba(52,199,89,0.15)' },
  pillInactive: { backgroundColor: colors.panelElevated },
  pillText: { fontSize: 11, fontWeight: '700' },
  pillTextActive: { color: colors.positive },
  pillTextInactive: { color: colors.textMuted },
  takeText: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  meta: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.75) },
  logList: { gap: spacing(1) },
  logRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: spacing(1.5) },
  logName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  statusBadge: { backgroundColor: colors.panelElevated, borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  statusText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', textTransform: 'capitalize' },
});
