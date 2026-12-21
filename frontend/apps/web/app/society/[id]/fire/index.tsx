import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { FireDashboardOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { FireTabs } from '../../../../src/FireTabs';
import { Card, ErrorText } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';

const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const shiftDay = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const RED = '#e5484d';
const GREEN = '#30a46c';
const GREY = '#8b8d98';
const ALARM_LABEL: Record<string, string> = { false_alarm: 'False alarm', sensor: 'Sensor detected', drill: 'Drill / Test' };
const IMPACT_LABEL: Record<string, string> = { none: 'No resident impact', evacuation: 'Evacuation', disruption: 'Disruption' };

export default function FireDashboard() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [date, setDate] = useState<string>(istToday());
  const [data, setData] = useState<FireDashboardOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setErr(null);
    Promise.all([api.admin.getSociety(id), api.admin.fireDashboard(id, date)])
      .then(([s, d]) => { setSociety(s); setData(d); })
      .catch((e) => setErr(e?.message ?? 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, date]);

  useFocusEffect(load);
  const isToday = date === istToday();

  const chipColor = (st: string) => (st === 'activated' ? RED : st === 'normal' ? GREEN : GREY);
  const chipText = (st: string) => (st === 'activated' ? 'ACTIVATED' : st === 'normal' ? 'Normal' : 'Not checked');

  const anyChecked = !!data?.blocks.some((b) => b.status !== 'unknown');

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Fire' }]} />
      <FireTabs id={id ?? ''} active="dashboard" />

      <Text style={styles.h1}>Fire Alarm System</Text>
      <Text style={styles.sub}>Block-wise daily fire-alarm status. Use the Alarm Status tab to record today's check.</Text>

      <View style={styles.dateBar}>
        <Pressable style={styles.navBtn} onPress={() => setDate((d) => shiftDay(d, -1))}><Text style={styles.navBtnTxt}>‹ Prev</Text></Pressable>
        <Text style={styles.dateTxt}>{dayLabel(date)}{isToday ? '  · today' : ''}</Text>
        <Pressable style={[styles.navBtn, isToday && styles.navBtnOff]} disabled={isToday} onPress={() => setDate((d) => shiftDay(d, 1))}><Text style={styles.navBtnTxt}>Next ›</Text></Pressable>
        {!isToday && <Pressable style={styles.navBtn} onPress={() => setDate(istToday())}><Text style={styles.navBtnTxt}>Today</Text></Pressable>}
      </View>

      {err && <ErrorText>{err}</ErrorText>}
      {loading && <ActivityIndicator style={{ marginTop: spacing(2) }} color={colors.accent} />}

      {!loading && data && !data.configured && (
        <Card><Text style={styles.empty}>Fire alarm blocks aren't set up yet for this society.</Text></Card>
      )}

      {!loading && data && data.configured && (
        <>
          <View style={[styles.banner, { backgroundColor: data.any_activated ? 'rgba(229,72,77,0.14)' : anyChecked ? 'rgba(48,163,108,0.14)' : colors.panel, borderColor: data.any_activated ? RED : anyChecked ? GREEN : colors.border }]}>
            <Text style={[styles.bannerIcon, { color: data.any_activated ? RED : anyChecked ? GREEN : GREY }]}>{data.any_activated ? '🔥' : anyChecked ? '✓' : '—'}</Text>
            <View style={{ flex: 1 }}>
              <Text style={[styles.bannerTitle, { color: data.any_activated ? RED : anyChecked ? GREEN : colors.textPrimary }]}>
                {data.any_activated ? `${data.activated_count} alarm${data.activated_count > 1 ? 's' : ''} activated` : anyChecked ? 'All blocks normal' : 'Not checked yet today'}
              </Text>
              <Text style={styles.bannerSub}>{anyChecked ? `${data.blocks.filter((b) => b.status !== 'unknown').length} of ${data.blocks.length} blocks checked` : 'Record the daily check from the Alarm Status tab'}</Text>
            </View>
          </View>

          {data.any_activated && (
            <Card>
              <Text style={[styles.cardH, { color: RED }]}>Activated — attention needed</Text>
              {data.blocks.filter((b) => b.status === 'activated').map((b) => (
                <View key={b.block} style={styles.actRow}>
                  <Text style={styles.actBlock}>{b.name}</Text>
                  <Text style={styles.actWhere}>{b.note || 'location not recorded'}</Text>
                  <View style={styles.actTags}>
                    {b.alarm_type ? (
                      <View style={[styles.actTag, { borderColor: b.alarm_type === 'sensor' ? RED : GREY }]}>
                        <Text style={[styles.actTagTx, { color: b.alarm_type === 'sensor' ? RED : colors.textSecondary }]}>
                          {ALARM_LABEL[b.alarm_type] ?? b.alarm_type}
                        </Text>
                      </View>
                    ) : null}
                    {b.impact ? (
                      <View style={[styles.actTag, { borderColor: b.impact === 'none' ? GREEN : RED }]}>
                        <Text style={[styles.actTagTx, { color: b.impact === 'none' ? GREEN : RED }]}>
                          {IMPACT_LABEL[b.impact] ?? b.impact}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              ))}
            </Card>
          )}

          <Card>
            <Text style={styles.cardH}>Blocks</Text>
            <View style={styles.chips}>
              {data.blocks.map((b) => (
                <View key={b.block} style={[styles.chip, { borderColor: chipColor(b.status) }]}>
                  <Text style={styles.chipBlock}>{b.name.replace(/^Tower\s+/i, '')}</Text>
                  <Text style={[styles.chipStatus, { color: chipColor(b.status) }]}>{chipText(b.status)}</Text>
                  {b.status === 'activated' && b.note ? <Text style={styles.chipNote}>{b.note}</Text> : null}
                </View>
              ))}
            </View>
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
  banner: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), borderWidth: 1, borderLeftWidth: 4, borderRadius: radius.md, padding: spacing(1.5) },
  bannerIcon: { fontSize: 30 },
  bannerTitle: { fontSize: 18, fontWeight: '800' },
  bannerSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  cardH: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginBottom: spacing(1) },
  actRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing(1), paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  actBlock: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  actWhere: { color: RED, fontSize: 14, fontWeight: '600', textAlign: 'right', flex: 1 },
  actTags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, flexBasis: '100%' },
  actTag: { borderWidth: 1, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 2 },
  actTagTx: { fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1) },
  chip: { borderWidth: 1, borderLeftWidth: 4, borderRadius: radius.sm, paddingVertical: 8, paddingHorizontal: 12, minWidth: 120, backgroundColor: colors.panel },
  chipBlock: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  chipStatus: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  chipNote: { color: colors.textSecondary, fontSize: 11, marginTop: 2 },
  empty: { color: colors.textSecondary, fontSize: 13, fontStyle: 'italic' },
});
