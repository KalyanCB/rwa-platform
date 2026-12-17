import { useRouter } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from './theme';

const W = 300;
const H = 150;
const C0 = 14, C1 = 106, C2 = 198;   // x of each column
const CARD_W = 76;
const BLUE = '#3d8fd1';

/** Home "Action Board" tile — a mini-Kanban with a card flowing To-do → Doing → Done. */
export function ActionTrackerTile({ id }: { id: string }) {
  const router = useRouter();
  const p = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(Animated.timing(p, { toValue: 1, duration: 4200, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [p]);

  // step across the three columns with a dwell in each, then fade out & restart
  const translateX = p.interpolate({ inputRange: [0, 0.28, 0.36, 0.64, 0.72, 1], outputRange: [0, 0, 92, 92, 184, 184] });
  const opacity = p.interpolate({ inputRange: [0, 0.05, 0.92, 1], outputRange: [0, 1, 1, 0] });
  const scale = p.interpolate({ inputRange: [0, 0.07, 0.93, 1], outputRange: [0.9, 1, 1, 0.9] });

  const Card = ({ top, left, dim }: { top: number; left: number; dim?: boolean }) => (
    <View style={[styles.card, { top, left, opacity: dim ? 0.4 : 0.85 }]} />
  );

  return (
    <Pressable onPress={() => router.push(`/society/${id}/action-tracker` as never)} style={({ pressed }) => [styles.wrap, pressed && { opacity: 0.92 }]}>
      <View style={styles.panel}>
        {/* column dividers */}
        <View style={[styles.divider, { left: 98 }]} />
        <View style={[styles.divider, { left: 190 }]} />
        {/* column dots (status) */}
        <View style={[styles.dot, { left: C0, backgroundColor: colors.textMuted }]} />
        <View style={[styles.dot, { left: C1, backgroundColor: BLUE }]} />
        <View style={[styles.dot, { left: C2, backgroundColor: colors.positive }]} />
        {/* resting cards in the columns */}
        <Card top={54} left={C0} />
        <Card top={76} left={C0} dim />
        <Card top={54} left={C2} dim />
        {/* the travelling card */}
        <Animated.View style={[styles.card, styles.activeCard, { top: 54, left: C0, opacity, transform: [{ translateX }, { scale }] }]} />
        {/* label */}
        <View style={styles.overlay} pointerEvents="none">
          <Text style={styles.title}>Action Board</Text>
          <Text style={styles.desc}>Kanban across AFM · FM · CRM · MC</Text>
          <Text style={styles.go}>Open →</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { width: W, maxWidth: '100%' },
  panel: { height: H, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: '#0f1620', overflow: 'hidden' },
  divider: { position: 'absolute', top: 44, bottom: 10, width: 1, backgroundColor: colors.border },
  dot: { position: 'absolute', top: 40, width: 8, height: 8, borderRadius: 4 },
  card: { position: 'absolute', width: CARD_W, height: 15, borderRadius: 4, backgroundColor: 'rgba(120,160,200,0.5)' },
  activeCard: { backgroundColor: BLUE, shadowColor: BLUE, shadowOpacity: 0.6, shadowRadius: 6 },
  overlay: { flex: 1, padding: spacing(2) },
  title: { color: '#ffffff', fontSize: 22, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
  desc: { color: 'rgba(255,255,255,0.82)', fontSize: 12, marginTop: spacing(0.5), maxWidth: 220 },
  go: { color: '#ffffff', fontSize: 13, fontWeight: '700', marginTop: 'auto', textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
});
