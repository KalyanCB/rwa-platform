import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ClusterSummary, FloorUnits, LocationOption } from '@rwa/api';

import { api } from './api';
import { Button, Card, ErrorText } from './components';
import { colors, radius, spacing } from './theme';

type ChipItem = { id: string; label: string; hint?: string };

function ChipSelect({ label, items, selected, onSelect }: {
  label: string; items: ChipItem[]; selected: string | null; onSelect: (id: string) => void;
}) {
  return (
    <View style={{ marginBottom: spacing(1.5) }}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.chipWrap}>
        {items.map((it) => (
          <Pressable key={it.id} onPress={() => onSelect(it.id)} style={[styles.chip, selected === it.id && styles.chipOn]}>
            <Text style={[styles.chipTxt, selected === it.id && styles.chipTxtOn]}>{it.label}{it.hint ? ` · ${it.hint}` : ''}</Text>
          </Pressable>
        ))}
        {items.length === 0 && <Text style={styles.muted}>—</Text>}
      </View>
    </View>
  );
}

/** Relocate an asset: pick Cluster → Sub-cluster → Destination location. */
export function MoveAssetModal({ societyId, assetId, onClose, onMoved }: {
  societyId: string; assetId: string; onClose: () => void; onMoved: () => void;
}) {
  const [clusters, setClusters] = useState<ClusterSummary[]>([]);
  const [subs, setSubs] = useState<FloorUnits[]>([]);
  const [locs, setLocs] = useState<LocationOption[]>([]);
  const [cid, setCid] = useState<string | null>(null);
  const [scid, setScid] = useState<string | null>(null);
  const [locId, setLocId] = useState<string | null>(null);
  const [loadingSubs, setLoadingSubs] = useState(false);
  const [loadingLocs, setLoadingLocs] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { api.admin.getClusters(societyId).then(setClusters).catch(() => {}); }, [societyId]);

  const pickCluster = (id: string) => {
    setCid(id); setScid(null); setLocId(null); setLocs([]); setSubs([]); setLoadingSubs(true);
    api.admin.getClusterFloors(societyId, id).then(setSubs).catch(() => {}).finally(() => setLoadingSubs(false));
  };
  const pickSub = (id: string) => {
    setScid(id); setLocId(null); setLocs([]); setLoadingLocs(true);
    api.admin.getSubClusterLocations(societyId, id).then(setLocs).catch(() => {}).finally(() => setLoadingLocs(false));
  };
  const move = async () => {
    if (!locId) return;
    setBusy(true); setError(null);
    try { await api.admin.moveAsset(societyId, assetId, locId); onMoved(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Move failed'); }
    finally { setBusy(false); }
  };

  const dest = locs.find((l) => l.id === locId);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Card style={styles.modal}>
          <Text style={styles.title}>Move asset</Text>
          <ScrollView style={{ maxHeight: 440 }} contentContainerStyle={{ paddingRight: spacing(0.5) }}>
            <ChipSelect label="1 · CLUSTER" selected={cid} onSelect={pickCluster}
              items={clusters.map((c) => ({ id: c.id, label: c.code, hint: c.name }))} />
            {cid != null && (loadingSubs ? <ActivityIndicator color={colors.accent} style={{ marginVertical: spacing(1) }} /> : (
              <ChipSelect label="2 · SUB-CLUSTER" selected={scid} onSelect={pickSub}
                items={[...subs].sort((a, b) => b.level_index - a.level_index).map((f) => ({ id: f.sub_cluster_id, label: f.code, hint: f.name }))} />
            ))}
            {scid != null && (loadingLocs ? <ActivityIndicator color={colors.accent} style={{ marginVertical: spacing(1) }} /> : (
              <ChipSelect label="3 · DESTINATION" selected={locId} onSelect={setLocId}
                items={locs.map((l) => ({ id: l.id, label: l.name ?? l.type_label, hint: `${l.type_label} · ${l.asset_count}` }))} />
            ))}
          </ScrollView>
          <ErrorText>{error}</ErrorText>
          <View style={styles.actions}>
            <Button title="Cancel" variant="ghost" onPress={onClose} />
            <Button title={dest ? `Move to ${dest.name ?? dest.type_label}` : 'Move here'} onPress={move} loading={busy} nativeID="move-confirm" />
          </View>
        </Card>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing(3) },
  modal: { width: '100%', maxWidth: 520 },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: '700', marginBottom: spacing(1.5) },
  label: { color: colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.5, marginBottom: spacing(0.75) },
  muted: { color: colors.textMuted, fontSize: 13 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  chip: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.5) },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipTxt: { color: colors.textSecondary, fontSize: 13 },
  chipTxtOn: { color: colors.accentText, fontWeight: '700' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing(1), marginTop: spacing(2) },
});
