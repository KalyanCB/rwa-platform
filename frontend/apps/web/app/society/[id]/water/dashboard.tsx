import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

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

  const load = useCallback(() => {
    if (!id) return () => {};
    let active = true;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.getWaterDashboard(id, 14)])
      .then(([soc, d]) => { if (active) { setSociety(soc); setData(d); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id]);

  useFocusEffect(load);

  const recompute = async () => {
    if (!id) return;
    setBusy(true); setError(null);
    try { await api.admin.recomputeConsumption(id); load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Recompute failed'); }
    finally { setBusy(false); }
  };

  const stock: StockSummary | undefined = data?.stock;
  const rows = data?.consumption ?? [];
  const latestComplete: ConsumptionDayOut | undefined = rows.find((r) => r.complete);

  // Main tanks (municipal + raw + treated + emergency) shown together in one row; Fire separate.
  const svc = (s: string) => stock?.services.find((x) => x.service === s);
  const MAIN_ROW = ['municipal', 'raw', 'treated', 'emergency'];
  const mainTanks = stock ? MAIN_ROW.flatMap((s) => svc(s)?.tanks ?? []) : [];
  const fire = svc('fire');
  const emgCur = num(svc('emergency')?.current_kl) ?? 0;
  const emgCap = num(svc('emergency')?.capacity_kl) ?? 0;
  const mainRowCur = (num(stock?.main_total_kl) ?? 0) + emgCur;
  const mainRowCap = (num(stock?.main_capacity_kl) ?? 0) + emgCap;
  const mainBreakdown = MAIN_ROW
    .map((s) => { const v = svc(s); return v ? `${SERVICE_LABEL[s]} ${Math.round(num(v.current_kl) ?? 0)}` : null; })
    .filter(Boolean).join('   ·   ');

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Water', href: `/society/${id}/water` }, { label: 'Dashboard' },
      ]} />
      <View style={styles.titleRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Water Dashboard</Text>
          <Text style={styles.subtitle}>
            Current stock{stock?.as_of ? ` · as of ${new Date(stock.as_of).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
          </Text>
        </View>
        {privileged && <Button title={busy ? 'Recomputing…' : 'Recompute'} onPress={recompute} disabled={busy} variant="ghost" />}
      </View>
      <ErrorText>{error}</ErrorText>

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

          {/* Current stock — all main tanks (incl. Emergency) in one row; Fire separate */}
          <Text style={styles.section}>Current Water in Stock</Text>
          <View style={styles.serviceBlock}>
            <View style={styles.serviceHeader}>
              <Text style={[styles.serviceName, { color: colors.accent }]}>Main Tanks</Text>
              <Text style={styles.serviceTotal}>{kl(mainRowCur, 1)} <Text style={styles.serviceCap}>/ {kl(mainRowCap)}</Text></Text>
            </View>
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
              <Text style={styles.heroEq}>
                opening {kl(latestComplete.opening_kl, 0)} + inflow {kl(latestComplete.inflow_total, 0)} − closing {kl(latestComplete.closing_kl, 0)}
              </Text>
            </Card>
          ) : (
            <Card style={styles.hero}>
              <Text style={styles.heroDay}>No complete day yet</Text>
              <Text style={styles.heroHint}>A day needs the 6:30 tank readings at both ends. Keep logging the daily round and this fills in.</Text>
            </Card>
          )}

          {/* table */}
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
