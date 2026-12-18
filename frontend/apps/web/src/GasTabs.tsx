import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';

import { api } from './api';
import { IconTabBar, type IconTabItem } from './IconTabBar';
import type { IconName } from './icons';
import { useAuthStore } from './store';

export type GasTab = 'dashboard' | 'form' | 'records';

type Tpl = { tid: string; label: string };
const cache: Record<string, Tpl[]> = {};

const shortLabel = (name: string): string =>
  /bank report/i.test(name) ? 'Bank Report'
    : /pressure/i.test(name) ? 'Pressure'
    : name.replace(/\s*gas\s*/i, '').trim() || name;

const tplIcon = (name: string): IconName => (/pressure/i.test(name) ? 'activity' : 'tank');

/**
 * Tab strip across the Gas area — mirrors StpTabs. Dashboard + one tab per
 * 'Gas Readings' template (Bank Report, Pressure) + Records.
 */
export function GasTabs({ id, active, activeTid }: { id: string; active: GasTab; activeTid?: string }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const can = privileged || (me?.permissions ?? []).includes('readings:view');
  const [tpls, setTpls] = useState<Tpl[]>(cache[id] ?? []);

  useEffect(() => {
    if (!id || cache[id]) return;
    api.admin.listReadingTemplates(id)
      .then((ts) => {
        const gas = ts
          .filter((t) => t.active && t.attrs?.group === 'Gas Readings')
          .sort((a, b) => ((a.display_order ?? 0) - (b.display_order ?? 0)) || a.name.localeCompare(b.name))
          .map((t) => ({ tid: t.id, label: shortLabel(t.name) }));
        cache[id] = gas;
        setTpls(gas);
      })
      .catch(() => {});
  }, [id]);

  if (!can) return null;
  const go = (path: string, on: boolean) => { if (!on) router.replace(path as never); };

  const tabs: IconTabItem[] = [
    { key: 'dashboard', label: 'Dashboard', icon: 'bar-chart', active: active === 'dashboard', onPress: () => go(`/society/${id}/gas`, active === 'dashboard') },
  ];
  for (const t of tpls) {
    const on = active === 'form' && activeTid === t.tid;
    tabs.push({ key: t.tid, label: t.label, icon: tplIcon(t.label), active: on, onPress: () => go(`/society/${id}/gas/capture/${t.tid}`, on) });
  }
  tabs.push({ key: 'records', label: 'Records', icon: 'book', active: active === 'records', onPress: () => go(`/society/${id}/gas/records`, active === 'records') });
  return <IconTabBar tabs={tabs} />;
}
