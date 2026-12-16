import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistCoverageOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Card, ErrorText } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';

const STATUS_COLOR: Record<string, string> = {
  none: colors.border,
  open: colors.warning,
  live: colors.accent,
  verified: colors.positive,
};
const STATUS_LABEL: Record<string, string> = {
  none: 'Not started', open: 'In progress', live: 'Submitted', verified: 'Verified',
};

export default function CoverageBoard() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [cov, setCov] = useState<ChecklistCoverageOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.getChecklistCoverage(id)])
      .then(([soc, c]) => { setSociety(soc); setCov(c); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const openCell = (submissionId: string | null) => {
    if (submissionId) router.push(`/society/${id}/softservices/submission/${submissionId}`);
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services', href: `/society/${id}/softservices` }, { label: 'Coverage' },
      ]} />
      <View style={styles.headRow}>
        <Text style={styles.title}>Live coverage</Text>
        <Pressable onPress={load}><Text style={styles.refresh}>↻ Refresh</Text></Pressable>
      </View>
      {cov ? <Text style={styles.subtitle}>{cov.day} · what's happening right now</Text> : null}
      <ErrorText>{error}</ErrorText>

      {/* legend */}
      <View style={styles.legend}>
        {(['none', 'open', 'live', 'verified'] as const).map((k) => (
          <View key={k} style={styles.legItem}>
            <View style={[styles.dot, { backgroundColor: STATUS_COLOR[k] }]} />
            <Text style={styles.legTx}>{STATUS_LABEL[k]}</Text>
          </View>
        ))}
      </View>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : cov ? (
        <>
          {cov.observations_open > 0 && (
            <Pressable onPress={() => router.push(`/society/${id}/softservices/fixes`)}>
              <Card style={styles.obsBanner}>
                <Text style={styles.obsTx}>🛠  {cov.observations_open} open fix{cov.observations_open > 1 ? 'es' : ''} for HK — tap to view</Text>
              </Card>
            </Pressable>
          )}

          <Text style={styles.section}>Towers</Text>
          {cov.towers.map((t) => (
            <Card key={t.cluster_id} style={styles.towerCard}>
              <View style={styles.towerHead}>
                <Text style={styles.towerName}>{t.name}</Text>
                <Text style={styles.towerMeta}>{t.floors_done}/{t.floors_total} done · {t.floors_touched} touched</Text>
              </View>
              <View style={styles.grid}>
                {t.floors.map((f) => (
                  <Pressable key={f.sub_cluster_id} onPress={() => openCell(f.submission_id)}
                    style={[styles.chip, { borderColor: STATUS_COLOR[f.status], backgroundColor: f.status === 'none' ? 'transparent' : STATUS_COLOR[f.status] + '22' }]}>
                    <Text style={[styles.chipTx, { color: f.status === 'none' ? colors.textMuted : colors.textPrimary }]}>{f.name.replace(/^Floor\s*/i, '')}</Text>
                    {f.observations_open > 0 ? <View style={styles.obsPin} /> : null}
                  </Pressable>
                ))}
              </View>
            </Card>
          ))}

          <Text style={styles.section}>Common areas</Text>
          {cov.common.map((c) => (
            <Pressable key={c.section_id} onPress={() => openCell(c.submission_id)}>
              <Card style={styles.commonCard}>
                <View style={[styles.statusBar, { backgroundColor: STATUS_COLOR[c.status] }]} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.commonName}>{c.name}</Text>
                  <Text style={styles.commonMeta}>
                    {STATUS_LABEL[c.status]}
                    {c.status !== 'none' ? ` · ${c.completed}/${c.total}` : ''}
                    {c.performer ? ` · ${c.performer}` : ''}
                  </Text>
                </View>
                {c.observations_open > 0 ? <Text style={styles.obsCount}>🛠 {c.observations_open}</Text> : null}
              </Card>
            </Pressable>
          ))}
          <View style={{ height: spacing(6) }} />
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  refresh: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1) },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1.5), marginBottom: spacing(1.5) },
  legItem: { flexDirection: 'row', alignItems: 'center', gap: spacing(0.5) },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legTx: { color: colors.textMuted, fontSize: 11.5 },
  obsBanner: { backgroundColor: colors.warning + '18', borderWidth: 1, borderColor: colors.warning, marginBottom: spacing(2) },
  obsTx: { color: colors.warning, fontSize: 13.5, fontWeight: '700' },
  section: { color: colors.textSecondary, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: spacing(1), marginBottom: spacing(1) },
  towerCard: { marginBottom: spacing(1.5) },
  towerHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: spacing(1) },
  towerName: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  towerMeta: { color: colors.textMuted, fontSize: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  chip: { minWidth: 34, height: 30, paddingHorizontal: spacing(0.75), borderWidth: 1.5, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  chipTx: { fontSize: 12, fontWeight: '700' },
  obsPin: { position: 'absolute', top: -3, right: -3, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.warning },
  commonCard: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), marginBottom: spacing(1), overflow: 'hidden' },
  statusBar: { width: 5, alignSelf: 'stretch', borderRadius: 3, marginVertical: -spacing(2), marginLeft: -spacing(2) },
  commonName: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  commonMeta: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  obsCount: { color: colors.warning, fontSize: 13, fontWeight: '700' },
});
