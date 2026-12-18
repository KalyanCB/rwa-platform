import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ElectricityCardOut, FireCardOut, GasCardOut, StpCardOut } from '@rwa/api';

import { api } from './api';
import { colors, radius, spacing } from './theme';

const RAG: Record<string, string> = { ok: colors.positive, warn: colors.warning, alert: colors.negative };
const num = (v: number | null | undefined, d = 0) =>
  v == null ? '—' : Number(v).toLocaleString(undefined, { maximumFractionDigits: d });
const hhmm = (iso: string | null) => {
  if (!iso) return '—';
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? iso : t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

/** One discipline status card: title + RAG dot, metric rows, exception lines, tap → area. */
function StatusCard({ icon, title, status, onPress, children, exceptions }: {
  icon: string; title: string; status: string; onPress: () => void;
  children: React.ReactNode; exceptions: string[];
}) {
  const c = RAG[status] ?? colors.textMuted;
  return (
    <Pressable onPress={onPress} style={[styles.card, { borderColor: c }]}>
      <View style={styles.head}>
        <Text style={styles.icon}>{icon}</Text>
        <Text style={styles.title}>{title}</Text>
        <View style={[styles.dot, { backgroundColor: c }]} />
      </View>
      <View style={styles.body}>{children}</View>
      {exceptions.map((e, i) => (
        <Text key={i} style={[styles.exc, { color: c }]} numberOfLines={2}>· {e}</Text>
      ))}
    </Pressable>
  );
}

function Row({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.k}>{k}</Text>
      <Text style={[styles.v, warn && { color: colors.negative }]}>{v}</Text>
    </View>
  );
}

export function ExecDisciplineCards({ id }: { id: string }) {
  const router = useRouter();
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

  const go = (p: string) => router.push(`/society/${id}/${p}` as never);

  return (
    <View style={styles.grid}>
      {ele && (
        <StatusCard icon="⚡" title="Electricity" status={ele.status} exceptions={ele.exceptions}
          onPress={() => go('electricity')}>
          <Row k="Supply now" v={ele.on_dg_now ? `DG running${ele.dg_since ? ` · since ${hhmm(ele.dg_since)}` : ''}` : 'On grid'} warn={ele.on_dg_now} />
          <Row k="Max demand (today)" v={`${num(ele.max_demand_kva, 1)} kVA`} />
          <Row k={`Units (${ele.units_label})`} v={`${num(ele.total_units)} total · ${num(ele.common_units)} common`} />
          <Row k="Power cuts (today)" v={ele.outage_count_today ? `${ele.outage_count_today} · ${num(ele.outage_minutes_today)} min` : 'None'} warn={!!ele.outage_count_today} />
          {ele.outages_today.map((o, i) => (
            <Text key={i} style={styles.sub}>  {hhmm(o.off_at)} → {o.on_at ? hhmm(o.on_at) : 'now'} · {num(o.minutes)} min</Text>
          ))}
          <Row k="Diesel" v={`${num(ele.diesel_closing_l)} L${ele.diesel_days_cover != null ? ` · ~${ele.diesel_days_cover}d cover` : ''}`} warn={ele.diesel_low} />
        </StatusCard>
      )}

      {fire && (
        <StatusCard icon="🔥" title="Fire" status={fire.status} exceptions={fire.exceptions}
          onPress={() => go('mep/fire')}>
          <Row k="Pump rooms checked" v={`${fire.pump_rooms_checked}/${fire.pump_rooms_total}`} warn={fire.pump_rooms_total > 0 && fire.pump_rooms_checked < fire.pump_rooms_total} />
          <Row k="Min fire tank" v={`${num(fire.min_tank_kl, 1)} KL`} warn={fire.tank_low} />
          <Row k="Alarms (today)" v={fire.alarms_active_today ? `${fire.alarms_active_today} · ${fire.alarm_blocks.join(', ')}` : 'All clear'} warn={!!fire.alarms_active_today} />
          <Row k="Extinguisher check" v={fire.extinguisher_check_done == null ? '—' : fire.extinguisher_check_done ? 'Done this month' : 'Pending'} warn={fire.extinguisher_check_done === false} />
        </StatusCard>
      )}

      {stp && (
        <StatusCard icon="💧" title="STP" status={stp.status} exceptions={stp.exceptions}
          onPress={() => go('mep/stp')}>
          <Row k="Inlet / Outlet (today)" v={`${num(stp.inlet_received_kl, 1)} / ${num(stp.outlet_used_kl, 1)} KL`} />
          <Row k="Bypass (today)" v={`${num(stp.bypass_kl, 1)} KL`} warn={!!(stp.bypass_kl && stp.bypass_kl > 0)} />
          <Row k="pH" v={stp.ph == null ? '—' : `${num(stp.ph, 1)}${stp.ph_in_range === false ? ' (out)' : ''}`} warn={stp.ph_in_range === false} />
          <Row k="TDS" v={stp.tds == null ? '—' : `${num(stp.tds)} ppm${stp.tds_ok === false ? ' (high)' : ''}`} warn={stp.tds_ok === false} />
          <Row k="Final-tank colour" v={stp.colour_logged ? 'Logged' : '—'} />
          <Row k="Shift logs" v={`${stp.shifts_logged}/${stp.shifts_total}`} warn={stp.shifts_logged < stp.shifts_total} />
        </StatusCard>
      )}

      {gas && (
        <StatusCard icon="🛢️" title="Gas" status={gas.status} exceptions={gas.exceptions}
          onPress={() => go('gas')}>
          <Row k="Min pressure" v={gas.min_pressure == null ? '—' : `${num(gas.min_pressure, 2)} ${gas.pressure_unit}`} warn={gas.pressure_low} />
          {gas.pressures.map((p, i) => (
            <Text key={i} style={styles.sub}>  {p.point}: {num(p.value, 2)} {p.unit}</Text>
          ))}
          <Row k="Cylinders (active)" v={num(gas.active)} />
          <Row k="Reserve (standby+full)" v={num(gas.reserve)} warn={gas.reserve_empty} />
          <Row k="Empty / Total" v={`${num(gas.empty)} / ${num(gas.total)}`} />
          <Row k="Purchased (today)" v={num(gas.purchased_today)} />
        </StatusCard>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1.5), marginBottom: spacing(1.5) },
  card: { flexGrow: 1, flexBasis: 240, minWidth: 240, maxWidth: 360, borderWidth: 1, borderRadius: radius.md,
    padding: spacing(1.75), backgroundColor: colors.panel },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(1) },
  icon: { fontSize: 16 },
  title: { flex: 1, color: colors.textPrimary, fontSize: 15, fontWeight: '800' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  body: { gap: 2 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing(1) },
  k: { color: colors.textMuted, fontSize: 12, flexShrink: 1 },
  v: { color: colors.textPrimary, fontSize: 13, fontWeight: '700', textAlign: 'right' },
  sub: { color: colors.textMuted, fontSize: 11 },
  exc: { fontSize: 12, fontWeight: '600', marginTop: spacing(0.5) },
});
