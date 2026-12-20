import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { EleDashboardOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { ElectricityTabs } from '../../../../src/ElectricityTabs';
import { Button, Card, ErrorText } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';

const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const shiftDay = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const kwh = (n: number | null | undefined) =>
  n == null ? '—' : `${n.toLocaleString(undefined, { maximumFractionDigits: 0 })} kVAh`;
const units = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: 0 });
const litres = (n: number | null | undefined) =>
  n == null ? '—' : `${n.toLocaleString(undefined, { maximumFractionDigits: 0 })} L`;
const fmtMin = (m: number | null | undefined) =>
  m == null ? '—' : m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}m` : `${Math.round(m)}m`;
const fmtTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '—';
const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export default function ElectricityDashboard() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [date, setDate] = useState<string>(istToday());
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>('day');
  const [data, setData] = useState<EleDashboardOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setErr(null);
    Promise.all([api.admin.getSociety(id), api.admin.electricityDashboard(id, date, period)])
      .then(([s, d]) => { setSociety(s); setData(d); })
      .catch((e) => setErr(e?.message ?? 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, date, period]);

  useFocusEffect(load);

  const isToday = date === istToday();
  const spanLabel = period === 'day' ? dayLabel(date)
    : `${data?.date_from ? dayLabel(data.date_from) : '…'} – ${dayLabel(date)}`;
  const periodWord = period === 'day' ? 'day' : period;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Electricity' }]} />
      <ElectricityTabs id={id ?? ''} active="dashboard" />

      <Text style={styles.h1}>Electricity</Text>
      <Text style={styles.sub}>Consumption split, DG generation & diesel — by day, week or month. Pick a form from the tabs above to enter readings.</Text>

      <View style={styles.periodBar}>
        {(['day', 'week', 'month'] as const).map((p) => (
          <Pressable key={p} style={[styles.segBtn, period === p && styles.segBtnOn]} onPress={() => setPeriod(p)}>
            <Text style={[styles.segTxt, period === p && styles.segTxtOn]}>{p === 'day' ? 'Day' : p === 'week' ? 'Week (7d)' : 'Month'}</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.dateBar}>
        <Pressable style={styles.navBtn} onPress={() => setDate((d) => shiftDay(d, -1))}><Text style={styles.navBtnTxt}>‹ Prev</Text></Pressable>
        <Text style={styles.dateTxt}>{spanLabel}{isToday && period === 'day' ? '  · today' : ''}</Text>
        <Pressable style={[styles.navBtn, isToday && styles.navBtnOff]} disabled={isToday} onPress={() => setDate((d) => shiftDay(d, 1))}><Text style={styles.navBtnTxt}>Next ›</Text></Pressable>
        {!isToday && <Pressable style={styles.navBtn} onPress={() => setDate(istToday())}><Text style={styles.navBtnTxt}>Today</Text></Pressable>}
      </View>

      {err && <ErrorText>{err}</ErrorText>}
      {loading && <ActivityIndicator style={{ marginTop: spacing(2) }} color={colors.accent} />}

      {!loading && data && !data.configured && (
        <Card><Text style={styles.empty}>Electricity meters aren't set up yet for this society.</Text></Card>
      )}

      {!loading && data && data.configured && (
        <>
          <View style={styles.cards}>
            <View style={[styles.stat, { borderColor: colors.accent }]}>
              <Text style={styles.statLabel}>Total (HT)</Text>
              <Text style={styles.statVal}>{kwh(data.total_kwh)}</Text>
              <Text style={styles.statFoot}>whole society</Text>
            </View>
            <View style={[styles.stat, { borderColor: colors.warning }]}>
              <Text style={styles.statLabel}>Common area</Text>
              <Text style={styles.statVal}>{kwh(data.common_kwh)}</Text>
              <Text style={styles.statFoot}>{data.pct_common == null ? 'WTP · STP · Clubhouse · CSP' : `${data.pct_common}% of total`}</Text>
            </View>
            <View style={[styles.stat, { borderColor: colors.positive }]}>
              <Text style={styles.statLabel}>Flats / individual</Text>
              <Text style={styles.statVal}>{kwh(data.flats_kwh)}</Text>
              <Text style={styles.statFoot}>total − common</Text>
            </View>
          </View>

          <View style={styles.pfRow}>
            <View style={styles.pfBox}><Text style={styles.pfLabel}>Max demand</Text><Text style={styles.pfVal}>{data.max_demand_kva == null ? '—' : `${data.max_demand_kva} kVA`}</Text></View>
            <View style={styles.pfBox}><Text style={styles.pfLabel}>kVAh (HT)</Text><Text style={styles.pfVal}>{data.ht_kvah == null ? '—' : data.ht_kvah.toLocaleString()}</Text></View>
            <View style={styles.pfBox}><Text style={styles.pfLabel}>Power factor</Text><Text style={[styles.pfVal, data.power_factor != null && data.power_factor < 0.9 && { color: colors.negative }]}>{data.power_factor == null ? '—' : data.power_factor.toFixed(3)}</Text></View>
          </View>

          <Card>
            <Text style={styles.cardH}>Common sub-meters</Text>
            {data.common_meters.length === 0 && <Text style={styles.empty}>No sub-meter readings for this {periodWord}.</Text>}
            {data.common_meters.map((m) => (
              <View key={m.label} style={styles.meterRow}><Text style={styles.meterName}>{m.key ?? m.label}</Text><Text style={styles.meterVal}>{kwh(m.consumption)}</Text></View>
            ))}
          </Card>

          <Card>
            <Text style={styles.cardH}>Tower CSP panels</Text>
            {data.towers.length === 0 && <Text style={styles.empty}>No tower CSP readings for this {periodWord}.</Text>}
            {data.towers.map((m) => (
              <View key={m.label} style={styles.meterRow}><Text style={styles.meterName}>{m.name ?? m.key ?? m.label}</Text><Text style={styles.meterVal}>{kwh(m.consumption)}</Text></View>
            ))}
          </Card>

          {(data.dg_units_total != null || data.dg_meters.length > 0) && (
            <Card>
              <Text style={styles.cardH}>DG generation{data.dg_units_total != null ? ` · ${units(data.dg_units_total)} units today` : ''}</Text>
              {data.dg_meters.length === 0 && <Text style={styles.empty}>No DG meter readings for this day.</Text>}
              {data.dg_meters.map((m) => (
                <View key={m.label} style={styles.meterRow}><Text style={styles.meterName}>{m.name ?? m.label}</Text><Text style={styles.meterVal}>{m.consumption == null ? '—' : `${units(m.consumption)} kWh`}</Text></View>
              ))}
            </Card>
          )}

          {data.diesel && (
            <Card>
              <Text style={styles.cardH}>Diesel (litres)</Text>
              <View style={styles.meterRow}><Text style={styles.meterName}>Opening</Text><Text style={styles.meterVal}>{litres(data.diesel.opening)}</Text></View>
              <View style={styles.meterRow}><Text style={styles.meterName}>Received</Text><Text style={styles.meterVal}>{litres(data.diesel.received)}</Text></View>
              <View style={styles.meterRow}><Text style={styles.meterName}>Consumed</Text><Text style={styles.meterVal}>{litres(data.diesel.consumed)}</Text></View>
              <View style={styles.meterRow}><Text style={[styles.meterName, { fontWeight: '700' }]}>Closing (available)</Text><Text style={[styles.meterVal, { color: colors.positive }]}>{litres(data.diesel.closing)}</Text></View>
              {data.diesel.per_unit != null && (
                <>
                  <View style={[styles.meterRow, { marginTop: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 }]}>
                    <Text style={styles.meterName}>DG running cost{data.diesel.rate != null ? ` · ₹${data.diesel.rate}/L` : ''}</Text>
                    <Text style={styles.meterVal}>₹{(data.diesel.cost ?? 0).toLocaleString('en-IN')}</Text>
                  </View>
                  <View style={styles.meterRow}>
                    <Text style={[styles.meterName, { fontWeight: '700' }]}>Cost per unit</Text>
                    <Text style={[styles.meterVal, { fontWeight: '700' }, data.diesel.suspect && { color: colors.negative }]}>₹{data.diesel.per_unit}/kWh</Text>
                  </View>
                  <View style={styles.meterRow}>
                    <Text style={styles.meterName}>Efficiency</Text>
                    <Text style={[styles.meterVal, data.diesel.suspect && { color: colors.negative }]}>{data.diesel.l_per_kwh} L/kWh{data.diesel.suspect ? '  ⚠' : ''}</Text>
                  </View>
                  {data.diesel.suspect && <Text style={styles.note}>Efficiency is off a healthy genset's ~0.3 L/kWh — the diesel dip or an unlogged refill is distorting this cost.</Text>}
                </>
              )}
            </Card>
          )}

          {data.power && (
            <Card>
              <Text style={styles.cardH}>Power failures · {data.power.outage_count} outage{data.power.outage_count === 1 ? '' : 's'}{data.power.outage_minutes != null ? ` · ${fmtMin(data.power.outage_minutes)} total` : ''}</Text>
              {data.power.outages.map((o, i) => (
                <View key={i} style={styles.meterRow}>
                  <Text style={styles.meterName}>{fmtTime(o.off_at)} → {fmtTime(o.on_at)}{o.note ? `  · ${o.note}` : ''}</Text>
                  <Text style={styles.meterVal}>{fmtMin(o.minutes)}</Text>
                </View>
              ))}
              <Text style={styles.note}>DG ran through each window. Units generated are on the DG Units form.</Text>
            </Card>
          )}

          {data.missing.length > 0 && (
            <Text style={styles.note}>⚠ Needs two consecutive daily readings to show consumption: {data.missing.join(', ')}.</Text>
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing(2), gap: spacing(1.5), maxWidth: 920, width: '100%', alignSelf: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(1.5), flexWrap: 'wrap' },
  h1: { fontSize: 22, fontWeight: '700', color: colors.textPrimary },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: -spacing(0.5) },
  periodBar: { flexDirection: 'row', gap: 0, alignSelf: 'flex-start', borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, overflow: 'hidden' },
  segBtn: { paddingVertical: 6, paddingHorizontal: 16, backgroundColor: colors.panel },
  segBtnOn: { backgroundColor: colors.accent },
  segTxt: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  segTxtOn: { color: colors.background },
  dateBar: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginVertical: spacing(0.5) },
  navBtn: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  navBtnOff: { opacity: 0.4 },
  navBtnTxt: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  dateTxt: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', minWidth: 160, textAlign: 'center' },
  cards: { flexDirection: 'row', gap: spacing(1.5), flexWrap: 'wrap' },
  stat: { flex: 1, minWidth: 180, borderWidth: 1, borderLeftWidth: 4, borderRadius: radius.md, padding: spacing(1.5), backgroundColor: colors.panel },
  statLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  statVal: { color: colors.textPrimary, fontSize: 26, fontWeight: '800', marginTop: 4 },
  statFoot: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  pfRow: { flexDirection: 'row', gap: spacing(1.5), flexWrap: 'wrap' },
  pfBox: { flex: 1, minWidth: 120, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing(1), backgroundColor: colors.panel, alignItems: 'center' },
  pfLabel: { color: colors.textSecondary, fontSize: 12 },
  pfVal: { color: colors.textPrimary, fontSize: 18, fontWeight: '700', marginTop: 2 },
  cardH: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginBottom: spacing(1) },
  meterRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  meterName: { color: colors.textPrimary, fontSize: 14 },
  meterVal: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  empty: { color: colors.textSecondary, fontSize: 13, fontStyle: 'italic' },
  note: { color: colors.warning, fontSize: 12 },
});
