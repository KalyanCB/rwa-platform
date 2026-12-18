import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text } from 'react-native';

import type { ReadingTemplateOut, SocietyResponse } from '@rwa/api';

import { api } from './api';
import { Breadcrumb } from './Breadcrumb';
import { GasTabs, type GasTab } from './GasTabs';
import { ReadingGroupBody } from './ReadingGroupBody';
import { colors, spacing } from './theme';

/**
 * Consolidated Gas "Logs" tab: the Gas reading forms (Gas Bank Report / Gas Pressure Log, both
 * full-page forms) as capture entries on top, the captured rounds below.
 */
export function GasGroupScreen({ active, title, subtitle, crumb }: {
  active: GasTab; title: string; subtitle: string; crumb: string;
}) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [templates, setTemplates] = useState<ReadingTemplateOut[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(useCallback(() => {
    if (!id) return;
    let on = true;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.listReadingTemplates(id)])
      .then(([soc, ts]) => {
        if (!on) return;
        setSociety(soc);
        setTemplates(ts
          .filter((t) => t.active && t.attrs?.group === 'Gas Readings')
          .sort((a, b) => ((a.display_order ?? 0) - (b.display_order ?? 0)) || a.name.localeCompare(b.name)));
      })
      .catch(() => {})
      .finally(() => on && setLoading(false));
    return () => { on = false; };
  }, [id]));

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Gas', href: `/society/${id}/gas` }, { label: crumb },
      ]} />
      {id && <GasTabs id={id} active={active} />}
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.subtitle}>{subtitle}</Text>
      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        id && <ReadingGroupBody id={id} templates={templates} captureBasePath={`/society/${id}/gas/capture`} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 900, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5) },
});
