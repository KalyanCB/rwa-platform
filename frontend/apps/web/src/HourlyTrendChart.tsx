// Rolling hourly water-consumption bars. Shared by the Water Dashboard and the
// Executive Dashboard's water detail. Pure Views (no chart lib). Estimated hours
// (averaged across a gap with no reading) render lighter; hours with inflow get a
// small cyan cap so a refill reads as "water in", not usage.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { HourPoint } from '@rwa/api';

import { colors, spacing } from './theme';

export function HourlyTrendChart({ hours, peak, height = 90 }: {
  hours: HourPoint[]; peak: number; height?: number;
}) {
  const max = Math.max(peak, 1);
  const hasData = hours.some((h) => h.consumption_kl > 0 || h.inflow_kl > 0);
  if (!hasData) {
    return <Text style={styles.empty}>No hourly readings in the last 24 h yet — log the hourly round to build the trend.</Text>;
  }
  return (
    <View>
      <View style={[styles.chart, { height }]}>
        {hours.map((h, i) => {
          const bh = Math.max(h.consumption_kl > 0 ? 3 : 0, (h.consumption_kl / max) * (height - 16));
          const showLabel = i % 4 === 0; // every 4 h
          return (
            <View key={h.hour} style={styles.col}>
              <View style={styles.barArea}>
                {h.inflow_kl > 0 && <View style={styles.inflowDot} />}
                <View style={[styles.bar, {
                  height: bh,
                  backgroundColor: h.estimated ? colors.border : colors.accent,
                  borderWidth: h.estimated ? 1 : 0,
                  borderColor: colors.accent,
                }]} />
              </View>
              <Text style={styles.xlabel}>{showLabel ? h.label.slice(0, 2) : ''}</Text>
            </View>
          );
        })}
      </View>
      <View style={styles.legend}>
        <View style={styles.legItem}><View style={[styles.swatch, { backgroundColor: colors.accent }]} /><Text style={styles.legTx}>consumption</Text></View>
        <View style={styles.legItem}><View style={[styles.swatch, { backgroundColor: colors.border, borderWidth: 1, borderColor: colors.accent }]} /><Text style={styles.legTx}>estimated (gap)</Text></View>
        <View style={styles.legItem}><View style={styles.dotSwatch} /><Text style={styles.legTx}>water in</Text></View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  col: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' },
  barArea: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '72%', borderRadius: 2, minHeight: 0 },
  inflowDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#3dd6c4', marginBottom: 2 },
  xlabel: { color: colors.textMuted, fontSize: 9, marginTop: 3 },
  legend: { flexDirection: 'row', gap: spacing(1.5), marginTop: spacing(1), flexWrap: 'wrap' },
  legItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  swatch: { width: 10, height: 10, borderRadius: 2 },
  dotSwatch: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#3dd6c4' },
  legTx: { color: colors.textSecondary, fontSize: 11 },
  empty: { color: colors.textMuted, fontSize: 12, fontStyle: 'italic' },
});
