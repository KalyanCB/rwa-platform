import { useRouter } from 'expo-router';
import React from 'react';

import { IconTabBar, type IconTabItem } from './IconTabBar';
import { useAuthStore } from './store';

export type StpTab = 'dashboard' | 'logs' | 'form' | 'equipment';

// Who can see the Equipment tab (STP-motor MEP checklists) — mirrors SOFTSERVICE_FILL_ROLES.
const EQUIP_ROLES = ['MEP', 'MEP Supervisor', 'Plumber', 'Electrician', 'HK Supervisor', 'AFM', 'ASO', 'Security Officer', 'FM', 'CRM', 'MC', 'Housekeeping'];

/**
 * Tab strip across the STP area: Dashboard · Logs · Equipment. The Logs tab holds the STP reading
 * forms as capture entries + the captured rounds below; Equipment is the STP-motor MEP checklists.
 */
export function StpTabs({ id, active }: { id: string; active: StpTab; activeTid?: string }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const can = privileged || (me?.permissions ?? []).includes('readings:view');
  const canEquipment = privileged || EQUIP_ROLES.includes(me?.role ?? '');
  if (!can) return null;

  const go = (path: string, on: boolean) => { if (!on) router.replace(path as never); };
  const tabs: IconTabItem[] = [
    { key: 'dashboard', label: 'Dashboard', icon: 'bar-chart', active: active === 'dashboard', onPress: () => go(`/society/${id}/stp`, active === 'dashboard') },
    { key: 'logs', label: 'Logs', icon: 'book', active: active === 'logs' || active === 'form', onPress: () => go(`/society/${id}/stp/logs`, active === 'logs') },
  ];
  if (canEquipment) tabs.push({ key: 'equipment', label: 'Equipment', icon: 'tool', active: active === 'equipment', onPress: () => go(`/society/${id}/stp/equipment`, active === 'equipment') });
  return <IconTabBar tabs={tabs} />;
}
