import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { ReadingLogOut, ReadingTemplateOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { WaterTabs } from '../../../../src/WaterTabs';
import { Card, ErrorText } from '../../../../src/components';
import { dtIST } from '../../../../src/datetime';
import { colors, radius, spacing } from '../../../../src/theme';

// "Daily Water Reading" -> "Daily"
const shortLabel = (name: string): string =>
  name.replace(/\s*water\s*readings?$/i, '').replace(/\s*readings?$/i, '').trim() || name;

export default function WaterLogsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [templates, setTemplates] = useState<ReadingTemplateOut[]>([]);
  const [logs, setLogs] = useState<ReadingLogOut[]>([]);
  const [tplFilter, setTplFilter] = useState<string>('all'); // 'all' | template_id
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Only query with a date once it's a full YYYY-MM-DD; partial typing is ignored.
  const fromQ = /^\d{4}-\d{2}-\d{2}$/.test(from.trim()) ? from.trim() : '';
  const toQ = /^\d{4}-\d{2}-\d{2}$/.test(to.trim()) ? to.trim() : '';
  const rangeMode = !!(fromQ || toQ);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    // Default view = last 24 hours; once the user picks a date range, fetch that instead.
    const logReq = rangeMode
      ? api.admin.listReadingLogs(id, { from: fromQ || undefined, to: toQ || undefined, limit: 500 })
      : api.admin.listReadingLogs(id, { since: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(), limit: 200 });
    Promise.all([api.admin.getSociety(id), api.admin.listReadingTemplates(id), logReq])
      .then(([soc, ts, ls]) => { setSociety(soc); setTemplates(ts); setLogs(ls); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, rangeMode, fromQ, toQ]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Water reading templates = the 'Water Readings' group, excluding inlets (those live in Records).
  const waterTemplates = useMemo(
    () => templates.filter((t) => t.attrs?.group === 'Water Readings' && t.attrs?.kind !== 'inlet')
      .sort((a, b) => (Number(a.attrs?.order ?? 999) - Number(b.attrs?.order ?? 999)) || a.name.localeCompare(b.name)),
    [templates]);
  const waterIds = useMemo(() => new Set(waterTemplates.map((t) => t.id)), [waterTemplates]);
  const waterNames = useMemo(() => new Set(waterTemplates.map((t) => t.name)), [waterTemplates]);

  // Date range is applied server-side; here we scope to water templates + the chip filter.
  const rows = useMemo(() => logs.filter((l) => {
    const isWater = (l.template_id && waterIds.has(l.template_id)) ||
      (!!l.template_name && waterNames.has(l.template_name));
    if (!isWater) return false;
    if (tplFilter !== 'all' && l.template_id !== tplFilter) return false;
    return true;
  }), [logs, waterIds, waterNames, tplFilter]);

  const chip = (key: string, label: string, on: boolean) => (
    <Pressable key={key} onPress={() => setTplFilter(key)} style={[styles.chip, on && styles.chipOn]}>
      <Text style={[styles.chipTx, on && styles.chipTxOn]}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Water', href: `/society/${id}/water` }, { label: 'Logs' },
      ]} />
      {id && <WaterTabs id={id} active="logs" />}
      <Text style={styles.title}>Reading Logs</Text>
      <Text style={styles.subtitle}>
        {rangeMode ? 'Daily & Hourly rounds in the selected range.' : 'Daily & Hourly rounds — last 24 hours. Pick a date range for more.'} Tap a round to see its tank levels.
      </Text>
      <ErrorText>{error}</ErrorText>

      <View style={styles.filters}>
        {chip('all', 'All', tplFilter === 'all')}
        {waterTemplates.map((t) => chip(t.id, shortLabel(t.name), tplFilter === t.id))}
      </View>
      <View style={styles.dateRow}>
        <View style={styles.dateField}>
          <Text style={styles.dateLabel}>From</Text>
          <TextInput value={from} onChangeText={setFrom} placeholder="YYYY-MM-DD"
            placeholderTextColor={colors.textMuted} style={styles.dateInput} />
        </View>
        <View style={styles.dateField}>
          <Text style={styles.dateLabel}>To</Text>
          <TextInput value={to} onChangeText={setTo} placeholder="YYYY-MM-DD"
            placeholderTextColor={colors.textMuted} style={styles.dateInput} />
        </View>
        {(from || to) ? (
          <Pressable onPress={() => { setFrom(''); setTo(''); }} style={styles.clearBtn}>
            <Text style={styles.clearTx}>Clear</Text>
          </Pressable>
        ) : null}
      </View>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : (
        rows.length === 0 ? (
          <Card><Text style={styles.muted}>No reading rounds{rangeMode || tplFilter !== 'all' ? ' for this filter' : ' in the last 24 hours'}.</Text></Card>
        ) : (
          <View style={styles.list}>
            {rows.map((l) => (
              <Pressable key={l.id} onPress={() => router.push(`/society/${id}/readings/log/${l.id}`)}
                style={({ pressed }) => [pressed && { opacity: 0.85 }]}>
                <Card style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowName}>{l.template_name ?? 'Reading'}</Text>
                    <Text style={styles.rowMeta}>
                      {dtIST(l.taken_at)}{l.reader ? ` · ${l.reader}` : ''} · {l.reading_count} point{l.reading_count === 1 ? '' : 's'}
                    </Text>
                  </View>
                  {l.status && l.status !== 'final' ? (
                    <View style={styles.statusPill}><Text style={styles.statusTx}>{l.status}</Text></View>
                  ) : null}
                  <Text style={styles.chevron}>›</Text>
                </Card>
              </Pressable>
            ))}
          </View>
        )
      )}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 900, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5), marginBottom: spacing(1.5) },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75), marginBottom: spacing(1.25) },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: spacing(1.5), paddingVertical: spacing(0.6) },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  chipTxOn: { color: '#0b1016' },
  dateRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing(1), marginBottom: spacing(1.5) },
  dateField: { flex: 1, maxWidth: 160 },
  dateLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', marginBottom: 2 },
  dateInput: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, color: colors.textPrimary, backgroundColor: colors.inputBg, paddingHorizontal: spacing(1), paddingVertical: spacing(0.75), fontSize: 14 },
  clearBtn: { paddingVertical: spacing(0.85), paddingHorizontal: spacing(1) },
  clearTx: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  list: { gap: spacing(1) },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  rowName: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  rowMeta: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  statusPill: { borderWidth: 1, borderColor: colors.warning, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 2 },
  statusTx: { color: colors.warning, fontSize: 11, fontWeight: '700', textTransform: 'capitalize' },
  chevron: { color: colors.textMuted, fontSize: 22, fontWeight: '700' },
  muted: { color: colors.textMuted, fontSize: 13 },
});
