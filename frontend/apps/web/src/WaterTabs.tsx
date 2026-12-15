import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api } from './api';
import { useAuthStore } from './store';
import { colors, spacing } from './theme';

export type WaterTab = 'dashboard' | 'inlets' | 'records' | 'tanks' | 'template';

type Tpl = { tid: string; label: string };

// cache water templates per society so the strip doesn't re-fetch on every screen
const cache: Record<string, Tpl[]> = {};

// "Daily Water Reading" -> "Daily", "Hourly Water Reading" -> "Hourly"
const shortLabel = (name: string): string =>
  name.replace(/\s*water\s*readings?$/i, '').replace(/\s*readings?$/i, '').trim() || name;

/**
 * Tab strip across the Water area: Dashboard + one tab per water reading template
 * (Daily, Hourly, …) that opens its capture form, then Inlets · Tanks.
 * The template tabs are data-driven — add a 'Water Readings' template and it appears.
 */
export function WaterTabs({ id, active, activeTid }: { id: string; active: WaterTab; activeTid?: string }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const can = (perm: string) => privileged || (me?.permissions ?? []).includes(perm);
  const canWater = can('water:view');
  const canReadings = can('readings:view');
  const [tpls, setTpls] = useState<Tpl[]>(cache[id] ?? []);

  useEffect(() => {
    if (!id || cache[id]) return;
    api.admin.listReadingTemplates(id)
      .then((ts) => {
        const water = ts
          .filter((t) => t.active && t.attrs?.group === 'Water Readings' && t.attrs?.kind !== 'inlet')
          .sort((a, b) =>
            (Number(a.attrs?.order ?? 999) - Number(b.attrs?.order ?? 999)) || a.name.localeCompare(b.name))
          .map((t) => ({ tid: t.id, label: shortLabel(t.name) }));
        cache[id] = water;
        setTpls(water);
      })
      .catch(() => {});
  }, [id]);

  const go = (path: string, on: boolean) => { if (!on) router.replace(path as never); };

  const tab = (key: string, label: string, on: boolean, path: string) => (
    <Pressable key={key} onPress={() => go(path, on)} style={[styles.tab, on && styles.tabOn]} hitSlop={4}>
      <Text style={[styles.tabTx, on && styles.tabTxOn]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.bar}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {canWater && tab('dashboard', 'Dashboard', active === 'dashboard', `/society/${id}/water/dashboard`)}
        {canReadings && tpls.map((t) =>
          tab(t.tid, t.label, active === 'template' && activeTid === t.tid, `/society/${id}/readings/capture/${t.tid}`))}
        {canWater && tab('inlets', 'Inlets', active === 'inlets', `/society/${id}/water/inlets`)}
        {canWater && tab('records', 'Records', active === 'records', `/society/${id}/water/records`)}
        {canWater && tab('tanks', 'Tanks', active === 'tanks', `/society/${id}/water`)}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  // a hairline baseline under the whole strip; each active tab draws an accent
  // underline that sits on it — the standard top-tab pattern.
  bar: { borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: spacing(2.5) },
  row: { flexDirection: 'row', gap: spacing(3), paddingHorizontal: spacing(0.5) },
  tab: {
    paddingVertical: spacing(1.25),
    borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -1,
  },
  tabOn: { borderBottomColor: colors.accent },
  tabTx: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
  tabTxOn: { color: colors.accent, fontWeight: '800' },
});
