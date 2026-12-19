import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { SocietyResponse } from '@rwa/api';

import { api } from './api';
import { Breadcrumb } from './Breadcrumb';
import { LiftStatusPanel } from './LiftStatusPanel';
import { MepRoutines } from './MepRoutines';
import { MEP_DISCIPLINES, MepTabs, type MepTab } from './MepTabs';
import { colors, spacing } from './theme';

/**
 * One MEP discipline tab (Water / STP / Electricity / Fire / Lifts): the MEP daily-routines engine
 * filtered to that discipline. Reachable from the MEP tile, while each area keeps its own Equipment
 * tab — so MEP staff can go MEP → Water, or Water → Equipment, to the same checklists.
 */
export function MepDisciplineScreen({ active }: { active: MepTab }) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const disc = MEP_DISCIPLINES.find((d) => d.key === active)!;

  useFocusEffect(useCallback(() => {
    if (!id) return;
    api.admin.getSociety(id).then(setSociety).catch(() => {});
  }, [id]));

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'MEP', href: `/society/${id}/mep` }, { label: disc.label },
      ]} />
      {id && <MepTabs id={id} active={active} />}
      <Text style={styles.title}>MEP · {disc.label}</Text>
      {active === 'lift' ? (
        <>
          <Text style={styles.subtitle}>Live status of all 28 lifts + breakdown (down) log. Daily lift checklists are below.</Text>
          {id && <LiftStatusPanel id={id} />}
          <Text style={[styles.title, { fontSize: 18, marginTop: spacing(2) }]}>Lift checklists & routines</Text>
          {id && <MepRoutines id={id} groups={disc.groups} />}
        </>
      ) : (
        <>
          <Text style={styles.subtitle}>{disc.label} checklists & daily routines — assign, run and verify. Also reachable from the {disc.label} area's Equipment tab.</Text>
          {id && <MepRoutines id={id} groups={disc.groups} />}
        </>
      )}
      <View style={{ height: spacing(2) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1000, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1) },
});
