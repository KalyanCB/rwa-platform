import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ClusterSummary, FloorUnits, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../../../src/api';
import { Breadcrumb } from '../../../../../../../src/Breadcrumb';
import { ConfirmDeleteButton } from '../../../../../../../src/ConfirmDeleteButton';
import { FormModal } from '../../../../../../../src/FormModal';
import { Button, Card, ErrorText } from '../../../../../../../src/components';
import { colors, spacing } from '../../../../../../../src/theme';

export default function SubClusterHubScreen() {
  const router = useRouter();
  const { id, cid, scid } = useLocalSearchParams<{ id: string; cid: string; scid: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [cluster, setCluster] = useState<ClusterSummary | null>(null);
  const [sub, setSub] = useState<FloorUnits | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const reloadSub = () => {
    if (!id || !cid || !scid) return;
    api.admin.getClusterFloors(id, cid)
      .then((fs) => setSub(fs.find((f) => f.sub_cluster_id === scid) ?? null)).catch(() => {});
  };

  useEffect(() => {
    if (!id || !cid || !scid) return;
    let active = true;
    Promise.all([api.admin.getSociety(id), api.admin.getClusters(id), api.admin.getClusterFloors(id, cid)])
      .then(([soc, cs, fs]) => {
        if (!active) return;
        setSociety(soc);
        setCluster(cs.find((c) => c.id === cid) ?? null);
        setSub(fs.find((f) => f.sub_cluster_id === scid) ?? null);
      })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'));
    return () => { active = false; };
  }, [id, cid, scid]);

  const base = `/society/${id}/clusters/${cid}/sub/${scid}`;
  const itemCount = sub ? sub.units.length + sub.amenities.length : 0;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' },
        { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Clusters', href: `/society/${id}/clusters` },
        { label: cluster?.name ?? '…', href: `/society/${id}/clusters/${cid}` },
        { label: 'Sub-clusters', href: `/society/${id}/clusters/${cid}/sub` },
        { label: sub?.name ?? '…' },
      ]} />

      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{sub ? `${sub.code} · ${sub.name}` : '…'}</Text>
          <Text style={styles.subtitle}>{sub ? `${sub.units.length} units · ${sub.amenities.length} amenities` : '—'}</Text>
        </View>
        <Button title="Edit sub-cluster" variant="ghost" onPress={() => setEditing(true)} />
        {id && (
          <ConfirmDeleteButton
            label="Delete sub-cluster"
            title={`Delete ${sub?.name ?? 'sub-cluster'}?`}
            message="This removes the sub-cluster and all its units, amenities and spaces."
            onConfirm={async () => { await api.admin.deleteSubCluster(id, scid); router.replace(`/society/${id}/clusters/${cid}/sub`); }}
          />
        )}
      </View>
      <ErrorText>{error}</ErrorText>

      <View style={styles.grid}>
        <Pressable onPress={() => router.push(`${base}/items`)} style={({ pressed }) => [styles.cardWrap, pressed && styles.pressed]}>
          <Card>
            <Text style={styles.cardTitle}>Manage Units / Spaces</Text>
            <Text style={styles.cardDesc}>Units, amenities and the common space on this sub-cluster</Text>
            <Text style={styles.go}>{itemCount} items · Open →</Text>
          </Card>
        </Pressable>
        <Pressable onPress={() => router.push(`${base}/assets`)} style={({ pressed }) => [styles.cardWrap, pressed && styles.pressed]}>
          <Card>
            <Text style={styles.cardTitle}>Manage Assets</Text>
            <Text style={styles.cardDesc}>Floor-level equipment — corridor lights, hose reels, detectors</Text>
            <Text style={styles.go}>Open →</Text>
          </Card>
        </Pressable>
      </View>

      {editing && id && sub && (
        <FormModal
          key={sub.sub_cluster_id}
          title={`Edit ${sub.name}`}
          submitLabel="Save changes"
          fields={[
            { key: 'code', label: 'Code', initial: sub.code },
            { key: 'name', label: 'Name', initial: sub.name },
            { key: 'level_index', label: 'Order (level index)', initial: String(sub.level_index), keyboard: 'numeric' },
          ]}
          onSubmit={async (v) => {
            await api.admin.updateSubCluster(id, sub.sub_cluster_id, {
              code: (v.code ?? '').trim(), name: (v.name ?? '').trim(),
              level_index: v.level_index != null && v.level_index !== '' ? Number(v.level_index) : undefined,
            });
            reloadSub();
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
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5) },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2) },
  cardWrap: { width: 300, maxWidth: '100%' },
  pressed: { opacity: 0.85 },
  cardTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
  cardDesc: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.75) },
  go: { color: colors.accent, fontSize: 13, fontWeight: '600', marginTop: spacing(1.5) },
});
