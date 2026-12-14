import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { SocietyResponse } from '@rwa/api';

import { api } from '../../../src/api';
import { Breadcrumb } from '../../../src/Breadcrumb';
import { Card, ErrorText } from '../../../src/components';
import { colors, radius, spacing } from '../../../src/theme';

type MenuItem = { key: string; title: string; desc: string; href?: string; soon?: boolean };

export default function TenantViewScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api.admin.getSociety(id)
      .then(setSociety)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id]);

  const items: MenuItem[] = [
    { key: 'clusters', title: 'Manage Clusters', desc: 'Towers, clubhouse, podium — sub-clusters & assets', href: `/society/${id}/clusters` },
    { key: 'amc', title: 'Manage AMC', desc: 'Contracts covering assets · warranty · PPM', href: `/society/${id}/contracts` },
    { key: 'water', title: 'Water', desc: 'Tanks · capacity · calibration · fill sources', href: `/society/${id}/water` },
    { key: 'assets', title: 'Manage Assets', desc: 'Every asset across the society — tree by cluster', href: `/society/${id}/assets` },
    { key: 'readings', title: 'Readings', desc: 'Templates · take reading · logs (tanks, meters, panels)', href: `/society/${id}/readings` },
    { key: 'members', title: 'Members', desc: 'Committee, management & staff directory', href: `/society/${id}/members` },
    { key: 'access', title: 'Role Access', desc: 'RBAC — what each role can do, per resource', href: `/society/${id}/access` },
    { key: 'approvals', title: 'Approvals', desc: 'Maker-checker — cluster changes awaiting a 2nd committee approval', href: `/society/${id}/approvals` },
    { key: 'leases', title: 'Leases', desc: 'Leasable spaces & lessees', soon: true },
    { key: 'compliance', title: 'Compliance', desc: 'Licenses, statutory calendar', soon: true },
  ];

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…' }]} />

      <Text style={styles.title}>{society?.name ?? '…'}</Text>
      <Text style={styles.subtitle}>{society?.city ?? '—'} · manage this tenant</Text>
      <ErrorText>{error}</ErrorText>

      <View style={styles.grid}>
        {items.map((it) => (
          <Pressable
            key={it.key}
            disabled={it.soon}
            onPress={() => it.href && router.push(it.href as never)}
            style={({ pressed }) => [styles.cardWrap, it.soon && styles.soon, pressed && !it.soon && styles.pressed]}
          >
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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1100, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5), marginBottom: spacing(3) },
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
