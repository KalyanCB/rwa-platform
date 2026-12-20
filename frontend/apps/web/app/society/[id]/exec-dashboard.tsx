import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';

import type { ExecDashboard, SocietyResponse } from '@rwa/api';

import { api } from '../../../src/api';
import { Card, ErrorText } from '../../../src/components';
import {
  DiscSummary, EleBody, FireBody, GasBody, StpBody, useExecDisciplines,
  eleHeadline, fireHeadline, gasHeadline, stpHeadline,
} from '../../../src/ExecDisciplineCards';
import { GlanceReport } from '../../../src/GlanceReport';
import { HourlyTrendChart } from '../../../src/HourlyTrendChart';
import { useAuthStore } from '../../../src/store';
import { colors, radius, spacing } from '../../../src/theme';

const HEALTH = {
  green: { c: colors.positive, label: 'Estate healthy' },
  amber: { c: colors.warning, label: 'Needs attention' },
  red: { c: colors.negative, label: 'Action required' },
} as const;
const BAND = { green: '#3dba7a', yellow: '#d4a017', orange: '#e08a2e', red: '#e05252' };
const SRC = { tanker: colors.warning, manjeera: colors.accent, borewell: colors.positive };
const kl = (v: number | null | undefined, d = 0) => (v == null ? '—' : `${Number(v).toLocaleString(undefined, { maximumFractionDigits: d })}`);

export default function ExecDashboardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const { width } = useWindowDimensions();
  const isPhone = width < 760;

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [d, setD] = useState<ExecDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'overview' | 'today' | 'yesterday' | 'week' | 'month'>('overview');

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.execDashboard(id)])
      .then(([s, dash]) => { setSociety(s); setD(dash); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const who = me?.role || me?.tier || '';
  const canManage = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const hasStaffing = (d?.soft_services?.staffing?.length ?? 0) > 0;
  const { ele, fire, stp, gas } = useExecDisciplines(id!);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={styles.greet}>{greet}{who ? `, ${who}` : ''}</Text>
          <Text style={styles.sub}>{society?.name ?? '…'} · executive view</Text>
        </View>
        <Pressable onPress={() => id && router.push(`/society/${id}`)} style={styles.consoleBtn}>
          <Text style={styles.consoleTx}>Console</Text>
        </Pressable>
      </View>

      <View style={styles.tabs}>
        {([['overview', 'Overview'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This Week'], ['month', 'This Month']] as const).map(([key, lbl]) => (
          <Pressable key={key} onPress={() => setTab(key)} style={[styles.tab, tab === key && styles.tabOn]}>
            <Text style={[styles.tabTx, tab === key && styles.tabTxOn]}>{lbl}</Text>
          </Pressable>
        ))}
      </View>

      <ErrorText>{error}</ErrorText>

      {tab !== 'overview' ? (
        <GlanceReport id={id!} period={tab} societyName={society?.name} />
      ) : loading || !d ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(5) }} />
      ) : (
        <>
          <HealthBand d={d} />
          {isPhone ? (
            <>
              <Collapsible title="Water" icon="💧" summary={<WaterSummary d={d} />}>
                <WaterFull d={d} id={id!} router={router} />
              </Collapsible>
              <Collapsible title="Action tracker" icon="✔" summary={<ActionsSummary d={d} />}>
                <ActionsFull d={d} id={id!} router={router} />
              </Collapsible>
              {hasStaffing && (
                <Collapsible title="Staff Deployment" icon="👷" summary={<DeploymentSummary d={d} />}>
                  <DeploymentFull d={d} id={id!} router={router} />
                </Collapsible>
              )}
              {hasStaffing && (
                <Collapsible title="Housekeeping" icon="🧹" summary={<StaffingSummary d={d} />}>
                  <StaffingFull d={d} id={id!} router={router} canManage={canManage} />
                </Collapsible>
              )}
              {ele && (
                <Collapsible title="Electricity" icon="⚡" summary={<DiscSummary status={ele.status} text={eleHeadline(ele)} />}>
                  <EleBody c={ele} />
                </Collapsible>
              )}
              {fire && (
                <Collapsible title="Fire" icon="🔥" summary={<DiscSummary status={fire.status} text={fireHeadline(fire)} />}>
                  <FireBody c={fire} />
                </Collapsible>
              )}
              {stp && (
                <Collapsible title="STP" icon="💧" summary={<DiscSummary status={stp.status} text={stpHeadline(stp)} />}>
                  <StpBody c={stp} />
                </Collapsible>
              )}
              {gas && (
                <Collapsible title="Gas" icon="🛢️" summary={<DiscSummary status={gas.status} text={gasHeadline(gas)} />}>
                  <GasBody c={gas} />
                </Collapsible>
              )}
            </>
          ) : (
            <View style={styles.grid}>
              <Card style={styles.col}><SectionHead title="Water" />
                <WaterSummary d={d} /><View style={styles.sep} /><WaterFull d={d} id={id!} router={router} />
              </Card>
              <Card style={styles.col}><SectionHead title="Action tracker" />
                <ActionsSummary d={d} /><View style={styles.sep} /><ActionsFull d={d} id={id!} router={router} />
              </Card>
              {hasStaffing && (
                <Card style={styles.col}><SectionHead title="Staff Deployment" />
                  <DeploymentSummary d={d} /><View style={styles.sep} /><DeploymentFull d={d} id={id!} router={router} />
                </Card>
              )}
              {hasStaffing && (
                <Card style={styles.col}><SectionHead title="Housekeeping" />
                  <StaffingSummary d={d} /><View style={styles.sep} /><StaffingFull d={d} id={id!} router={router} canManage={canManage} />
                </Card>
              )}
              {ele && (
                <Card style={styles.col}>
                  <View style={styles.discHead}><SectionHead title="Electricity" /><DiscSummary status={ele.status} text={ele.on_dg_now ? 'DG running' : 'On grid'} /></View>
                  <View style={styles.sep} /><EleBody c={ele} />
                </Card>
              )}
              {fire && (
                <Card style={styles.col}>
                  <View style={styles.discHead}><SectionHead title="Fire" /><DiscSummary status={fire.status} text={fire.status === 'ok' ? 'All clear' : 'Check'} /></View>
                  <View style={styles.sep} /><FireBody c={fire} />
                </Card>
              )}
              {stp && (
                <Card style={styles.col}>
                  <View style={styles.discHead}><SectionHead title="STP" /><DiscSummary status={stp.status} text={`${stp.shifts_logged}/${stp.shifts_total} shifts`} /></View>
                  <View style={styles.sep} /><StpBody c={stp} />
                </Card>
              )}
              {gas && (
                <Card style={styles.col}>
                  <View style={styles.discHead}><SectionHead title="Gas" /><DiscSummary status={gas.status} text={gas.reserve_empty ? 'Reserve empty' : 'Banked'} /></View>
                  <View style={styles.sep} /><GasBody c={gas} />
                </Card>
              )}
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

function HealthBand({ d }: { d: ExecDashboard }) {
  const h = HEALTH[d.health];
  return (
    <View style={[styles.healthBand, { borderColor: h.c }]}>
      <View style={styles.healthHead}>
        <View style={[styles.dot, { backgroundColor: h.c }]} />
        <Text style={[styles.healthLabel, { color: h.c }]}>{h.label}</Text>
      </View>
      <View style={styles.reasons}>
        {(d.health_reasons ?? []).map((r, i) => <Text key={i} style={styles.reason}>· {r}</Text>)}
      </View>
    </View>
  );
}

function SectionHead({ title }: { title: string }) {
  return <Text style={styles.secHead}>{title}</Text>;
}

function Collapsible({ title, icon, summary, children }: {
  title: string; icon: string; summary: React.ReactNode; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Card style={styles.collapse}>
      <Pressable onPress={() => setOpen((o) => !o)} style={styles.collapseHead}>
        <Text style={styles.collapseTitle}>{icon}  {title}</Text>
        <Text style={styles.chevron}>{open ? '▴ Less' : '▾ Expand'}</Text>
      </Pressable>
      {summary}
      {open && <><View style={styles.sep} />{children}</>}
    </Card>
  );
}

function Stat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statVal}>{value}{unit ? <Text style={styles.statUnit}> {unit}</Text> : null}</Text>
    </View>
  );
}

function WaterSummary({ d }: { d: ExecDashboard }) {
  const w = d.water;
  return (
    <View style={styles.statRow}>
      <Stat label="Today used" value={kl(w.today_consumption_kl)} unit="KL" />
      <Stat label={`Main stock${w.main_pct != null ? ` (${w.main_pct}%)` : ''}`} value={kl(w.main_stock_kl)} unit="KL" />
      <Stat label="Days cover" value={w.days_of_cover == null ? '—' : String(w.days_of_cover)} unit="d" />
    </View>
  );
}

function WaterFull({ d, id, router }: { d: ExecDashboard; id: string; router: ReturnType<typeof useRouter> }) {
  const w = d.water;
  const trend = w.trend ?? []; const maxT = Math.max(1, ...trend.map((t) => t.consumption_kl));
  return (
    <View>
      <Text style={styles.line}>Received today: <Text style={styles.strong}>{kl(w.received_total)} KL</Text> · tanker {kl(w.received_tanker)} · manjeera {kl(w.received_manjeera)} · borewell {kl(w.received_borewell)}</Text>
      {w.tanker_count > 0 && (
        <Text style={styles.line}>{w.tanker_count} tanker{w.tanker_count === 1 ? '' : 's'}{w.quality ? ` · TDS ${kl(w.quality.tds_min)}–${kl(w.quality.tds_max)} · pH ${w.quality.ph_min}–${w.quality.ph_max}` : ''}</Text>
      )}
      {w.today_provisional && <Text style={styles.warn}>⚠ {w.round_missing ? "Today's 6:30 round not logged" : 'Reading still provisional'}</Text>}

      <Text style={styles.miniHead}>Last {trend.length} days (KL/day)</Text>
      <View style={styles.trend}>
        {trend.map((t, i) => (
          <View key={i} style={styles.trendCol}>
            <View style={[styles.trendBar, { height: Math.max(4, (t.consumption_kl / maxT) * 46), backgroundColor: i === trend.length - 1 ? colors.accent : '#85B7EB' }]} />
            <Text style={styles.trendLbl}>{t.day.slice(8)}</Text>
          </View>
        ))}
      </View>

      {w.hourly && (
        <>
          <Text style={styles.miniHead}>Hourly consumption · last 24 h (peak {kl(w.hourly.peak_kl)} KL)</Text>
          <HourlyTrendChart hours={w.hourly.hours} peak={w.hourly.peak_kl} height={88} />
        </>
      )}

      <Text style={styles.miniHead}>Stock by service</Text>
      {(w.stock_by_service ?? []).map((s) => {
        const pct = s.capacity_kl ? Math.min(100, Math.round((s.current_kl / s.capacity_kl) * 100)) : 0;
        return (
          <View key={s.service} style={styles.svcRow}>
            <Text style={styles.svcName}>{s.service}</Text>
            <View style={styles.svcBarWrap}><View style={[styles.svcBar, { width: `${pct}%` }]} /></View>
            <Text style={styles.svcVal}>{kl(s.current_kl)}/{kl(s.capacity_kl)}</Text>
          </View>
        );
      })}
      <Pressable onPress={() => router.push(`/society/${id}/water/dashboard`)}><Text style={styles.openLink}>Open Water dashboard →</Text></Pressable>
    </View>
  );
}

function ActionsSummary({ d }: { d: ExecDashboard }) {
  const a = d.actions;
  return (
    <View style={styles.statRow}>
      <Stat label="Open" value={String(a.open_total)} />
      <Stat label="Awaiting MC" value={String(a.awaiting_mc)} />
      <Stat label="Completed" value={String(a.completed_total)} />
    </View>
  );
}

function ActionsFull({ d, id, router }: { d: ExecDashboard; id: string; router: ReturnType<typeof useRouter> }) {
  const a = d.actions;
  const bandsTotal = Math.max(1, a.age_bands.green + a.age_bands.yellow + a.age_bands.orange + a.age_bands.red);
  return (
    <View>
      <View style={styles.countsRow}>
        <CountPill n={a.not_started} label="Not started" />
        <CountPill n={a.in_progress} label="In progress" />
        <CountPill n={a.awaiting_mc} label="Awaiting MC" warn />
        <CountPill n={a.completed_total} label="Completed" />
      </View>

      <Text style={styles.miniHead}>Open items by age</Text>
      <View style={styles.ageBar}>
        {(['green', 'yellow', 'orange', 'red'] as const).map((k) => a.age_bands[k] > 0 && (
          <View key={k} style={{ width: `${(a.age_bands[k] / bandsTotal) * 100}%`, backgroundColor: BAND[k] }} />
        ))}
      </View>
      <Text style={styles.ageLegend}>≤2d {a.age_bands.green} · 3–4d {a.age_bands.yellow} · 5–7d {a.age_bands.orange} · &gt;7d {a.age_bands.red}</Text>

      <Text style={styles.miniHead}>Awaiting MC approval</Text>
      {(a.awaiting_mc_items ?? []).length === 0 ? <Text style={styles.muted}>None</Text> :
        (a.awaiting_mc_items ?? []).map((it) => (
          <Text key={it.id} style={styles.listItem} numberOfLines={1}>· {it.title} <Text style={styles.age}>{it.days}d</Text></Text>
        ))}

      <Text style={styles.miniHead}>Recently completed</Text>
      {(a.recent_completed ?? []).length === 0 ? <Text style={styles.muted}>None</Text> :
        (a.recent_completed ?? []).map((it) => (
          <Text key={it.id} style={styles.listItem} numberOfLines={1}>✓ {it.title}</Text>
        ))}
      <Pressable onPress={() => router.push(`/society/${id}/action-tracker`)}><Text style={styles.openLink}>Open Action Board →</Text></Pressable>
    </View>
  );
}

function StaffingSummary({ d }: { d: ExecDashboard }) {
  const ss = d.soft_services; if (!ss) return null;
  const hk = ss.staffing.find((s) => s.department === 'HK');
  if (!hk) return null;
  return (
    <View style={styles.statRow}>
      <Stat label="Agreed" value={String(hk.agreed_total)} />
      <Stat label="On duty" value={hk.has_data ? String(hk.present ?? 0) : '—'} />
      <Stat label="Short" value={hk.has_data ? String(hk.short) : 'no sheet'} />
    </View>
  );
}

function StaffingFull({ d, id, router, canManage }: {
  d: ExecDashboard; id: string; router: ReturnType<typeof useRouter>; canManage: boolean;
}) {
  const ss = d.soft_services; if (!ss) return null;
  return (
    <View>
      {ss.staffing.filter((s) => s.department === 'HK').map((s) => {
        const roles = Object.entries(s.roster).map(([k, v]) => `${v} ${k}`).join(' · ');
        const pct = s.has_data && s.agreed_total ? Math.min(100, Math.round(((s.present ?? 0) / s.agreed_total) * 100)) : 0;
        const barC = s.short === 0 ? colors.positive : (s.agreed_total && s.short / s.agreed_total >= 0.1 ? colors.negative : colors.warning);
        return (
          <View key={s.department} style={styles.deptRow}>
            <View style={styles.deptTop}>
              <Text style={styles.deptName}>Staff</Text>
              {s.tracked ? (
                s.has_data ? (
                  <Text style={[styles.deptCount, s.short > 0 && { color: barC }]}>
                    {s.present}/{s.agreed_total}{s.short > 0 ? ` · ${s.short} short` : ' ✓'}
                  </Text>
                ) : <Text style={styles.deptPend}>No sheet yet · agreed {s.agreed_total}</Text>
              ) : <Text style={styles.deptRef}>Reference · {s.agreed_total}</Text>}
            </View>
            {s.tracked && s.has_data && s.agreed_total > 0 && (
              <View style={styles.deptBarWrap}><View style={[styles.deptBar, { width: `${pct}%`, backgroundColor: barC }]} /></View>
            )}
            {roles ? <Text style={styles.deptRoles}>{roles}
              {s.present_male != null ? `  ·  on duty ${s.present_male}M/${s.present_female}F` : ''}</Text> : null}
            {s.shifts.length > 0 && (
              <View style={styles.shiftChips}>
                {s.shifts.map((sh) => {
                  const c = !sh.has_data ? colors.textMuted
                    : sh.short === 0 ? colors.positive
                    : (sh.agreed && sh.short / sh.agreed >= 0.1 ? colors.negative : colors.warning);
                  return (
                    <View key={sh.shift} style={[styles.shiftChip, { borderColor: c }]}>
                      <Text style={[styles.shiftChipTx, { color: c }]}>
                        {sh.shift} {sh.has_data ? `${sh.present}/${sh.agreed}` : `–/${sh.agreed}`}
                        {sh.has_data && sh.short > 0 ? ` −${sh.short}` : ''}
                      </Text>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
      {ss.hk && (
        <>
          {/* Today's plan */}
          <View style={styles.hkBlock}>
            <View style={styles.hkRow}>
              <Text style={styles.deptName}>Today's plan</Text>
              <Text style={[styles.hkVal, { color: ss.hk.plan.frozen ? colors.positive : colors.warning }]}>
                {ss.hk.plan.frozen ? '🔒 Frozen' : 'Draft'}
              </Text>
            </View>
            <Text style={styles.deptRoles}>
              {ss.hk.plan.planned}/{ss.hk.plan.total} planned · {ss.hk.plan.daily} daily · {ss.hk.plan.weekly} weekly · {ss.hk.plan.monthly} monthly
            </Text>
          </View>
          {/* Coverage so far */}
          <View style={styles.hkBlock}>
            <View style={styles.hkRow}>
              <Text style={styles.deptName}>Coverage</Text>
              <Text style={styles.hkVal}>{ss.hk.coverage.covered}/{ss.hk.coverage.spots_total}</Text>
            </View>
            <View style={styles.deptBarWrap}>
              <View style={[styles.deptBar, {
                width: `${ss.hk.coverage.spots_total ? Math.min(100, Math.round((ss.hk.coverage.covered / ss.hk.coverage.spots_total) * 100)) : 0}%`,
                backgroundColor: ss.hk.coverage.spots_total && ss.hk.coverage.covered >= ss.hk.coverage.spots_total ? colors.positive : colors.accent,
              }]} />
            </View>
            <Text style={styles.deptRoles}>
              {ss.hk.coverage.rounds_done} rounds · {ss.hk.coverage.confirmed} confirmed · {ss.hk.coverage.towers_signed}/{ss.hk.coverage.towers_total} towers signed off
              {ss.hk.coverage.pending_signoff > 0 ? ` · ${ss.hk.coverage.pending_signoff} awaiting sign-off` : ''}
            </Text>
            {ss.hk.open_fixes > 0 && (
              <Pressable onPress={() => router.push(`/society/${id}/softservices/fixes`)}>
                <Text style={styles.hkFix}>🛠 {ss.hk.open_fixes} open fix{ss.hk.open_fixes > 1 ? 'es' : ''} — view</Text>
              </Pressable>
            )}
          </View>
        </>
      )}
      <Pressable onPress={() => router.push(`/society/${id}/softservices`)}><Text style={styles.openLink}>Open Housekeeping →</Text></Pressable>
      {canManage
        ? <Pressable onPress={() => router.push(`/society/${id}/config/service-contracts`)}><Text style={styles.openLink}>Manage service contracts →</Text></Pressable>
        : null}
    </View>
  );
}

function DeploymentSummary({ d }: { d: ExecDashboard }) {
  const ss = d.soft_services; if (!ss) return null;
  const tracked = ss.staffing.filter((s) => s.tracked);
  const agreed = tracked.reduce((a, s) => a + s.agreed_total, 0);
  const anyData = tracked.some((s) => s.has_data);
  const present = anyData ? tracked.reduce((a, s) => a + (s.present ?? 0), 0) : null;
  const short = tracked.reduce((a, s) => a + (s.has_data ? s.short : 0), 0);
  return (
    <View style={styles.statRow}>
      <Stat label="Agreed" value={String(agreed)} />
      <Stat label="On duty" value={present == null ? '—' : String(present)} />
      <Stat label="Short" value={present == null ? 'no sheets' : String(short)} />
    </View>
  );
}

function DeploymentFull({ d, id, router }: { d: ExecDashboard; id: string; router: ReturnType<typeof useRouter> }) {
  const ss = d.soft_services; if (!ss) return null;
  return (
    <View>
      {ss.staffing.map((s) => {
        const pct = s.has_data && s.agreed_total ? Math.min(100, Math.round(((s.present ?? 0) / s.agreed_total) * 100)) : 0;
        const barC = s.short === 0 ? colors.positive : (s.agreed_total && s.short / s.agreed_total >= 0.1 ? colors.negative : colors.warning);
        return (
          <View key={s.department} style={styles.deptRow}>
            <View style={styles.deptTop}>
              <Text style={styles.deptName}>{s.label}</Text>
              {s.tracked ? (
                s.has_data ? (
                  <Text style={[styles.deptCount, s.short > 0 && { color: barC }]}>
                    {s.present}/{s.agreed_total}{s.short > 0 ? ` · ${s.short} short` : ' ✓'}
                  </Text>
                ) : <Text style={styles.deptPend}>No sheet yet · agreed {s.agreed_total}</Text>
              ) : <Text style={styles.deptRef}>Reference · {s.agreed_total}</Text>}
            </View>
            {s.tracked && s.has_data && s.agreed_total > 0 && (
              <View style={styles.deptBarWrap}><View style={[styles.deptBar, { width: `${pct}%`, backgroundColor: barC }]} /></View>
            )}
            {s.shifts.length > 0 && (
              <View style={styles.shiftChips}>
                {s.shifts.map((sh) => {
                  const c = !sh.has_data ? colors.textMuted
                    : sh.short === 0 ? colors.positive
                    : (sh.agreed && sh.short / sh.agreed >= 0.1 ? colors.negative : colors.warning);
                  const exp = Object.entries(sh.roster || {}).map(([k, v]) => `${v} ${k}`).join(' · ');
                  return (
                    <View key={sh.shift} style={[styles.shiftChip, { borderColor: c }]}>
                      <Text style={[styles.shiftChipTx, { color: c }]}>
                        {sh.shift} {sh.has_data ? `${sh.present}/${sh.agreed}` : `–/${sh.agreed}`}
                        {sh.has_data && sh.short > 0 ? ` −${sh.short}` : ''}
                      </Text>
                      {exp ? <Text style={styles.shiftChipExp}>{exp}</Text> : null}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
      <Pressable onPress={() => router.push(`/society/${id}/softservices`)}><Text style={styles.openLink}>Open deployment sheets →</Text></Pressable>
    </View>
  );
}

function CountPill({ n, label, warn }: { n: number; label: string; warn?: boolean }) {
  return (
    <View style={[styles.pill, warn && n > 0 && styles.pillWarn]}>
      <Text style={[styles.pillN, warn && n > 0 && { color: colors.warning }]}>{n}</Text>
      <Text style={styles.pillL}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1040, width: '100%', alignSelf: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing(2) },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75), marginBottom: spacing(1.5) },
  tab: { paddingVertical: spacing(0.75), paddingHorizontal: spacing(1.5), borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  tabOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  tabTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  tabTxOn: { color: '#fff', fontWeight: '700' },
  greet: { color: colors.textPrimary, fontSize: 22, fontWeight: '700' },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: 2, textTransform: 'capitalize' },
  consoleBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: spacing(1.5), paddingVertical: spacing(0.75) },
  consoleTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  healthBand: { borderWidth: 1, borderRadius: 12, padding: spacing(1.75), marginBottom: spacing(2) },
  healthHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  dot: { width: 10, height: 10, borderRadius: 5 },
  healthLabel: { fontSize: 15, fontWeight: '800' },
  reasons: { marginTop: spacing(0.75), gap: 2 },
  reason: { color: colors.textSecondary, fontSize: 13 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2) },
  col: { flexGrow: 1, flexBasis: 300, minWidth: 280, padding: spacing(2) },
  discHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(1) },
  secHead: { color: colors.textPrimary, fontSize: 16, fontWeight: '800', marginBottom: spacing(1) },
  sep: { height: 1, backgroundColor: colors.border, marginVertical: spacing(1.5) },
  collapse: { padding: spacing(2), marginBottom: spacing(1.5) },
  collapseHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing(1.25) },
  collapseTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  chevron: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  statRow: { flexDirection: 'row', gap: spacing(1) },
  stat: { flex: 1, backgroundColor: colors.panelElevated, borderRadius: radius.sm, padding: spacing(1.25) },
  statLabel: { color: colors.textSecondary, fontSize: 11 },
  statVal: { color: colors.textPrimary, fontSize: 20, fontWeight: '700', marginTop: 2 },
  statUnit: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  line: { color: colors.textSecondary, fontSize: 13, marginBottom: spacing(0.5) },
  strong: { color: colors.textPrimary, fontWeight: '700' },
  warn: { color: colors.warning, fontSize: 12, marginTop: spacing(0.5) },
  miniHead: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4, marginTop: spacing(1.5), marginBottom: spacing(0.75) },
  trend: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing(0.75), height: 60 },
  trendCol: { flex: 1, alignItems: 'center' },
  trendBar: { width: '70%', borderRadius: 3 },
  trendLbl: { color: colors.textMuted, fontSize: 9, marginTop: 2 },
  svcRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(0.75) },
  svcName: { color: colors.textSecondary, fontSize: 12, width: 78, textTransform: 'capitalize' },
  svcBarWrap: { flex: 1, height: 8, backgroundColor: colors.panelElevated, borderRadius: 4, overflow: 'hidden' },
  svcBar: { height: 8, backgroundColor: colors.accent, borderRadius: 4 },
  svcVal: { color: colors.textSecondary, fontSize: 11, width: 86, textAlign: 'right' },
  openLink: { color: colors.accent, fontSize: 13, fontWeight: '700', marginTop: spacing(1.5) },
  countsRow: { flexDirection: 'row', gap: spacing(0.75) },
  pill: { flex: 1, backgroundColor: colors.panelElevated, borderRadius: radius.sm, padding: spacing(1), alignItems: 'center' },
  pillWarn: { backgroundColor: 'rgba(212,160,23,0.15)' },
  pillN: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  pillL: { color: colors.textSecondary, fontSize: 10, marginTop: 2, textAlign: 'center' },
  ageBar: { flexDirection: 'row', height: 16, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.panelElevated },
  ageLegend: { color: colors.textSecondary, fontSize: 11, marginTop: spacing(0.5) },
  listItem: { color: colors.textPrimary, fontSize: 13, marginBottom: 3 },
  age: { color: colors.textMuted, fontSize: 11 },
  muted: { color: colors.textMuted, fontSize: 13 },
  deptRow: { marginBottom: spacing(1.25) },
  hkBlock: { marginTop: spacing(1), paddingTop: spacing(1), borderTopWidth: 1, borderTopColor: colors.panelElevated },
  hkRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing(1) },
  hkVal: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  hkFix: { color: colors.warning, fontSize: 12, fontWeight: '700', marginTop: 4 },
  deptTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing(1) },
  deptName: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  deptCount: { color: colors.positive, fontSize: 13, fontWeight: '700' },
  deptPend: { color: colors.warning, fontSize: 12, fontWeight: '600' },
  deptRef: { color: colors.textMuted, fontSize: 12 },
  deptBarWrap: { height: 7, backgroundColor: colors.panelElevated, borderRadius: 4, overflow: 'hidden', marginTop: spacing(0.5) },
  deptBar: { height: 7, borderRadius: 4 },
  deptRoles: { color: colors.textSecondary, fontSize: 11.5, marginTop: 3 },
  shiftChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 5 },
  shiftChip: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, alignItems: 'flex-start' },
  shiftChipTx: { fontSize: 11, fontWeight: '700' },
  shiftChipExp: { fontSize: 10, color: colors.textMuted, marginTop: 1 },
});
