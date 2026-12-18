import { useRouter } from 'expo-router';
import React from 'react';

import { IconTabBar, type IconTabItem } from './IconTabBar';
import { useAuthStore } from './store';

export type FireTab = 'dashboard' | 'logs' | 'form' | 'equipment';

// Who can see the Equipment tab (fire-safety MEP checklists) — mirrors SOFTSERVICE_FILL_ROLES.
const EQUIP_ROLES = ['MEP', 'MEP Supervisor', 'Plumber', 'Electrician', 'HK Supervisor', 'AFM', 'ASO', 'Security Officer', 'FM', 'CRM', 'MC', 'Housekeeping'];

/**
 * Tab strip across the Fire area: Dashboard · Logs · Equipment. The Logs tab holds the fire-alarm
 * status form as a capture entry + the captured rounds below; Equipment is the fire-safety MEP
 * checklists (pumps, extinguishers, hydrants/sprinklers).
 */
export function FireTabs({ id, active }: { id: string; active: FireTab; activeTid?: string }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const can = privileged || (me?.permissions ?? []).includes('readings:view');
  const canEquipment = privileged || EQUIP_ROLES.includes(me?.role ?? '');
  if (!can) return null;

  const go = (path: string, on: boolean) => { if (!on) router.replace(path as never); };
  const tabs: IconTabItem[] = [
    { key: 'dashboard', label: 'Dashboard', icon: 'shield', active: active === 'dashboard', onPress: () => go(`/society/${id}/fire`, active === 'dashboard') },
    { key: 'logs', label: 'Logs', icon: 'book', active: active === 'logs' || active === 'form', onPress: () => go(`/society/${id}/fire/logs`, active === 'logs') },
  ];
  if (canEquipment) tabs.push({ key: 'equipment', label: 'Equipment', icon: 'tool', active: active === 'equipment', onPress: () => go(`/society/${id}/fire/equipment`, active === 'equipment') });
  return <IconTabBar tabs={tabs} />;
}
