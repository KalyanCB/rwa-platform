import { useRouter } from 'expo-router';
import React from 'react';

import { IconTabBar, type IconTabItem } from './IconTabBar';
import type { IconName } from './icons';
import { useAuthStore } from './store';

export type MepTab = 'water' | 'stp' | 'electricity' | 'fire' | 'lift' | 'job-cards' | 'ppm';

// Disciplines under MEP, in order. `groups` are the ChecklistTemplate attrs.group values each owns.
export const MEP_DISCIPLINES: { key: MepTab; label: string; icon: IconName; groups: string[] }[] = [
  { key: 'water', label: 'Water', icon: 'droplet', groups: ['water'] },
  { key: 'stp', label: 'STP', icon: 'tank', groups: ['stp'] },
  { key: 'electricity', label: 'Electricity', icon: 'zap', groups: ['dg_set'] },
  { key: 'fire', label: 'Fire', icon: 'flame', groups: ['fire_pump', 'fire_extinguisher', 'fire_hydrant'] },
  { key: 'lift', label: 'Lifts', icon: 'layers', groups: ['lift'] },
];

// Who can reach the MEP area — the MEP department + the ops leads who plan/verify it.
export const MEP_ROLES = [
  'MEP', 'MEP Supervisor', 'Plumber', 'Electrician',
  'STP Operator', 'Gas Operator', 'Fire Operator',
  'FM', 'AFM', 'CRM', 'MC',
];

/**
 * Tab strip across the MEP area: Water · STP · Electricity · Fire · Lifts. Each tab runs the
 * MEP daily-routines engine (assign · plan · freeze · fill) filtered to that discipline's groups.
 */
export function MepTabs({ id, active }: { id: string; active: MepTab }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const can = privileged || MEP_ROLES.includes(me?.role ?? '');
  if (!can) return null;

  const go = (path: string, on: boolean) => { if (!on) router.replace(path as never); };
  const tabs: IconTabItem[] = MEP_DISCIPLINES.map((d) => ({
    key: d.key, label: d.label, icon: d.icon, active: active === d.key,
    onPress: () => go(`/society/${id}/mep/${d.key}`, active === d.key),
  }));
  tabs.push({
    key: 'job-cards', label: 'Job Card', icon: 'clipboard', active: active === 'job-cards',
    onPress: () => go(`/society/${id}/mep/job-cards`, active === 'job-cards'),
  });
  tabs.push({
    key: 'ppm', label: 'PPM', icon: 'tool', active: active === 'ppm',
    onPress: () => go(`/society/${id}/mep/ppm`, active === 'ppm'),
  });
  return <IconTabBar tabs={tabs} />;
}
