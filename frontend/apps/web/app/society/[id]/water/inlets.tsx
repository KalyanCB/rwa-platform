import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { InletTodayOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { WaterTabs } from '../../../../src/WaterTabs';
import { InletCaptureModal } from '../../../../src/InletCaptureModal';
import { InletRecords } from '../../../../src/InletRecords';
import { Button, Card, ErrorText } from '../../../../src/components';
import { fmtISTTime } from '../../../../src/datetime';
import { colors, radius, spacing } from '../../../../src/theme';

const SRC_COLOR: Record<string, string> = {
  manjeera: colors.accent, borewell: colors.positive, tanker: colors.warning,
};
const kl = (n: number | null | undefined) => (n == null ? '—' : `${Number(n).toLocaleString()} KL`);
const timeOf = (iso: string) => fmtISTTime(iso);

export default function InletsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [data, setData] = useState<InletTodayOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [capTid, setCapTid] = useState<string | null>(null);     // which inlet's capture popup is open
  const [reloadSignal, setReloadSignal] = useState(0);            // bumped on save → refresh records + today

  const loadToday = useCallback(() => {
    if (!id) return;
    api.admin.inletsToday(id).then(setData).catch(() => {});
  }, [id]);

  useFocusEffect(useCallback(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.inletsToday(id)])
      .then(([soc, d]) => { if (active) { setSociety(soc); setData(d); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id]));

  const onSaved = () => { setReloadSignal((n) => n + 1); loadToday(); };
  const capTemplateName = (data?.inlets ?? []).find((t) => t.template_id === capTid)?.template_name;
  const totals = data?.today_volume_by_source ?? {};

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Water', href: `/society/${id}/water` }, { label: 'Inlet Logs' },
      ]} />
      {id && <WaterTabs id={id} active="inlets" />}
      <View style={styles.titleRow}>
        <Text style={styles.title}>Inlet Logs</Text>
        <Text style={styles.date}>{data?.date ?? ''}</Text>
      </View>
      <Text style={styles.sub}>Record an inlet or tanker delivery, then review every captured record below.</Text>
      <ErrorText>{error}</ErrorText>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <>
          {/* today's received, by source */}
          <View style={styles.totalsRow}>
            {['manjeera', 'borewell', 'tanker'].map((src) => (
              <Card key={src} style={styles.totalCard}>
                <Text style={[styles.totalSrc, { color: SRC_COLOR[src] }]}>{src}</Text>
                <Text style={styles.totalVal}>{kl(totals[src] ?? 0)}</Text>
                <Text style={styles.totalCap}>received today</Text>
              </Card>
            ))}
          </View>

          {(data?.inlets ?? []).map((t) => {
            const isTanker = t.items.some((i) => i.source_type === 'tanker');
            return (
              <Card key={t.template_id} style={styles.inletCard}>
                <View style={styles.inletHead}>
                  <View>
                    <Text style={styles.inletName}>{t.template_name}</Text>
                    <Text style={styles.inletCadence}>{t.cadence}</Text>
                  </View>
                  <Button
                    title={isTanker ? '+ Add delivery' : 'Record'}
                    onPress={() => setCapTid(t.template_id)}
                    nativeID={`record-${t.template_id}`}
                  />
                </View>

                {t.items.map((it) => (
                  <View key={it.item_id} style={styles.itemBlock}>
                    <View style={styles.itemTop}>
                      <Text style={styles.itemName}>{it.subject_label}</Text>
                      {it.source_type ? (
                        <Text style={[styles.srcBadge, { color: SRC_COLOR[it.source_type] ?? colors.textMuted }]}>
                          {it.source_type}
                        </Text>
                      ) : null}
                      {!isTanker && (
                        <Text style={[styles.status, it.captured_today ? styles.ok : styles.pending]}>
                          {it.captured_today ? '✓ captured' : 'pending'}
                        </Text>
                      )}
                    </View>
                    <Text style={styles.meta}>
                      last meter {it.last_value == null ? '—' : Number(it.last_value).toLocaleString()} {it.unit}
                      {it.today_volume != null ? `  ·  +${Number(it.today_volume).toLocaleString()} ${it.unit} today` : ''}
                      {isTanker ? `  ·  ${it.today_count} deliver${it.today_count === 1 ? 'y' : 'ies'}` : ''}
                    </Text>

                    {/* tanker deliveries today */}
                    {isTanker && it.today_readings.map((r) => (
                      <View key={r.id} style={styles.delivery}>
                        <Text style={styles.delTime}>{timeOf(r.taken_at)}</Text>
                        <Text style={styles.delMain} numberOfLines={1}>
                          {String(r.attrs?.supplier ?? '—')} · {kl(r.attrs?.volume as number)}
                        </Text>
                        <Text style={styles.delQual}>TDS {String(r.attrs?.tds ?? '—')} · pH {String(r.attrs?.ph ?? '—')}</Text>
                        <Text style={styles.delPhotos}>📷 {r.photos?.length ?? 0}</Text>
                      </View>
                    ))}
                    {isTanker && it.today_readings.length === 0 && (
                      <Text style={styles.noneYet}>No deliveries recorded today.</Text>
                    )}
                  </View>
                ))}
              </Card>
            );
          })}
          {(data?.inlets ?? []).length === 0 && (
            <Text style={styles.empty}>No inlets configured. Run the water-inlets seed.</Text>
          )}

          <Text style={styles.section}>Records</Text>
          <Text style={styles.sub}>Every captured inlet reading & tanker delivery. Tap a record to correct or verify it.</Text>
          {id && <InletRecords id={id} reloadSignal={reloadSignal} />}
        </>
      )}

      {id && capTid && (
        <InletCaptureModal id={id} tid={capTid} title={capTemplateName}
          onClose={() => setCapTid(null)} onSaved={onSaved} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  date: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1) },
  section: { color: colors.textMuted, fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: spacing(3), marginBottom: spacing(0.5) },
  totalsRow: { flexDirection: 'row', gap: spacing(1.5), marginVertical: spacing(1.5) },
  totalCard: { flex: 1, alignItems: 'center', paddingVertical: spacing(1.5) },
  totalSrc: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  totalVal: { color: colors.textPrimary, fontSize: 20, fontWeight: '700', marginTop: 2 },
  totalCap: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  inletCard: { marginBottom: spacing(1.5) },
  inletHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing(1) },
  inletName: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
  inletCadence: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  itemBlock: { borderTopColor: colors.border, borderTopWidth: 1, paddingTop: spacing(1), marginTop: spacing(1) },
  itemTop: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  itemName: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  srcBadge: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  status: { fontSize: 12, fontWeight: '700', marginLeft: 'auto' },
  ok: { color: colors.positive },
  pending: { color: colors.warning },
  meta: { color: colors.textSecondary, fontSize: 13, marginTop: 4 },
  delivery: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginTop: spacing(0.75), backgroundColor: colors.panelElevated, borderRadius: radius.sm, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.75) },
  delTime: { color: colors.textMuted, fontSize: 12, width: 56 },
  delMain: { color: colors.textPrimary, fontSize: 13, fontWeight: '600', flex: 1.6 },
  delQual: { color: colors.textSecondary, fontSize: 12, flex: 1 },
  delPhotos: { color: colors.textMuted, fontSize: 12, width: 40, textAlign: 'right' },
  noneYet: { color: colors.textMuted, fontSize: 13, marginTop: spacing(0.75) },
  empty: { color: colors.textMuted, fontSize: 14, marginTop: spacing(3), textAlign: 'center' },
});
