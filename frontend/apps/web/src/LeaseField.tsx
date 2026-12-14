import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { api } from './api';
import { Button, ErrorText } from './components';
import { colors, radius, spacing } from './theme';

export function LeaseField({
  societyId,
  locationId,
  initialLessee,
}: {
  societyId: string;
  locationId: string;
  initialLessee: string | null;
}) {
  const [lessee, setLessee] = useState(initialLessee ?? '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    setSaving(true);
    try {
      await api.admin.putLease(societyId, locationId, lessee.trim() || null);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>Lessee {saved ? '· saved' : ''}</Text>
      <View style={styles.row}>
        <TextInput
          value={lessee}
          onChangeText={(t) => {
            setLessee(t);
            setSaved(false);
          }}
          placeholder="Lessee name (blank = vacant)"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />
        <Button title="Save" onPress={save} loading={saving} nativeID="lease-save" />
      </View>
      <ErrorText>{error}</ErrorText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing(1) },
  label: { color: colors.textSecondary, fontSize: 12, marginBottom: spacing(0.75), textTransform: 'uppercase', letterSpacing: 0.5 },
  row: { flexDirection: 'row', gap: spacing(1), alignItems: 'center' },
  input: {
    flex: 1, backgroundColor: colors.inputBg, borderColor: colors.warning, borderWidth: 1, borderRadius: radius.sm,
    color: colors.textPrimary, paddingHorizontal: spacing(1), paddingVertical: spacing(0.75), fontSize: 14,
  },
});
