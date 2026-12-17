import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { SocietyResponse } from '@rwa/api';

import { api } from '../../../src/api';
import { Breadcrumb } from '../../../src/Breadcrumb';
import { Card, ErrorText } from '../../../src/components';
import { buildConsoleMenu } from '../../../src/nav';
import { WaterTankTile } from '../../../src/WaterTankTile';
import { ElectricityTile } from '../../../src/ElectricityTile';
import { StpTile } from '../../../src/StpTile';
import { FireTile } from '../../../src/FireTile';
import { ActionTrackerTile } from '../../../src/ActionTrackerTile';
import { SoftServicesTile } from '../../../src/SoftServicesTile';
import { useAuthStore } from '../../../src/store';
import { colors, spacing } from '../../../src/theme';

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
  const items = buildConsoleMenu(id ?? '', me);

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
          ) : it.key === 'electricity' && id ? (
            <ElectricityTile key={it.key} id={id} />
          ) : it.key === 'stp' && id ? (
            <StpTile key={it.key} id={id} />
          ) : it.key === 'fire' && id ? (
            <FireTile key={it.key} id={id} />
          ) : it.key === 'action' && id ? (
            <ActionTrackerTile key={it.key} id={id} />
          ) : it.key === 'softservices' && id ? (
            <SoftServicesTile key={it.key} id={id} />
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
