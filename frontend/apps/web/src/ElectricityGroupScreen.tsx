import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ReadingTemplateOut, SocietyResponse } from '@rwa/api';

import { api } from './api';
import { Breadcrumb } from './Breadcrumb';
import { ElectricityTabs, type ElectricityTab } from './ElectricityTabs';
import { ReadingGroupBody } from './ReadingGroupBody';
import { colors, spacing } from './theme';

/**
 * One consolidated Electricity tab (EB Consumption / DG Consumption / Diesel Logs): the group's
 * reading forms as capture entries on top, the captured rounds below. `match` selects which
 * 'Electricity Readings' templates belong to this tab.
 */
export function ElectricityGroupScreen({ active, title, subtitle, crumb, match }: {
  active: ElectricityTab; title: string; subtitle: string; crumb: string;
  match: (t: ReadingTemplateOut) => boolean;
}) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [templates, setTemplates] = useState<ReadingTemplateOut[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(useCallback(() => {
    if (!id) return;
    let active2 = true;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.listReadingTemplates(id)])
      .then(([soc, ts]) => {
        if (!active2) return;
        setSociety(soc);
        setTemplates(ts
          .filter((t) => t.active && t.attrs?.group === 'Electricity Readings' && match(t))
          .sort((a, b) => ((a.display_order ?? 0) - (b.display_order ?? 0)) || a.name.localeCompare(b.name)));
      })
      .catch(() => {})
      .finally(() => active2 && setLoading(false));
    return () => { active2 = false; };
  }, [id]));

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Electricity', href: `/society/${id}/electricity` }, { label: crumb },
      ]} />
      {id && <ElectricityTabs id={id} active={active} />}
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.subtitle}>{subtitle}</Text>
      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        id && <ReadingGroupBody id={id} templates={templates} captureBasePath={`/society/${id}/electricity/capture`} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 900, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5) },
});
