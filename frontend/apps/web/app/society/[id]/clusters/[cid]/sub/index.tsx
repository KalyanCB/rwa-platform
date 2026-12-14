import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ClusterSummary, FloorUnits, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../../src/api';
import { Breadcrumb } from '../../../../../../src/Breadcrumb';
import { ConfirmDeleteButton } from '../../../../../../src/ConfirmDeleteButton';
import { FormModal } from '../../../../../../src/FormModal';
import { ViewToggle, useViewMode } from '../../../../../../src/ViewToggle';
import { Button, Card, ErrorText, IconButton } from '../../../../../../src/components';
import { colors, radius, spacing } from '../../../../../../src/theme';

export default function SubClustersScreen() {
  const router = useRouter();
  const { id, cid } = useLocalSearchParams<{ id: string; cid: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [cluster, setCluster] = useState<ClusterSummary | null>(null);
  const [subs, setSubs] = useState<FloorUnits[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<FloorUnits | null>(null);
  const [view, setView] = useViewMode();

  const reload = () => {
    if (!id || !cid) return;
    api.admin.getClusterFloors(id, cid).then(setSubs).catch(() => {});
  };

  useEffect(() => {
    if (!id || !cid) return;
    let active = true;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.getClusters(id), api.admin.getClusterFloors(id, cid)])
      .then(([soc, cs, f]) => { if (active) { setSociety(soc); setCluster(cs.find((c) => c.id === cid) ?? null); setSubs(f); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id, cid]);

  const ordered = [...subs].sort((a, b) => b.level_index - a.level_index);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' },
        { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Clusters', href: `/society/${id}/clusters` },
        { label: cluster?.name ?? '…', href: `/society/${id}/clusters/${cid}` },
        { label: 'Sub-clusters' },
      ]} />

      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Sub-clusters</Text>
          <Text style={styles.subtitle}>{subs.length} sub-clusters · tap to manage</Text>
        </View>
        <ViewToggle mode={view} onChange={setView} />
        <Button title="+ Add sub-cluster" onPress={() => setAdding(true)} />
      </View>
      <ErrorText>{error}</ErrorText>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : view === 'table' ? (
        <View style={styles.table}>
          <View style={[styles.tr, styles.thead]}>
            <Text style={[styles.th, styles.colCode]}>CODE</Text>
            <Text style={[styles.th, styles.colName]}>NAME</Text>
            <Text style={[styles.th, styles.colNum]}>UNITS</Text>
            <Text style={[styles.th, styles.colNum]}>AMENITIES</Text>
            <Text style={[styles.th, styles.colActions]} />
          </View>
          {ordered.map((f) => (
            <View key={f.sub_cluster_id} style={styles.tr}>
              <Pressable style={styles.colCode} onPress={() => router.push(`/society/${id}/clusters/${cid}/sub/${f.sub_cluster_id}`)}>
                <Text style={styles.tCode}>{f.code}</Text>
              </Pressable>
              <Pressable style={styles.colName} onPress={() => router.push(`/society/${id}/clusters/${cid}/sub/${f.sub_cluster_id}`)}>
                <Text style={styles.tName}>{f.name}</Text>
              </Pressable>
              <Text style={[styles.td, styles.colNum]}>{f.units.length}</Text>
              <Text style={[styles.td, styles.colNum]}>{f.amenities.length}</Text>
              <View style={[styles.colActions, styles.rowActions]}>
                <IconButton glyph="✎" onPress={() => setEditing(f)} />
                <ConfirmDeleteButton icon title={`Delete ${f.name}?`}
                  message="This removes the sub-cluster and all its units, amenities and spaces."
                  onConfirm={async () => { await api.admin.deleteSubCluster(id, f.sub_cluster_id); reload(); }} />
              </View>
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.grid}>
          {ordered.map((f) => (
            <View key={f.sub_cluster_id} style={styles.cardWrap}>
              <Pressable
                onPress={() => router.push(`/society/${id}/clusters/${cid}/sub/${f.sub_cluster_id}`)}
                style={({ pressed }) => [pressed && styles.pressed]}
              >
                <Card>
                  <View style={styles.cardHead}>
                    <Text style={styles.code}>{f.code}</Text>
                    <Text style={styles.name}>{f.name}</Text>
                  </View>
                  <Text style={styles.meta}>
                    {f.units.length} units{f.amenities.length ? ` · ${f.amenities.length} amenities` : ''}
                  </Text>
                </Card>
              </Pressable>
              <View style={styles.cardActions}>
                <IconButton glyph="✎" onPress={() => setEditing(f)} />
                <ConfirmDeleteButton
                  icon
                  title={`Delete ${f.name}?`}
                  message="This removes the sub-cluster and all its units, amenities and spaces."
                  onConfirm={async () => { await api.admin.deleteSubCluster(id, f.sub_cluster_id); reload(); }}
                />
              </View>
            </View>
          ))}
        </View>
      )}

      {adding && id && cid && (
        <FormModal
          title="Add sub-cluster"
          fields={[
            { key: 'code', label: 'Code', placeholder: 'e.g. 20, B3, N' },
            { key: 'name', label: 'Name', placeholder: 'e.g. Floor 20, Block North' },
            { key: 'level_index', label: 'Order (level index)', placeholder: '0', initial: '0', keyboard: 'numeric' },
          ]}
          onSubmit={async (v) => {
            await api.admin.addSubCluster(id, cid, {
              code: (v.code ?? '').trim(), name: (v.name ?? '').trim(), level_index: Number(v.level_index) || 0,
            });
            reload();
          }}
          onClose={() => setAdding(false)}
        />
      )}
      {editing && id && (
        <FormModal
          key={editing.sub_cluster_id}
          title={`Edit ${editing.name}`}
          submitLabel="Save changes"
          fields={[
            { key: 'code', label: 'Code', initial: editing.code },
            { key: 'name', label: 'Name', initial: editing.name },
            { key: 'level_index', label: 'Order (level index)', initial: String(editing.level_index), keyboard: 'numeric' },
          ]}
          onSubmit={async (v) => {
            await api.admin.updateSubCluster(id, editing.sub_cluster_id, {
              code: (v.code ?? '').trim(), name: (v.name ?? '').trim(),
              level_index: v.level_index != null && v.level_index !== '' ? Number(v.level_index) : undefined,
            });
            reload();
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1100, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2), marginBottom: spacing(2) },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5) },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2) },
  cardWrap: { width: 220, maxWidth: '100%', position: 'relative' },
  pressed: { opacity: 0.85 },
  cardHead: { flexDirection: 'column', alignItems: 'flex-start', gap: spacing(0.25), paddingRight: spacing(5) },
  code: { color: colors.accent, fontSize: 18, fontWeight: '800' },
  name: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  meta: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.75) },
  cardActions: { position: 'absolute', top: spacing(1), right: spacing(1), flexDirection: 'row', gap: spacing(0.5), zIndex: 5 },
  table: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), paddingHorizontal: spacing(1.5), paddingVertical: spacing(1.25), borderTopColor: colors.border, borderTopWidth: 1 },
  thead: { borderTopWidth: 0, backgroundColor: colors.panelElevated },
  th: { color: colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  td: { color: colors.textSecondary, fontSize: 14 },
  tCode: { color: colors.accent, fontSize: 14, fontWeight: '800' },
  tName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  rowActions: { flexDirection: 'row', gap: spacing(0.5), justifyContent: 'flex-end' },
  colCode: { width: 96 },
  colName: { flex: 1, minWidth: 140 },
  colNum: { width: 90 },
  colActions: { width: 76 },
});
