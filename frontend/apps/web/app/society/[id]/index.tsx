import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { SocietyResponse } from '@rwa/api';

import { api } from '../../../src/api';
import { Breadcrumb } from '../../../src/Breadcrumb';
import { Card, ErrorText } from '../../../src/components';
import { WaterTankTile } from '../../../src/WaterTankTile';
import { useAuthStore } from '../../../src/store';
import { colors, spacing } from '../../../src/theme';

type MenuItem = {
  key: string;
  title: string;
  desc: string;
  href?: string;
  soon?: boolean;
  perm?: string;            // permission required (members); omitted = privileged-only
  privilegedOnly?: boolean; // committee / platform-admin only
  hk?: boolean;             // Soft Services — HK Supervisor / AFM / FM (+ privileged)
  action?: boolean;         // Action Board — AFM / FM / CRM / MC (+ privileged)
  exec?: boolean;           // Executive Dashboard — committee (MC) + management
};

export default function TenantViewScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api.admin.getSociety(id)
      .then(setSociety)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id]);

  // Platform admin & committee run the full tenant console; other members (management/
  // staff like FM/AFM/MEP) get a focused workspace limited to what their role does.
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const perms = me?.permissions ?? [];
  const can = (perm?: string) => privileged || (perm != null && perms.includes(perm));

  // ── Full tenant console (platform admin / committee) ──────────────────────
  const adminItems: MenuItem[] = [
    { key: 'exec', title: 'Executive Dashboard', desc: 'Estate at a glance — water, actions & approvals', href: `/society/${id}/exec-dashboard`, exec: true },
    { key: 'clusters', title: 'Manage Clusters', desc: 'Towers, clubhouse, podium — sub-clusters & assets', href: `/society/${id}/clusters`, perm: 'clusters:view' },
    { key: 'amc', title: 'Manage AMC', desc: 'Contracts covering assets · warranty · PPM', href: `/society/${id}/contracts`, perm: 'amc:view' },
    { key: 'water', title: 'Water', desc: 'Dashboard · daily & hourly readings · inlets · tanks', href: `/society/${id}/water/dashboard`, perm: 'water:view' },
    { key: 'softservices', title: 'Soft Services', desc: 'Housekeeping checklists — fill a round, FM/AFM verify', href: `/society/${id}/softservices`, hk: true },
    { key: 'action', title: 'Action Board', desc: 'Action items across AFM · FM · CRM · MC — Kanban + timeline', href: `/society/${id}/action-tracker`, action: true },
    { key: 'assets', title: 'Manage Assets', desc: 'Every asset across the society — tree by cluster', href: `/society/${id}/assets`, perm: 'assets:view' },
    { key: 'readings', title: 'Readings', desc: 'Templates · take reading · logs (tanks, meters, panels)', href: `/society/${id}/readings`, perm: 'readings:view' },
    { key: 'members', title: 'Members', desc: 'Committee, management & staff directory', href: `/society/${id}/members`, perm: 'members:view' },
    { key: 'access', title: 'Role Access', desc: 'RBAC — what each role can do, per resource', href: `/society/${id}/access`, privilegedOnly: true },
    { key: 'approvals', title: 'Approvals', desc: 'Maker-checker — cluster changes awaiting a 2nd committee approval', href: `/society/${id}/approvals`, privilegedOnly: true },
    { key: 'leases', title: 'Leases', desc: 'Leasable spaces & lessees', soon: true },
    { key: 'compliance', title: 'Compliance', desc: 'Licenses, statutory calendar', soon: true },
  ];

  // ── Focused workspace (management / staff) — task-first, gated by permission ──
  const memberItems: MenuItem[] = [
    { key: 'exec', title: 'Executive Dashboard', desc: 'Estate at a glance — water, actions & approvals', href: `/society/${id}/exec-dashboard`, exec: true },
    { key: 'water', title: 'Water', desc: 'Dashboard · daily & hourly readings · inlets · tanks', href: `/society/${id}/water/dashboard`, perm: 'water:view' },
    { key: 'softservices', title: 'Soft Services', desc: 'Housekeeping checklists — fill a round, FM/AFM verify', href: `/society/${id}/softservices`, hk: true },
    { key: 'action', title: 'Action Board', desc: 'Action items across AFM · FM · CRM · MC — Kanban + timeline', href: `/society/${id}/action-tracker`, action: true },
    { key: 'readings', title: 'All Readings & Reports', desc: 'Every reading template (meters, panels, pumps) and the logs', href: `/society/${id}/readings`, perm: 'readings:view' },
    { key: 'assets', title: 'Assets', desc: 'Equipment directory, by cluster', href: `/society/${id}/assets`, perm: 'assets:view' },
    { key: 'amc', title: 'AMC Contracts', desc: 'Contracts, warranty & PPM schedules', href: `/society/${id}/contracts`, perm: 'amc:view' },
    { key: 'clusters', title: 'Clusters', desc: 'Towers, clubhouse, podium & assets', href: `/society/${id}/clusters`, perm: 'clusters:view' },
    { key: 'members', title: 'Members', desc: 'Committee, management & staff directory', href: `/society/${id}/members`, perm: 'members:view' },
  ];

  const items = (privileged ? adminItems : memberItems).filter((it) => {
    if (it.soon) return privileged; // "coming soon" tiles only clutter the focused view
    if (it.privilegedOnly) return privileged;
    if (it.hk) return privileged || ['HK Supervisor', 'AFM', 'Security Officer', 'FM'].includes(me?.role ?? '');
    if (it.action) return privileged || ['AFM', 'Security Officer', 'FM', 'CRM', 'MC'].includes(me?.role ?? '');
    if (it.exec) return privileged || me?.tier === 'management';
    return can(it.perm);
  });

  const tier = me?.tier;
  const roleLabel = me?.role || (tier ? tier.charAt(0).toUpperCase() + tier.slice(1) : null);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {privileged ? (
        <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…' }]} />
      ) : (
        <Breadcrumb items={[{ label: society?.name ?? '…' }]} />
      )}

      <Text style={styles.title}>{society?.name ?? '…'}</Text>
      <Text style={styles.subtitle}>
        {privileged
          ? `${society?.city ?? '—'} · manage this tenant`
          : `${roleLabel ? `${roleLabel} · ` : ''}your workspace`}
      </Text>
      <ErrorText>{error}</ErrorText>

      {!privileged && items.length === 0 && !error && (
        <Card style={{ marginTop: spacing(2) }}>
          <Text style={styles.cardDesc}>
            No tasks assigned to your role yet. Ask a committee member to grant access on the Role Access screen.
          </Text>
        </Card>
      )}

      <View style={styles.grid}>
        {items.map((it) => (
          it.key === 'water' && id ? (
            <WaterTankTile key={it.key} id={id} />
          ) : (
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
          )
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
