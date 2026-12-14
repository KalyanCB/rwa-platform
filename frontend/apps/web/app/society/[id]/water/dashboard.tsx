import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import type { ConsumptionDayOut, SocietyResponse, StockSummary, WaterDashboardOut } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';
import { useAuthStore } from '../../../../src/store';

const SERVICE_LABEL: Record<string, string> = {
  municipal: 'Municipal', raw: 'Raw', treated: 'Treated', fire: 'Fire', emergency: 'Emergency',
};
const SERVICE_COLOR: Record<string, string> = {
  municipal: colors.accent, raw: '#6aa9d8', treated: colors.positive,
  fire: colors.negative, emergency: colors.warning,
};
const num = (x: string | number | null | undefined) => (x == null ? null : Number(x));
const kl = (x: string | number | null | undefined, dp = 0) => {
  const n = num(x);
  return n == null ? '—' : `${n.toLocaleString(undefined, { maximumFractionDigits: dp })} KL`;
};
const dayLabel = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const fmtTs = (iso?: string | null) =>
  (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : null);

// Lightweight bar chart (no svg dep): bars + optional dashed average line.
// axis 'each' = a label per bar (sparse datasets); 'ends' = first & last only (dense).
function BarChart({ data, avg, color, height = 128, dp = 0, axis = 'each' }: {
  data: { label: string; value: number | null }[]; avg?: number | null;
  color: string; height?: number; dp?: number; axis?: 'each' | 'ends';
}) {
  const [hover, setHover] = useState<number | null>(null);
  const vals = data.map((d) => d.value ?? 0);
  const max = Math.max(1, ...vals, avg ?? 0) * 1.18;
  const showAll = data.length <= 14;   // sparse charts always label; dense ones show on hover
  const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: dp });
  return (
    <View>
      <View style={[styles.chartArea, { height }]}>
        {avg != null && max > 0 && (
          <View style={[styles.avgLine, { bottom: (avg / max) * height }]} pointerEvents="none">
            <Text style={styles.avgLabel}>avg {avg.toLocaleString(undefined, { maximumFractionDigits: dp })}</Text>
          </View>
        )}
        {data.map((d, i) => {
          const bh = d.value == null ? 0 : Math.max(2, (d.value / max) * height);
          const on = hover === i;
          return (
            <Pressable key={i} style={styles.barCol}
              onHoverIn={() => setHover(i)} onHoverOut={() => setHover((h) => (h === i ? null : h))}>
              {(showAll || on) && d.value != null && (
                <View style={[styles.barValWrap, { bottom: bh + 2, zIndex: on ? 6 : 3 }]} pointerEvents="none">
                  <Text style={[styles.barVal, on && styles.barValOn]} numberOfLines={1}>{fmt(d.value)}</Text>
                </View>
              )}
              <View style={{
                width: axis === 'each' ? '68%' : '80%', height: bh,
                backgroundColor: d.value == null ? colors.border : color, opacity: on ? 0.82 : 1,
                borderTopLeftRadius: 3, borderTopRightRadius: 3,
              }} />
            </Pressable>
          );
        })}
      </View>
      {axis === 'each' ? (
        <View style={styles.chartAxis}>
          {data.map((d, i) => (<Text key={i} style={styles.axisLabel} numberOfLines={1}>{d.label}</Text>))}
        </View>
      ) : (
        <View style={styles.chartEnds}>
          <Text style={styles.axisEnd}>{data[0]?.label ?? ''}</Text>
          <Text style={styles.axisEnd}>{data[data.length - 1]?.label ?? ''}</Text>
        </View>
      )}
    </View>
  );
}

// Received water by source, stacked. Order top→bottom: Tanker, Borewell, Manjeera.
const RECV_SRC: { key: 'manjeera' | 'borewell' | 'tanker'; label: string; color: string }[] = [
  { key: 'tanker', label: 'Tanker', color: colors.warning },
  { key: 'borewell', label: 'Borewell', color: colors.positive },
  { key: 'manjeera', label: 'Manjeera', color: colors.accent },
];

function StackedBarChart({ data, height = 140 }: {
  data: { label: string; manjeera: number; borewell: number; tanker: number }[]; height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const totals = data.map((d) => d.manjeera + d.borewell + d.tanker);
  const max = Math.max(1, ...totals) * 1.2;
  const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });
  return (
    <View>
      <View style={[styles.chartArea, { height }]}>
        {data.map((d, i) => {
          const total = totals[i] ?? 0;
          const bh = (total / max) * height;
          const on = hover === i;
          return (
            <Pressable key={i} style={styles.barCol}
              onHoverIn={() => setHover(i)} onHoverOut={() => setHover((h) => (h === i ? null : h))}>
              {total > 0 && (
                <View style={[styles.barValWrap, { bottom: bh + 2, zIndex: on ? 6 : 3 }]} pointerEvents="none">
                  <Text style={[styles.barVal, on && styles.barValOn]} numberOfLines={1}>{fmt(total)}</Text>
                </View>
              )}
              {on && (
                <View style={[styles.tipBox, { bottom: bh + 18 }]} pointerEvents="none">
                  {[...RECV_SRC].reverse().filter((s) => d[s.key] > 0).map((s) => (
                    <Text key={s.key} style={styles.tipLine}>
                      <Text style={{ color: s.color }}>■ </Text>{s.label} {fmt(d[s.key])}
                    </Text>
                  ))}
                </View>
              )}
              <View style={{ width: '62%', height: bh, justifyContent: 'flex-end', opacity: on ? 0.82 : 1 }}>
                {RECV_SRC.map((s, si) => {
                  const v = d[s.key];
                  if (!v || v <= 0) return null;
                  return <View key={s.key} style={{
                    height: (v / max) * height, backgroundColor: s.color,
                    borderTopLeftRadius: si === 0 ? 3 : 0, borderTopRightRadius: si === 0 ? 3 : 0,
                  }} />;
                })}
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.chartAxis}>
        {data.map((d, i) => (<Text key={i} style={styles.axisLabel} numberOfLines={1}>{d.label}</Text>))}
      </View>
      <View style={styles.legendRow}>
        {[...RECV_SRC].reverse().map((s) => (
          <View key={s.key} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: s.color }]} />
            <Text style={styles.legendText}>{s.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <Card style={styles.chartCard}>
      <Text style={styles.chartTitle}>{title}</Text>
      {subtitle ? <Text style={styles.chartSub}>{subtitle}</Text> : null}
      <View style={{ marginTop: spacing(2) }}>{children}</View>
    </Card>
  );
}

// A simple tank: an outlined body with a fill rising from the bottom to level_pct.
function TankGauge({ name, currentKl, capacityKl, pct, color = colors.accent }: {
  name: string | null; currentKl: string | null; capacityKl: string | null; pct: number | null; color?: string;
}) {
  const fill = pct == null ? 0 : Math.max(0, Math.min(100, pct));
  const cur = num(currentKl);
  const low = fill > 0 && fill < 20;
  return (
    <View style={styles.tank}>
      <View style={styles.tankBody}>
        <View style={[styles.tankFill, { height: `${fill}%`, backgroundColor: low ? colors.warning : color }]} />
        <View style={styles.tankOverlay}>
          <Text style={styles.tankKl}>{cur == null ? '—' : cur.toLocaleString(undefined, { maximumFractionDigits: 1 })}</Text>
          <Text style={styles.tankUnit}>KL</Text>
        </View>
      </View>
      <Text style={styles.tankName} numberOfLines={2}>{name ?? '—'}</Text>
      <Text style={styles.tankCap}>
        {pct == null ? (capacityKl ? 'no reading' : 'no capacity') : `${Math.round(fill)}% · ${num(capacityKl)?.toLocaleString() ?? '—'} cap`}
      </Text>
    </View>
  );
}

function TotalCard({ label, cur, cap, color }: { label: string; cur: string; cap: string; color: string }) {
  const c = num(cur) ?? 0, cp = num(cap) ?? 0;
  const pct = cp > 0 ? Math.min(100, (c / cp) * 100) : 0;
  return (
    <Card style={styles.totalCard}>
      <Text style={[styles.totalLabel, { color }]}>{label}</Text>
      <Text style={styles.totalKl}>{c.toLocaleString(undefined, { maximumFractionDigits: 0 })}<Text style={styles.totalUnit}> KL</Text></Text>
      <View style={styles.totalBarTrack}><View style={[styles.totalBarFill, { width: `${pct}%`, backgroundColor: color }]} /></View>
      <Text style={styles.totalCap}>of {cp.toLocaleString()} KL · {Math.round(pct)}%</Text>
    </Card>
  );
}

export default function WaterDashboardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [data, setData] = useState<WaterDashboardOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const { width } = useWindowDimensions();
  const isPhone = width < 640;
  // AFM and above (AFM, FM, Committee, App Admin) may close/finalize a day.
  const canClose = me?.kind === 'platform_admin' || me?.tier === 'committee'
    || me?.role === 'AFM' || me?.role === 'FM';

  const load = useCallback(() => {
    if (!id) return () => {};
    let active = true;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.getWaterDashboard(id, 15)])
      .then(([soc, d]) => { if (active) { setSociety(soc); setData(d); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id]);

  useFocusEffect(load);

  const closeYesterday = async () => {
    if (!id) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const r = await api.admin.closeWaterDay(id);
      setNotice(
        r.closed.complete
          ? `Closed ${dayLabel(r.closed.day)} — ${kl(r.closed.consumption_kl, 0)} used. Weekly & monthly updated.`
          : `${dayLabel(r.closed.day)} saved as partial — a 6:30 reading was missing at one end.`,
      );
      load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Close failed'); }
    finally { setBusy(false); }
  };

  const stock: StockSummary | undefined = data?.stock;
  const rows = data?.consumption ?? [];
  const latestComplete: ConsumptionDayOut | undefined = rows.find((r) => r.complete);
  const avgDaily = num(data?.avg_daily_kl);
  const today = data?.today_live ?? null;
  // charts: daily (chronological), weekly, monthly
  const dailyChart = [...rows].reverse().map((r) => ({
    label: dayLabel(r.day),
    value: r.complete ? num(r.consumption_kl) : null,
  }));
  // weekly: label by week-start day number (keeps 12 labels legible on phones); monthly: month name
  const weeklyChart = (data?.weekly ?? []).map((p) => ({ label: (p.label.split(' ')[0] ?? p.label), value: num(p.avg_daily_kl) }));
  const monthlyChart = (data?.monthly ?? []).map((p) => ({ label: p.label, value: num(p.avg_daily_kl) }));
  // received water, stacked by source — weekly (last 4) and monthly (12)
  const recvRow = (p: { label: string; recv_manjeera: string; recv_borewell: string; recv_tanker: string }) => ({
    label: p.label, manjeera: num(p.recv_manjeera) ?? 0, borewell: num(p.recv_borewell) ?? 0, tanker: num(p.recv_tanker) ?? 0,
  });
  const weeklyRecv = (data?.weekly ?? []).slice(-4).map(recvRow);
  const monthlyRecv = (data?.monthly ?? []).map(recvRow);

  // Main tanks (municipal + raw + treated + emergency) shown together in one row; Fire separate.
  const svc = (s: string) => stock?.services.find((x) => x.service === s);
  const MAIN_ROW = ['municipal', 'raw', 'treated', 'emergency'];
  const mainTanks = stock ? MAIN_ROW.flatMap((s) => svc(s)?.tanks ?? []) : [];
  const fire = svc('fire');
  // Emergency (E1) is now part of main_total_kl on the server — use it directly.
  const mainRowCur = num(stock?.main_total_kl) ?? 0;
  const mainRowCap = num(stock?.main_capacity_kl) ?? 0;
  const mainBreakdown = MAIN_ROW
    .map((s) => { const v = svc(s); return v ? `${SERVICE_LABEL[s]} ${Math.round(num(v.current_kl) ?? 0)}` : null; })
    .filter(Boolean).join('   ·   ');

  return (
    <ScrollView contentContainerStyle={[styles.container, isPhone && { padding: spacing(2) }]}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Water', href: `/society/${id}/water` }, { label: 'Dashboard' },
      ]} />
      <View style={[styles.titleRow, isPhone && { flexDirection: 'column', alignItems: 'stretch', gap: spacing(1.5) }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Water Dashboard</Text>
          <Text style={styles.subtitle}>
            Current stock{stock?.as_of ? ` · as of ${new Date(stock.as_of).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
          </Text>
        </View>
        {canClose && <Button title={busy ? 'Closing…' : 'Close Yesterday'} onPress={closeYesterday} disabled={busy} variant="ghost" />}
      </View>
      <ErrorText>{error}</ErrorText>
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}

      {loading || !stock ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <>
          {/* headline totals */}
          <View style={styles.totalsRow}>
            <TotalCard label="Main tanks" cur={stock.main_total_kl} cap={stock.main_capacity_kl} color={colors.accent} />
            <TotalCard label="Fire tanks" cur={stock.fire_total_kl} cap={stock.fire_capacity_kl} color={colors.negative} />
            <TotalCard label="All storage" cur={stock.grand_total_kl} cap={stock.grand_capacity_kl} color={colors.positive} />
          </View>

          {/* Live running consumption for the current (open) water-day — Main tanks only */}
          {today && (() => {
            const provisional = !today.opening_fresh || !today.current_complete;
            return (
              <Card style={[styles.liveCard, provisional && styles.liveCardProv]}>
                <View style={styles.liveHead}>
                  <Text style={styles.liveLabel}>Today so far · consumption · Main tanks</Text>
                  <View style={[styles.liveBadge, provisional && styles.liveBadgeProv]}>
                    <Text style={styles.liveBadgeTx}>{provisional ? 'PROVISIONAL' : 'LIVE'}</Text>
                  </View>
                </View>
                <Text style={[styles.heroBig, provisional && { color: colors.textSecondary }]}>{kl(today.consumption_kl, 1)}</Text>
                <Text style={styles.heroEq}>
                  opening {kl(today.opening_kl, 0)} + received {kl(today.inflow_total, 0)} − current {kl(today.current_kl, 0)}
                </Text>
                <Text style={styles.liveSub}>
                  day open {fmtTs(today.t0)}{today.as_of ? ` · current reading ${fmtTs(today.as_of)}` : ''}
                </Text>
                {!today.opening_fresh && (
                  <Text style={styles.liveWarn}>
                    ⚠ Opening carried from {fmtTs(today.opening_as_of) ?? 'an earlier reading'} — log today's 6:30 round for a true day's figure.
                  </Text>
                )}
                {today.opening_fresh && !today.current_complete && (
                  <Text style={styles.liveWarn}>⚠ Not every Main tank re-read yet today — figure will firm up as readings come in.</Text>
                )}
              </Card>
            );
          })()}

          {/* Current stock — all main tanks (incl. Emergency) in one row; Fire separate */}
          <Text style={styles.section}>Current Water in Stock</Text>
          <View style={styles.serviceBlock}>
            <View style={styles.serviceHeader}>
              <Text style={[styles.serviceName, { color: colors.accent }]}>Main Tanks</Text>
              <Text style={styles.serviceTotal}>{kl(mainRowCur, 1)} <Text style={styles.serviceCap}>/ {kl(mainRowCap)}</Text></Text>
            </View>
            {stock.main_as_of && <Text style={styles.serviceAsOf}>Total last read {fmtTs(stock.main_as_of)}</Text>}
            <Text style={styles.serviceBreakdown}>{mainBreakdown}</Text>
            <View style={styles.tankRow}>
              {mainTanks.map((t) => (
                <TankGauge key={t.id} name={t.name} currentKl={t.current_kl} capacityKl={t.capacity_kl}
                  pct={t.level_pct} color={SERVICE_COLOR[t.service] ?? colors.accent} />
              ))}
            </View>
          </View>
          {fire && (
            <View style={styles.serviceBlock}>
              <View style={styles.serviceHeader}>
                <Text style={[styles.serviceName, { color: SERVICE_COLOR.fire }]}>Fire Tanks</Text>
                <Text style={styles.serviceTotal}>{kl(fire.current_kl, 1)} <Text style={styles.serviceCap}>/ {kl(fire.capacity_kl)}</Text></Text>
              </View>
              {stock.fire_as_of && <Text style={styles.serviceAsOf}>Total last read {fmtTs(stock.fire_as_of)}</Text>}
              <View style={styles.tankRow}>
                {fire.tanks.map((t) => (
                  <TankGauge key={t.id} name={t.name} currentKl={t.current_kl} capacityKl={t.capacity_kl}
                    pct={t.level_pct} color={SERVICE_COLOR.fire} />
                ))}
              </View>
            </View>
          )}

          {/* consumption */}
          <Text style={styles.section}>Daily Consumption</Text>
          {latestComplete ? (
            <Card style={styles.hero}>
              <Text style={styles.heroDay}>{dayLabel(latestComplete.day)} · 6:30 AM → next 6:30 AM</Text>
              <Text style={styles.heroBig}>{kl(latestComplete.consumption_kl, 1)}</Text>
              {latestComplete.opening_kl != null && latestComplete.closing_kl != null ? (
                <Text style={styles.heroEq}>
                  opening {kl(latestComplete.opening_kl, 0)} + inflow {kl(latestComplete.inflow_total, 0)} − closing {kl(latestComplete.closing_kl, 0)}
                </Text>
              ) : (
                <Text style={styles.heroEq}>
                  {num(latestComplete.inflow_total) ? `incl. ${kl(latestComplete.inflow_total, 0)} received · ` : ''}from the daily water log
                </Text>
              )}
            </Card>
          ) : (
            <Card style={styles.hero}>
              <Text style={styles.heroDay}>No complete day yet</Text>
              <Text style={styles.heroHint}>A day needs the 6:30 tank readings at both ends. Keep logging the daily round and this fills in.</Text>
            </Card>
          )}

          {/* charts */}
          <ChartCard title="Daily consumption" subtitle={`Last ${dailyChart.length} days · avg ${kl(avgDaily, 0)}/day`}>
            <BarChart data={dailyChart} avg={avgDaily} color={colors.accent} height={isPhone ? 110 : 140} axis="ends" />
          </ChartCard>
          <ChartCard title="Weekly — average daily consumption" subtitle="Each bar = that week's average daily use">
            <BarChart data={weeklyChart} color={colors.positive} height={isPhone ? 110 : 140} />
          </ChartCard>
          <ChartCard title="Last 12 months — average daily consumption" subtitle="Each bar = that month's average daily use">
            <BarChart data={monthlyChart} color={colors.amenity} height={isPhone ? 110 : 140} />
          </ChartCard>

          <Text style={styles.section}>Water Received</Text>
          <ChartCard title="Weekly total received — last 4 weeks" subtitle="Manjeera + Borewell + Tanker, by week">
            <StackedBarChart data={weeklyRecv} height={isPhone ? 130 : 160} />
          </ChartCard>
          <ChartCard title="Monthly total received — last 12 months" subtitle="Manjeera + Borewell + Tanker, by month">
            <StackedBarChart data={monthlyRecv} height={isPhone ? 130 : 160} />
          </ChartCard>

          {/* collapsible daily table */}
          <Pressable onPress={() => setShowTable((v) => !v)} style={styles.collapseBtn}>
            <Text style={styles.collapseText}>{showTable ? '▾ Hide daily table' : `▸ Show daily table (${rows.length} days)`}</Text>
          </Pressable>
          {showTable && (
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            <View style={[styles.tr, styles.th]}>
              <Text style={[styles.cell, styles.cDay, styles.thText]}>DAY</Text>
              <Text style={[styles.cell, styles.cNum, styles.thText]}>OPEN</Text>
              <Text style={[styles.cell, styles.cNum, styles.thText]}>+ IN</Text>
              <Text style={[styles.cell, styles.cNum, styles.thText]}>CLOSE</Text>
              <Text style={[styles.cell, styles.cNum, styles.thText]}>USED</Text>
              <Text style={[styles.cell, styles.cStat, styles.thText]}>STATUS</Text>
            </View>
            {rows.map((r) => (
              <View key={r.day} style={styles.tr}>
                <Text style={[styles.cell, styles.cDay, styles.tdText]}>{dayLabel(r.day)}</Text>
                <Text style={[styles.cell, styles.cNum, styles.tdMuted]}>{num(r.opening_kl)?.toLocaleString(undefined, { maximumFractionDigits: 0 }) ?? '—'}</Text>
                <Text style={[styles.cell, styles.cNum, styles.tdMuted]}>{num(r.inflow_total)?.toLocaleString(undefined, { maximumFractionDigits: 0 }) ?? '—'}</Text>
                <Text style={[styles.cell, styles.cNum, styles.tdMuted]}>{num(r.closing_kl)?.toLocaleString(undefined, { maximumFractionDigits: 0 }) ?? '—'}</Text>
                <Text style={[styles.cell, styles.cNum, styles.tdStrong, !r.complete && { color: colors.textMuted }]}>
                  {num(r.consumption_kl)?.toLocaleString(undefined, { maximumFractionDigits: 0 }) ?? '—'}
                </Text>
                <View style={[styles.cell, styles.cStat]}>
                  <Text style={[styles.badge, r.complete ? styles.badgeOk : styles.badgeWarn]}>
                    {r.complete ? 'final' : 'partial'}
                  </Text>
                </View>
              </View>
            ))}
          </Card>
          )}
          <Text style={styles.note}>
            Consumption = opening stock + water received (Manjeera + Borewell + Tanker) − closing stock, across
            Municipal + Raw + Treated + Fire + Emergency, over 6:30 AM → next 6:30 AM. "partial" = a 6:30 reading was
            missing at one end, so that day isn't trustworthy yet.
          </Text>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), paddingBottom: spacing(8), maxWidth: 1040, width: '100%', alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing(2), marginTop: spacing(1) },
  title: { fontSize: 28, fontWeight: '800', color: colors.textPrimary },
  subtitle: { fontSize: 14, color: colors.textSecondary, marginTop: 2 },
  section: { fontSize: 18, fontWeight: '700', color: colors.textPrimary, marginTop: spacing(4), marginBottom: spacing(2) },
  notice: { fontSize: 13, color: colors.positive, backgroundColor: '#12301f', paddingVertical: spacing(1), paddingHorizontal: spacing(1.5), borderRadius: radius.sm, marginTop: spacing(1) },

  // charts
  chartCard: { padding: spacing(2.5), marginBottom: spacing(2) },
  chartTitle: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  chartSub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  chartArea: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, position: 'relative' },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%', position: 'relative' },
  barValWrap: { position: 'absolute', left: -14, right: -14, alignItems: 'center' },
  barVal: { fontSize: 9, fontWeight: '700', color: colors.textSecondary },
  barValOn: { fontSize: 11, color: colors.textPrimary },
  tipBox: { position: 'absolute', left: -40, right: -40, alignItems: 'center', backgroundColor: colors.panelElevated, borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm, paddingVertical: 3, paddingHorizontal: 6, zIndex: 10 },
  tipLine: { fontSize: 10, color: colors.textSecondary, fontWeight: '600' },
  avgLine: { position: 'absolute', left: 0, right: 0, height: 0, borderTopWidth: 1, borderTopColor: colors.warning, borderStyle: 'dashed', zIndex: 2 },
  avgLabel: { position: 'absolute', right: 0, top: -14, fontSize: 10, fontWeight: '700', color: colors.warning },
  chartAxis: { flexDirection: 'row', gap: 3, marginTop: spacing(1) },
  axisLabel: { flex: 1, textAlign: 'center', fontSize: 9, color: colors.textMuted },
  chartEnds: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing(1) },
  axisEnd: { fontSize: 11, color: colors.textMuted },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2), marginTop: spacing(2) },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing(0.75) },
  legendDot: { width: 10, height: 10, borderRadius: 2 },
  legendText: { fontSize: 12, color: colors.textSecondary },
  collapseBtn: { paddingVertical: spacing(1.5), marginTop: spacing(1) },
  collapseText: { fontSize: 14, fontWeight: '600', color: colors.accent },

  totalsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2), marginTop: spacing(3) },
  totalCard: { flex: 1, minWidth: 200, padding: spacing(2.5) },
  totalLabel: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  totalKl: { fontSize: 30, fontWeight: '800', color: colors.textPrimary, marginTop: spacing(1) },
  totalUnit: { fontSize: 15, fontWeight: '600', color: colors.textSecondary },
  totalBarTrack: { height: 6, borderRadius: 3, backgroundColor: colors.inputBg, marginTop: spacing(1.5), overflow: 'hidden' },
  totalBarFill: { height: 6, borderRadius: 3 },
  totalCap: { fontSize: 12, color: colors.textMuted, marginTop: spacing(1) },

  serviceBlock: { marginBottom: spacing(3) },
  serviceHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing(1.5) },
  serviceName: { fontSize: 15, fontWeight: '700' },
  serviceTotal: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  serviceCap: { fontSize: 13, fontWeight: '500', color: colors.textMuted },
  serviceBreakdown: { fontSize: 12, color: colors.textSecondary, marginTop: -spacing(0.5), marginBottom: spacing(1.5) },
  serviceAsOf: { fontSize: 11, color: colors.textMuted, marginTop: -spacing(0.5), marginBottom: spacing(1) },
  tankRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1.5) },

  tank: { width: 92, alignItems: 'center' },
  tankBody: {
    width: 64, height: 84, borderRadius: 10, borderWidth: 2, borderColor: colors.border,
    backgroundColor: colors.inputBg, overflow: 'hidden', justifyContent: 'flex-end',
  },
  tankFill: { width: '100%' },
  tankOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  tankKl: { fontSize: 15, fontWeight: '800', color: colors.textPrimary },
  tankUnit: { fontSize: 10, color: colors.textSecondary, marginTop: -2 },
  tankName: { fontSize: 11, fontWeight: '600', color: colors.textPrimary, textAlign: 'center', marginTop: spacing(1) },
  tankCap: { fontSize: 10, color: colors.textMuted, textAlign: 'center' },

  hero: { padding: spacing(3), marginBottom: spacing(2), borderColor: colors.accent, borderWidth: 1 },
  heroDay: { fontSize: 13, color: colors.textSecondary, fontWeight: '600' },
  heroBig: { fontSize: 40, fontWeight: '800', color: colors.accent, marginVertical: spacing(1) },
  heroEq: { fontSize: 13, color: colors.textSecondary },
  heroHint: { fontSize: 13, color: colors.textMuted, marginTop: spacing(1) },
  liveCard: { padding: spacing(3), marginTop: spacing(2), borderColor: colors.positive, borderWidth: 1 },
  liveCardProv: { borderColor: colors.warning },
  liveHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  liveLabel: { fontSize: 13, color: colors.textSecondary, fontWeight: '700' },
  liveBadge: { backgroundColor: colors.positive, borderRadius: 4, paddingHorizontal: spacing(1), paddingVertical: 1 },
  liveBadgeProv: { backgroundColor: colors.warning },
  liveBadgeTx: { fontSize: 10, fontWeight: '800', color: '#fff', letterSpacing: 0.5 },
  liveSub: { fontSize: 12, color: colors.textMuted, marginTop: spacing(1) },
  liveWarn: { fontSize: 12, color: colors.warning, marginTop: spacing(1) },

  tr: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border, minHeight: 40 },
  th: { borderTopWidth: 0, backgroundColor: colors.panelElevated },
  cell: { paddingVertical: spacing(1.25), paddingHorizontal: spacing(1.5) },
  cDay: { width: 84 },
  cNum: { flex: 1, textAlign: 'right' },
  cStat: { width: 76, alignItems: 'flex-end' },
  thText: { fontSize: 11, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.5 },
  tdText: { fontSize: 14, color: colors.textPrimary, fontWeight: '600' },
  tdMuted: { fontSize: 14, color: colors.textSecondary },
  tdStrong: { fontSize: 15, color: colors.textPrimary, fontWeight: '800' },
  badge: { fontSize: 11, fontWeight: '700', paddingVertical: 2, paddingHorizontal: 8, borderRadius: radius.sm, overflow: 'hidden' },
  badgeOk: { color: colors.positive, backgroundColor: '#12301f' },
  badgeWarn: { color: colors.warning, backgroundColor: '#2e2410' },

  note: { fontSize: 12, color: colors.textMuted, marginTop: spacing(2), lineHeight: 18 },
});
