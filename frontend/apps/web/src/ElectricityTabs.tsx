import { useRouter } from 'expo-router';
import React from 'react';

import { IconTabBar, type IconTabItem } from './IconTabBar';
import { useAuthStore } from './store';

export type ElectricityTab = 'dashboard' | 'eb' | 'dg' | 'diesel' | 'form';

/**
 * Tab strip across the Electricity area: Dashboard · EB Consumption · DG Consumption · Diesel Logs.
 * Each consolidated tab holds its forms as capture entries + the captured rounds below.
 */
export function ElectricityTabs({ id, active }: { id: string; active: ElectricityTab; activeTid?: string }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const can = privileged || (me?.permissions ?? []).includes('readings:view');
  if (!can) return null;

  const go = (path: string, on: boolean) => { if (!on) router.replace(path as never); };
  const tabs: IconTabItem[] = [
    { key: 'dashboard', label: 'Dashboard', icon: 'bar-chart', active: active === 'dashboard', onPress: () => go(`/society/${id}/electricity`, active === 'dashboard') },
    { key: 'eb', label: 'EB Consumption', icon: 'activity', active: active === 'eb', onPress: () => go(`/society/${id}/electricity/eb`, active === 'eb') },
    { key: 'dg', label: 'DG Consumption', icon: 'zap', active: active === 'dg', onPress: () => go(`/society/${id}/electricity/dg`, active === 'dg') },
    { key: 'diesel', label: 'Diesel Logs', icon: 'droplet', active: active === 'diesel', onPress: () => go(`/society/${id}/electricity/diesel`, active === 'diesel') },
  ];
  return <IconTabBar tabs={tabs} />;
}
