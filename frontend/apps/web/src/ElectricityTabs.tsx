import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';

import { api } from './api';
import { IconTabBar, type IconTabItem } from './IconTabBar';
import type { IconName } from './icons';
import { useAuthStore } from './store';

export type ElectricityTab = 'dashboard' | 'form' | 'records';

type Tpl = { tid: string; label: string };
const cache: Record<string, Tpl[]> = {};

// short tab labels for the electricity forms
const shortLabel = (name: string): string =>
  /electricity reading/i.test(name) ? 'Consumption'
    : /dg unit/i.test(name) ? 'DG Units'
    : /diesel stock/i.test(name) ? 'Diesel Stock'
    : /diesel availab/i.test(name) ? 'DG Diesel'
    : /power failure|dg running/i.test(name) ? 'Power/DG'
    : /receipt/i.test(name) ? 'Diesel In'
    : name.replace(/\s*electricity\s*/i, '').trim() || name;

const tplIcon = (name: string): IconName =>
  /diesel|dg/i.test(name) ? 'droplet' : /electricity reading|consum/i.test(name) ? 'bar-chart' : 'calendar';

/**
 * Tab strip across the Electricity area — mirrors WaterTabs. Dashboard + one tab per
 * 'Electricity Readings' template (data-driven) + Records.
 */
export function ElectricityTabs({ id, active, activeTid }: { id: string; active: ElectricityTab; activeTid?: string }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const can = privileged || (me?.permissions ?? []).includes('readings:view');
  const [tpls, setTpls] = useState<Tpl[]>(cache[id] ?? []);

  useEffect(() => {
    if (!id || cache[id]) return;
    api.admin.listReadingTemplates(id)
      .then((ts) => {
        const ele = ts
          .filter((t) => t.active && t.attrs?.group === 'Electricity Readings')
          .sort((a, b) => ((a.display_order ?? 0) - (b.display_order ?? 0)) || a.name.localeCompare(b.name))
          .map((t) => ({ tid: t.id, label: shortLabel(t.name) }));
        cache[id] = ele;
        setTpls(ele);
      })
      .catch(() => {});
  }, [id]);

  if (!can) return null;
  const go = (path: string, on: boolean) => { if (!on) router.replace(path as never); };

  const tabs: IconTabItem[] = [
    { key: 'dashboard', label: 'Dashboard', icon: 'bar-chart', active: active === 'dashboard', onPress: () => go(`/society/${id}/electricity`, active === 'dashboard') },
  ];
  for (const t of tpls) {
    const on = active === 'form' && activeTid === t.tid;
    tabs.push({ key: t.tid, label: t.label, icon: tplIcon(t.label), active: on, onPress: () => go(`/society/${id}/electricity/capture/${t.tid}`, on) });
  }
  tabs.push({ key: 'records', label: 'Records', icon: 'book', active: active === 'records', onPress: () => go(`/society/${id}/electricity/records`, active === 'records') });
  return <IconTabBar tabs={tabs} />;
}
