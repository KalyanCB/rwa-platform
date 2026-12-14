import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ClusterSummary, FloorUnits, LocationDetail, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../../../../src/api';
import { AssetList } from '../../../../../../../../src/AssetList';
import { Breadcrumb } from '../../../../../../../../src/Breadcrumb';
import { ConfirmDeleteButton } from '../../../../../../../../src/ConfirmDeleteButton';
import { LeaseField } from '../../../../../../../../src/LeaseField';
import { Button, Card, ErrorText, Field, SelectField } from '../../../../../../../../src/components';
import { colors, radius, spacing } from '../../../../../../../../src/theme';

const CATEGORIES = ['living', 'amenity', 'commercial', 'service', 'common_space'] as const;
const FACINGS = ['E', 'W', 'N', 'S', 'NE', 'NW', 'SE', 'SW'] as const;
const OCCUPANCIES = ['owner', 'tenant', 'vacant', 'na'] as const;

export default function ItemDetailScreen() {
  const router = useRouter();
  const { id, cid, scid, lid } = useLocalSearchParams<{ id: string; cid: string; scid: string; lid: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [cluster, setCluster] = useState<ClusterSummary | null>(null);
  const [sub, setSub] = useState<FloorUnits | null>(null);
  const [loc, setLoc] = useState<LocationDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // form state
  const [name, setName] = useState('');
  const [area, setArea] = useState('');
  const [category, setCategory] = useState('living');
  const [facing, setFacing] = useState('');
  const [unitType, setUnitType] = useState('');
  const [occupancy, setOccupancy] = useState('vacant');

  const hydrate = (d: LocationDetail) => {
    setLoc(d);
    setName(d.name ?? '');
    setArea(d.area_sqft != null ? String(d.area_sqft) : '');
    setCategory(d.unit?.category ?? 'living');
    setFacing(d.unit?.facing ?? '');
    setUnitType(d.unit?.unit_type ?? '');
    setOccupancy(d.unit?.occupancy ?? 'vacant');
  };
  const reload = () => { if (id && lid) api.admin.getLocation(id, lid).then(hydrate).catch(() => {}); };

  useEffect(() => {
    if (!id || !cid || !scid || !lid) return;
    let active = true;
    Promise.all([api.admin.getSociety(id), api.admin.getClusters(id), api.admin.getClusterFloors(id, cid), api.admin.getLocation(id, lid)])
      .then(([soc, cs, fs, d]) => {
        if (!active) return;
        setSociety(soc);
        setCluster(cs.find((c) => c.id === cid) ?? null);
        setSub(fs.find((f) => f.sub_cluster_id === scid) ?? null);
        hydrate(d);
      })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'));
    return () => { active = false; };
  }, [id, cid, scid, lid]);

  const isUnit = loc?.unit != null;

  const save = async () => {
    if (!loc || !id || !lid) return;
    setSaving(true); setError(null);
    try {
      if (isUnit) {
        await api.admin.updateUnit(id, lid, {
          category, facing: facing.trim() || null, area_sqft: area.trim() ? Number(area) : null,
          unit_type: unitType.trim() || null, name: category === 'living' ? null : name.trim() || null, occupancy,
        });
      } else {
        await api.admin.updateLocation(id, lid, { name: name.trim() || null, area_sqft: area.trim() ? Number(area) : null });
      }
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const itemsHref = `/society/${id}/clusters/${cid}/sub/${scid}/items`;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' },
        { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Clusters', href: `/society/${id}/clusters` },
        { label: cluster?.name ?? '…', href: `/society/${id}/clusters/${cid}` },
        { label: 'Sub-clusters', href: `/society/${id}/clusters/${cid}/sub` },
        { label: sub?.name ?? '…', href: `/society/${id}/clusters/${cid}/sub/${scid}` },
        { label: 'Units / Spaces', href: itemsHref },
        { label: loc?.name ?? loc?.code ?? '…' },
      ]} />

      {!loc ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{loc.code ? `${loc.code} · ` : ''}{loc.name ?? loc.type_label}</Text>
              <Text style={styles.subtitle}>{isUnit ? 'Unit' : loc.type_label} · {loc.category}</Text>
            </View>
            {id && lid && (
              <ConfirmDeleteButton
                label={`Delete ${isUnit ? 'unit' : 'space'}`}
                title={`Delete ${loc.name ?? loc.code ?? 'this'}?`}
                message={loc.children.length ? 'This and its child spaces will be permanently removed.' : 'This will be permanently removed.'}
                onConfirm={async () => { await api.admin.deleteLocation(id, lid); router.replace(itemsHref); }}
              />
            )}
          </View>
          <ErrorText>{error}</ErrorText>

          <Card style={styles.section}>
            {isUnit ? (
              <>
                <SelectField label="Category" value={category} options={CATEGORIES} onChange={setCategory} />
                {category !== 'living' && <Field label="Name" value={name} onChangeText={setName} placeholder="Supermarket" />}
                <Field label="Unit type" value={unitType} onChangeText={setUnitType} placeholder="3BHK" />
                <Field label="Area (sqft)" value={area} onChangeText={setArea} keyboardType="numeric" />
                <SelectField label="Facing" value={facing} options={FACINGS} onChange={setFacing} />
                {category === 'living' && <SelectField label="Occupancy" value={occupancy} options={OCCUPANCIES} onChange={setOccupancy} />}
              </>
            ) : (
              <>
                <Field label="Name" value={name} onChangeText={setName} />
                <Field label="Area (sqft)" value={area} onChangeText={setArea} keyboardType="numeric" />
                {loc.leasable && (
                  <>
                    <Text style={styles.sectionLabel}>Lease</Text>
                    <LeaseField societyId={id} locationId={lid} initialLessee={loc.lessee} />
                  </>
                )}
              </>
            )}
            <View style={styles.saveRow}>
              <Button title="Save changes" onPress={save} loading={saving} nativeID="item-save" />
            </View>
          </Card>

          {!isUnit && loc.children.length > 0 && (
            <>
              <Text style={styles.sectionLabel}>Spaces inside</Text>
              <View style={styles.grid}>
                {loc.children.map((c) => (
                  <Pressable key={c.id} onPress={() => router.push(`${itemsHref}/${c.id}`)}
                    style={({ pressed }) => [styles.childWrap, pressed && styles.pressed]}>
                    <Card>
                      <Text style={styles.childName}>{c.type_label}{c.name && c.name !== c.type_label ? ` · ${c.name}` : ''}</Text>
                      <Text style={styles.childMeta}>{c.asset_count} assets{c.lessee ? ` · ${c.lessee}` : ''}</Text>
                    </Card>
                  </Pressable>
                ))}
              </View>
            </>
          )}

          <Text style={styles.sectionLabel}>Assets</Text>
          <AssetList societyId={id} locationId={lid} onChanged={reload} />
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 720, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(2) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5), textTransform: 'capitalize' },
  section: { marginBottom: spacing(1) },
  saveRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(1) },
  sectionLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: spacing(3), marginBottom: spacing(1) },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1.5) },
  childWrap: { width: 200, maxWidth: '100%' },
  pressed: { opacity: 0.85 },
  childName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  childMeta: { color: colors.textMuted, fontSize: 12, marginTop: spacing(0.5) },
});
