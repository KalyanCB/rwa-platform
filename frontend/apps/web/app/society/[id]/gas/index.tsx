import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { GasDashboardOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { GasTabs } from '../../../../src/GasTabs';
import { Card, ErrorText } from '../../../../src/components';
import { fmtISTTime } from '../../../../src/datetime';
import { colors, radius, spacing } from '../../../../src/theme';

const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const shiftDay = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const n = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString());
const pres = (v: number | null | undefined, unit: string) =>
  v == null ? '—' : `${v.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${unit}`;
const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export default function GasDashboard() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [date, setDate] = useState<string>(istToday());
  const [data, setData] = useState<GasDashboardOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setErr(null);
    Promise.all([api.admin.getSociety(id), api.admin.gasDashboard(id, date)])
      .then(([s, d]) => { setSociety(s); setData(d); })
      .catch((e) => setErr(e?.message ?? 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, date]);

  useFocusEffect(load);
  const isToday = date === istToday();

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Gas Bank' }]} />
      <GasTabs id={id ?? ''} active="dashboard" />

      <Text style={styles.h1}>Gas Bank</Text>
      <Text style={styles.sub}>Daily cylinder bank report & manifold pressure. Use the tabs above to enter the bank report or a pressure round.</Text>

      <View style={styles.dateBar}>
        <Pressable style={styles.navBtn} onPress={() => setDate((d) => shiftDay(d, -1))}><Text style={styles.navBtnTxt}>‹ Prev</Text></Pressable>
        <Text style={styles.dateTxt}>{dayLabel(date)}{isToday ? '  · today' : ''}</Text>
        <Pressable style={[styles.navBtn, isToday && styles.navBtnOff]} disabled={isToday} onPress={() => setDate((d) => shiftDay(d, 1))}><Text style={styles.navBtnTxt}>Next ›</Text></Pressable>
        {!isToday && <Pressable style={styles.navBtn} onPress={() => setDate(istToday())}><Text style={styles.navBtnTxt}>Today</Text></Pressable>}
      </View>

      {err && <ErrorText>{err}</ErrorText>}
      {loading && <ActivityIndicator style={{ marginTop: spacing(2) }} color={colors.accent} />}

      {!loading && data && !data.configured && (
        <Card><Text style={styles.empty}>Gas bank isn't set up yet for this society.</Text></Card>
      )}

      {!loading && data && data.configured && (
        <>
          <View style={styles.cards}>
            <View style={[styles.stat, { borderColor: colors.accent }]}>
              <Text style={styles.statLabel}>Total cylinders</Text>
              <Text style={styles.statVal}>{n(data.grand_total)}</Text>
              <Text style={styles.statFoot}>all banks</Text>
            </View>
            <View style={[styles.stat, { borderColor: colors.positive }]}>
              <Text style={styles.statLabel}>Full</Text>
              <Text style={styles.statVal}>{n(data.grand_full)}</Text>
              <Text style={styles.statFoot}>ready stock</Text>
            </View>
            <View style={[styles.stat, { borderColor: colors.warning }]}>
              <Text style={styles.statLabel}>Empty</Text>
              <Text style={styles.statVal}>{n(data.grand_empty)}</Text>
              <Text style={styles.statFoot}>to refill</Text>
            </View>
          </View>

          <Card>
            <Text style={styles.cardH}>Cylinder banks{data.bank_taken_at ? ` · ${fmtISTTime(data.bank_taken_at)}` : ''}</Text>
            <View style={[styles.brow, styles.bhead]}>
              <Text style={[styles.bBank, styles.bHeadTx]}>Bank</Text>
              <Text style={[styles.bCell, styles.bHeadTx]}>Active</Text>
              <Text style={[styles.bCell, styles.bHeadTx]}>Standby</Text>
              <Text style={[styles.bCell, styles.bHeadTx]}>Full</Text>
              <Text style={[styles.bCell, styles.bHeadTx]}>Empty</Text>
              <Text style={[styles.bCell, styles.bHeadTx, styles.bTot]}>Total</Text>
            </View>
            {data.banks.map((b) => (
              <View key={b.bank} style={styles.brow}>
                <Text style={styles.bBank}>{b.bank}</Text>
                <Text style={styles.bCell}>{n(b.active)}</Text>
                <Text style={styles.bCell}>{n(b.standby)}</Text>
                <Text style={styles.bCell}>{n(b.full)}</Text>
                <Text style={styles.bCell}>{n(b.empty)}</Text>
                <Text style={[styles.bCell, styles.bTot]}>{n(b.total)}</Text>
              </View>
            ))}
            <View style={[styles.brow, styles.bfoot]}>
              <Text style={[styles.bBank, styles.bFootTx]}>All banks</Text>
              <Text style={[styles.bCell, styles.bFootTx]}>{n(data.grand_active)}</Text>
              <Text style={[styles.bCell, styles.bFootTx]}>{n(data.grand_standby)}</Text>
              <Text style={[styles.bCell, styles.bFootTx]}>{n(data.grand_full)}</Text>
              <Text style={[styles.bCell, styles.bFootTx]}>{n(data.grand_empty)}</Text>
              <Text style={[styles.bCell, styles.bFootTx, styles.bTot]}>{n(data.grand_total)}</Text>
            </View>
            {data.purchased_today != null && (
              <Text style={styles.purchase}>＋ {n(data.purchased_today)} cylinders purchased today</Text>
            )}
          </Card>

          <Card>
            <Text style={styles.cardH}>Manifold pressure{data.pressure_taken_at ? ` · latest ${fmtISTTime(data.pressure_taken_at)}` : ''}</Text>
            {data.pressures.length === 0 && <Text style={styles.empty}>No pressure round recorded for this day.</Text>}
            {data.pressures.map((p) => (
              <View key={p.point} style={styles.meterRow}>
                <Text style={styles.meterName}>{p.point}</Text>
                <Text style={styles.meterVal}>{pres(p.value, p.unit)}</Text>
              </View>
            ))}
            {data.basement_status != null && (
              <View style={styles.meterRow}>
                <Text style={styles.meterName}>Basement supply pipes</Text>
                <Text style={[styles.meterVal, { color: data.basement_status === 'OK' ? colors.positive : colors.negative }]}>{data.basement_status}</Text>
              </View>
            )}
          </Card>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing(2), gap: spacing(1.5), maxWidth: 920, width: '100%', alignSelf: 'center' },
  h1: { fontSize: 22, fontWeight: '700', color: colors.textPrimary },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: -spacing(0.5) },
  dateBar: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginVertical: spacing(0.5) },
  navBtn: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  navBtnOff: { opacity: 0.4 },
  navBtnTxt: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  dateTxt: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', minWidth: 160, textAlign: 'center' },
  cards: { flexDirection: 'row', gap: spacing(1.5), flexWrap: 'wrap' },
  stat: { flex: 1, minWidth: 160, borderWidth: 1, borderLeftWidth: 4, borderRadius: radius.md, padding: spacing(1.5), backgroundColor: colors.panel },
  statLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  statVal: { color: colors.textPrimary, fontSize: 26, fontWeight: '800', marginTop: 4 },
  statFoot: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  cardH: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginBottom: spacing(1) },
  brow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  bhead: { borderTopWidth: 0 },
  bfoot: { borderTopWidth: 2, borderTopColor: colors.border },
  bHeadTx: { color: colors.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.3 },
  bFootTx: { fontWeight: '800', color: colors.textPrimary },
  bBank: { flex: 1.6, color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  bCell: { flex: 1, color: colors.textPrimary, fontSize: 13, textAlign: 'right' },
  bTot: { color: colors.accent, fontWeight: '700' },
  purchase: { color: colors.positive, fontSize: 12, marginTop: spacing(1), fontWeight: '600' },
  meterRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  meterName: { color: colors.textPrimary, fontSize: 14 },
  meterVal: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  empty: { color: colors.textSecondary, fontSize: 13, fontStyle: 'italic' },
});
