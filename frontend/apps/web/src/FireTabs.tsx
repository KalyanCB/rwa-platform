import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';

import { api } from './api';
import { IconTabBar, type IconTabItem } from './IconTabBar';
import { useAuthStore } from './store';

export type FireTab = 'dashboard' | 'form' | 'records';

type Tpl = { tid: string; label: string };
const cache: Record<string, Tpl[]> = {};

const shortLabel = (name: string): string =>
  /alarm/i.test(name) ? 'Alarm Status' : name.replace(/\s*fire\s*/i, '').trim() || name;

/** Tab strip across the Fire area — Dashboard + one tab per 'Fire Readings' template + Records. */
export function FireTabs({ id, active, activeTid }: { id: string; active: FireTab; activeTid?: string }) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const can = privileged || (me?.permissions ?? []).includes('readings:view');
  const [tpls, setTpls] = useState<Tpl[]>(cache[id] ?? []);

  useEffect(() => {
    if (!id || cache[id]) return;
    api.admin.listReadingTemplates(id)
      .then((ts) => {
        const fire = ts
          .filter((t) => t.active && t.attrs?.group === 'Fire Readings')
          .sort((a, b) => ((a.display_order ?? 0) - (b.display_order ?? 0)) || a.name.localeCompare(b.name))
          .map((t) => ({ tid: t.id, label: shortLabel(t.name) }));
        cache[id] = fire;
        setTpls(fire);
      })
      .catch(() => {});
  }, [id]);

  if (!can) return null;
  const go = (path: string, on: boolean) => { if (!on) router.replace(path as never); };

  const tabs: IconTabItem[] = [
    { key: 'dashboard', label: 'Dashboard', icon: 'shield', active: active === 'dashboard', onPress: () => go(`/society/${id}/fire`, active === 'dashboard') },
  ];
  for (const t of tpls) {
    const on = active === 'form' && activeTid === t.tid;
    tabs.push({ key: t.tid, label: t.label, icon: 'flame', active: on, onPress: () => go(`/society/${id}/fire/capture/${t.tid}`, on) });
  }
  tabs.push({ key: 'records', label: 'Records', icon: 'book', active: active === 'records', onPress: () => go(`/society/${id}/fire/records`, active === 'records') });
  return <IconTabBar tabs={tabs} />;
}
