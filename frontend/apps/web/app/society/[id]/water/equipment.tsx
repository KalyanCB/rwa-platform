import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistSubmissionOut, ChecklistTemplateOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { WaterTabs } from '../../../../src/WaterTabs';
import { Card, ErrorText } from '../../../../src/components';
import { fmtISTDate } from '../../../../src/datetime';
import { colors, radius, spacing } from '../../../../src/theme';

// MEP equipment groups surfaced under Water. Add a group here to extend the tab.
const GROUPS: { key: string; label: string; icon: string }[] = [
  { key: 'water', label: 'Water Pumps', icon: '💧' },
  { key: 'stp', label: 'STP Motors', icon: '⚙️' },
];
const CADENCE_ORDER: Record<string, number> = { daily: 0, shift: 1, weekly: 2, monthly: 3, quarterly: 4, yearly: 5 };
const cadenceOf = (t: ChecklistTemplateOut) => String(t.attrs?.cadence ?? '').toLowerCase();
const groupOf = (t: ChecklistTemplateOut) => String(t.attrs?.group ?? '').toLowerCase();

const CAD_COLOR: Record<string, string> = {
  daily: colors.accent, shift: colors.accent, weekly: colors.positive, monthly: colors.warning, quarterly: colors.amenity, yearly: colors.textMuted,
};

export default function WaterEquipmentScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tpls, setTpls] = useState<ChecklistTemplateOut[]>([]);
  const [subs, setSubs] = useState<ChecklistSubmissionOut[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useFocusEffect(useCallback(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    Promise.all([
      api.admin.getSociety(id),
      api.admin.listChecklistTemplates(id, undefined, 'checklist', 'MEP'),
      api.admin.listChecklistSubmissions(id).catch(() => []),
    ])
      .then(([soc, ts, ss]) => { if (active) { setSociety(soc); setTpls(ts); setSubs(ss); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id]));

  // latest submission per template
  const latestByTpl = React.useMemo(() => {
    const m: Record<string, ChecklistSubmissionOut> = {};
    for (const s of subs) {
      if (!s.template_id) continue;
      const cur = m[s.template_id];
      if (!cur || s.performed_at > cur.performed_at) m[s.template_id] = s;
    }
    return m;
  }, [subs]);

  const waterEquip = tpls
    .filter((t) => t.active && ['water', 'stp'].includes(groupOf(t)))
    .sort((a, b) => (CADENCE_ORDER[cadenceOf(a)] ?? 9) - (CADENCE_ORDER[cadenceOf(b)] ?? 9) || a.name.localeCompare(b.name));

  const statusPill = (s?: ChecklistSubmissionOut) => {
    if (!s) return { tx: 'Not filled yet', c: colors.textMuted };
    if (s.status === 'verified') return { tx: `✓ Verified · ${fmtISTDate(s.performed_at)}`, c: colors.positive };
    if (s.status === 'open' || s.status === 'live') return { tx: `In progress · ${fmtISTDate(s.performed_at)}`, c: colors.warning };
    return { tx: fmtISTDate(s.performed_at), c: colors.textSecondary };
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Water', href: `/society/${id}/water` }, { label: 'Equipment' },
      ]} />
      {id && <WaterTabs id={id} active="equipment" />}
      <Text style={styles.title}>Water & STP Equipment</Text>
      <Text style={styles.subtitle}>MEP equipment checklists — fill a round here or from Soft Services. Both open the same form.</Text>
      <ErrorText>{error}</ErrorText>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : waterEquip.length === 0 ? (
        <Card><Text style={styles.empty}>No water/STP equipment checklists configured for MEP yet.</Text></Card>
      ) : (
        GROUPS.map((g) => {
          const items = waterEquip.filter((t) => groupOf(t) === g.key);
          if (items.length === 0) return null;
          return (
            <View key={g.key} style={{ marginTop: spacing(1) }}>
              <Text style={styles.section}>{g.icon}  {g.label}</Text>
              <View style={styles.list}>
                {items.map((t) => {
                  const cad = cadenceOf(t);
                  const p = statusPill(latestByTpl[t.id]);
                  return (
                    <Pressable key={t.id} onPress={() => router.push(`/society/${id}/softservices/fill/${t.id}`)}
                      style={({ pressed }) => [pressed && { opacity: 0.85 }]}>
                      <Card style={styles.row}>
                        <View style={{ flex: 1 }}>
                          <View style={styles.rowTop}>
                            <Text style={styles.rowName} numberOfLines={1}>{t.name}</Text>
                            {cad ? <Text style={[styles.cad, { color: CAD_COLOR[cad] ?? colors.textMuted, borderColor: CAD_COLOR[cad] ?? colors.border }]}>{cad}</Text> : null}
                          </View>
                          <Text style={styles.rowMeta}>{t.task_count} check{t.task_count === 1 ? '' : 's'} · {t.section_count} section{t.section_count === 1 ? '' : 's'}</Text>
                          <Text style={[styles.rowStatus, { color: p.c }]}>{p.tx}</Text>
                        </View>
                        <Text style={styles.chevron}>›</Text>
                      </Card>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })
      )}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 900, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1) },
  section: { color: colors.textMuted, fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: spacing(1.5), marginBottom: spacing(1) },
  list: { gap: spacing(1) },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  rowName: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  cad: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, borderWidth: 1, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 1 },
  rowMeta: { color: colors.textSecondary, fontSize: 12, marginTop: 3 },
  rowStatus: { fontSize: 12, fontWeight: '600', marginTop: 3 },
  chevron: { color: colors.textMuted, fontSize: 22, fontWeight: '700' },
  empty: { color: colors.textMuted, fontSize: 14, textAlign: 'center', paddingVertical: spacing(2) },
});
