import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { FireTabs } from '../../../../src/FireTabs';
import { EquipmentChecklists } from '../../../../src/EquipmentChecklists';
import { colors, spacing } from '../../../../src/theme';

export default function FireEquipmentScreen() {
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
        { label: 'Fire', href: `/society/${id}/fire` }, { label: 'Equipment' },
      ]} />
      {id && <FireTabs id={id} active="equipment" />}
      <Text style={styles.title}>Fire Equipment</Text>
      <Text style={styles.subtitle}>MEP fire-safety checklists — fill a round here or from Soft Services. Both open the same form.</Text>
      {id && <EquipmentChecklists id={id} groups={[
        { key: 'fire_pump', label: 'Fire Pumps', icon: '🚒' },
        { key: 'fire_extinguisher', label: 'Fire Extinguishers', icon: '🧯' },
        { key: 'fire_hydrant', label: 'Hydrants & Sprinklers', icon: '🚿' },
      ]} emptyLabel="No fire-safety checklists configured for MEP yet." />}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 900, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1) },
});
