import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuthStore } from './store';
import { colors, spacing } from './theme';

export type Crumb = { label: string; href?: string };

/** Back link + clickable breadcrumb trail. The last crumb is the current page. */
export function Breadcrumb({ items }: { items: Crumb[] }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  // A society-scoped member has no tenant list to go back to — drop the leading
  // "Tenants" root (href '/') for them; platform admins keep it.
  const crumbs = me && me.kind !== 'platform_admin'
    ? items.filter((it, i) => !(i === 0 && it.href === '/'))
    : items;
  return (
    <View style={styles.wrap}>
      <Pressable onPress={() => router.back()} hitSlop={6}>
        <Text style={styles.back}>‹ Back</Text>
      </Pressable>
      <View style={styles.trail}>
        {crumbs.map((it, i) => {
          const last = i === crumbs.length - 1;
          return (
            <View key={`${it.label}-${i}`} style={styles.seg}>
              {i > 0 && <Text style={styles.sep}>/</Text>}
              {it.href && !last ? (
                <Pressable onPress={() => router.push(it.href as never)} hitSlop={4}>
                  <Text style={styles.link}>{it.label}</Text>
                </Pressable>
              ) : (
                <Text style={last ? styles.current : styles.link}>{it.label}</Text>
              )}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing(2) },
  back: { color: colors.accent, fontSize: 14, marginBottom: spacing(1) },
  trail: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing(0.75) },
  seg: { flexDirection: 'row', alignItems: 'center', gap: spacing(0.75) },
  sep: { color: colors.textMuted, fontSize: 13 },
  link: { color: colors.textSecondary, fontSize: 13 },
  current: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
});
