import { useRouter } from 'expo-router';
import React from 'react';

import { IconTabBar, type IconTabItem } from './IconTabBar';
import { useAuthStore } from './store';

export type WaterTab = 'dashboard' | 'inlets' | 'records' | 'tanks' | 'logs' | 'template';

/**
 * Tab strip across the Water area: Dashboard · Consumption Logs · Inlets · Records · Tanks.
 * Daily / Hourly capture now lives inside Consumption Logs (as popups), not as its own tabs.
 */
export function WaterTabs({ id, active }: { id: string; active: WaterTab; activeTid?: string }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const can = (perm: string) => privileged || (me?.permissions ?? []).includes(perm);
  const canWater = can('water:view');
  const canReadings = can('readings:view');

  const go = (path: string, on: boolean) => { if (!on) router.replace(path as never); };

  const tabs: IconTabItem[] = [];
  if (canWater) tabs.push({ key: 'dashboard', label: 'Dashboard', icon: 'bar-chart', active: active === 'dashboard', onPress: () => go(`/society/${id}/water/dashboard`, active === 'dashboard') });
  if (canReadings) tabs.push({ key: 'logs', label: 'Consumption Logs', icon: 'activity', active: active === 'logs' || active === 'template', onPress: () => go(`/society/${id}/water/logs`, active === 'logs') });
  if (canWater) {
    tabs.push({ key: 'inlets', label: 'Inlets', icon: 'login', active: active === 'inlets', onPress: () => go(`/society/${id}/water/inlets`, active === 'inlets') });
    tabs.push({ key: 'records', label: 'Records', icon: 'book', active: active === 'records', onPress: () => go(`/society/${id}/water/records`, active === 'records') });
    tabs.push({ key: 'tanks', label: 'Tanks', icon: 'tank', active: active === 'tanks', onPress: () => go(`/society/${id}/water`, active === 'tanks') });
  }

  return <IconTabBar tabs={tabs} />;
}
