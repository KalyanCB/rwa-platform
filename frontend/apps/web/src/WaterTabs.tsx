import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';

import { api } from './api';
import { IconTabBar, type IconTabItem } from './IconTabBar';
import type { IconName } from './icons';
import { useAuthStore } from './store';

export type WaterTab = 'dashboard' | 'inlets' | 'records' | 'tanks' | 'logs' | 'template';

type Tpl = { tid: string; label: string };

// cache water templates per society so the strip doesn't re-fetch on every screen
const cache: Record<string, Tpl[]> = {};

// "Daily Water Reading" -> "Daily", "Hourly Water Reading" -> "Hourly"
const shortLabel = (name: string): string =>
  name.replace(/\s*water\s*readings?$/i, '').replace(/\s*readings?$/i, '').trim() || name;

const tplIcon = (label: string): IconName =>
  /hour/i.test(label) ? 'clock' : /day|daily/i.test(label) ? 'calendar' : 'droplet';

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

  const tabs: IconTabItem[] = [];
  if (canWater) tabs.push({ key: 'dashboard', label: 'Dashboard', icon: 'bar-chart', active: active === 'dashboard', onPress: () => go(`/society/${id}/water/dashboard`, active === 'dashboard') });
  if (canReadings) for (const t of tpls) {
    const on = active === 'template' && activeTid === t.tid;
    tabs.push({ key: t.tid, label: t.label, icon: tplIcon(t.label), active: on, onPress: () => go(`/society/${id}/readings/capture/${t.tid}`, on) });
  }
  if (canReadings) tabs.push({ key: 'logs', label: 'Logs', icon: 'activity', active: active === 'logs', onPress: () => go(`/society/${id}/water/logs`, active === 'logs') });
  if (canWater) {
    tabs.push({ key: 'inlets', label: 'Inlets', icon: 'login', active: active === 'inlets', onPress: () => go(`/society/${id}/water/inlets`, active === 'inlets') });
    tabs.push({ key: 'records', label: 'Records', icon: 'book', active: active === 'records', onPress: () => go(`/society/${id}/water/records`, active === 'records') });
    tabs.push({ key: 'tanks', label: 'Tanks', icon: 'tank', active: active === 'tanks', onPress: () => go(`/society/${id}/water`, active === 'tanks') });
  }

  return <IconTabBar tabs={tabs} />;
}
