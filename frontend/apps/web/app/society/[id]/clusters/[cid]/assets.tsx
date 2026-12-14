import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text } from 'react-native';

import type { ClusterSummary, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { AssetTable } from '../../../../../src/AssetTable';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { ErrorText } from '../../../../../src/components';
import { colors, spacing } from '../../../../../src/theme';

export default function ClusterAssetsScreen() {
  const { id, cid } = useLocalSearchParams<{ id: string; cid: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [cluster, setCluster] = useState<ClusterSummary | null>(null);
  const [buildingId, setBuildingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id || !cid) return;
    let active = true;
    Promise.all([
      api.admin.getSociety(id),
      api.admin.getClusters(id),
      api.admin.getClusterBuilding(id, cid),
    ])
      .then(([soc, cs, b]) => {
        if (!active) return;
        setSociety(soc);
        setCluster(cs.find((c) => c.id === cid) ?? null);
        setBuildingId(b.id);
      })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'));
    return () => { active = false; };
  }, [id, cid]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' },
        { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Clusters', href: `/society/${id}/clusters` },
        { label: cluster?.name ?? '…', href: `/society/${id}/clusters/${cid}` },
        { label: 'Assets' },
      ]} />

      <Text style={styles.title}>{cluster?.name ?? '…'} · Assets</Text>
      <Text style={styles.subtitle}>Every asset in this cluster — the cluster anchor plus all sub-clusters and their locations.</Text>
      <ErrorText>{error}</ErrorText>

      {buildingId ? (
        <AssetTable societyId={id} scope={{ clusterId: cid }} addLocationId={buildingId} />
      ) : (
        !error && <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(3) }} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1000, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5), marginBottom: spacing(2.5) },
});
