import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { ElectricityTabs } from '../../../../src/ElectricityTabs';
import { EquipmentChecklists } from '../../../../src/EquipmentChecklists';
import { colors, spacing } from '../../../../src/theme';

export default function ElectricityEquipmentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);

  useFocusEffect(useCallback(() => {
    if (!id) return;
    api.admin.getSociety(id).then(setSociety).catch(() => {});
  }, [id]));

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Electricity', href: `/society/${id}/electricity` }, { label: 'Equipment' },
      ]} />
      {id && <ElectricityTabs id={id} active="equipment" />}
      <Text style={styles.title}>Electricity Equipment</Text>
      <Text style={styles.subtitle}>MEP equipment checklists — fill a round here or from Soft Services. Both open the same form.</Text>
      {id && <EquipmentChecklists id={id} groups={[{ key: 'dg_set', label: 'DG Sets', icon: '⚡' }]}
        emptyLabel="No DG-set checklists configured for MEP yet." />}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 900, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1) },
});
