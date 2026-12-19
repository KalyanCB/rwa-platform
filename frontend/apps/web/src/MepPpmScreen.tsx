import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { PpmAssetRow, PpmChecklistOut, PpmScopeOut, SocietyResponse } from '@rwa/api';

import { api } from './api';
import { Breadcrumb } from './Breadcrumb';
import { Button, Card, ErrorText } from './components';
import { MepTabs } from './MepTabs';
import { PpmCalendar } from './PpmCalendar';
import { PpmTasks } from './PpmTasks';
import { useAuthStore } from './store';
import { colors, radius, spacing } from './theme';

const SYSTEMS = ['Electrical', 'Fire & Safety', 'Plumbing', 'Mechanical', 'HVAC'];
const lvl = (ls: string[]) => ls.map((l) => (l[0] ?? '').toUpperCase()).join('·');

/** MEP · PPM — classify the asset register into equipment classes (the PPM scope). */
export function MepPpmScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const canManage = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee'
    || ['FM', 'AFM', 'CRM', 'MC'].includes(me?.role ?? '');

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [scope, setScope] = useState<PpmScopeOut | null>(null);
  const [view, setView] = useState<'scope' | 'calendar' | 'tasks'>('scope');
  const [open, setOpen] = useState<string | null>(null);       // expanded class key
  const [rows, setRows] = useState<Record<string, PpmAssetRow[]>>({});
  const [chk, setChk] = useState<Record<string, PpmChecklistOut>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    if (!id) return;
    api.admin.getSociety(id).then(setSociety).catch(() => {});
    api.admin.ppmScope(id).then(setScope).catch((e) => setErr(e instanceof Error ? e.message : 'Failed'));
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const autoClassify = async () => {
    if (!id) return;
    setBusy(true); setErr('');
    try {
      const r = await api.admin.ppmAutoClassify(id);
      await api.admin.ppmScope(id).then(setScope);
      setErr(r.applied ? `Auto-classified ${r.applied} assets.` : 'Nothing new to classify.');
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed'); }
    finally { setBusy(false); }
  };

  const toggle = async (key: string) => {
    if (open === key) { setOpen(null); return; }
    setOpen(key);
    if (!rows[key] && id) {
      const r = await api.admin.ppmReview(id, { cls: key, limit: 500 });
      setRows((m) => ({ ...m, [key]: r }));
    }
    if (!chk[key] && id) {
      api.admin.ppmChecklist(id, key).then((c) => setChk((m) => ({ ...m, [key]: c }))).catch(() => {});
    }
  };

  const reclass = async (assetId: string, key: string | null, fromKey: string) => {
    if (!id) return;
    await api.admin.setPpmClass(id, assetId, key);
    const r = await api.admin.ppmReview(id, { cls: fromKey, limit: 500 });
    setRows((m) => ({ ...m, [fromKey]: r }));
    api.admin.ppmScope(id).then(setScope).catch(() => {});
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'MEP', href: `/society/${id}/mep` }, { label: 'PPM' },
      ]} />
      {id && <MepTabs id={id} active="ppm" />}
      <Text style={styles.title}>MEP · PPM</Text>
      <Text style={styles.subtitle}>
        Planned Preventive Maintenance runs off your existing asset register — no re-entry. Each critical
        asset is tagged with an equipment class that carries its service schedule. Lights, furniture and
        meters stay out of scope.
      </Text>

      <View style={styles.toggle}>
        <Pressable onPress={() => setView('scope')} style={[styles.tgBtn, view === 'scope' && styles.tgOn]}>
          <Text style={[styles.tgTxt, view === 'scope' && styles.tgTxtOn]}>Scope</Text>
        </Pressable>
        <Pressable onPress={() => setView('calendar')} style={[styles.tgBtn, view === 'calendar' && styles.tgOn]}>
          <Text style={[styles.tgTxt, view === 'calendar' && styles.tgTxtOn]}>52-week calendar</Text>
        </Pressable>
        <Pressable onPress={() => setView('tasks')} style={[styles.tgBtn, view === 'tasks' && styles.tgOn]}>
          <Text style={[styles.tgTxt, view === 'tasks' && styles.tgTxtOn]}>Tasks</Text>
        </Pressable>
      </View>

      {view === 'tasks' ? (id ? <PpmTasks id={id} /> : null)
        : view === 'calendar' ? (id ? <PpmCalendar id={id} /> : null)
        : !scope ? <ActivityIndicator style={{ marginTop: spacing(3) }} /> : (
        <>
          <Card>
            <View style={styles.statRow}>
              <Stat n={scope.tagged} label="In PPM" tone="positive" />
              <Stat n={scope.suggested} label="Suggested" tone="warning" />
              <Stat n={scope.out_of_scope} label="Out of scope" tone="muted" />
              <Stat n={scope.total_assets} label="Total assets" tone="muted" />
            </View>
            {canManage && scope.suggested > 0 && (
              <Button title={busy ? 'Classifying…' : `Auto-classify ${scope.suggested} suggested`}
                onPress={autoClassify} loading={busy} />
            )}
            {!!err && <ErrorText>{err}</ErrorText>}
          </Card>

          {SYSTEMS.filter((sys) => scope.classes.some((c) => c.system === sys)).map((sys) => (
            <View key={sys} style={{ marginTop: spacing(1.5) }}>
              <Text style={styles.sysHead}>{sys}</Text>
              {scope.classes.filter((c) => c.system === sys).map((c) => {
                const total = c.tagged + c.suggested;
                const expanded = open === c.key;
                const list = rows[c.key];
                return (
                  <Card key={c.key} style={styles.classCard}>
                    <Pressable onPress={() => toggle(c.key)} style={styles.classRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.className}>
                          {c.label} {c.statutory && <Text style={styles.stat}>⚖ statutory</Text>}
                        </Text>
                        <Text style={styles.classMeta}>{lvl(c.levels)} · {c.responsibility} · {total} asset{total === 1 ? '' : 's'}</Text>
                      </View>
                      <View style={styles.badges}>
                        {c.tagged > 0 && <Text style={[styles.badge, styles.bTagged]}>{c.tagged} in</Text>}
                        {c.suggested > 0 && <Text style={[styles.badge, styles.bSugg]}>{c.suggested} ?</Text>}
                      </View>
                    </Pressable>
                    {expanded && chk[c.key] && (
                      <View style={styles.chkWrap}>
                        <Text style={styles.chkHead}>
                          PM CHECKLIST · {chk[c.key]!.name}{chk[c.key]!.is_default ? ' (generic)' : ''} · {chk[c.key]!.cadence}
                        </Text>
                        {chk[c.key]!.sections.map((sec) => (
                          <View key={sec.name} style={{ marginTop: spacing(0.5) }}>
                            <Text style={styles.chkSec}>{sec.name}</Text>
                            {sec.tasks.map((t, i) => <Text key={i} style={styles.chkTask}>•  {t}</Text>)}
                          </View>
                        ))}
                      </View>
                    )}
                    {expanded && (
                      <View style={styles.reviewWrap}>
                        {!list ? <ActivityIndicator /> : list.map((a) => (
                          <View key={a.id} style={styles.aRow}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.aName}>{a.name || a.identifier || '—'}</Text>
                              <Text style={styles.aMeta}>{[a.location, a.identifier, a.discipline].filter(Boolean).join(' · ')}</Text>
                            </View>
                            {a.ppm_class ? (
                              <Text style={[styles.pill, styles.pillOn]}>in PPM</Text>
                            ) : (
                              <Text style={[styles.pill, styles.pillSugg]}>suggested</Text>
                            )}
                            {canManage && (
                              <View style={styles.aActions}>
                                {!a.ppm_class && (
                                  <Pressable onPress={() => reclass(a.id, c.key, c.key)}><Text style={styles.actOn}>Confirm</Text></Pressable>
                                )}
                                <Pressable onPress={() => reclass(a.id, null, c.key)}><Text style={styles.actOff}>Remove</Text></Pressable>
                              </View>
                            )}
                          </View>
                        ))}
                      </View>
                    )}
                  </Card>
                );
              })}
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}

function Stat({ n, label, tone }: { n: number; label: string; tone: 'positive' | 'warning' | 'muted' }) {
  const c = tone === 'positive' ? colors.positive : tone === 'warning' ? colors.warning : colors.textMuted;
  return (
    <View style={styles.stat2}>
      <Text style={[styles.statN, { color: c }]}>{n}</Text>
      <Text style={styles.statL}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(2), paddingBottom: spacing(6), maxWidth: 820, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800', marginTop: spacing(1) },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginBottom: spacing(1.5), lineHeight: 19 },
  toggle: { flexDirection: 'row', gap: spacing(0.5), marginBottom: spacing(1.5), alignSelf: 'flex-start', backgroundColor: colors.panel, borderRadius: radius.md, padding: 3 },
  tgBtn: { paddingHorizontal: spacing(1.5), paddingVertical: spacing(0.75), borderRadius: radius.sm },
  tgOn: { backgroundColor: colors.accent },
  tgTxt: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  tgTxtOn: { color: '#0b0f14' },
  statRow: { flexDirection: 'row', gap: spacing(1), marginBottom: spacing(1.5) },
  stat2: { flex: 1, alignItems: 'center' },
  statN: { fontSize: 24, fontWeight: '800' },
  statL: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  sysHead: { color: colors.textSecondary, fontSize: 13, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: spacing(0.5) },
  classCard: { marginBottom: spacing(1), padding: spacing(1.5) },
  classRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  className: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  classMeta: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  stat: { color: colors.warning, fontSize: 11, fontWeight: '700' },
  badges: { flexDirection: 'row', gap: spacing(0.5) },
  badge: { fontSize: 12, fontWeight: '700', paddingHorizontal: spacing(1), paddingVertical: 3, borderRadius: radius.sm, overflow: 'hidden' },
  bTagged: { backgroundColor: 'rgba(52,199,89,0.15)', color: colors.positive },
  bSugg: { backgroundColor: 'rgba(255,179,0,0.15)', color: colors.warning },
  chkWrap: { marginTop: spacing(1), borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing(1), backgroundColor: 'rgba(255,255,255,0.02)', borderRadius: radius.sm, padding: spacing(1) },
  chkHead: { color: colors.accent, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  chkSec: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginBottom: 2 },
  chkTask: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  reviewWrap: { marginTop: spacing(1), borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing(1), gap: spacing(0.5) },
  aRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingVertical: spacing(0.75) },
  aName: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  aMeta: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
  pill: { fontSize: 10, fontWeight: '700', paddingHorizontal: spacing(0.75), paddingVertical: 2, borderRadius: radius.sm, overflow: 'hidden' },
  pillOn: { backgroundColor: 'rgba(52,199,89,0.15)', color: colors.positive },
  pillSugg: { backgroundColor: 'rgba(255,179,0,0.15)', color: colors.warning },
  aActions: { flexDirection: 'row', gap: spacing(1.25) },
  actOn: { color: colors.positive, fontSize: 12, fontWeight: '700' },
  actOff: { color: colors.negative, fontSize: 12, fontWeight: '700' },
});
