import { useRouter } from 'expo-router';
import React from 'react';

import { IconTabBar, type IconTabItem } from './IconTabBar';
import { useAuthStore } from './store';

export type WaterTab = 'dashboard' | 'inlets' | 'records' | 'tanks' | 'logs' | 'template' | 'equipment';

// Who can see the Equipment tab (water & STP MEP checklists) — mirrors SOFTSERVICE_FILL_ROLES.
const EQUIP_ROLES = ['MEP', 'MEP Supervisor', 'Plumber', 'Electrician', 'HK Supervisor', 'AFM', 'ASO', 'Security Officer', 'FM', 'CRM', 'MC', 'Housekeeping'];

/**
 * Tab strip across the Water area: Dashboard · Consumption Logs · Inlet Logs · Equipment · Tanks.
 * Daily / Hourly capture lives inside Consumption Logs; Records inside Inlet Logs (both as popups).
 * Equipment surfaces the MEP water/STP equipment checklists (fillable here or from Soft Services).
 */
export function WaterTabs({ id, active }: { id: string; active: WaterTab; activeTid?: string }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const can = (perm: string) => privileged || (me?.permissions ?? []).includes(perm);
  const canWater = can('water:view');
  const canReadings = can('readings:view');
  const canEquipment = privileged || EQUIP_ROLES.includes(me?.role ?? '');

  const go = (path: string, on: boolean) => { if (!on) router.replace(path as never); };

  const tabs: IconTabItem[] = [];
  if (canWater) tabs.push({ key: 'dashboard', label: 'Dashboard', icon: 'bar-chart', active: active === 'dashboard', onPress: () => go(`/society/${id}/water/dashboard`, active === 'dashboard') });
  if (canReadings) tabs.push({ key: 'logs', label: 'Consumption Logs', icon: 'activity', active: active === 'logs' || active === 'template', onPress: () => go(`/society/${id}/water/logs`, active === 'logs') });
  if (canWater) tabs.push({ key: 'inlets', label: 'Inlet Logs', icon: 'login', active: active === 'inlets' || active === 'records', onPress: () => go(`/society/${id}/water/inlets`, active === 'inlets') });
  if (canEquipment) tabs.push({ key: 'equipment', label: 'Equipment', icon: 'tool', active: active === 'equipment', onPress: () => go(`/society/${id}/water/equipment`, active === 'equipment') });
  if (canWater) tabs.push({ key: 'tanks', label: 'Tanks', icon: 'tank', active: active === 'tanks', onPress: () => go(`/society/${id}/water`, active === 'tanks') });

  return <IconTabBar tabs={tabs} />;
}
