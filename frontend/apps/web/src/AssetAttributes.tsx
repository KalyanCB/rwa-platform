import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import type { AssetAttrOut } from '@rwa/api';

import { api } from './api';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Button, Card, ErrorText, Field, SelectField } from './components';
import { colors, radius, spacing } from './theme';

const TYPES = ['number', 'text', 'bool', 'enum'] as const;
const showVal = (a: AssetAttrOut) =>
  a.value_type === 'bool' ? (a.value === 'true' ? 'Yes' : a.value === 'false' ? 'No' : '—') : (a.value ?? '—');

/** Configurable typed extended attributes on an asset (nameplate/spec). */
export function AssetAttributes({ societyId, assetId }: { societyId: string; assetId: string }) {
  const [rows, setRows] = useState<AssetAttrOut[]>([]);
  const [editing, setEditing] = useState<AssetAttrOut | 'new' | null>(null);

  const load = () => { api.admin.getAssetAttributes(societyId, assetId).then(setRows).catch(() => {}); };
  useEffect(load, [societyId, assetId]);

  return (
    <Card style={styles.section}>
      <View style={styles.head}>
        <Text style={styles.title}>Extended attributes</Text>
        <Button title="+ Add attribute" variant="ghost" onPress={() => setEditing('new')} />
      </View>
      {rows.length === 0 && <Text style={styles.muted}>No custom attributes — add spec fields (rated V, HP, phases…).</Text>}
      {rows.map((a) => (
        <View key={a.id} style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>{a.label}</Text>
            <Text style={styles.typeHint}>{a.value_type}{a.value_type === 'enum' && a.options.length ? ` · ${a.options.join(' / ')}` : ''}</Text>
          </View>
          <Text style={styles.value}>{showVal(a)}{a.unit ? ` ${a.unit}` : ''}</Text>
          <Pressable onPress={() => setEditing(a)} style={styles.iconBtn}><Text style={styles.iconTxt}>✎</Text></Pressable>
          <ConfirmDeleteButton icon title={`Delete ${a.label}?`} message="Removes this attribute."
            onConfirm={async () => { await api.admin.deleteAssetAttribute(societyId, assetId, a.id); load(); }} />
        </View>
      ))}

      {editing && (
        <AttrModal societyId={societyId} assetId={assetId} attr={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
    </Card>
  );
}

function AttrModal({ societyId, assetId, attr, onClose, onSaved }: {
  societyId: string; assetId: string; attr?: AssetAttrOut; onClose: () => void; onSaved: () => void;
}) {
  const isEdit = !!attr;
  const [label, setLabel] = useState(attr?.label ?? '');
  const [vtype, setVtype] = useState(attr?.value_type ?? 'number');
  const [unit, setUnit] = useState(attr?.unit ?? '');
  const [optionsStr, setOptionsStr] = useState((attr?.options ?? []).join(', '));
  const [value, setValue] = useState(attr?.value ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options = useMemo(() => optionsStr.split(',').map((x) => x.trim()).filter(Boolean), [optionsStr]);

  const save = async () => {
    setBusy(true); setError(null);
    try {
      const body = {
        label: label.trim(), value_type: vtype,
        unit: vtype === 'number' ? (unit.trim() || null) : null,
        options: vtype === 'enum' ? options : [],
        value: value.trim() || null,
      };
      if (isEdit && attr) await api.admin.updateAssetAttribute(societyId, assetId, attr.id, body);
      else await api.admin.addAssetAttribute(societyId, assetId, body);
      onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); } finally { setBusy(false); }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Card style={styles.modal}>
          <Text style={styles.modalTitle}>{isEdit ? `Edit ${attr?.label}` : 'Add attribute'}</Text>
          <Field label="Label" value={label} onChangeText={setLabel} placeholder="e.g. Rated Voltage" />
          <SelectField label="Type" value={vtype} options={TYPES} onChange={(v) => setVtype(v)} />
          {vtype === 'number' && <Field label="Unit" value={unit} onChangeText={setUnit} placeholder="V / A / HP / kW" />}
          {vtype === 'enum' && <Field label="Options (comma-separated)" value={optionsStr} onChangeText={setOptionsStr} placeholder="auto, manual" />}
          {vtype === 'bool' ? (
            <SelectField label="Value" value={value || 'false'} options={['true', 'false']} onChange={setValue} />
          ) : vtype === 'enum' ? (
            options.length ? <SelectField label="Value" value={value} options={options} onChange={setValue} />
              : <Text style={styles.muted}>Add options above to pick a value.</Text>
          ) : (
            <Field label="Value" value={value} onChangeText={setValue} keyboardType={vtype === 'number' ? 'numeric' : 'default'} />
          )}
          <ErrorText>{error}</ErrorText>
          <View style={styles.actions}>
            <Button title="Cancel" variant="ghost" onPress={onClose} />
            <Button title={isEdit ? 'Save' : 'Add'} onPress={save} loading={busy} nativeID="attr-save" />
          </View>
        </Card>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: spacing(2) },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing(1) },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  muted: { color: colors.textMuted, fontSize: 13, marginVertical: spacing(0.5) },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), borderTopColor: colors.border, borderTopWidth: 1, paddingVertical: spacing(1) },
  label: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  typeHint: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
  value: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', marginRight: spacing(0.5) },
  iconBtn: { width: 30, height: 30, borderRadius: radius.sm, borderColor: colors.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  iconTxt: { color: colors.textSecondary, fontSize: 13 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing(3) },
  modal: { width: '100%', maxWidth: 440 },
  modalTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700', marginBottom: spacing(2) },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing(1), marginTop: spacing(2) },
});
