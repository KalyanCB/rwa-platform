import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { ElectricityCardOut, FireCardOut, GasCardOut, StpCardOut } from '@rwa/api';

import { api } from './api';
import { colors, spacing } from './theme';

const RAG: Record<string, string> = { ok: colors.positive, warn: colors.warning, alert: colors.negative };
const num = (v: number | null | undefined, d = 0) =>
  v == null ? '—' : Number(v).toLocaleString(undefined, { maximumFractionDigits: d });
const hhmm = (iso: string | null) => {
  if (!iso) return '—';
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? iso : t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

export type ExecDisciplines = {
  ele: ElectricityCardOut | null;
  fire: FireCardOut | null;
  stp: StpCardOut | null;
  gas: GasCardOut | null;
};

/** Loads the four discipline status cards for the exec dashboard. */
export function useExecDisciplines(id: string): ExecDisciplines {
  const [ele, setEle] = useState<ElectricityCardOut | null>(null);
  const [fire, setFire] = useState<FireCardOut | null>(null);
  const [stp, setStp] = useState<StpCardOut | null>(null);
  const [gas, setGas] = useState<GasCardOut | null>(null);
  useEffect(() => {
    if (!id) return;
    api.admin.execElectricity(id).then(setEle).catch(() => {});
    api.admin.execFire(id).then(setFire).catch(() => {});
    api.admin.execStp(id).then(setStp).catch(() => {});
    api.admin.execGas(id).then(setGas).catch(() => {});
  }, [id]);
  return { ele, fire, stp, gas };
}

/** RAG status dot — matches the dashboard health dot. */
export function DiscDot({ status }: { status?: string }) {
  return <View style={[styles.dot, { backgroundColor: RAG[status ?? 'ok'] ?? colors.textMuted }]} />;
}

/** One-line summary for a collapsible header. */
export function DiscSummary({ status, text }: { status?: string; text: string }) {
  return (
    <View style={styles.sumRow}>
      <DiscDot status={status} />
      <Text style={styles.sumTx}>{text}</Text>
    </View>
  );
}

export function eleHeadline(c: ElectricityCardOut) {
  return `${c.on_dg_now ? 'DG running' : 'On grid'}${c.diesel_days_cover != null ? ` · diesel ~${c.diesel_days_cover}d` : ''}`;
}
export function fireHeadline(c: FireCardOut) {
  return `Pumps ${c.pump_rooms_checked}/${c.pump_rooms_total} · alarms ${c.alarms_active_today}`;
}
export function stpHeadline(c: StpCardOut) {
  return `pH ${c.ph == null ? '—' : num(c.ph, 1)} · shifts ${c.shifts_logged}/${c.shifts_total}`;
}
export function gasHeadline(c: GasCardOut) {
  return `Reserve ${num(c.reserve)}${c.min_pressure != null ? ` · P ${num(c.min_pressure, 2)} ${c.pressure_unit}` : ''}`;
}

function Row({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.k}>{k}</Text>
      <Text style={[styles.v, warn && { color: colors.negative }]}>{v}</Text>
    </View>
  );
}

function Exceptions({ status, items }: { status: string; items: string[] }) {
  const c = RAG[status] ?? colors.textMuted;
  return <>{items.map((e, i) => <Text key={i} style={[styles.exc, { color: c }]}>· {e}</Text>)}</>;
}

export function EleBody({ c }: { c: ElectricityCardOut }) {
  return (
    <View style={styles.body}>
      <Row k="Supply now" v={c.on_dg_now ? `DG running${c.dg_since ? ` · since ${hhmm(c.dg_since)}` : ''}` : 'On grid'} warn={c.on_dg_now} />
      <Row k="Max demand (today)" v={`${num(c.max_demand_kva, 1)} kVA`} />
      <Row k={`Units (${c.units_label})`} v={`${num(c.total_units)} total · ${num(c.common_units)} common`} />
      <Row k="Power cuts (today)" v={c.outage_count_today ? `${c.outage_count_today} · ${num(c.outage_minutes_today)} min` : 'None'} warn={!!c.outage_count_today} />
      {c.outages_today.map((o, i) => (
        <Text key={i} style={styles.sub}>  {hhmm(o.off_at)} → {o.on_at ? hhmm(o.on_at) : 'now'} · {num(o.minutes)} min</Text>
      ))}
      <Row k="Diesel" v={`${num(c.diesel_closing_l)} L${c.diesel_days_cover != null ? ` · ~${c.diesel_days_cover}d cover` : ''}`} warn={c.diesel_low} />
      <Exceptions status={c.status} items={c.exceptions} />
    </View>
  );
}

export function FireBody({ c }: { c: FireCardOut }) {
  return (
    <View style={styles.body}>
      <Row k="Pump rooms checked" v={`${c.pump_rooms_checked}/${c.pump_rooms_total}`} warn={c.pump_rooms_total > 0 && c.pump_rooms_checked < c.pump_rooms_total} />
      <Row k="Min fire tank" v={`${num(c.min_tank_kl, 1)} KL`} warn={c.tank_low} />
      <Row k="Alarms (today)" v={c.alarms_active_today ? `${c.alarms_active_today} · ${c.alarm_blocks.join(', ')}` : 'All clear'} warn={!!c.alarms_active_today} />
      <Row k="Extinguisher check" v={c.extinguisher_check_done == null ? '—' : c.extinguisher_check_done ? 'Done this month' : 'Pending'} warn={c.extinguisher_check_done === false} />
      <Exceptions status={c.status} items={c.exceptions} />
    </View>
  );
}

export function StpBody({ c }: { c: StpCardOut }) {
  return (
    <View style={styles.body}>
      <Row k="Inlet / Outlet (today)" v={`${num(c.inlet_received_kl, 1)} / ${num(c.outlet_used_kl, 1)} KL`} />
      <Row k="Bypass (today)" v={`${num(c.bypass_kl, 1)} KL`} warn={!!(c.bypass_kl && c.bypass_kl > 0)} />
      <Row k="pH" v={c.ph == null ? '—' : `${num(c.ph, 1)}${c.ph_in_range === false ? ' (out)' : ''}`} warn={c.ph_in_range === false} />
      <Row k="TDS" v={c.tds == null ? '—' : `${num(c.tds)} ppm${c.tds_ok === false ? ' (high)' : ''}`} warn={c.tds_ok === false} />
      <Row k="Final-tank colour" v={c.colour_logged ? 'Logged' : '—'} />
      <Row k="Shift logs" v={`${c.shifts_logged}/${c.shifts_total}`} warn={c.shifts_logged < c.shifts_total} />
      <Exceptions status={c.status} items={c.exceptions} />
    </View>
  );
}

export function GasBody({ c }: { c: GasCardOut }) {
  return (
    <View style={styles.body}>
      <Row k="Min pressure" v={c.min_pressure == null ? '—' : `${num(c.min_pressure, 2)} ${c.pressure_unit}`} warn={c.pressure_low} />
      {c.pressures.map((p, i) => (
        <Text key={i} style={styles.sub}>  {p.point}: {num(p.value, 2)} {p.unit}</Text>
      ))}
      <Row k="Cylinders (active)" v={num(c.active)} />
      <Row k="Reserve (standby+full)" v={num(c.reserve)} warn={c.reserve_empty} />
      <Row k="Empty / Total" v={`${num(c.empty)} / ${num(c.total)}`} />
      <Row k="Purchased (today)" v={num(c.purchased_today)} />
      <Exceptions status={c.status} items={c.exceptions} />
    </View>
  );
}

const styles = StyleSheet.create({
  dot: { width: 10, height: 10, borderRadius: 5 },
  sumRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  sumTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  body: { gap: 2 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing(1) },
  k: { color: colors.textMuted, fontSize: 12, flexShrink: 1 },
  v: { color: colors.textPrimary, fontSize: 13, fontWeight: '700', textAlign: 'right' },
  sub: { color: colors.textMuted, fontSize: 11 },
  exc: { fontSize: 12, fontWeight: '600', marginTop: spacing(0.5) },
});
