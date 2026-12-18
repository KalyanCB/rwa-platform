import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { InletTodayOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { WaterTabs } from '../../../../src/WaterTabs';
import { InletCaptureModal } from '../../../../src/InletCaptureModal';
import { InletRecords } from '../../../../src/InletRecords';
import { ErrorText } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';

const SRC_COLOR: Record<string, string> = {
  manjeera: colors.accent, borewell: colors.positive, tanker: colors.warning,
};
const SOURCES: { key: string; label: string }[] = [
  { key: 'manjeera', label: 'Manjeera' }, { key: 'borewell', label: 'Borewell' }, { key: 'tanker', label: 'Tanker' },
];
const kl = (n: number | null | undefined) => (n == null ? '—' : `${Number(n).toLocaleString()} KL`);

export default function InletsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [data, setData] = useState<InletTodayOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [cap, setCap] = useState<{ tid: string; source: string; label: string } | null>(null); // open capture popup
  const [reloadSignal, setReloadSignal] = useState(0);  // bumped on save → refresh records + today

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
  const totals = data?.today_volume_by_source ?? {};
  // source -> template that owns that inlet meter (Manjeera/Borewell share one template; Tanker its own)
  const srcTid: Record<string, string> = {};
  for (const t of data?.inlets ?? []) for (const it of t.items) if (it.source_type) srcTid[it.source_type] = t.template_id;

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
      <Text style={styles.sub}>Tap a source to record a reading / delivery, then review every captured record below.</Text>
      <ErrorText>{error}</ErrorText>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <>
          {/* Record an inlet — one button per source; each shows today's received volume */}
          <View style={styles.srcRow}>
            {SOURCES.map((s) => {
              const tid = srcTid[s.key];
              return (
                <Pressable key={s.key} disabled={!tid} nativeID={`record-${s.key}`}
                  onPress={() => tid && setCap({ tid, source: s.key, label: s.label })}
                  style={({ pressed }) => [styles.srcBtn, !tid && styles.srcBtnOff, pressed && { opacity: 0.85 }]}>
                  <Text style={[styles.srcName, { color: SRC_COLOR[s.key] }]}>{s.label}</Text>
                  <Text style={styles.srcVal}>{kl(totals[s.key] ?? 0)}</Text>
                  <Text style={styles.srcCap}>{tid ? 'received today · tap to record' : 'not configured'}</Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.section}>Records</Text>
          <Text style={styles.sub}>Every captured inlet reading & tanker delivery. Tap a record to correct or verify it.</Text>
          {id && <InletRecords id={id} reloadSignal={reloadSignal} />}
        </>
      )}

      {id && cap && (
        <InletCaptureModal id={id} tid={cap.tid} source={cap.source} title={cap.label}
          onClose={() => setCap(null)} onSaved={onSaved} />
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
  srcRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1), marginVertical: spacing(1) },
  srcBtn: { flexGrow: 1, flexShrink: 1, flexBasis: 150, minWidth: 130, maxWidth: 360, alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.panel, paddingVertical: spacing(1.5), paddingHorizontal: spacing(1) },
  srcBtnOff: { opacity: 0.45 },
  srcName: { fontSize: 15, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  srcVal: { color: colors.textPrimary, fontSize: 20, fontWeight: '700', marginTop: 2 },
  srcCap: { color: colors.textMuted, fontSize: 11, marginTop: 2, textAlign: 'center' },
});
