import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { SocietyResponse } from '@rwa/api';

import { api } from '../src/api';
import { Button, Card, ErrorText } from '../src/components';
import { useAuthStore } from '../src/store';
import { tenantSlug } from '../src/tenant';
import { colors, spacing } from '../src/theme';

export default function SocietiesScreen() {
  const router = useRouter();
  const [societies, setSocieties] = useState<SocietyResponse[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // On a per-tenant subdomain (e.g. le.bms.sribruhan.org) skip the all-tenants
  // list entirely and drop straight into that society.
  const slug = tenantSlug();
  const [scoping, setScoping] = useState<boolean>(slug != null);

  const resolveTenant = useCallback(() => {
    if (slug == null) return;
    let active = true;
    setScoping(true);
    setError(null);
    api
      .resolveTenant(slug)
      .then(async (t) => {
        if (!active) return;
        // MC (committee) + management land on the executive dashboard by default;
        // everyone else drops into the society console. `me` may still be loading
        // right after login (setToken -> loadMe races the tenant resolve), so force
        // it in before deciding — otherwise we'd always fall through to the console.
        let me = useAuthStore.getState().me;
        if (!me) {
          try { await useAuthStore.getState().loadMe(); } catch { /* fall through to console */ }
          me = useAuthStore.getState().me;
        }
        if (!active) return;
        const toDash = me?.kind === 'member' && (me.tier === 'committee' || me.tier === 'management');
        router.replace(toDash ? `/society/${t.id}/exec-dashboard` : `/society/${t.id}`);
      })
      .catch((e: unknown) => {
        if (active) {
          setScoping(false);
          setError(e instanceof Error ? e.message : `Unknown tenant "${slug}"`);
        }
      });
    return () => {
      active = false;
    };
  }, [slug, router]);

  useFocusEffect(resolveTenant);

  const load = useCallback(() => {
    if (slug != null) return; // scoped host → handled by resolveTenant

    let active = true;
    setLoading(true);
    setError(null);
    api.admin
      .listSocieties()
      .then((rows) => {
        if (active) setSocieties(rows);
      })
      .catch((e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : 'Failed to load societies');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  useFocusEffect(load);

  if (scoping) {
    return (
      <View style={[styles.container, styles.scoping]}>
        <ActivityIndicator color={colors.accent} />
        <Text style={styles.subtitle}>Opening {slug}…</Text>
        <ErrorText>{error}</ErrorText>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Society Tenants</Text>
          <Text style={styles.subtitle}>
            {loading ? 'Loading…' : `${societies.length} registered`}
          </Text>
        </View>
        <View style={styles.headerActions}>
          <Button title="↻ Refresh" variant="ghost" onPress={load} />
          <Button title="+ Register society" onPress={() => router.push('/register')} />
        </View>
      </View>

      <ErrorText>{error}</ErrorText>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : societies.length === 0 ? (
        <Card style={styles.empty}>
          <Text style={styles.emptyText}>
            No societies yet. Register the first tenant to begin onboarding.
          </Text>
        </Card>
      ) : (
        <View style={styles.grid}>
          {societies.map((s) => (
            <Pressable
              key={s.id}
              style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
              onPress={() => router.push(`/society/${s.id}`)}
            >
              <Card>
                <Text style={styles.itemName}>{s.name}</Text>
                <Text style={styles.itemMeta}>{s.city ?? '—'} · {s.timezone}</Text>
                <View style={styles.itemFooter}>
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{s.status}</Text>
                  </View>
                  <Text style={styles.itemLink}>View →</Text>
                </View>
              </Card>
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1100, width: '100%', alignSelf: 'center' },
  scoping: { alignItems: 'center', justifyContent: 'center', gap: spacing(1), paddingTop: spacing(8) },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing(2),
    flexWrap: 'wrap',
    gap: spacing(1.5),
  },
  headerActions: { flexDirection: 'row', gap: spacing(1) },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5) },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2) },
  item: { width: 320, maxWidth: '100%' },
  itemPressed: { opacity: 0.85 },
  itemLink: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  itemName: { color: colors.textPrimary, fontSize: 17, fontWeight: '600' },
  itemMeta: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5) },
  itemFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing(2),
  },
  badge: {
    backgroundColor: colors.panelElevated,
    borderRadius: 999,
    paddingHorizontal: spacing(1),
    paddingVertical: spacing(0.25),
  },
  badgeText: { color: colors.positive, fontSize: 12, fontWeight: '600' },
  itemDate: { color: colors.textMuted, fontSize: 12 },
  empty: { marginTop: spacing(2) },
  emptyText: { color: colors.textSecondary, fontSize: 14, textAlign: 'center' },
});
