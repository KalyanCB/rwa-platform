// Rolling hourly water-consumption bars. Shared by the Water Dashboard and the
// Executive Dashboard's water detail. Pure Views (no chart lib). Estimated hours
// (averaged across a gap with no reading) render lighter; hours with inflow get a
// small cyan cap so a refill reads as "water in", not usage. Each bar shows its
// value above it (reserved rows keep the bars aligned) and reveals full detail on
// hover (web) or tap (mobile).
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { HourPoint } from '@rwa/api';

import { colors, spacing } from './theme';

const VAL_ROW = 12; // reserved height above each bar for its value label
const X_ROW = 13;   // reserved height below for the hour label

// "HH:00" (IST) -> "7a" / "12p" so the axis reads as a clock, not a date.
function fmtHour(hhmm: string): string {
  const hr = parseInt(hhmm.slice(0, 2), 10);
  if (Number.isNaN(hr)) return hhmm;
  const ap = hr < 12 ? 'a' : 'p';
  const h12 = hr % 12 === 0 ? 12 : hr % 12;
  return `${h12}${ap}`;
}

export function HourlyTrendChart({ hours, peak, height = 100 }: {
  hours: HourPoint[]; peak: number; height?: number;
}) {
  const [sel, setSel] = useState<number | null>(null);
  const max = Math.max(peak, 1);
  const barMax = Math.max(8, height - VAL_ROW - X_ROW);
  const hasData = hours.some((h) => h.consumption_kl > 0 || h.inflow_kl > 0);
  if (!hasData) {
    return <Text style={styles.empty}>No hourly readings in the last 24 h yet — log the hourly round to build the trend.</Text>;
  }
  // Newest first: "now" (today) on the left, running back to ~24 h ago (yesterday).
  const ordered = [...hours].reverse();
  const active = sel != null ? ordered[sel] : null;
  return (
    <View>
      {/* tooltip line — fixed height so the layout never jumps */}
      <View style={styles.tipRow}>
        {active ? (
          <Text style={styles.tip}>
            <Text style={styles.tipStrong}>{active.label}</Text>
            {`  ${active.consumption_kl} KL used`}
            {active.inflow_kl > 0 ? `  ·  +${active.inflow_kl} KL in` : ''}
            {active.estimated ? '  ·  estimated (averaged across a gap)' : ''}
          </Text>
        ) : (
          <Text style={styles.tipHint}>hover or tap a bar for the hour’s detail</Text>
        )}
      </View>

      <View style={[styles.chart, { height }]}>
        {ordered.map((h, i) => {
          const on = h.consumption_kl > 0;
          const bh = on ? Math.max(3, (h.consumption_kl / max) * barMax) : 0;
          const isSel = sel === i;
          const isNow = i === 0;
          const xlabel = isNow ? 'now' : (i % 6 === 0 ? fmtHour(h.label) : '');
          return (
            <Pressable
              key={h.hour}
              style={styles.col}
              onHoverIn={() => setSel(i)}
              onHoverOut={() => setSel((p) => (p === i ? null : p))}
              onPress={() => setSel((p) => (p === i ? null : i))}
            >
              <View style={styles.valBox}>
                <Text style={[styles.valTx, isSel && styles.valTxSel]} numberOfLines={1}>
                  {on ? Math.round(h.consumption_kl) : ''}
                </Text>
              </View>
              <View style={styles.barArea}>
                {h.inflow_kl > 0 && <View style={styles.inflowDot} />}
                <View style={[styles.bar, {
                  height: bh,
                  backgroundColor: h.estimated ? colors.border : colors.accent,
                  borderWidth: h.estimated ? 1 : 0,
                  borderColor: colors.accent,
                  opacity: sel == null || isSel ? 1 : 0.45,
                }]} />
              </View>
              <Text style={[styles.xlabel, isNow && styles.xlabelNow]} numberOfLines={1}>{xlabel}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.dirCaption}>◀ now (today) · 24 h ago (yesterday) ▶</Text>

      <View style={styles.legend}>
        <View style={styles.legItem}><View style={[styles.swatch, { backgroundColor: colors.accent }]} /><Text style={styles.legTx}>consumption</Text></View>
        <View style={styles.legItem}><View style={[styles.swatch, { backgroundColor: colors.border, borderWidth: 1, borderColor: colors.accent }]} /><Text style={styles.legTx}>estimated (gap)</Text></View>
        <View style={styles.legItem}><View style={styles.dotSwatch} /><Text style={styles.legTx}>water in</Text></View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tipRow: { minHeight: 18, justifyContent: 'center', marginBottom: 2 },
  tip: { color: colors.textPrimary, fontSize: 12 },
  tipStrong: { fontWeight: '800', color: colors.accent },
  tipHint: { color: colors.textMuted, fontSize: 11, fontStyle: 'italic' },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  col: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' },
  valBox: { height: VAL_ROW, justifyContent: 'flex-end' },
  valTx: { color: colors.textMuted, fontSize: 8, fontWeight: '600' },
  valTxSel: { color: colors.accent, fontWeight: '800' },
  barArea: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '72%', borderRadius: 2, minHeight: 0 },
  inflowDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#3dd6c4', marginBottom: 2 },
  xlabel: { color: colors.textMuted, fontSize: 9, marginTop: 3, height: X_ROW },
  xlabelNow: { color: colors.accent, fontWeight: '800' },
  dirCaption: { color: colors.textMuted, fontSize: 10, marginTop: 4 },
  legend: { flexDirection: 'row', gap: spacing(1.5), marginTop: spacing(1), flexWrap: 'wrap' },
  legItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  swatch: { width: 10, height: 10, borderRadius: 2 },
  dotSwatch: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#3dd6c4' },
  legTx: { color: colors.textSecondary, fontSize: 11 },
  empty: { color: colors.textMuted, fontSize: 12, fontStyle: 'italic' },
});
