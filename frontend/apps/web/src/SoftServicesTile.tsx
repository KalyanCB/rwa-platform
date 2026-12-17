import { useRouter } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from './theme';

const W = 300;
const H = 150;
const GREEN = '#3dba7a';
const ROWS = [
  { top: 44, w: 150, t: 0.12 },
  { top: 70, w: 120, t: 0.34 },
  { top: 96, w: 164, t: 0.56 },
  { top: 122, w: 104, t: 0.78 },
];

/** One checklist row whose box ticks (checkmark pops in) when the sweep passes its threshold. */
function Row({ p, top, w, t }: { p: Animated.Value; top: number; w: number; t: number }) {
  const checkOpacity = p.interpolate({ inputRange: [0, t, t + 0.001, 1], outputRange: [0, 0, 1, 1] });
  const checkScale = p.interpolate({ inputRange: [0, t, Math.min(t + 0.06, 1), 1], outputRange: [0.4, 0.4, 1, 1] });
  const boxBg = p.interpolate({ inputRange: [0, t, t + 0.001, 1], outputRange: ['rgba(61,186,122,0)', 'rgba(61,186,122,0)', GREEN, GREEN] });
  const lineOpacity = p.interpolate({ inputRange: [0, t, t + 0.001, 1], outputRange: [0.3, 0.3, 0.7, 0.7] });
  return (
    <View style={[styles.row, { top }]}>
      <Animated.View style={[styles.box, { backgroundColor: boxBg }]}>
        <Animated.Text style={[styles.check, { opacity: checkOpacity, transform: [{ scale: checkScale }] }]}>✓</Animated.Text>
      </Animated.View>
      <Animated.View style={[styles.line, { width: w, opacity: lineOpacity }]} />
    </View>
  );
}

/** Home "Soft Services" tile — a housekeeping checklist ticking itself off, with a clean sweep. */
export function SoftServicesTile({ id }: { id: string }) {
  const router = useRouter();
  const p = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(p, { toValue: 1, duration: 3600, easing: Easing.linear, useNativeDriver: false }),
      Animated.delay(900),
      Animated.timing(p, { toValue: 0, duration: 500, easing: Easing.in(Easing.quad), useNativeDriver: false }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [p]);

  const sweepY = p.interpolate({ inputRange: [0, 1], outputRange: [40, H - 6] });
  const sweepOpacity = p.interpolate({ inputRange: [0, 0.05, 0.9, 1], outputRange: [0, 0.5, 0.5, 0] });

  return (
    <Pressable onPress={() => router.push(`/society/${id}/softservices` as never)} style={({ pressed }) => [styles.wrap, pressed && { opacity: 0.92 }]}>
      <View style={styles.panel}>
        {ROWS.map((r) => <Row key={r.top} p={p} {...r} />)}
        {/* a soft "clean" highlight sweeping down the list */}
        <Animated.View style={[styles.sweep, { top: sweepY, opacity: sweepOpacity }]} pointerEvents="none" />
        <View style={styles.overlay} pointerEvents="none">
          <Text style={styles.title}>Soft Services</Text>
          <Text style={styles.desc}>Housekeeping checklists · FM/AFM verify</Text>
          <Text style={styles.go}>Open →</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { width: W, maxWidth: '100%' },
  panel: { height: H, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: '#0e1713', overflow: 'hidden' },
  row: { position: 'absolute', left: spacing(2), flexDirection: 'row', alignItems: 'center', gap: 10 },
  box: { width: 16, height: 16, borderRadius: 4, borderWidth: 1.5, borderColor: GREEN, alignItems: 'center', justifyContent: 'center' },
  check: { color: '#06281a', fontSize: 12, fontWeight: '900', lineHeight: 14 },
  line: { height: 7, borderRadius: 4, backgroundColor: 'rgba(61,186,122,0.6)' },
  sweep: { position: 'absolute', left: 0, right: 0, height: 10, backgroundColor: 'rgba(61,186,122,0.18)' },
  overlay: { flex: 1, padding: spacing(2), alignItems: 'flex-end' },
  title: { color: '#ffffff', fontSize: 22, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  desc: { color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: spacing(0.5), maxWidth: 200, textAlign: 'right', textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
  go: { color: '#ffffff', fontSize: 13, fontWeight: '700', marginTop: 'auto', textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
});
