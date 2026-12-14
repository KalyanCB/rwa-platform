import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ClusterSummary, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { ConfirmDeleteButton } from '../../../../../src/ConfirmDeleteButton';
import { FormModal } from '../../../../../src/FormModal';
import { Button, Card, ErrorText } from '../../../../../src/components';
import { colors, radius, spacing } from '../../../../../src/theme';

export default function ClusterHubScreen() {
  const router = useRouter();
  const { id, cid } = useLocalSearchParams<{ id: string; cid: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [cluster, setCluster] = useState<ClusterSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const reloadCluster = () => {
    if (!id || !cid) return;
    api.admin.getClusters(id).then((cs) => setCluster(cs.find((c) => c.id === cid) ?? null)).catch(() => {});
  };

  useEffect(() => {
    if (!id || !cid) return;
    let active = true;
    Promise.all([api.admin.getSociety(id), api.admin.getClusters(id)])
      .then(([soc, cs]) => { if (active) { setSociety(soc); setCluster(cs.find((c) => c.id === cid) ?? null); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'));
    return () => { active = false; };
  }, [id, cid]);

  const isAmenityCluster = cluster ? cluster.unit_count === 0 : false;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' },
        { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Clusters', href: `/society/${id}/clusters` },
        { label: cluster?.name ?? '…' },
      ]} />

      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{cluster?.name ?? '…'}</Text>
          <Text style={styles.subtitle}>
            {cluster ? `${cluster.kind} · ${cluster.unit_count > 0 ? `${cluster.unit_count} units` : `${cluster.amenity_space_count} amenities`}` : '—'}
          </Text>
        </View>
        <Button title="Edit cluster" variant="ghost" onPress={() => setEditing(true)} />
        {id && cid && (
          <ConfirmDeleteButton
            label="Delete cluster"
            title={`Delete ${cluster?.name ?? 'cluster'}?`}
            message="This removes the cluster and all its sub-clusters, units and assets."
            onConfirm={async () => { await api.admin.deleteCluster(id, cid); router.replace(`/society/${id}/clusters`); }}
          />
        )}
      </View>
      <ErrorText>{error}</ErrorText>

      <View style={styles.grid}>
        <Pressable
          onPress={() => router.push(`/society/${id}/clusters/${cid}/sub`)}
          style={({ pressed }) => [styles.cardWrap, pressed && styles.pressed]}
        >
          <Card>
            <Text style={styles.cardTitle}>Manage Sub-clusters</Text>
            <Text style={styles.cardDesc}>
              {isAmenityCluster ? 'Blocks / levels and their amenities' : 'Floors, their units, amenities & common areas'}
            </Text>
            <Text style={styles.go}>Open →</Text>
          </Card>
        </Pressable>

        <Pressable
          onPress={() => router.push(`/society/${id}/clusters/${cid}/assets`)}
          style={({ pressed }) => [styles.cardWrap, pressed && styles.pressed]}
        >
          <Card>
            <Text style={styles.cardTitle}>Manage Assets</Text>
            <Text style={styles.cardDesc}>Cluster-level equipment — lifts, DGs, transformers</Text>
            <Text style={styles.go}>Open →</Text>
          </Card>
        </Pressable>
      </View>

      {editing && id && cid && cluster && (
        <FormModal
          key={cluster.id}
          title={`Edit ${cluster.name}`}
          submitLabel="Save changes"
          fields={[
            { key: 'code', label: 'Code', initial: cluster.code },
            { key: 'name', label: 'Name', initial: cluster.name },
            { key: 'kind', label: 'Kind', initial: cluster.kind, placeholder: 'tower · amenity_block' },
          ]}
          onSubmit={async (v) => {
            await api.admin.updateCluster(id, cid, {
              code: (v.code ?? '').trim(), name: (v.name ?? '').trim(), kind: (v.kind ?? '').trim() || undefined,
            });
            reloadCluster();
          }}
          onClose={() => setEditing(false)}
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1100, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(3) },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5), textTransform: 'capitalize' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2) },
  cardWrap: { width: 300, maxWidth: '100%' },
  pressed: { opacity: 0.85 },
  cardTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
  cardDesc: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.75) },
  go: { color: colors.accent, fontSize: 13, fontWeight: '600', marginTop: spacing(1.5) },
});
