import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';

import type { SocietyResponse } from '@rwa/api';

import { api } from '../../../src/api';
import { AssetTable } from '../../../src/AssetTable';
import { Breadcrumb } from '../../../src/Breadcrumb';
import { colors, spacing } from '../../../src/theme';

export default function SocietyAssetsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);

  useEffect(() => {
    if (!id) return;
    api.admin.getSociety(id).then(setSociety).catch(() => {});
  }, [id]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' },
        { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Assets' },
      ]} />

      <Text style={styles.title}>Manage Assets</Text>
      <Text style={styles.subtitle}>Every asset in the society — grouped by cluster → sub-cluster → location. Tap a row to edit.</Text>

      {id && <AssetTable societyId={id} scope={{}} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1000, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5), marginBottom: spacing(2) },
});
