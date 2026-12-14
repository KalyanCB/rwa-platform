import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ReadingLogDetail, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { dtIST, fmtISTTime } from '../../../../../src/datetime';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { ErrorText } from '../../../../../src/components';
import { colors, radius, spacing } from '../../../../../src/theme';

const dt = dtIST;
const num = (s: string | null) => (s == null ? '—' : Number(s).toLocaleString());

export default function LogDetailScreen() {
  const { id, lid } = useLocalSearchParams<{ id: string; lid: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [log, setLog] = useState<ReadingLogDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id || !lid) return;
    Promise.all([api.admin.getSociety(id), api.admin.getReadingLog(id, lid)])
      .then(([soc, l]) => { setSociety(soc); setLog(l); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id, lid]);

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
            </View>
            <View style={styles.statusBadge}><Text style={styles.statusText}>{log.status}</Text></View>
          </View>
          <ErrorText>{error}</ErrorText>

          <View style={styles.table}>
            <View style={[styles.row, styles.headRow]}>
              <Text style={[styles.cSub, styles.headText]}>Subject</Text>
              <Text style={[styles.cMetric, styles.headText]}>Metric</Text>
              <Text style={[styles.cVal, styles.headText]}>Value</Text>
              <Text style={[styles.cTime, styles.headText]}>Time</Text>
            </View>
            {log.readings.map((r) => (
              <View key={r.id} style={[styles.row, r.superseded_by != null && styles.superseded]}>
                <Text style={styles.cSub} numberOfLines={2}>{r.subject_label}</Text>
                <Text style={styles.cMetric} numberOfLines={2}>{r.metric}</Text>
                <Text style={styles.cVal} numberOfLines={2}>{num(r.value)} <Text style={styles.unit}>{r.unit}</Text>{r.superseded_by ? ' · superseded' : ''}</Text>
                <Text style={styles.cTime}>{fmtISTTime(r.taken_at)}</Text>
              </View>
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 760, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(2) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5) },
  statusBadge: { backgroundColor: colors.panelElevated, borderRadius: 999, paddingHorizontal: spacing(1.5), paddingVertical: spacing(0.5) },
  statusText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', textTransform: 'capitalize' },
  table: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: spacing(1), paddingHorizontal: spacing(1.25), borderTopColor: colors.border, borderTopWidth: 1, gap: spacing(1) },
  headRow: { borderTopWidth: 0, backgroundColor: colors.panelElevated },
  superseded: { opacity: 0.5 },
  headText: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  cSub: { flex: 2.2, color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  cMetric: { flex: 1.1, color: colors.textSecondary, fontSize: 13 },
  cVal: { flex: 1.4, color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  unit: { color: colors.textSecondary, fontWeight: '400' },
  cTime: { flex: 0.6, color: colors.textMuted, fontSize: 12, textAlign: 'right' },
});
