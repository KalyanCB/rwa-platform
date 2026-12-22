import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { GardenLocationOut, GardenPlantOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { PhotoThumb } from '../../../../src/PhotoThumb';
import { pickImages } from '../../../../src/pickImages';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

// 3/4-step plantation design — the layer each variety sits in.
const LAYERS: { key: string; label: string }[] = [
  { key: 'low', label: 'Step 1 · Front (low)' },
  { key: 'medium', label: 'Step 2 · Mid height' },
  { key: 'tall', label: 'Step 3 · Back (tall)' },
  { key: 'rear', label: 'Step 4 · Rear' },
  { key: 'step5', label: 'Step 5 · Backdrop (tallest)' },
  { key: 'climber', label: 'Creepers / Climbers' },
  { key: 'planter_box', label: 'Planter box' },
];
const LAYER_LABEL = (k: string | null) => LAYERS.find((l) => l.key === k)?.label ?? '—';
const CATEGORIES = ['tree', 'shrub', 'ground cover', 'flowering', 'climber', 'grass', 'hedge', 'other'];
const MANAGE_ROLES = ['Garden Supervisor', 'AFM', 'FM'];
const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ''));

export default function GardenScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const role = me?.role ?? '';
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const canManage = privileged || me?.tier === 'management' || MANAGE_ROLES.includes(role);

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [locations, setLocations] = useState<GardenLocationOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<GardenLocationOut | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.garden.listLocations(id)])
      .then(([soc, locs]) => { setSociety(soc); setLocations(locs); })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Group locations by cluster for the list view.
  const groups = useMemo(() => {
    const by = new Map<string, { label: string; items: GardenLocationOut[] }>();
    for (const l of locations) {
      const key = l.cluster_code ?? '—';
      const label = l.cluster_code === 'POD' ? 'Podium — common & amenity areas' : (l.cluster_name ?? key);
      if (!by.has(key)) by.set(key, { label, items: [] });
      by.get(key)!.items.push(l);
    }
    return Array.from(by.values());
  }, [locations]);

  if (!id) return null;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Garden & Landscaping' },
      ]} />
      <View style={styles.headRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Garden & Landscaping</Text>
          <Text style={styles.subtitle}>
            {selected ? selected.name : `${locations.length} locations · plant inventory`}
          </Text>
        </View>
        <Pressable onPress={load}><Text style={styles.refresh}>↻</Text></Pressable>
      </View>
      <ErrorText>{error}</ErrorText>

      {loading && <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(3) }} />}

      {/* LOCATION LIST */}
      {!loading && !selected && groups.map((g) => (
        <View key={g.label} style={{ marginBottom: spacing(2) }}>
          <Text style={styles.groupHead}>{g.label}</Text>
          <Card>
            {g.items.map((l, i) => (
              <Pressable key={l.id} onPress={() => setSelected(l)}
                style={[styles.locRow, i > 0 && styles.rowBorder]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.locName}>{l.name}</Text>
                  <Text style={styles.locMeta}>{l.area_type ?? '—'}{l.sub_cluster_name ? ` · ${l.sub_cluster_name}` : ''}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.locCount}>{l.plant_count} {l.plant_count === 1 ? 'variety' : 'varieties'}</Text>
                  {l.design_total > 0 ? <Text style={styles.locMeta}>{fmtQty(l.design_total)} planned</Text> : null}
                </View>
                <Text style={styles.chev}>›</Text>
              </Pressable>
            ))}
          </Card>
        </View>
      ))}

      {/* PLANTS FOR A LOCATION */}
      {!loading && selected && (
        <PlantList societyId={id} location={selected} canManage={canManage}
          onBack={() => { setSelected(null); load(); }} />
      )}
    </ScrollView>
  );
}

function PlantList({ societyId, location, canManage, onBack }: {
  societyId: string; location: GardenLocationOut; canManage: boolean; onBack: () => void;
}) {
  const [plants, setPlants] = useState<GardenPlantOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<GardenPlantOut | null>(null);
  const [adding, setAdding] = useState(false);
  const [obs, setObs] = useState(location.observations ?? []);
  const [newObs, setNewObs] = useState('');
  const [obsBusy, setObsBusy] = useState(false);
  const [obsErr, setObsErr] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    api.admin.garden.listPlants(societyId, location.id)
      .then(setPlants)
      .catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [societyId, location.id]);
  React.useEffect(() => { load(); }, [load]);

  const addObs = async () => {
    const text = newObs.trim();
    if (!text) return;
    setObsBusy(true); setObsErr(null);
    try { setObs(await api.admin.garden.addObservation(societyId, location.id, { text })); setNewObs(''); }
    catch (e) { setObsErr(e instanceof Error ? e.message : 'Failed to add'); }
    finally { setObsBusy(false); }
  };
  const removeObs = async (obsId: string) => {
    if (typeof window !== 'undefined' && !window.confirm('Remove this observation?')) return;
    setObsErr(null);
    try { setObs(await api.admin.garden.deleteObservation(societyId, location.id, obsId)); }
    catch (e) { setObsErr(e instanceof Error ? e.message : 'Failed to remove'); }
  };

  return (
    <>
      <Pressable onPress={onBack} style={styles.backLink}><Text style={styles.backLinkTx}>‹ All locations</Text></Pressable>
      <View style={styles.locHeadCard}>
        <Text style={styles.locHeadName}>{location.name}</Text>
        <Text style={styles.locMeta}>{location.area_type ?? '—'}{location.cluster_code === 'POD' ? ' · Podium common' : ` · ${location.cluster_name ?? ''}`}</Text>
      </View>

      {/* OBSERVATIONS — bed condition notes */}
      <Card style={styles.obsCard}>
        <Text style={styles.obsHead}>🔎 Observations</Text>
        {obs.length === 0 && <Text style={styles.obsEmpty}>No observations yet{canManage ? ' — add the first below.' : '.'}</Text>}
        {obs.map((o) => (
          <View key={o.id} style={styles.obsRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.obsText}>{o.text}</Text>
              <Text style={styles.obsMeta}>{o.by ?? '—'}{o.at ? ` · ${o.at.slice(0, 10)}` : ''}</Text>
            </View>
            {canManage && <Pressable onPress={() => removeObs(o.id)} hitSlop={8}><Text style={styles.obsDel}>✕</Text></Pressable>}
          </View>
        ))}
        {canManage && (
          <View style={styles.obsAddRow}>
            <TextInput value={newObs} onChangeText={setNewObs} placeholder="Add an observation…" placeholderTextColor={colors.textMuted}
              style={[styles.input, { flex: 1 }]} multiline onSubmitEditing={addObs} />
            <Button title={obsBusy ? '…' : 'Add'} onPress={addObs} loading={obsBusy} disabled={obsBusy || !newObs.trim()} />
          </View>
        )}
        <ErrorText>{obsErr}</ErrorText>
      </Card>

      {canManage && <View style={styles.actionRow}><Button title="+ Add plant variety" onPress={() => setAdding(true)} /></View>}
      <ErrorText>{err}</ErrorText>

      {loading && <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(2) }} />}
      {!loading && plants.length === 0 && (
        <Text style={styles.empty}>No plant varieties yet{canManage ? ' — add the first one above.' : '.'}</Text>
      )}
      {!loading && plants.map((p) => (
        <Card key={p.id} style={[styles.plantCard, !p.active && { opacity: 0.5 }]}>
          <View style={styles.plantHead}>
            {p.photo_key ? <PhotoThumb societyId={societyId} photoKey={p.photo_key} size={56} /> : <View style={styles.noPhoto}><Text style={styles.noPhotoTx}>🌿</Text></View>}
            <View style={{ flex: 1, marginLeft: spacing(1.5) }}>
              <Text style={styles.plantName}>{p.common_name}</Text>
              {p.botanical_name ? <Text style={styles.plantBot}>{p.botanical_name}</Text> : null}
              <View style={styles.chipRow}>
                <View style={styles.stepChip}><Text style={styles.stepChipTx}>{LAYER_LABEL(p.layer)}</Text></View>
                {p.category ? <View style={styles.catChip}><Text style={styles.catChipTx}>{p.category}</Text></View> : null}
              </View>
            </View>
            {canManage && <Pressable onPress={() => setEditing(p)} hitSlop={8}><Text style={styles.editTx}>Edit</Text></Pressable>}
          </View>
          <View style={styles.statRow}>
            <View style={styles.stat}><Text style={styles.statV}>{fmtQty(p.design_qty)}</Text><Text style={styles.statL}>Design qty</Text></View>
            <View style={styles.stat}><Text style={styles.statV}>{p.length_m != null ? `${fmtQty(p.length_m)} ft` : '—'}</Text><Text style={styles.statL}>Length</Text></View>
            {p.planter_box ? <View style={[styles.stat, { flex: 2 }]}><Text style={styles.statV} numberOfLines={1}>{p.planter_box}</Text><Text style={styles.statL}>Planter box</Text></View> : null}
          </View>
        </Card>
      ))}

      {(adding || editing) && (
        <PlantModal societyId={societyId} locationId={location.id} plant={editing}
          canManage={canManage}
          onClose={() => { setAdding(false); setEditing(null); }}
          onSaved={() => { setAdding(false); setEditing(null); load(); }} />
      )}
    </>
  );
}

function PlantModal({ societyId, locationId, plant, canManage, onClose, onSaved }: {
  societyId: string; locationId: string; plant: GardenPlantOut | null; canManage: boolean;
  onClose: () => void; onSaved: () => void;
}) {
  const [layer, setLayer] = useState<string | null>(plant?.layer ?? null);
  const [category, setCategory] = useState<string | null>(plant?.category ?? null);
  const [common, setCommon] = useState(plant?.common_name ?? '');
  const [botanical, setBotanical] = useState(plant?.botanical_name ?? '');
  const [planterBox, setPlanterBox] = useState(plant?.planter_box ?? '');
  const [designQty, setDesignQty] = useState(plant ? String(plant.design_qty) : '');
  const [lengthM, setLengthM] = useState(plant?.length_m != null ? String(plant.length_m) : '');
  const [photoKey, setPhotoKey] = useState<string | null>(plant?.photo_key ?? null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const addPhoto = async (camera: boolean) => {
    setErr(null); setUploading(true);
    try {
      const files = await pickImages({ camera });
      const f = files[0];
      if (f) { const { key } = await api.admin.uploadReadingPhoto(societyId, f); setPhotoKey(key); }
    } catch (e) { setErr(e instanceof Error ? e.message : 'Upload failed'); }
    finally { setUploading(false); }
  };

  const save = async () => {
    if (!common.trim()) { setErr('Plant name is required'); return; }
    setBusy(true); setErr(null);
    const body = {
      layer, category, common_name: common.trim(),
      botanical_name: botanical.trim() || null, planter_box: planterBox.trim() || null,
      design_qty: Number(designQty) || 0,
      length_m: lengthM.trim() ? Number(lengthM) : null,
      photo_key: photoKey,
    };
    try {
      if (plant) await api.admin.garden.editPlant(societyId, plant.id, body);
      else await api.admin.garden.createPlant(societyId, locationId, body);
      onSaved();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Save failed'); setBusy(false); }
  };

  const remove = async () => {
    if (!plant) return;
    if (typeof window !== 'undefined' && !window.confirm('Remove this plant variety?')) return;
    try { await api.admin.garden.deletePlant(societyId, plant.id); onSaved(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Delete failed'); }
  };

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.sheetHead}>
            <Text style={[styles.sheetTitle, { flex: 1 }]}>{plant ? 'Edit plant' : 'Add plant variety'}</Text>
            <Pressable onPress={onClose} hitSlop={8}><Text style={styles.closeTx}>✕</Text></Pressable>
          </View>
          <ScrollView>
            <Text style={styles.lbl}>Step (3/4-step design)</Text>
            <Chips options={LAYERS.map((l) => l.key)} labels={Object.fromEntries(LAYERS.map((l) => [l.key, l.label]))}
              value={layer} onPick={(v) => setLayer(layer === v ? null : v)} />
            <Text style={styles.lbl}>Category</Text>
            <Chips options={CATEGORIES} value={category} onPick={(v) => setCategory(category === v ? null : v)} />
            <Text style={styles.lbl}>Plant name (common)</Text>
            <TextInput value={common} onChangeText={setCommon} placeholder="e.g. Ixora" placeholderTextColor={colors.textMuted} style={styles.input} />
            <Text style={styles.lbl}>Botanical name (optional)</Text>
            <TextInput value={botanical} onChangeText={setBotanical} placeholder="e.g. Ixora coccinea" placeholderTextColor={colors.textMuted} style={styles.input} />
            <View style={styles.row2}>
              <View style={{ flex: 1 }}>
                <Text style={styles.lbl}>Design qty</Text>
                <TextInput value={designQty} onChangeText={setDesignQty} keyboardType="numeric" placeholder="0" placeholderTextColor={colors.textMuted} style={styles.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.lbl}>Length (ft)</Text>
                <TextInput value={lengthM} onChangeText={setLengthM} keyboardType="numeric" placeholder="optional" placeholderTextColor={colors.textMuted} style={styles.input} />
              </View>
            </View>
            <Text style={styles.lbl}>Planter box id / location (optional)</Text>
            <TextInput value={planterBox} onChangeText={setPlanterBox} placeholder="e.g. PB-A-03, near Lift lobby" placeholderTextColor={colors.textMuted} style={styles.input} />
            <Text style={styles.lbl}>Plant photo</Text>
            <View style={styles.photoRow}>
              {photoKey ? (
                <View style={styles.thumbWrap}>
                  <PhotoThumb societyId={societyId} photoKey={photoKey} size={72} />
                  <Pressable style={styles.thumbX} onPress={() => setPhotoKey(null)}><Text style={styles.thumbXTx}>✕</Text></Pressable>
                </View>
              ) : (
                <>
                  <Pressable style={styles.photoBtn} disabled={uploading} onPress={() => addPhoto(true)}><Text style={styles.photoBtnTx}>{uploading ? '…' : '📷 Camera'}</Text></Pressable>
                  <Pressable style={styles.photoBtn} disabled={uploading} onPress={() => addPhoto(false)}><Text style={styles.photoBtnTx}>🖼 Gallery</Text></Pressable>
                </>
              )}
            </View>
            <ErrorText>{err}</ErrorText>
            <View style={styles.modalActions}>
              {plant && canManage ? <Button title="Delete" variant="ghost" onPress={remove} /> : <View />}
              <Button title={busy ? 'Saving…' : plant ? 'Save' : 'Add'} onPress={save} loading={busy} disabled={busy || uploading} />
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function Chips({ options, value, onPick, labels }: {
  options: readonly string[]; value: string | null; onPick: (v: string) => void; labels?: Record<string, string>;
}) {
  return (
    <View style={styles.chipRowWrap}>
      {options.map((o) => {
        const on = value === o;
        return (
          <Pressable key={o} onPress={() => onPick(o)} style={[styles.pchip, on && styles.pchipOn]}>
            <Text style={[styles.pchipTx, on && styles.pchipTxOn]}>{labels?.[o] ?? o}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(2), paddingBottom: spacing(6), maxWidth: 760, width: '100%', alignSelf: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing(1), marginBottom: spacing(2) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },
  refresh: { color: colors.accent, fontSize: 22, paddingHorizontal: spacing(1) },
  groupHead: { color: colors.accent, fontSize: 13, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: spacing(1) },
  locRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing(1.5), gap: spacing(1) },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  locName: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  locMeta: { color: colors.textMuted, fontSize: 12, marginTop: 1 },
  locCount: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  chev: { color: colors.textMuted, fontSize: 22, marginLeft: spacing(0.5) },
  backLink: { paddingVertical: spacing(1) },
  backLinkTx: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  locHeadCard: { marginBottom: spacing(1.5) },
  locHeadName: { color: colors.textPrimary, fontSize: 18, fontWeight: '800' },
  actionRow: { marginBottom: spacing(1.5) },
  obsCard: { marginBottom: spacing(1.5) },
  obsHead: { color: colors.accent, fontSize: 13, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: spacing(1) },
  obsEmpty: { color: colors.textMuted, fontSize: 13, paddingVertical: spacing(0.5) },
  obsRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: spacing(1), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, gap: spacing(1) },
  obsText: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  obsMeta: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  obsDel: { color: colors.textMuted, fontSize: 15, fontWeight: '700', paddingHorizontal: spacing(0.5) },
  obsAddRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing(1), marginTop: spacing(1) },
  empty: { color: colors.textMuted, fontSize: 14, paddingVertical: spacing(2), textAlign: 'center' },
  plantCard: { marginBottom: spacing(1.5) },
  plantHead: { flexDirection: 'row', alignItems: 'flex-start' },
  noPhoto: { width: 56, height: 56, borderRadius: radius.sm, backgroundColor: colors.panelElevated, alignItems: 'center', justifyContent: 'center' },
  noPhotoTx: { fontSize: 24 },
  plantName: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  plantBot: { color: colors.textSecondary, fontSize: 12, fontStyle: 'italic', marginTop: 1 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75), marginTop: spacing(0.75) },
  stepChip: { backgroundColor: colors.accent + '1a', borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 2 },
  stepChipTx: { color: colors.accent, fontSize: 11, fontWeight: '700' },
  catChip: { backgroundColor: colors.panelElevated, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 2 },
  catChipTx: { color: colors.textSecondary, fontSize: 11, fontWeight: '600' },
  editTx: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  statRow: { flexDirection: 'row', marginTop: spacing(1.5), gap: spacing(1) },
  stat: { flex: 1 },
  statV: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  statL: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
  // modal
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.panel, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: spacing(2), maxHeight: '90%' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing(1) },
  sheetTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '800' },
  closeTx: { color: colors.textMuted, fontSize: 18, fontWeight: '700' },
  lbl: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', marginTop: spacing(1.5), marginBottom: spacing(0.5) },
  input: { backgroundColor: colors.inputBg, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing(1.5), paddingVertical: spacing(1), color: colors.textPrimary, fontSize: 15 },
  row2: { flexDirection: 'row', gap: spacing(1.5) },
  chipRowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  pchip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: spacing(1.5), paddingVertical: spacing(0.75) },
  pchipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  pchipTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  pchipTxOn: { color: colors.accentText },
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1) },
  thumbWrap: { position: 'relative', padding: 5 },
  thumbX: { position: 'absolute', top: 0, right: 0, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center' },
  thumbXTx: { color: '#fff', fontSize: 11, fontWeight: '700' },
  photoBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1.5), paddingVertical: spacing(1) },
  photoBtnTx: { color: colors.textPrimary, fontSize: 12, fontWeight: '600' },
  modalActions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing(2) },
});
