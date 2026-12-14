import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ClusterSummary, CommonArea, FloorUnits, SocietyResponse, TankOut } from '@rwa/api';

import { api } from '../../../../../../../../src/api';
import { Breadcrumb } from '../../../../../../../../src/Breadcrumb';
import { ConfirmDeleteButton } from '../../../../../../../../src/ConfirmDeleteButton';
import { FormModal } from '../../../../../../../../src/FormModal';
import { ViewToggle, useViewMode } from '../../../../../../../../src/ViewToggle';
import { Button, Card, ErrorText } from '../../../../../../../../src/components';
import { colors, radius, spacing } from '../../../../../../../../src/theme';

type Item = {
  id: string;
  kind: 'unit' | 'amenity' | 'space' | 'tank';
  code: string;
  name: string;
  meta: string;
  category: string;
  href?: string;  // navigation target (tanks go to the Water detail)
};

export default function ItemsScreen() {
  const router = useRouter();
  const { id, cid, scid } = useLocalSearchParams<{ id: string; cid: string; scid: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [cluster, setCluster] = useState<ClusterSummary | null>(null);
  const [sub, setSub] = useState<FloorUnits | null>(null);
  const [common, setCommon] = useState<CommonArea | null>(null);
  const [tanks, setTanks] = useState<TankOut[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [addingAmenity, setAddingAmenity] = useState(false);
  const [view, setView] = useViewMode();

  const loadCommon = () => {
    if (!id || !scid) return;
    api.admin.getFloorCommon(id, scid).then(setCommon).catch(() => setCommon(null));
  };
  const loadTanks = () => {
    if (!id || !scid) return;
    api.admin.listTanks(id, scid).then(setTanks).catch(() => setTanks([]));
  };
  const reload = () => {
    if (!id || !cid || !scid) return;
    api.admin.getClusterFloors(id, cid).then((fs) => setSub(fs.find((f) => f.sub_cluster_id === scid) ?? null)).catch(() => {});
    loadCommon();
    loadTanks();
  };

  useEffect(() => {
    if (!id || !cid || !scid) return;
    let active = true;
    setLoading(true);
    loadCommon();
    loadTanks();
    Promise.all([api.admin.getSociety(id), api.admin.getClusters(id), api.admin.getClusterFloors(id, cid)])
      .then(([soc, cs, fs]) => {
        if (!active) return;
        setSociety(soc);
        setCluster(cs.find((c) => c.id === cid) ?? null);
        setSub(fs.find((f) => f.sub_cluster_id === scid) ?? null);
      })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id, cid, scid]);

  const items: Item[] = [
    ...(sub?.units ?? []).map((u): Item => ({
      id: u.id, kind: 'unit', code: u.code ?? '—', name: u.name ?? (u.category === 'living' ? 'Unit' : u.category),
      category: u.category, meta: u.category === 'living' ? `${u.facing ?? '—'} · ${u.area_sqft ? u.area_sqft.toLocaleString() : '—'} sqft` : u.category,
    })),
    ...(sub?.amenities ?? []).map((a): Item => ({
      id: a.id, kind: 'amenity', code: a.code ?? 'AMEN', name: a.name ?? 'Amenity', category: 'amenity',
      meta: `${a.asset_count} assets${a.lessee ? ` · ${a.lessee}` : ''}`,
    })),
    ...(common ? [{
      id: common.id, kind: 'space' as const, code: 'CA', name: common.name ?? 'Common Area',
      category: 'common_space', meta: `${common.children.length} spaces`,
    }] : []),
    ...tanks.map((t): Item => ({
      id: t.id, kind: 'tank', code: t.code ?? 'TANK', name: t.name ?? 'Tank',
      category: `tank · ${t.service}`,
      meta: `${t.capacity_kl ? `${Number(t.capacity_kl).toLocaleString()} KL` : '— KL'} · fill: ${t.fill_sources.join(' · ') || '—'}`,
      href: `/society/${id}/water/${t.id}`,
    })),
  ];

  const base = `/society/${id}/clusters/${cid}/sub/${scid}/items`;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' },
        { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Clusters', href: `/society/${id}/clusters` },
        { label: cluster?.name ?? '…', href: `/society/${id}/clusters/${cid}` },
        { label: 'Sub-clusters', href: `/society/${id}/clusters/${cid}/sub` },
        { label: sub?.name ?? '…', href: `/society/${id}/clusters/${cid}/sub/${scid}` },
        { label: 'Units / Spaces' },
      ]} />

      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Units / Spaces</Text>
          <Text style={styles.subtitle}>{items.length} items · tap to view & edit</Text>
        </View>
        <ViewToggle mode={view} onChange={setView} />
        <Button title="+ Amenity" onPress={() => setAddingAmenity(true)} />
      </View>
      <ErrorText>{error}</ErrorText>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : view === 'table' ? (
        <View style={styles.table}>
          <View style={[styles.tr, styles.thead]}>
            <Text style={[styles.th, styles.colCode]}>CODE</Text>
            <Text style={[styles.th, styles.colName]}>NAME</Text>
            <Text style={[styles.th, styles.colCat]}>CATEGORY</Text>
            <Text style={[styles.th, styles.colMeta]}>DETAILS</Text>
            <Text style={[styles.th, styles.colActions]} />
          </View>
          {items.map((it) => (
            <View key={it.id} style={styles.tr}>
              <Pressable style={styles.colCode} onPress={() => router.push((it.href ?? `${base}/${it.id}`) as never)}>
                <Text style={[styles.tCode, it.kind === 'amenity' && styles.codeAmenity, it.kind === 'space' && styles.codeSpace, it.kind === 'tank' && styles.codeTank]}>{it.code}</Text>
              </Pressable>
              <Pressable style={styles.colName} onPress={() => router.push((it.href ?? `${base}/${it.id}`) as never)}>
                <Text style={styles.tName}>{it.name}</Text>
              </Pressable>
              <Text style={[styles.td, styles.colCat, styles.cap]}>{it.category}</Text>
              <Text style={[styles.td, styles.colMeta]}>{it.meta}</Text>
              <View style={[styles.colActions, styles.rowActions]}>
                <ConfirmDeleteButton icon title={`Delete ${it.name}?`}
                  message={it.kind === 'space' ? 'The common area and its spaces will be removed.' : it.kind === 'tank' ? 'The tank and its detail are removed.' : 'This will be permanently removed.'}
                  onConfirm={async () => { await api.admin.deleteLocation(id, it.id); reload(); }} />
              </View>
            </View>
          ))}
          {items.length === 0 && <Text style={[styles.subtitle, { padding: spacing(1.5) }]}>No units or spaces yet — add an amenity above.</Text>}
        </View>
      ) : (
        <View style={styles.grid}>
          {items.map((it) => (
            <View key={it.id} style={styles.cardWrap}>
              <Pressable onPress={() => router.push((it.href ?? `${base}/${it.id}`) as never)} style={({ pressed }) => [pressed && styles.pressed]}>
                <Card style={it.kind === 'tank' ? styles.tankCard : it.kind === 'space' ? styles.spaceCard : it.kind === 'amenity' ? styles.amenityCard : undefined}>
                  <View style={styles.cardHead}>
                    <Text style={[styles.code, it.kind === 'amenity' && styles.codeAmenity, it.kind === 'space' && styles.codeSpace, it.kind === 'tank' && styles.codeTank]}>{it.code}</Text>
                    <Text style={styles.name}>{it.name}</Text>
                  </View>
                  <Text style={styles.meta}>{it.meta}</Text>
                  <Text style={styles.tag}>{it.category}</Text>
                </Card>
              </Pressable>
              <View style={styles.cardActions}>
                <ConfirmDeleteButton
                  icon
                  title={`Delete ${it.name}?`}
                  message={it.kind === 'space' ? 'The common area and its spaces will be removed.' : it.kind === 'tank' ? 'The tank and its detail are removed.' : 'This will be permanently removed.'}
                  onConfirm={async () => { await api.admin.deleteLocation(id, it.id); reload(); }}
                />
              </View>
            </View>
          ))}
          {items.length === 0 && <Text style={styles.subtitle}>No units or spaces yet — add an amenity above.</Text>}
        </View>
      )}

      {addingAmenity && id && scid && (
        <FormModal
          title="Add amenity"
          fields={[{ key: 'name', label: 'Amenity name', placeholder: 'e.g. Tennis Court' }]}
          onSubmit={async (v) => { await api.admin.addAmenity(id, scid, { name: (v.name ?? '').trim() }); reload(); }}
          onClose={() => setAddingAmenity(false)}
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
  amenityCard: { borderColor: colors.amenity },
  spaceCard: { borderColor: colors.accent },
  tankCard: { borderColor: colors.positive },
  cardHead: { flexDirection: 'column', alignItems: 'flex-start', gap: spacing(0.25), paddingRight: spacing(3) },
  code: { color: colors.textPrimary, fontSize: 15, fontWeight: '800' },
  codeAmenity: { color: colors.warning },
  codeSpace: { color: colors.accent },
  codeTank: { color: colors.positive },
  name: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  meta: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.75) },
  tag: { color: colors.textMuted, fontSize: 11, marginTop: spacing(1), textTransform: 'capitalize' },
  cardActions: { position: 'absolute', top: spacing(1), right: spacing(1), zIndex: 5 },
  table: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), paddingHorizontal: spacing(1.5), paddingVertical: spacing(1.25), borderTopColor: colors.border, borderTopWidth: 1 },
  thead: { borderTopWidth: 0, backgroundColor: colors.panelElevated },
  th: { color: colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  td: { color: colors.textSecondary, fontSize: 14 },
  tCode: { color: colors.textPrimary, fontSize: 14, fontWeight: '800' },
  tName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  cap: { textTransform: 'capitalize' },
  rowActions: { flexDirection: 'row', gap: spacing(0.5), justifyContent: 'flex-end' },
  colCode: { width: 72 },
  colName: { flex: 1, minWidth: 130 },
  colCat: { width: 140 },
  colMeta: { flex: 1.4, minWidth: 160 },
  colActions: { width: 44 },
});
