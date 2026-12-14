import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { AssetBrief, AssetScope, AssetType } from '@rwa/api';

import { api } from './api';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Button, Card, ErrorText, Field, SelectField } from './components';
import { colors, radius, spacing } from './theme';

const STATUS = ['active', 'inactive', 'removed'] as const;

type LocNode = {
  id: string; name: string; parentId: string | null;
  clusterId: string | null; clusterName: string | null; subId: string | null; subName: string | null;
  assets: AssetBrief[]; children: LocNode[];
};
type Group = { key: string; name: string; groups: Group[]; nodes: LocNode[] };

function countAssets(n: LocNode): number {
  return n.assets.length + n.children.reduce((s, c) => s + countAssets(c), 0);
}
function groupCount(g: Group): number {
  return g.nodes.reduce((s, n) => s + countAssets(n), 0) + g.groups.reduce((s, x) => s + groupCount(x), 0);
}
function collectKeys(g: Group, out: string[]): void {
  out.push(g.key);
  g.groups.forEach((x) => collectKeys(x, out));
}

/** All assets in a scope (a cluster or sub-cluster → every child location's assets too).
 *  Tree view groups by sub-cluster → location → child location; flat view is a plain table.
 *  Any asset row → popup with edit / full details / delete. */
export function AssetTable({ societyId, scope, addLocationId, addLabel = '+ Add asset' }: {
  societyId: string;
  scope: AssetScope;
  addLocationId?: string;
  addLabel?: string;
}) {
  const [rows, setRows] = useState<AssetBrief[]>([]);
  const [types, setTypes] = useState<AssetType[]>([]);
  const [q, setQ] = useState('');
  const [view, setView] = useState<'tree' | 'flat'>('tree');
  const [highOnly, setHighOnly] = useState(false);
  const [disc, setDisc] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<AssetBrief | null>(null);
  const [adding, setAdding] = useState(false);

  const load = () => {
    setLoading(true);
    api.admin.listAssets(societyId, scope).then(setRows).catch(() => {}).finally(() => setLoading(false));
  };
  useEffect(() => { api.admin.getAssetTypes(societyId).then(setTypes).catch(() => {}); }, [societyId]);
  useEffect(load, [societyId, scope.clusterId, scope.subClusterId]);

  // default to high-value only when the scope is big (hides commodity noise: lights, meters, furniture)
  useEffect(() => { setHighOnly(rows.length > 150); }, [rows]);

  const disciplines = useMemo(
    () => [...new Map(rows.map((r) => [r.type_code, r.type_label])).entries()].sort((a, b) => a[1].localeCompare(b[1])),
    [rows],
  );

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (highOnly && r.significance !== 'high') return false;
      if (disc.size && !disc.has(r.type_code)) return false;
      if (t && !`${r.name} ${r.identifier} ${r.make} ${r.location_name} ${r.type_label}`.toLowerCase().includes(t)) return false;
      return true;
    });
  }, [rows, q, highOnly, disc]);

  const { topGroups, rootNodes, allKeys } = useMemo(() => {
    const locs = new Map<string, LocNode>();
    for (const a of filtered) {
      let n = locs.get(a.location_id);
      if (!n) {
        n = {
          id: a.location_id, name: a.location_name ?? a.location_code ?? '—', parentId: a.location_parent_id,
          clusterId: a.cluster_id, clusterName: a.cluster_name, subId: a.sub_cluster_id, subName: a.sub_cluster_name,
          assets: [], children: [],
        };
        locs.set(a.location_id, n);
      }
      n.assets.push(a);
    }
    const roots: LocNode[] = [];
    for (const n of locs.values()) {
      const p = n.parentId ? locs.get(n.parentId) : undefined;
      if (p) p.children.push(n); else roots.push(n);
    }
    // group only by levels that actually vary (skip a cluster/sub level with ≤1 distinct value)
    const levels: ('cluster' | 'sub')[] = [];
    if (new Set(roots.map((n) => n.clusterId)).size > 1) levels.push('cluster');
    if (new Set(roots.map((n) => n.subId)).size > 1) levels.push('sub');

    const build = (nodes: LocNode[], lv: ('cluster' | 'sub')[]): Group[] => {
      if (lv.length === 0) return [];
      const m = new Map<string, LocNode[]>();
      const names = new Map<string, string>();
      for (const n of nodes) {
        const key = lv[0] === 'cluster' ? (n.clusterId ?? '__c') : (n.subId ?? '__s');
        m.set(key, [...(m.get(key) ?? []), n]);
        names.set(key, (lv[0] === 'cluster' ? n.clusterName : n.subName) ?? 'Cluster level');
      }
      return [...m.entries()].map(([key, ns]) => ({
        key: `${lv[0]}:${key}`, name: names.get(key)!, groups: build(ns, lv.slice(1)),
        nodes: lv.length === 1 ? ns : [],
      }));
    };

    const tg = build(roots, levels);
    const keys: string[] = [];
    tg.forEach((g) => collectKeys(g, keys));
    return { topGroups: tg, rootNodes: levels.length === 0 ? roots : [], allKeys: keys };
  }, [filtered]);

  // big result sets start collapsed so you see the cluster/plant list, not thousands of rows
  useEffect(() => {
    setCollapsed(filtered.length > 150 ? new Set(allKeys) : new Set());
  }, [allKeys]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id: string) => setCollapsed((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const renderGroup = (g: Group, depth: number): React.ReactNode => {
    const open = !collapsed.has(g.key);
    return (
      <View key={g.key}>
        <Pressable onPress={() => toggle(g.key)} style={[styles.groupRow, { paddingLeft: spacing(1.25) + depth * 16 }]}>
          <Text style={styles.groupName}>{open ? '▾ ' : '▸ '}{g.name}</Text>
          <Text style={styles.nodeCount}>{groupCount(g)}</Text>
        </Pressable>
        {open && (
          <>
            {g.groups.map((sg) => renderGroup(sg, depth + 1))}
            {g.nodes.map((n) => renderNode(n, depth + 1))}
          </>
        )}
      </View>
    );
  };

  const renderNode = (n: LocNode, depth: number): React.ReactNode => {
    const open = !collapsed.has(n.id);
    const hasKids = n.children.length > 0 || n.assets.length > 0;
    return (
      <View key={n.id}>
        <Pressable onPress={() => toggle(n.id)} style={styles.nodeRow}>
          <Text style={[styles.nodeName, { paddingLeft: depth * 16 }]}>
            {hasKids ? (open ? '▾ ' : '▸ ') : '· '}{n.name}
          </Text>
          <Text style={styles.nodeCount}>{countAssets(n)}</Text>
        </Pressable>
        {open && (
          <>
            {n.children.map((c) => renderNode(c, depth + 1))}
            {n.assets.map((a) => (
              <Pressable key={a.id} onPress={() => setEditing(a)} style={({ pressed }) => [styles.assetRow, pressed && styles.rowPressed]}>
                <Text style={[styles.cell, styles.cName, styles.nameText, { paddingLeft: (depth + 1) * 16 + 14 }]} numberOfLines={1}>{a.name ?? '—'}</Text>
                <Text style={[styles.cell, styles.cType]} numberOfLines={1}>{a.type_label}</Text>
                <Text style={[styles.cell, styles.cId]} numberOfLines={1}>{a.identifier ?? '—'}</Text>
                <Text style={[styles.cell, styles.cStatus, a.status !== 'active' && styles.muted]} numberOfLines={1}>{a.status}</Text>
              </Pressable>
            ))}
          </>
        )}
      </View>
    );
  };

  return (
    <View>
      <View style={styles.toolbar}>
        <View style={{ flex: 1 }}>
          <Field label="Search assets" value={q} onChangeText={setQ} placeholder="name / serial / make / location" />
        </View>
        <View style={styles.viewToggle}>
          {(['tree', 'flat'] as const).map((v) => (
            <Pressable key={v} onPress={() => setView(v)} style={[styles.viewBtn, view === v && styles.viewBtnOn]}>
              <Text style={[styles.viewBtnText, view === v && styles.viewBtnTextOn]}>{v === 'tree' ? '☰ Tree' : '≣ Flat'}</Text>
            </Pressable>
          ))}
        </View>
        {addLocationId && <Button title={addLabel} onPress={() => setAdding(true)} />}
      </View>

      <View style={styles.filters}>
        <Pressable onPress={() => setHighOnly((v) => !v)} style={[styles.filterChip, highOnly && styles.filterChipOn]}>
          <Text style={[styles.filterChipText, highOnly && styles.filterChipTextOn]}>★ High value</Text>
        </Pressable>
        <View style={styles.filterDivider} />
        {disciplines.map(([code, label]) => {
          const on = disc.has(code);
          return (
            <Pressable key={code} onPress={() => setDisc((prev) => { const n = new Set(prev); n.has(code) ? n.delete(code) : n.add(code); return n; })}
              style={[styles.filterChip, on && styles.filterChipOn]}>
              <Text style={[styles.filterChipText, on && styles.filterChipTextOn]}>{label}</Text>
            </Pressable>
          );
        })}
        {(disc.size > 0 || highOnly) && (
          <Pressable onPress={() => { setDisc(new Set()); setHighOnly(false); }} style={styles.clearBtn}>
            <Text style={styles.clearText}>clear</Text>
          </Pressable>
        )}
      </View>

      <Text style={styles.count}>
        {filtered.length} of {rows.length} assets{highOnly || disc.size ? ' · filtered' : ' (this level + all sub-locations)'}
      </Text>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(3) }} />
      ) : (
        <View style={styles.table}>
          <View style={[styles.row, styles.headRow]}>
            <Text style={[styles.cell, styles.cName, styles.headText]}>Name</Text>
            <Text style={[styles.cell, styles.cType, styles.headText]}>Discipline</Text>
            <Text style={[styles.cell, styles.cId, styles.headText]}>Identifier</Text>
            {view === 'flat' && <Text style={[styles.cell, styles.cLoc, styles.headText]}>Location</Text>}
            <Text style={[styles.cell, styles.cStatus, styles.headText]}>Status</Text>
          </View>

          {view === 'tree'
            ? (rootNodes.length ? rootNodes.map((n) => renderNode(n, 0)) : topGroups.map((g) => renderGroup(g, 0)))
            : filtered.map((r) => (
                <Pressable key={r.id} onPress={() => setEditing(r)} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
                  <Text style={[styles.cell, styles.cName, styles.nameText]} numberOfLines={1}>{r.name ?? '—'}</Text>
                  <Text style={[styles.cell, styles.cType]} numberOfLines={1}>{r.type_label}</Text>
                  <Text style={[styles.cell, styles.cId]} numberOfLines={1}>{r.identifier ?? '—'}</Text>
                  <Text style={[styles.cell, styles.cLoc]} numberOfLines={1}>{r.location_name ?? r.location_code ?? '—'}</Text>
                  <Text style={[styles.cell, styles.cStatus, r.status !== 'active' && styles.muted]} numberOfLines={1}>{r.status}</Text>
                </Pressable>
              ))}
          {filtered.length === 0 && <Text style={styles.empty}>No assets{q ? ' match' : ' here yet'}.</Text>}
        </View>
      )}

      {editing && (
        <AssetModal societyId={societyId} asset={editing} types={types}
          onClose={() => setEditing(null)} onChanged={() => { setEditing(null); load(); }} />
      )}
      {adding && addLocationId && (
        <AssetModal societyId={societyId} addLocationId={addLocationId} types={types}
          onClose={() => setAdding(false)} onChanged={() => { setAdding(false); load(); }} />
      )}
    </View>
  );
}

function AssetModal({ societyId, asset, addLocationId, types, onClose, onChanged }: {
  societyId: string;
  asset?: AssetBrief;
  addLocationId?: string;
  types: AssetType[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const router = useRouter();
  const isEdit = !!asset;
  const [name, setName] = useState(asset?.name ?? '');
  const [typeId, setTypeId] = useState(types.find((t) => t.code === asset?.type_code)?.id ?? types[0]?.id ?? '');
  const [identifier, setIdentifier] = useState(asset?.identifier ?? '');
  const [make, setMake] = useState(asset?.make ?? '');
  const [status, setStatus] = useState(asset?.status ?? 'active');
  const [significance, setSignificance] = useState(asset?.significance ?? 'standard');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true); setError(null);
    try {
      if (isEdit && asset) {
        await api.admin.updateAsset(societyId, asset.id, {
          name: name.trim() || null, type_id: typeId, identifier: identifier.trim() || null, make: make.trim() || null, status, significance,
        });
      } else if (addLocationId) {
        await api.admin.addLocationAsset(societyId, addLocationId, {
          type_id: typeId, name: name.trim() || null, identifier: identifier.trim() || null, make: make.trim() || null,
        });
      }
      onChanged();
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); } finally { setBusy(false); }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Card style={styles.modal}>
          <Text style={styles.modalTitle}>{isEdit ? `Edit ${asset?.name ?? 'asset'}` : 'Add asset'}</Text>
          <ScrollView style={{ flexShrink: 1 }}>
            <Field label="Name" value={name} onChangeText={setName} />
            <Text style={styles.label}>Discipline</Text>
            <View style={styles.chipRow}>
              {types.map((t) => (
                <Pressable key={t.id} onPress={() => setTypeId(t.id)} style={[styles.chip, typeId === t.id && styles.chipOn]}>
                  <Text style={[styles.chipText, typeId === t.id && styles.chipTextOn]}>{t.label}</Text>
                </Pressable>
              ))}
            </View>
            <Field label="Identifier / serial" value={identifier} onChangeText={setIdentifier} />
            <Field label="Make" value={make} onChangeText={setMake} />
            {isEdit && (
              <>
                <SelectField label="Status" value={status} options={STATUS} onChange={setStatus} />
                <SelectField label="Significance" value={significance} options={['high', 'standard'] as const} onChange={setSignificance} />
              </>
            )}
            <ErrorText>{error}</ErrorText>
          </ScrollView>
          <View style={styles.modalActions}>
            {isEdit && asset && (
              <ConfirmDeleteButton
                label="Delete" title={`Delete ${asset.name ?? 'this asset'}?`}
                message="This asset will be permanently removed."
                onConfirm={async () => { await api.admin.deleteLocationAsset(societyId, asset.location_id, asset.id); onChanged(); }}
              />
            )}
            <View style={{ flex: 1 }} />
            {isEdit && asset && (
              <Button title="Full details ↗" variant="ghost"
                onPress={() => router.push(`/society/${societyId}/asset/${asset.id}` as never)} />
            )}
            <Button title="Close" variant="ghost" onPress={onClose} />
            <Button title={isEdit ? 'Save' : 'Add'} onPress={save} loading={busy} nativeID="asset-modal-save" />
          </View>
        </Card>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  toolbar: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing(1) },
  viewToggle: { flexDirection: 'row', borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm, overflow: 'hidden' },
  viewBtn: { paddingHorizontal: spacing(1.25), paddingVertical: spacing(1) },
  viewBtnOn: { backgroundColor: colors.accent },
  viewBtnText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  viewBtnTextOn: { color: colors.accentText },
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing(0.5), marginTop: spacing(1.5) },
  filterChip: { borderColor: colors.border, borderWidth: 1, borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5), backgroundColor: colors.inputBg },
  filterChipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  filterChipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  filterChipTextOn: { color: colors.accentText },
  filterDivider: { width: 1, height: 20, backgroundColor: colors.border, marginHorizontal: spacing(0.5) },
  clearBtn: { paddingHorizontal: spacing(1), paddingVertical: spacing(0.5) },
  clearText: { color: colors.textMuted, fontSize: 12 },
  count: { color: colors.textMuted, fontSize: 12, marginBottom: spacing(1), marginTop: spacing(1) },
  table: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing(1), paddingHorizontal: spacing(1.25), borderTopColor: colors.border, borderTopWidth: 1, gap: spacing(1) },
  headRow: { borderTopWidth: 0, backgroundColor: colors.panelElevated },
  rowPressed: { backgroundColor: colors.panelElevated },
  groupRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing(1), paddingHorizontal: spacing(1.25), borderTopColor: colors.border, borderTopWidth: 1, backgroundColor: colors.panelElevated },
  groupName: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  nodeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing(0.75), paddingHorizontal: spacing(1.25), borderTopColor: colors.border, borderTopWidth: 1 },
  nodeName: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  nodeCount: { color: colors.textMuted, fontSize: 12 },
  assetRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing(0.75), paddingHorizontal: spacing(1.25), borderTopColor: colors.border, borderTopWidth: 1, gap: spacing(1) },
  cell: { color: colors.textSecondary, fontSize: 13 },
  headText: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  nameText: { color: colors.textPrimary, fontWeight: '600' },
  muted: { color: colors.textMuted },
  cName: { flex: 2.2 },
  cType: { flex: 1.1, textTransform: 'capitalize' },
  cId: { flex: 1.3 },
  cLoc: { flex: 1.6 },
  cStatus: { flex: 0.9, textTransform: 'capitalize' },
  empty: { color: colors.textMuted, fontSize: 13, padding: spacing(2) },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing(3) },
  modal: { width: '100%', maxWidth: 460, maxHeight: '90%' },
  modalTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700', marginBottom: spacing(2) },
  label: { color: colors.textSecondary, fontSize: 12, marginBottom: spacing(0.75), textTransform: 'uppercase', letterSpacing: 0.5 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.5), marginBottom: spacing(2) },
  chip: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.4), backgroundColor: colors.inputBg },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.textSecondary, fontSize: 12 },
  chipTextOn: { color: colors.accentText, fontWeight: '600' },
  modalActions: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginTop: spacing(2) },
});
