import React, { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, Card, ErrorText, Field } from './components';
import { colors, spacing } from './theme';

export type FormFieldSpec = {
  key: string;
  label: string;
  placeholder?: string;
  initial?: string;
  keyboard?: 'default' | 'numeric';
};

export function FormModal({
  title,
  fields,
  submitLabel = 'Add',
  onSubmit,
  onClose,
}: {
  title: string;
  fields: FormFieldSpec[];
  submitLabel?: string;
  onSubmit: (values: Record<string, string>) => Promise<void>;
  onClose: () => void;
}) {
  const [vals, setVals] = useState<Record<string, string>>(
    Object.fromEntries(fields.map((f) => [f.key, f.initial ?? ''])),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    setSaving(true);
    try {
      await onSubmit(vals);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.overlay}>
      <Card style={styles.modal}>
        <Text style={styles.title}>{title}</Text>
        <ScrollView style={{ flexShrink: 1 }}>
          {fields.map((f) => (
            <Field
              key={f.key}
              label={f.label}
              value={vals[f.key] ?? ''}
              onChangeText={(t) => setVals((v) => ({ ...v, [f.key]: t }))}
              placeholder={f.placeholder}
              keyboardType={f.keyboard === 'numeric' ? 'numeric' : 'default'}
            />
          ))}
          <ErrorText>{error}</ErrorText>
        </ScrollView>
        <View style={styles.actions}>
          <Button title="Cancel" variant="ghost" onPress={onClose} nativeID="form-cancel" />
          <Button title={submitLabel} onPress={submit} loading={saving} nativeID="form-submit" />
        </View>
      </Card>
    </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'fixed' as 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing(3),
  },
  modal: { width: '100%', maxWidth: 420, maxHeight: '90%' },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: '700', marginBottom: spacing(2) },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing(1), marginTop: spacing(2) },
});
