import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import type { ReadingLogOut, ReadingTemplateOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { ElectricityTabs } from '../../../../src/ElectricityTabs';
import { Card, ErrorText } from '../../../../src/components';
import { fmtISTDate, fmtISTTime } from '../../../../src/datetime';
import { colors, spacing } from '../../../../src/theme';

const shortName = (name: string): string =>
  /electricity reading/i.test(name) ? 'Consumption'
    : /dg unit/i.test(name) ? 'DG Units'
    : /diesel stock/i.test(name) ? 'Diesel Stock'
    : /diesel availab/i.test(name) ? 'DG Diesel'
    : name;

type Row = ReadingLogOut & { form: string };

export default function ElectricityRecords() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isPhone = width < 620;
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setErr(null);
    (async () => {
      try {
        const [s, tpls] = await Promise.all([api.admin.getSociety(id), api.admin.listReadingTemplates(id)]);
        setSociety(s);
        const ele = (tpls as ReadingTemplateOut[]).filter((t) => (t.attrs?.group as string | undefined) === 'Electricity Readings');
        const logsPer = await Promise.all(ele.map((t) =>
          api.admin.listReadingLogs(id, { templateId: t.id, limit: 200 })
            .then((ls) => ls.map((l) => ({ ...l, form: shortName(t.name) } as Row)))));
        const all = logsPer.flat().sort((a, b) => (a.taken_at < b.taken_at ? 1 : -1));
        setRows(all);
      } catch (e: any) {
        setErr(e?.message ?? 'Failed to load');
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  useFocusEffect(load);
  const open = (l: Row) => router.push(`/society/${id}/readings/log/${l.id}` as never);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Electricity', href: `/society/${id}/electricity` }, { label: 'Records' }]} />
      <ElectricityTabs id={id ?? ''} active="records" />

      <Text style={styles.h1}>Reading records</Text>
      <Text style={styles.sub}>Every electricity reading round across all forms. Tap one to view or correct its values.</Text>

      {err && <ErrorText>{err}</ErrorText>}
      {loading && <ActivityIndicator style={{ marginTop: spacing(2) }} color={colors.accent} />}

      {!loading && rows.length === 0 && (
        <Card><Text style={styles.empty}>No readings captured yet. Use a form tab above to enter the first round.</Text></Card>
      )}

      {!loading && rows.length > 0 && (
        isPhone ? (
          <View style={{ gap: spacing(1) }}>
            {rows.map((l) => (
              <Pressable key={l.id} onPress={() => open(l)}>
                <Card>
                  <View style={styles.cardTop}>
                    <Text style={styles.cardForm}>{l.form}</Text>
                    <Text style={styles.cardCount}>{l.reading_count} fields</Text>
                  </View>
                  <Text style={styles.cardMeta}>{fmtISTDate(l.taken_at)} · {fmtISTTime(l.taken_at)}{l.reader ? ` · ${l.reader}` : ''}</Text>
                </Card>
              </Pressable>
            ))}
          </View>
        ) : (
          <Card>
            <View style={[styles.row, styles.head]}>
              <Text style={[styles.cForm, styles.hText]}>Form</Text>
              <Text style={[styles.cDate, styles.hText]}>Date</Text>
              <Text style={[styles.cTime, styles.hText]}>Time</Text>
              <Text style={[styles.cReader, styles.hText]}>Reader</Text>
              <Text style={[styles.cCount, styles.hText]}>Fields</Text>
            </View>
            {rows.map((l) => (
              <Pressable key={l.id} onPress={() => open(l)} style={({ hovered }: any) => [styles.row, hovered && styles.rowHover]}>
                <Text style={styles.cForm}>{l.form}</Text>
                <Text style={styles.cDate}>{fmtISTDate(l.taken_at)}</Text>
                <Text style={styles.cTime}>{fmtISTTime(l.taken_at)}</Text>
                <Text style={styles.cReader}>{l.reader ?? '—'}</Text>
                <Text style={styles.cCount}>{l.reading_count}</Text>
              </Pressable>
            ))}
          </Card>
        )
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing(2), gap: spacing(1.5), maxWidth: 860, width: '100%', alignSelf: 'center' },
  h1: { fontSize: 22, fontWeight: '700', color: colors.textPrimary },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: -spacing(0.5) },
  empty: { color: colors.textSecondary, fontSize: 13, fontStyle: 'italic' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardForm: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  cardCount: { color: colors.textSecondary, fontSize: 13 },
  cardMeta: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, borderTopWidth: 1, borderTopColor: colors.border, gap: spacing(1) },
  rowHover: { backgroundColor: colors.panelElevated },
  head: { borderTopWidth: 0 },
  hText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  cForm: { flex: 1.3, color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  cDate: { flex: 1.2, color: colors.textPrimary, fontSize: 14 },
  cTime: { flex: 1, color: colors.textSecondary, fontSize: 14 },
  cReader: { flex: 1.2, color: colors.textPrimary, fontSize: 14 },
  cCount: { flex: 0.7, color: colors.textPrimary, fontSize: 14, textAlign: 'right' },
});
