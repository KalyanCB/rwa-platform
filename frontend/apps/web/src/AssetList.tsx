import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { AssetType } from '@rwa/api';

import { api } from './api';
import { Button, ErrorText } from './components';
import { colors, radius, spacing } from './theme';

type Row = {
  key: string;
  id?: string;
  type_id: string;
  name: string;
  identifier: string;
  _deleted?: boolean;
};

export function AssetList({
  societyId,
  locationId,
  onChanged,
}: {
  societyId: string;
  locationId: string;
  onChanged?: () => void;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [types, setTypes] = useState<AssetType[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  let seq = 0;

  const toRows = (a: { id: string; type_id: string; name: string | null; identifier: string | null }[]) =>
    a.map((x) => ({ key: x.id, id: x.id, type_id: x.type_id, name: x.name ?? '', identifier: x.identifier ?? '' }));

  useEffect(() => {
    let active = true;
    Promise.all([api.admin.getLocationAssets(societyId, locationId), api.admin.getAssetTypes(societyId)])
      .then(([a, t]) => {
        if (!active) return;
        setRows(toRows(a));
        setTypes(t);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [societyId, locationId]);

  const addBlank = () =>
    setRows((p) => [
      ...p,
      { key: `new-${p.length}-${seq++}`, type_id: types[0]?.id ?? '', name: '', identifier: '' },
    ]);
  const remove = (key: string) =>
    setRows((p) => p.flatMap((r) => (r.key === key ? (r.id ? [{ ...r, _deleted: true }] : []) : [r])));
  const set = (key: string, patch: Partial<Row>) =>
    setRows((p) => p.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = async () => {
    setError(null);
    setSaving(true);
    try {
      for (const r of rows) {
        if (r._deleted) {
          if (r.id) await api.admin.deleteLocationAsset(societyId, locationId, r.id);
        } else if (!r.id) {
          await api.admin.addLocationAsset(societyId, locationId, {
            type_id: r.type_id, name: r.name.trim() || null, identifier: r.identifier.trim() || null,
          });
        } else {
          await api.admin.updateLocationAsset(societyId, locationId, r.id, {
            type_id: r.type_id, name: r.name.trim() || null, identifier: r.identifier.trim() || null,
          });
        }
      }
      const fresh = await api.admin.getLocationAssets(societyId, locationId);
      setRows(toRows(fresh));
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const visible = rows.filter((r) => !r._deleted);

  return (
    <View>
      {visible.map((r) => (
        <View key={r.key} style={styles.block}>
          <View style={styles.topRow}>
            <TextInput
              value={r.name}
              onChangeText={(t) => set(r.key, { name: t })}
              placeholder="Name (e.g. Electricity Meter)"
              placeholderTextColor={colors.textMuted}
              style={styles.nameInput}
            />
            {r.id && (
              <Pressable onPress={() => router.push(`/society/${societyId}/asset/${r.id}`)} style={styles.open}>
                <Text style={styles.openText}>Open ↗</Text>
              </Pressable>
            )}
            <Pressable onPress={() => remove(r.key)} style={styles.remove}>
              <Text style={styles.removeText}>✕</Text>
            </Pressable>
          </View>
          <View style={styles.typeRow}>
            {types.map((t) => {
              const active = r.type_id === t.id;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => set(r.key, { type_id: t.id })}
                  style={[styles.typeChip, active && styles.typeChipActive]}
                >
                  <Text style={[styles.typeChipText, active && styles.typeChipTextActive]}>{t.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <TextInput
            value={r.identifier}
            onChangeText={(t) => set(r.key, { identifier: t })}
            placeholder="No. / serial / tag (optional)"
            placeholderTextColor={colors.textMuted}
            style={styles.idInput}
          />
        </View>
      ))}
      <View style={styles.addRow}>
        <Pressable onPress={addBlank} style={styles.addBtn}>
          <Text style={styles.addBtnText}>+ Add asset</Text>
        </Pressable>
      </View>
      <ErrorText>{error}</ErrorText>
      <View style={styles.saveRow}>
        <Button title="Save assets" onPress={save} loading={saving} nativeID="assets-save" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: spacing(1.25), marginBottom: spacing(1) },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  nameInput: {
    flex: 1, backgroundColor: colors.inputBg, borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm,
    color: colors.textPrimary, paddingHorizontal: spacing(1), paddingVertical: spacing(0.75), fontSize: 14, fontWeight: '600',
  },
  idInput: {
    marginTop: spacing(1), backgroundColor: colors.inputBg, borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm,
    color: colors.textPrimary, paddingHorizontal: spacing(1), paddingVertical: spacing(0.75), fontSize: 13,
  },
  typeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.5), marginTop: spacing(1) },
  typeChip: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.4), backgroundColor: colors.inputBg },
  typeChipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  typeChipText: { color: colors.textSecondary, fontSize: 12 },
  typeChipTextActive: { color: colors.accentText, fontWeight: '600' },
  open: { borderColor: colors.accent, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(0.75), paddingVertical: spacing(0.4) },
  openText: { color: colors.accent, fontSize: 12, fontWeight: '600' },
  remove: { paddingHorizontal: spacing(0.75), paddingVertical: spacing(0.5) },
  removeText: { color: colors.negative, fontSize: 14 },
  addRow: { flexDirection: 'row', marginTop: spacing(0.5) },
  addBtn: { borderColor: colors.accent, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.6) },
  addBtnText: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  saveRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(1) },
});
