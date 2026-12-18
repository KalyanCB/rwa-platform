import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text } from 'react-native';

import type { ReadingTemplateOut, SocietyResponse } from '@rwa/api';

import { api } from './api';
import { Breadcrumb } from './Breadcrumb';
import { FireTabs, type FireTab } from './FireTabs';
import { ReadingGroupBody } from './ReadingGroupBody';
import { colors, spacing } from './theme';

/**
 * Consolidated Fire "Logs" tab: the Fire reading forms (Fire Alarm System Status — a bespoke
 * block-status form) as capture entries on top, the captured rounds below. Fire capture always
 * navigates to the full-page form (the alarm status is not a plain numeric popup).
 */
export function FireGroupScreen({ active, title, subtitle, crumb }: {
  active: FireTab; title: string; subtitle: string; crumb: string;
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
          .filter((t) => t.active && t.attrs?.group === 'Fire Readings')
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
        { label: 'Fire', href: `/society/${id}/fire` }, { label: crumb },
      ]} />
      {id && <FireTabs id={id} active={active} />}
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.subtitle}>{subtitle}</Text>
      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        id && <ReadingGroupBody id={id} templates={templates} captureBasePath={`/society/${id}/fire/capture`} alwaysNavigate />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 900, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5) },
});
