import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { PpmCalendarOut, PpmCalRow } from '@rwa/api';

import { api } from './api';
import { Card, ErrorText } from './components';
import { colors, radius, spacing } from './theme';

const WEEKS = 52;
const RANK: Record<string, number> = { W: 0, M: 1, Q: 2, H: 3, A: 4 };
const CODE_COLOR: Record<string, string> = {
  W: colors.textMuted, M: colors.accent, Q: colors.positive, H: colors.warning, A: colors.negative,
};
const CODE_LABEL: Record<string, string> = {
  M: 'Monthly', Q: 'Quarterly', H: 'Half-yearly', A: 'Annual', W: 'Weekly',
};
const SYSTEMS = ['Electrical', 'Fire & Safety', 'Plumbing', 'Mechanical', 'HVAC'];
// Month boundaries across 52 weeks (approx 4.33 wk/month).
const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

type ClassRow = { key: string; label: string; system: string; statutory: boolean; count: number; cells: Record<number, { code: string; n: number }> };

function aggregate(rows: PpmCalRow[]): ClassRow[] {
  const byClass: Record<string, ClassRow> = {};
  for (const r of rows) {
    const c = byClass[r.class_key] ?? (byClass[r.class_key] = {
      key: r.class_key, label: r.class_label, system: r.system, statutory: r.statutory, count: 0, cells: {},
    });
    c.count += 1;
    for (const [wk, code] of Object.entries(r.cells)) {
      const w = Number(wk);
      const cur = c.cells[w];
      if (!cur) c.cells[w] = { code, n: 1 };
      else { cur.n += 1; if ((RANK[code] ?? 0) > (RANK[cur.code] ?? 0)) cur.code = code; }
    }
  }
  return Object.values(byClass).sort((a, b) => a.label.localeCompare(b.label));
}

/** The 52-week PPM plan — workload bar + class × week matrix. */
export function PpmCalendar({ id }: { id: string }) {
  const [cal, setCal] = useState<PpmCalendarOut | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    if (!id) return;
    api.admin.ppmCalendar(id).then(setCal).catch((e) => setErr(e instanceof Error ? e.message : 'Failed'));
  }, [id]);
  React.useEffect(() => { load(); }, [load]);

  if (err) return <ErrorText>{err}</ErrorText>;
  if (!cal) return <ActivityIndicator style={{ marginTop: spacing(3) }} />;

  const classes = aggregate(cal.rows);
  const maxLoad = Math.max(1, ...cal.weekly_load);

  return (
    <View>
      <Card>
        <View style={styles.statRow}>
          <Stat n={cal.rows.length} label="Assets in plan" />
          <Stat n={cal.service_total} label={`Services · ${cal.year}`} />
          <Stat n={cal.statutory_assets} label="Statutory" tone={colors.warning} />
        </View>
        <Text style={styles.cap}>Weekly workload (services scheduled per week — smoothed across the year)</Text>
        <View style={styles.loadBar}>
          {cal.weekly_load.map((v, i) => (
            <View key={i} style={styles.loadCol}>
              <View style={[styles.loadFill, { height: 4 + (v / maxLoad) * 36 }]} />
            </View>
          ))}
        </View>
        <View style={styles.legend}>
          {['M', 'Q', 'H', 'A'].map((c) => (
            <View key={c} style={styles.legItem}>
              <View style={[styles.swatch, { backgroundColor: CODE_COLOR[c] }]} />
              <Text style={styles.legTxt}>{CODE_LABEL[c]}</Text>
            </View>
          ))}
        </View>
      </Card>

      <View style={styles.matrix}>
        {/* frozen label column */}
        <View style={styles.labelCol}>
          <View style={styles.hdrSpacer} />
          {SYSTEMS.filter((sys) => classes.some((c) => c.system === sys)).map((sys) => (
            <View key={sys}>
              <Text style={styles.sysHead} numberOfLines={1}>{sys}</Text>
              {classes.filter((c) => c.system === sys).map((c) => (
                <View key={c.key} style={styles.labelCell}>
                  <Text style={styles.rowLabel} numberOfLines={1}>
                    {c.label} {c.statutory && <Text style={styles.statFlag}>⚖</Text>}
                  </Text>
                  <Text style={styles.rowSub}>{c.count}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
        {/* scrollable week cells */}
        <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ paddingBottom: spacing(1) }}>
          <View>
            <View style={styles.hdrRow}>
              {Array.from({ length: WEEKS }, (_, i) => {
                const month = Math.floor((i / WEEKS) * 12);
                const firstOfMonth = Math.floor(((i - 1) / WEEKS) * 12) !== month;
                return <Text key={i} style={styles.wkHdr}>{firstOfMonth ? MONTHS[month] : ''}</Text>;
              })}
            </View>
            {SYSTEMS.filter((sys) => classes.some((c) => c.system === sys)).map((sys) => (
              <View key={sys}>
                <Text style={[styles.sysHead, { opacity: 0 }]} numberOfLines={1}>{sys}</Text>
                {classes.filter((c) => c.system === sys).map((c) => (
                  <View key={c.key} style={styles.cellRow}>
                    {Array.from({ length: WEEKS }, (_, i) => {
                      const cell = c.cells[i + 1];
                      return (
                        <View key={i} style={[styles.cell, i % 2 === 0 && styles.cellAlt]}>
                          {cell && <View style={[styles.mark, { backgroundColor: CODE_COLOR[cell.code] }]}>
                            <Text style={styles.markTxt}>{cell.code}</Text>
                          </View>}
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

function Stat({ n, label, tone }: { n: number; label: string; tone?: string }) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statN, tone ? { color: tone } : null]}>{n}</Text>
      <Text style={styles.statL}>{label}</Text>
    </View>
  );
}

const CW = 18;   // cell width
const LW = 150;  // label width
const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', gap: spacing(1), marginBottom: spacing(1) },
  stat: { flex: 1, alignItems: 'center' },
  statN: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  statL: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  cap: { color: colors.textSecondary, fontSize: 12, marginBottom: spacing(0.5) },
  loadBar: { flexDirection: 'row', alignItems: 'flex-end', height: 44, gap: 1 },
  loadCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  loadFill: { width: '100%', backgroundColor: colors.accent, borderRadius: 1, minWidth: 3 },
  legend: { flexDirection: 'row', gap: spacing(1.5), marginTop: spacing(1) },
  legItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  swatch: { width: 10, height: 10, borderRadius: 2 },
  legTxt: { color: colors.textMuted, fontSize: 11 },
  matrix: { flexDirection: 'row', marginTop: spacing(1) },
  labelCol: { width: LW },
  hdrSpacer: { height: 16 },
  hdrRow: { flexDirection: 'row', alignItems: 'flex-end', height: 16 },
  wkHdr: { width: CW, textAlign: 'center', color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  sysHead: { color: colors.textSecondary, fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: spacing(1), marginBottom: 2, height: 24 },
  cellRow: { flexDirection: 'row', alignItems: 'center', height: 24 },
  labelCell: { height: 24, paddingRight: spacing(0.5), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowLabel: { color: colors.textPrimary, fontSize: 12, flex: 1 },
  rowSub: { color: colors.textMuted, fontSize: 10, marginLeft: 4 },
  statFlag: { color: colors.warning, fontSize: 11 },
  cell: { width: CW, height: 22, alignItems: 'center', justifyContent: 'center' },
  cellAlt: { backgroundColor: 'rgba(255,255,255,0.02)' },
  mark: { width: 15, height: 18, borderRadius: 3, alignItems: 'center', justifyContent: 'center' },
  markTxt: { color: '#0b0f14', fontSize: 9, fontWeight: '800' },
});
