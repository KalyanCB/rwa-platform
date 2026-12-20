import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import type { GlanceOut } from '@rwa/api';

import { api } from './api';
import { Button, Card, ErrorText } from './components';
import { glanceReportHtml, openGlanceReport } from './glanceReportHtml';
import { colors, radius, spacing } from './theme';

const n = (v: number | null | undefined, unit = '', d = 0) =>
  v == null ? '—' : `${Number(v).toLocaleString(undefined, { maximumFractionDigits: d })}${unit ? ` ${unit}` : ''}`;
const hrs = (mins: number | null | undefined) => {
  if (mins == null) return '—';
  const h = Math.floor(mins / 60), m = Math.round(mins % 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card style={styles.section}>
      <Text style={styles.secTitle}>{title}</Text>
      {children}
    </Card>
  );
}
function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.k, strong && styles.kStrong]}>{k}</Text>
      <Text style={[styles.v, strong && styles.vStrong]}>{v}</Text>
    </View>
  );
}

export function GlanceReport({ id, period, societyName }: { id: string; period: 'today' | 'yesterday' | 'week' | 'month'; societyName?: string }) {
  const [g, setG] = useState<GlanceOut | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    setLoading(true); setErr(null); setG(null);
    api.admin.glance(id, period)
      .then(setG)
      .catch((e: any) => setErr(e?.message ?? 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, period]);

  if (loading) return <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(3) }} />;
  if (err) return <ErrorText>{err}</ErrorText>;
  if (!g) return null;

  const isPeriod = period === 'week' || period === 'month';
  const alarmVal = (a: GlanceOut['fire_alarm'][number]) => {
    const base = isPeriod ? (a.count > 0 ? `${a.count} day${a.count === 1 ? '' : 's'} activated` : 'NIL')
      : (a.status === 'activated' ? 'ACTIVATED' : a.status === 'unknown' ? '—' : 'NIL');
    const active = isPeriod ? a.count > 0 : a.status === 'activated';
    return active && a.note ? `${base} · ${a.note}` : base;
  };

  return (
    <View style={{ gap: spacing(1.5) }}>
      <View style={styles.head}>
        <View>
          <Text style={styles.title}>At a Glance</Text>
          <Text style={styles.range}>{g.label}</Text>
        </View>
        <Button title="🖨 Print / Share" onPress={() => openGlanceReport(glanceReportHtml(g, societyName))} />
      </View>

      <Section title="EB Consumption">
        <Row k="KVA recorded (peak)" v={n(g.eb.kva_recorded)} />
        <Row k="Flats consumption" v={n(g.eb.flats_units, 'units')} />
        <Row k="Common-area consumption" v={n(g.eb.common_units, 'units')} />
        <Row k="Total EB consumption" v={n(g.eb.total_units, 'units')} strong />
      </Section>

      <Section title="Power Failure & DG">
        <Row k="Power failure" v={g.power.had_failure ? 'Yes' : 'No'} />
        <Row k="Total outage / DG running" v={hrs(g.power.outage_minutes)} />
        <Row k="DG units generated" v={n(g.power.dg_units, 'units')} />
      </Section>

      <Section title="Diesel (litres)">
        <Row k="Opening stock" v={n(g.diesel.opening, 'L')} />
        <Row k="Received" v={n(g.diesel.received, 'L')} />
        <Row k="Consumed" v={n(g.diesel.consumed, 'L')} />
        <Row k="Closing (available)" v={n(g.diesel.closing, 'L')} strong />
        {g.diesel.per_dg.map((p) => <Row key={p.name} k={`• ${p.name}`} v={n(p.litres, 'L')} />)}
        <Row k="Available in DG sets" v={n(g.diesel.in_dg_sets, 'L')} />
        <Row k="Reserve Barrels" v={n(g.diesel.in_barrels, 'L')} />
      </Section>

      <Section title="Water (KL)">
        <Row k="Previous stock" v={n(g.water.previous_stock, 'KL')} />
        <Row k="Manjeera received" v={n(g.water.manjeera_received, 'KL')} />
        <Row k="Borewell received" v={n(g.water.borewell_received, 'KL')} />
        <Row k="Tanker received" v={n(g.water.tanker_received, 'KL')} />
        <Row k="Present stock" v={n(g.water.present_stock, 'KL')} />
        <Row k="Total consumption" v={n(g.water.total_consumption, 'KL')} strong />
      </Section>

      <Section title="Fire Tanks (KL)">
        {g.water.fire_tanks.length === 0 && <Text style={styles.empty}>No fire-tank readings.</Text>}
        {g.water.fire_tanks.map((t) => <Row key={t.block} k={t.block} v={n(t.kl, 'KL')} />)}
      </Section>

      <Section title={isPeriod ? 'Fire Alarm Occurrences (period)' : 'Fire Alarm Occurrences'}>
        {g.fire_alarm.length === 0 && <Text style={styles.empty}>No fire-alarm readings.</Text>}
        {g.fire_alarm.map((a) => <Row key={a.block} k={a.block} v={alarmVal(a)} />)}
      </Section>

      <Section title="Lifts">
        <Row k="Passenger lifts working" v={g.lifts.passenger_working == null ? '—' : `${g.lifts.passenger_working}/${g.lifts.passenger_total ?? '?'}`} />
        <Row k="Service lifts working" v={g.lifts.service_working == null ? '—' : `${g.lifts.service_working}/${g.lifts.service_total ?? '?'}`} />
      </Section>

      <Section title={isPeriod ? 'Staff Deployment (avg/day)' : 'Staff Deployment'}>
        {g.deployment.lines.length === 0 && <Text style={styles.empty}>No service contracts configured.</Text>}
        {g.deployment.lines.map((l) => {
          const v = !l.tracked
            ? `${l.agreed} agreed (reference)`
            : l.present == null
              ? (isPeriod ? `0/${l.days_total} days filled · agreed ${l.agreed}` : `no sheet · agreed ${l.agreed}`)
              : `${l.present}/${l.agreed}${l.short ? ` · ${l.short} short` : ' ✓'}`
              + (isPeriod ? `  (${l.days_filled}/${l.days_total}d)` : '');
          return <Row key={l.department} k={l.label} v={v} />;
        })}
        {g.deployment.lines.length > 0 && (
          <Row k="Total on duty" v={g.deployment.total_present == null ? `agreed ${g.deployment.total_agreed}`
            : `${g.deployment.total_present}/${g.deployment.total_agreed}`} strong />
        )}
      </Section>

      <Section title="STP Consumption (KL)">
        <Row k="Total water received" v={n(g.stp.inlet_received, 'KL')} />
        <Row k="Total water used" v={n(g.stp.outlet_used, 'KL')} strong />
        <Row k="Bypass" v={g.stp.bypass == null ? '—' : n(g.stp.bypass, 'KL')} />
      </Section>

      <Section title="Gas Bank (cylinders)">
        {g.gas.total == null && g.gas.min_pressure == null && <Text style={styles.empty}>No gas readings.</Text>}
        {(g.gas.total != null || g.gas.min_pressure != null) && <>
          <Row k="Active (in use)" v={n(g.gas.active, 'cyl')} />
          <Row k="Reserve (standby + full)" v={n(g.gas.reserve, 'cyl')} />
          <Row k="Empty" v={n(g.gas.empty, 'cyl')} />
          <Row k="Total" v={n(g.gas.total, 'cyl')} strong />
          <Row k={isPeriod ? 'Purchased (period)' : 'Purchased today'} v={n(g.gas.purchased, 'cyl')} />
          <Row k="Min manifold pressure" v={g.gas.min_pressure == null ? '—'
            : `${g.gas.min_pressure} ${g.gas.pressure_unit}${g.gas.pressure_low ? ' ⚠ low' : ''}`} />
          <Row k="Basement status" v={g.gas.basement_status ?? '—'} />
        </>}
      </Section>

      <Text style={styles.note}>Auto-compiled from the daily forms. Blank rows (—) mean that form hasn’t been filled for this period yet.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: spacing(2), flexWrap: 'wrap' },
  title: { color: colors.textPrimary, fontSize: 20, fontWeight: '800' },
  range: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },
  section: { gap: 2 },
  secTitle: { color: colors.accent, fontSize: 13, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: spacing(0.5) },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.border },
  k: { color: colors.textSecondary, fontSize: 14, flex: 1 },
  kStrong: { color: colors.textPrimary, fontWeight: '700' },
  v: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', textAlign: 'right', marginLeft: spacing(2) },
  vStrong: { fontWeight: '800', fontSize: 15 },
  empty: { color: colors.textSecondary, fontSize: 13, fontStyle: 'italic', paddingVertical: 4 },
  note: { color: colors.textMuted, fontSize: 12, fontStyle: 'italic', marginTop: spacing(0.5) },
});
