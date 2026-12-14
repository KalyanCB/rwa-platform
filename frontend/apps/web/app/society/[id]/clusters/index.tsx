import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ClusterSummary, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { ConfirmDeleteButton } from '../../../../src/ConfirmDeleteButton';
import { FormModal } from '../../../../src/FormModal';
import { ViewToggle, useViewMode } from '../../../../src/ViewToggle';
import { Button, Card, ErrorText, IconButton } from '../../../../src/components';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

const contents = (c: { unit_count: number; amenity_space_count: number }) =>
  c.unit_count > 0 ? `${c.unit_count} units` : `${c.amenity_space_count} amenities`;
const subRange = (c: { level_min: number; level_max: number }) =>
  `${c.level_min === 0 ? 'G' : c.level_min}–${c.level_max}`;

export default function ClustersScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [clusters, setClusters] = useState<ClusterSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ClusterSummary | null>(null);
  const [view, setView] = useViewMode();
  const me = useAuthStore((s) => s.me);
  const propose = !!me?.requires_cluster_approval;   // committee → maker-checker
  const [notice, setNotice] = useState<string | null>(null);

  const reload = () => {
    if (!id) return;
    api.admin.getClusters(id).then(setClusters).catch(() => {});
  };

  // Committee members propose (maker-checker); everyone else applies directly.
  const commit = async (action: string, payload: Record<string, unknown>, direct: () => Promise<unknown>) => {
    if (!id) return;
    if (propose) {
      const cr = await api.admin.proposeChange(id, action, payload);
      setNotice(`Submitted for committee approval: ${cr.summary}`);
    } else {
      await direct();
      reload();
    }
  };

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.getClusters(id)])
      .then(([soc, cs]) => { if (active) { setSociety(soc); setClusters(cs); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' },
        { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Clusters' },
      ]} />

      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Clusters</Text>
          <Text style={styles.subtitle}>{clusters.length} clusters · tap to manage</Text>
        </View>
        <ViewToggle mode={view} onChange={setView} />
        <Button title={propose ? '+ Propose cluster' : '+ Add cluster'} onPress={() => setAdding(true)} />
      </View>
      {notice && (
        <Pressable onPress={() => setNotice(null)} style={styles.notice}>
          <Text style={styles.noticeTxt}>✓ {notice}  (tap to dismiss)</Text>
        </Pressable>
      )}
      <ErrorText>{error}</ErrorText>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : view === 'table' ? (
        <View style={styles.table}>
          <View style={[styles.tr, styles.thead]}>
            <Text style={[styles.th, styles.colCode]}>CODE</Text>
            <Text style={[styles.th, styles.colName]}>NAME</Text>
            <Text style={[styles.th, styles.colKind]}>KIND</Text>
            <Text style={[styles.th, styles.colContents]}>CONTENTS</Text>
            <Text style={[styles.th, styles.colSub]}>SUB-CLUSTERS</Text>
            <Text style={[styles.th, styles.colActions]} />
          </View>
          {clusters.map((c) => (
            <View key={c.id} style={styles.tr}>
              <Pressable style={styles.colCode} onPress={() => router.push(`/society/${id}/clusters/${c.id}`)}>
                <Text style={styles.tCode}>{c.code}</Text>
              </Pressable>
              <Pressable style={styles.colName} onPress={() => router.push(`/society/${id}/clusters/${c.id}`)}>
                <Text style={styles.tName}>{c.name}</Text>
              </Pressable>
              <Text style={[styles.td, styles.colKind, styles.cap]}>{c.kind}</Text>
              <Text style={[styles.td, styles.colContents]}>{contents(c)}</Text>
              <Text style={[styles.td, styles.colSub]}>{subRange(c)}</Text>
              <View style={[styles.colActions, styles.rowActions]}>
                <IconButton glyph="✎" onPress={() => setEditing(c)} />
                <ConfirmDeleteButton icon title={`Delete ${c.name}?`}
                  message="This removes the cluster and all its sub-clusters, units and assets."
                  onConfirm={async () => { await commit('cluster.delete', { cluster_id: c.id }, () => api.admin.deleteCluster(id, c.id)); }} />
              </View>
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.grid}>
          {clusters.map((c) => (
            <View key={c.id} style={styles.cardWrap}>
              <Pressable
                onPress={() => router.push(`/society/${id}/clusters/${c.id}`)}
                style={({ pressed }) => [pressed && styles.pressed]}
              >
                <Card>
                  <View style={styles.cardHead}>
                    <Text style={styles.code}>{c.code}</Text>
                    <Text style={styles.name}>{c.name}</Text>
                  </View>
                  <Text style={styles.meta}>
                    {c.unit_count > 0 ? `${c.unit_count} units` : `${c.amenity_space_count} amenities`}
                    {' · '}sub-clusters {c.level_min === 0 ? 'G' : c.level_min}–{c.level_max}
                  </Text>
                  <Text style={styles.kind}>{c.kind}</Text>
                </Card>
              </Pressable>
              <View style={styles.cardActions}>
                <IconButton glyph="✎" onPress={() => setEditing(c)} />
                <ConfirmDeleteButton
                  icon
                  title={`Delete ${c.name}?`}
                  message="This removes the cluster and all its sub-clusters, units and assets."
                  onConfirm={async () => { await commit('cluster.delete', { cluster_id: c.id }, () => api.admin.deleteCluster(id, c.id)); }}
                />
              </View>
            </View>
          ))}
        </View>
      )}

      {adding && id && (
        <FormModal
          title="Add cluster"
          fields={[
            { key: 'code', label: 'Code', placeholder: 'e.g. POD, CH2' },
            { key: 'name', label: 'Name', placeholder: 'e.g. Podium' },
            { key: 'kind', label: 'Kind', placeholder: 'amenity_block / podium / clubhouse', initial: 'amenity_block' },
          ]}
          onSubmit={async (v) => {
            const body = { code: (v.code ?? '').trim(), name: (v.name ?? '').trim(), kind: (v.kind ?? '').trim() || 'amenity_block' };
            await commit('cluster.create', body, () => api.admin.createCluster(id, body));
          }}
          onClose={() => setAdding(false)}
        />
      )}
      {editing && id && (
        <FormModal
          key={editing.id}
          title={`Edit ${editing.name}`}
          submitLabel="Save changes"
          fields={[
            { key: 'code', label: 'Code', initial: editing.code },
            { key: 'name', label: 'Name', initial: editing.name },
            { key: 'kind', label: 'Kind', initial: editing.kind, placeholder: 'tower · amenity_block' },
          ]}
          onSubmit={async (v) => {
            const body = { code: (v.code ?? '').trim(), name: (v.name ?? '').trim(), kind: (v.kind ?? '').trim() || undefined };
            await commit('cluster.update', { cluster_id: editing.id, ...body }, () => api.admin.updateCluster(id, editing.id, body));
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
  notice: { backgroundColor: 'rgba(52,199,89,0.12)', borderColor: colors.positive, borderWidth: 1, borderRadius: radius.md, padding: spacing(1.5), marginBottom: spacing(1.5) },
  noticeTxt: { color: colors.positive, fontSize: 13, fontWeight: '600' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5) },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2) },
  cardWrap: { width: 260, maxWidth: '100%', position: 'relative' },
  pressed: { opacity: 0.85 },
  cardHead: { flexDirection: 'column', alignItems: 'flex-start', gap: spacing(0.25), paddingRight: spacing(5) },
  code: { color: colors.accent, fontSize: 20, fontWeight: '800' },
  name: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  meta: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.75) },
  kind: { color: colors.textMuted, fontSize: 12, marginTop: spacing(1.5), textTransform: 'capitalize' },
  cardActions: { position: 'absolute', top: spacing(1.25), right: spacing(1.25), flexDirection: 'row', gap: spacing(0.5), zIndex: 5 },
  table: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), paddingHorizontal: spacing(1.5), paddingVertical: spacing(1.25), borderTopColor: colors.border, borderTopWidth: 1 },
  thead: { borderTopWidth: 0, backgroundColor: colors.panelElevated },
  th: { color: colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  td: { color: colors.textSecondary, fontSize: 14 },
  tCode: { color: colors.accent, fontSize: 14, fontWeight: '800' },
  tName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  cap: { textTransform: 'capitalize' },
  rowActions: { flexDirection: 'row', gap: spacing(0.5), justifyContent: 'flex-end' },
  colCode: { width: 72 },
  colName: { flex: 1, minWidth: 130 },
  colKind: { width: 110 },
  colContents: { width: 116 },
  colSub: { width: 108 },
  colActions: { width: 76 },
});
