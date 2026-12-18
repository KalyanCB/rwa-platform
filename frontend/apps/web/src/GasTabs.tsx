import { useRouter } from 'expo-router';
import React from 'react';

import { IconTabBar, type IconTabItem } from './IconTabBar';
import { useAuthStore } from './store';

export type GasTab = 'dashboard' | 'logs' | 'form';

/**
 * Tab strip across the Gas area: Dashboard · Logs. The Logs tab holds the Gas reading forms
 * (Gas Bank Report, Gas Pressure Log) as capture entries + the captured rounds below.
 */
export function GasTabs({ id, active }: { id: string; active: GasTab; activeTid?: string }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const can = privileged || (me?.permissions ?? []).includes('readings:view');
  if (!can) return null;

  const go = (path: string, on: boolean) => { if (!on) router.replace(path as never); };
  const tabs: IconTabItem[] = [
    { key: 'dashboard', label: 'Dashboard', icon: 'bar-chart', active: active === 'dashboard', onPress: () => go(`/society/${id}/gas`, active === 'dashboard') },
    { key: 'logs', label: 'Logs', icon: 'book', active: active === 'logs' || active === 'form', onPress: () => go(`/society/${id}/gas/logs`, active === 'logs') },
  ];
  return <IconTabBar tabs={tabs} />;
}
