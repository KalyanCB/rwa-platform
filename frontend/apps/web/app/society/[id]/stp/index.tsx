import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { StpDashboardOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { StpTabs } from '../../../../src/StpTabs';
import { Card, ErrorText } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';

const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const shiftDay = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const kl = (n: number | null | undefined) =>
  n == null ? '—' : `${n.toLocaleString(undefined, { maximumFractionDigits: 2 })} KL`;
const rl = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export default function StpDashboard() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [date, setDate] = useState<string>(istToday());
  const [data, setData] = useState<StpDashboardOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setErr(null);
    Promise.all([api.admin.getSociety(id), api.admin.stpDashboard(id, date)])
      .then(([s, d]) => { setSociety(s); setData(d); })
      .catch((e) => setErr(e?.message ?? 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, date]);

  useFocusEffect(load);
  const isToday = date === istToday();

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'STP' }]} />
      <StpTabs id={id ?? ''} active="dashboard" />

      <Text style={styles.h1}>STP — Sewage Treatment Plant</Text>
      <Text style={styles.sub}>Daily inlet & outlet RL readings → water received and used. Use the Reading tab to enter today's figures.</Text>

      <View style={styles.dateBar}>
        <Pressable style={styles.navBtn} onPress={() => setDate((d) => shiftDay(d, -1))}><Text style={styles.navBtnTxt}>‹ Prev</Text></Pressable>
        <Text style={styles.dateTxt}>{dayLabel(date)}{isToday ? '  · today' : ''}</Text>
        <Pressable style={[styles.navBtn, isToday && styles.navBtnOff]} disabled={isToday} onPress={() => setDate((d) => shiftDay(d, 1))}><Text style={styles.navBtnTxt}>Next ›</Text></Pressable>
        {!isToday && <Pressable style={styles.navBtn} onPress={() => setDate(istToday())}><Text style={styles.navBtnTxt}>Today</Text></Pressable>}
      </View>

      {err && <ErrorText>{err}</ErrorText>}
      {loading && <ActivityIndicator style={{ marginTop: spacing(2) }} color={colors.accent} />}

      {!loading && data && !data.configured && (
        <Card><Text style={styles.empty}>STP readings aren't set up yet for this society.</Text></Card>
      )}

      {!loading && data && data.configured && (
        <>
          <View style={styles.cards}>
            <View style={[styles.stat, { borderColor: colors.accent }]}>
              <Text style={styles.statLabel}>Water received</Text>
              <Text style={styles.statVal}>{kl(data.received_kl)}</Text>
              <Text style={styles.statFoot}>inlet close − inlet open</Text>
            </View>
            <View style={[styles.stat, { borderColor: colors.positive }]}>
              <Text style={styles.statLabel}>Water used (treated)</Text>
              <Text style={styles.statVal}>{kl(data.used_kl)}</Text>
              <Text style={styles.statFoot}>outlet close − outlet open</Text>
            </View>
          </View>

          <Card>
            <Text style={styles.cardH}>Inlet (RL)</Text>
            <View style={styles.meterRow}><Text style={styles.meterName}>Opening reading</Text><Text style={styles.meterVal}>{rl(data.inlet_open)}</Text></View>
            <View style={styles.meterRow}><Text style={styles.meterName}>Closing reading</Text><Text style={styles.meterVal}>{rl(data.inlet_close)}</Text></View>
            <View style={styles.meterRow}><Text style={[styles.meterName, { fontWeight: '700' }]}>Received</Text><Text style={[styles.meterVal, { color: colors.accent }]}>{kl(data.received_kl)}</Text></View>
          </Card>

          <Card>
            <Text style={styles.cardH}>Outlet (RL)</Text>
            <View style={styles.meterRow}><Text style={styles.meterName}>Opening reading</Text><Text style={styles.meterVal}>{rl(data.outlet_open)}</Text></View>
            <View style={styles.meterRow}><Text style={styles.meterName}>Closing reading</Text><Text style={styles.meterVal}>{rl(data.outlet_close)}</Text></View>
            <View style={styles.meterRow}><Text style={[styles.meterName, { fontWeight: '700' }]}>Used</Text><Text style={[styles.meterVal, { color: colors.positive }]}>{kl(data.used_kl)}</Text></View>
          </Card>

          {data.bypass_kl != null && (
            <Card>
              <Text style={styles.cardH}>Bypass</Text>
              <View style={styles.meterRow}><Text style={[styles.meterName, { fontWeight: '700' }]}>Untreated bypass</Text><Text style={[styles.meterVal, { color: colors.warning }]}>{kl(data.bypass_kl)}</Text></View>
            </Card>
          )}

          {(data.received_kl == null || data.used_kl == null) && (
            <Text style={styles.note}>⚠ Both opening and closing readings are needed on a day to show received / used.</Text>
          )}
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
  stat: { flex: 1, minWidth: 180, borderWidth: 1, borderLeftWidth: 4, borderRadius: radius.md, padding: spacing(1.5), backgroundColor: colors.panel },
  statLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  statVal: { color: colors.textPrimary, fontSize: 26, fontWeight: '800', marginTop: 4 },
  statFoot: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  cardH: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginBottom: spacing(1) },
  meterRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  meterName: { color: colors.textPrimary, fontSize: 14 },
  meterVal: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  empty: { color: colors.textSecondary, fontSize: 13, fontStyle: 'italic' },
  note: { color: colors.warning, fontSize: 12 },
});
