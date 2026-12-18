import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';

import { api } from './api';
import { IconTabBar, type IconTabItem } from './IconTabBar';
import { useAuthStore } from './store';

export type StpTab = 'dashboard' | 'form' | 'records' | 'equipment';

type Tpl = { tid: string; label: string };
const cache: Record<string, Tpl[]> = {};

// Who can see the Equipment tab (STP-motor MEP checklists) — mirrors SOFTSERVICE_FILL_ROLES.
const EQUIP_ROLES = ['MEP', 'MEP Supervisor', 'Plumber', 'Electrician', 'HK Supervisor', 'AFM', 'ASO', 'Security Officer', 'FM', 'CRM', 'MC', 'Housekeeping'];

const shortLabel = (name: string): string =>
  /consumption|water/i.test(name) ? 'Reading' : name.replace(/\s*stp\s*/i, '').trim() || name;

/**
 * Tab strip across the STP area — mirrors ElectricityTabs. Dashboard + one tab per
 * 'STP Readings' template (data-driven) + Records.
 */
export function StpTabs({ id, active, activeTid }: { id: string; active: StpTab; activeTid?: string }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const can = privileged || (me?.permissions ?? []).includes('readings:view');
  const canEquipment = privileged || EQUIP_ROLES.includes(me?.role ?? '');
  const [tpls, setTpls] = useState<Tpl[]>(cache[id] ?? []);

  useEffect(() => {
    if (!id || cache[id]) return;
    api.admin.listReadingTemplates(id)
      .then((ts) => {
        const stp = ts
          .filter((t) => t.active && t.attrs?.group === 'STP Readings')
          .sort((a, b) => ((a.display_order ?? 0) - (b.display_order ?? 0)) || a.name.localeCompare(b.name))
          .map((t) => ({ tid: t.id, label: shortLabel(t.name) }));
        cache[id] = stp;
        setTpls(stp);
      })
      .catch(() => {});
  }, [id]);

  if (!can) return null;
  const go = (path: string, on: boolean) => { if (!on) router.replace(path as never); };

  const tabs: IconTabItem[] = [
    { key: 'dashboard', label: 'Dashboard', icon: 'bar-chart', active: active === 'dashboard', onPress: () => go(`/society/${id}/stp`, active === 'dashboard') },
  ];
  for (const t of tpls) {
    const on = active === 'form' && activeTid === t.tid;
    tabs.push({ key: t.tid, label: t.label, icon: 'droplet', active: on, onPress: () => go(`/society/${id}/stp/capture/${t.tid}`, on) });
  }
  tabs.push({ key: 'records', label: 'Records', icon: 'book', active: active === 'records', onPress: () => go(`/society/${id}/stp/records`, active === 'records') });
  if (canEquipment) tabs.push({ key: 'equipment', label: 'Equipment', icon: 'tool', active: active === 'equipment', onPress: () => go(`/society/${id}/stp/equipment`, active === 'equipment') });
  return <IconTabBar tabs={tabs} />;
}
