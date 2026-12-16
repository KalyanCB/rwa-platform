import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Card, ErrorText } from '../../../../src/components';
import { useAuthStore } from '../../../../src/store';
import { colors, spacing } from '../../../../src/theme';

type Item = { title: string; desc: string; href?: string; soon?: boolean };
type Group = { key: string; title: string; desc: string; items: Item[] };

// Tenant/product configuration — every "define the system" surface in one place, separate
// from the day-to-day operate screens. Grown slice by slice.
function groups(id: string): Group[] {
  return [
    {
      key: 'forms', title: 'Forms & Templates', desc: 'Define what people fill in.',
      items: [
        { title: 'Build Forms', desc: 'Checklist rounds & staff-deployment layouts', href: `/society/${id}/softservices?tab=forms` },
        { title: 'Reading Templates', desc: 'Meter, tank, panel & pump reading definitions', href: `/society/${id}/readings` },
        { title: 'Report Templates', desc: 'Scheduled/periodic report layouts (daily, MMR, audits)', soon: true },
      ],
    },
    {
      key: 'contracts', title: 'Contracts', desc: 'Agreements the operations run against.',
      items: [
        { title: 'Service Contracts', desc: 'Manpower per agency — agreed capacity rosters (HK, Security, Garden, STP, MEP…)', href: `/society/${id}/config/service-contracts` },
        { title: 'AMC / Equipment Contracts', desc: 'Asset maintenance contracts · warranty · PPM', href: `/society/${id}/contracts` },
      ],
    },
    {
      key: 'payments', title: 'Payments & Procurement', desc: 'How money moves from request to payment.',
      items: [
        { title: 'Payment Workflows', desc: 'Approval → voucher → cheque → sign flows, petty-cash thresholds & signatory rules', href: `/society/${id}/config/payment-workflows` },
        { title: 'Payment Requests', desc: 'The live request queue (invoices, materials, repairs, projects, statutory)', href: `/society/${id}/payments` },
      ],
    },
    {
      key: 'structure', title: 'Estate Structure', desc: 'The physical layout everything hangs off.',
      items: [
        { title: 'Clusters & Towers', desc: 'Towers, clubhouse, podium — sub-clusters & floors', href: `/society/${id}/clusters` },
        { title: 'Assets', desc: 'Equipment directory across the society, by cluster', href: `/society/${id}/assets` },
      ],
    },
    {
      key: 'people', title: 'People & Access', desc: 'Who is in the system and what they can do.',
      items: [
        { title: 'Members', desc: 'Committee, management & staff directory', href: `/society/${id}/members` },
        { title: 'Role Access (RBAC)', desc: 'What each role can do, per resource', href: `/society/${id}/access` },
        { title: 'Approvals', desc: 'Maker-checker queue for committee-sensitive changes', href: `/society/${id}/approvals` },
      ],
    },
    {
      key: 'society', title: 'Society Settings', desc: 'Tenant-wide defaults.',
      items: [
        { title: 'Society Settings', desc: 'Operational-day boundary, timezone, slug & branding', soon: true },
      ],
    },
  ];
}

export default function ConfigHubScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const allowed = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee' || me?.tier === 'management';

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    api.admin.getSociety(id).then(setSociety).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Configuration' }]} />
      <Text style={styles.title}>Configuration</Text>
      <Text style={styles.sub}>Tenant setup — forms, templates, contracts, structure & access. Managed by the MC / management.</Text>
      <ErrorText>{error}</ErrorText>

      {!allowed ? (
        <Card><Text style={styles.muted}>Configuration is managed by the MC / management.</Text></Card>
      ) : groups(id ?? '').map((g) => (
        <View key={g.key} style={styles.group}>
          <Text style={styles.groupTitle}>{g.title}</Text>
          <Text style={styles.groupDesc}>{g.desc}</Text>
          <View style={styles.grid}>
            {g.items.map((it) => (
              <Pressable key={it.title} disabled={it.soon} onPress={() => it.href && router.push(it.href as never)}
                style={({ pressed }) => [styles.cardWrap, it.soon && styles.soon, pressed && !it.soon && styles.pressed]}>
                <Card>
                  <View style={styles.cardHead}>
                    <Text style={styles.cardTitle}>{it.title}</Text>
                    {it.soon && <View style={styles.badge}><Text style={styles.badgeText}>coming soon</Text></View>}
                  </View>
                  <Text style={styles.cardDesc}>{it.desc}</Text>
                  {!it.soon && <Text style={styles.go}>Open →</Text>}
                </Card>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1100, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '800' },
  sub: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5), marginBottom: spacing(2.5) },
  muted: { color: colors.textMuted, fontSize: 13 },
  group: { marginBottom: spacing(2.5) },
  groupTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  groupDesc: { color: colors.textMuted, fontSize: 12.5, marginTop: 2, marginBottom: spacing(1.25) },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2) },
  cardWrap: { width: 300, maxWidth: '100%' },
  soon: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(1) },
  cardTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
  cardDesc: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.75) },
  go: { color: colors.accent, fontSize: 13, fontWeight: '600', marginTop: spacing(1.5) },
  badge: { backgroundColor: colors.panelElevated, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: spacing(0.25) },
  badgeText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
});
