import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import type { AssetBrief, ReadingItemOut, ReadingTemplateDetail, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { ConfirmDeleteButton } from '../../../../../src/ConfirmDeleteButton';
import { FormModal } from '../../../../../src/FormModal';
import { Button, Card, ErrorText, Field } from '../../../../../src/components';
import { colors, radius, spacing } from '../../../../../src/theme';

const num = (s: string | null) => (s == null ? null : Number(s).toLocaleString());

export default function TemplateBuilderScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isPhone = width < 640;
  const { id, tid } = useLocalSearchParams<{ id: string; tid: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tpl, setTpl] = useState<ReadingTemplateDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [addAssets, setAddAssets] = useState(false);
  const [editingItem, setEditingItem] = useState<ReadingItemOut | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = () => { if (id && tid) api.admin.getReadingTemplate(id, tid).then(setTpl).catch(() => {}); };

  useEffect(() => {
    if (!id || !tid) return;
    Promise.all([api.admin.getSociety(id), api.admin.getReadingTemplate(id, tid)])
      .then(([soc, t]) => { setSociety(soc); setTpl(t); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id, tid]);

  const addAllTanks = async () => {
    if (!id || !tid || !tpl) return;
    setBusy(true); setError(null);
    try {
      const tanks = await api.admin.listTanks(id);
      const have = new Set(tpl.items.map((i) => i.subject_id));
      const toAdd = tanks.filter((t) => !have.has(t.id)).map((t) => ({ location_id: t.id, metric: 'level', unit: 'KL' }));
      if (toAdd.length) await api.admin.addReadingItems(id, tid, toAdd);
      reload();
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); } finally { setBusy(false); }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Readings', href: `/society/${id}/readings` }, { label: tpl?.name ?? '…' },
      ]} />

      {!tpl ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <>
          <View style={[styles.headerRow, isPhone && { flexDirection: 'column', alignItems: 'stretch' }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{tpl.name}</Text>
              <Text style={styles.subtitle}>{tpl.cadence ? `${tpl.cadence} · ` : ''}{tpl.items.length} reading points</Text>
            </View>
            <View style={styles.headerActions}>
              <Button title="✎ Edit" variant="ghost" onPress={() => setEditingName(true)} />
              <Button title="Take reading →" onPress={() => router.push(`/society/${id}/readings/capture/${tid}`)} />
              {id && tid && (
                <ConfirmDeleteButton icon title={`Delete ${tpl.name}?`} message="The template and its items are removed (past logs keep their readings)."
                  onConfirm={async () => { await api.admin.deleteReadingTemplate(id, tid); router.replace(`/society/${id}/readings`); }} />
              )}
            </View>
          </View>
          <ErrorText>{error}</ErrorText>

          <View style={styles.addRow}>
            <Button title="+ All tanks" variant="ghost" onPress={addAllTanks} loading={busy} />
            <Button title="+ Assets…" variant="ghost" onPress={() => setAddAssets(true)} />
          </View>

          {isPhone ? (
            <View style={styles.cardList}>
              {tpl.items.map((it) => {
                const range = it.min_value != null || it.max_value != null ? `${num(it.min_value) ?? '—'} – ${num(it.max_value) ?? '—'}` : null;
                return (
                  <View key={it.id} style={styles.itemCard}>
                    <View style={styles.itemCardTop}>
                      <Text style={styles.kind}>{it.subject_kind === 'asset' ? 'ASSET' : 'LOC'}</Text>
                      <Text style={[styles.subLabel, { flex: 1 }]} numberOfLines={2}>{it.subject_label}</Text>
                      <Pressable onPress={() => setEditingItem(it)} style={styles.iconBtn}><Text style={styles.iconTxt}>✎</Text></Pressable>
                      {id && <ConfirmDeleteButton icon title="Remove point?" message="Removes this reading point from the template."
                        onConfirm={async () => { await api.admin.deleteReadingItem(id, it.id); reload(); }} />}
                    </View>
                    <View style={styles.itemCardMeta}>
                      <Text style={styles.cell}>{it.metric} · <Text style={styles.unit}>{it.unit}</Text></Text>
                      {range ? <Text style={styles.cell}>range {range}</Text> : null}
                      <Text style={styles.cell}>last {num(it.last_value) ?? '—'}</Text>
                    </View>
                  </View>
                );
              })}
              {tpl.items.length === 0 && <Text style={styles.empty}>No reading points yet — add tanks or assets above.</Text>}
            </View>
          ) : (
          <View style={styles.table}>
            <View style={[styles.row, styles.headRow]}>
              <Text style={[styles.cell, styles.cSub, styles.headText]}>Subject</Text>
              <Text style={[styles.cell, styles.cMetric, styles.headText]}>Metric · Unit</Text>
              <Text style={[styles.cell, styles.cRange, styles.headText]}>Range</Text>
              <Text style={[styles.cell, styles.cLast, styles.headText]}>Last</Text>
              <Text style={[styles.cell, styles.cAct, styles.headText]}> </Text>
            </View>
            {tpl.items.map((it) => (
              <View key={it.id} style={styles.row}>
                <View style={[styles.cSub, { flexDirection: 'row', alignItems: 'center', gap: spacing(0.75) }]}>
                  <Text style={styles.kind}>{it.subject_kind === 'asset' ? 'ASSET' : 'LOC'}</Text>
                  <Text style={styles.subLabel} numberOfLines={1}>{it.subject_label}</Text>
                </View>
                <Text style={[styles.cell, styles.cMetric]} numberOfLines={1}>{it.metric} · <Text style={styles.unit}>{it.unit}</Text></Text>
                <Text style={[styles.cell, styles.cRange]} numberOfLines={1}>{it.min_value != null || it.max_value != null ? `${num(it.min_value) ?? '—'} – ${num(it.max_value) ?? '—'}` : '—'}</Text>
                <Text style={[styles.cell, styles.cLast]} numberOfLines={1}>{num(it.last_value) ?? '—'}</Text>
                <View style={[styles.cAct, { flexDirection: 'row', gap: spacing(0.5), justifyContent: 'flex-end' }]}>
                  <Pressable onPress={() => setEditingItem(it)} style={styles.iconBtn}><Text style={styles.iconTxt}>✎</Text></Pressable>
                  {id && <ConfirmDeleteButton icon title="Remove point?" message="Removes this reading point from the template."
                    onConfirm={async () => { await api.admin.deleteReadingItem(id, it.id); reload(); }} />}
                </View>
              </View>
            ))}
            {tpl.items.length === 0 && <Text style={styles.empty}>No reading points yet — add tanks or assets above.</Text>}
          </View>
          )}
        </>
      )}

      {editingName && id && tid && tpl && (
        <FormModal
          key={tpl.id} title="Edit template" submitLabel="Save"
          fields={[
            { key: 'name', label: 'Name', initial: tpl.name },
            { key: 'cadence', label: 'Cadence', initial: tpl.cadence ?? '' },
          ]}
          onSubmit={async (v) => { await api.admin.updateReadingTemplate(id, tid, { name: (v.name ?? '').trim(), cadence: (v.cadence ?? '').trim() || null }); reload(); }}
          onClose={() => setEditingName(false)}
        />
      )}
      {editingItem && id && (
        <ItemEditModal societyId={id} item={editingItem} onClose={() => setEditingItem(null)} onSaved={() => { setEditingItem(null); reload(); }} />
      )}
      {addAssets && id && tid && tpl && (
        <AddAssetsModal societyId={id} templateId={tid} existing={new Set(tpl.items.map((i) => i.subject_id))}
          onClose={() => setAddAssets(false)} onAdded={() => { setAddAssets(false); reload(); }} />
      )}
    </ScrollView>
  );
}

function ItemEditModal({ societyId, item, onClose, onSaved }: { societyId: string; item: ReadingItemOut; onClose: () => void; onSaved: () => void; }) {
  const [metric, setMetric] = useState(item.metric);
  const [unit, setUnit] = useState(item.unit);
  const [min, setMin] = useState(item.min_value ?? '');
  const [max, setMax] = useState(item.max_value ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.admin.updateReadingItem(societyId, item.id, {
        metric: metric.trim(), unit: unit.trim(),
        min_value: min.trim() ? Number(min) : null, max_value: max.trim() ? Number(max) : null,
      });
      onSaved();
    } finally { setBusy(false); }
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Card style={styles.modal}>
          <Text style={styles.modalTitle}>{item.subject_label}</Text>
          <Field label="Metric" value={metric} onChangeText={setMetric} placeholder="level / reading / voltage" />
          <Field label="Unit" value={unit} onChangeText={setUnit} placeholder="KL / V / A / bar" />
          <View style={styles.rangeRow}>
            <View style={{ flex: 1 }}><Field label="Min" value={min} onChangeText={setMin} keyboardType="numeric" /></View>
            <View style={{ flex: 1 }}><Field label="Max" value={max} onChangeText={setMax} keyboardType="numeric" /></View>
          </View>
          <View style={styles.modalActions}>
            <Button title="Cancel" variant="ghost" onPress={onClose} />
            <Button title="Save" onPress={save} loading={busy} nativeID="item-save" />
          </View>
        </Card>
      </View>
    </Modal>
  );
}

function AddAssetsModal({ societyId, templateId, existing, onClose, onAdded }: {
  societyId: string; templateId: string; existing: Set<string>; onClose: () => void; onAdded: () => void;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<AssetBrief[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [metric, setMetric] = useState('reading');
  const [unit, setUnit] = useState('KL');
  const [busy, setBusy] = useState(false);

  const search = async () => setResults(await api.admin.listAssets(societyId, { q: q.trim() || undefined }));
  const toggle = (aid: string) => setSel((p) => { const n = new Set(p); n.has(aid) ? n.delete(aid) : n.add(aid); return n; });
  const add = async () => {
    const items = [...sel].filter((aid) => !existing.has(aid)).map((aid) => ({ asset_id: aid, metric: metric.trim(), unit: unit.trim() }));
    if (!items.length) return;
    setBusy(true);
    try { await api.admin.addReadingItems(societyId, templateId, items); onAdded(); } finally { setBusy(false); }
  };

  const pickable = (results ?? []).filter((a) => !existing.has(a.id));
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Card style={styles.modal}>
          <Text style={styles.modalTitle}>Add asset reading points</Text>
          <View style={styles.rangeRow}>
            <View style={{ flex: 1 }}><Field label="Metric" value={metric} onChangeText={setMetric} placeholder="voltage / run_hours" /></View>
            <View style={{ flex: 1 }}><Field label="Unit" value={unit} onChangeText={setUnit} placeholder="V / A / h" /></View>
          </View>
          <View style={styles.searchRow}>
            <View style={{ flex: 1 }}><Field label="Search assets" value={q} onChangeText={setQ} placeholder="e.g. panel, pump, meter" /></View>
            <Button title="Search" onPress={search} nativeID="asset-search" />
          </View>
          <ScrollView style={{ maxHeight: 280 }}>
            {(results ?? []).length > 0 && <Text style={styles.hint}>{sel.size} selected · {pickable.length} available</Text>}
            {pickable.map((a) => {
              const on = sel.has(a.id);
              return (
                <Pressable key={a.id} onPress={() => toggle(a.id)} style={[styles.pickRow, on && styles.pickRowOn]}>
                  <Text style={[styles.check, on && styles.checkOn]}>{on ? '☑' : '☐'}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pickName}>{a.name}</Text>
                    <Text style={styles.hint}>{a.type_label}{a.location_name ? ` · ${a.location_name}` : ''}</Text>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
          <View style={styles.modalActions}>
            <Button title="Cancel" variant="ghost" onPress={onClose} />
            <Button title={`Add ${sel.size || ''}`} onPress={add} loading={busy} nativeID="add-items" />
          </View>
        </Card>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 900, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), marginBottom: spacing(2) },
  headerActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing(1) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5), textTransform: 'capitalize' },
  addRow: { flexDirection: 'row', gap: spacing(1), marginBottom: spacing(1.5) },
  cardList: { gap: spacing(1.25) },
  itemCard: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: spacing(1.5), gap: spacing(1) },
  itemCardTop: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  itemCardMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing(1.5) },
  table: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing(1), paddingHorizontal: spacing(1.25), borderTopColor: colors.border, borderTopWidth: 1, gap: spacing(1) },
  headRow: { borderTopWidth: 0, backgroundColor: colors.panelElevated },
  cell: { color: colors.textSecondary, fontSize: 13 },
  headText: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  cSub: { flex: 2.2 }, cMetric: { flex: 1.4 }, cRange: { flex: 1.1 }, cLast: { flex: 0.8, textAlign: 'right' }, cAct: { flex: 0.8 },
  kind: { fontSize: 9, fontWeight: '700', color: colors.textMuted, borderColor: colors.border, borderWidth: 1, borderRadius: 4, paddingHorizontal: spacing(0.5), paddingVertical: 1 },
  subLabel: { color: colors.textPrimary, fontSize: 13, fontWeight: '600', flexShrink: 1 },
  unit: { color: colors.textPrimary, fontWeight: '700' },
  iconBtn: { width: 30, height: 30, borderRadius: radius.sm, borderColor: colors.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  iconTxt: { color: colors.textSecondary, fontSize: 13 },
  empty: { color: colors.textMuted, fontSize: 13, padding: spacing(2) },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing(3) },
  modal: { width: '100%', maxWidth: 460, maxHeight: '90%' },
  modalTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700', marginBottom: spacing(2) },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing(1), marginTop: spacing(2) },
  rangeRow: { flexDirection: 'row', gap: spacing(1.5) },
  searchRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing(1) },
  hint: { color: colors.textMuted, fontSize: 12, marginVertical: spacing(0.5) },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingVertical: spacing(0.75), paddingHorizontal: spacing(0.5), borderRadius: radius.sm },
  pickRowOn: { backgroundColor: colors.panelElevated },
  check: { fontSize: 16, color: colors.textMuted },
  checkOn: { color: colors.accent },
  pickName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
});
