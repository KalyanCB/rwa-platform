import { useRouter } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from './theme';

const W = 300;
const H = 150;
const TEAL = '#1bb39b';
const TEAL_SOFT = '#bdf5ea';

/** One rising aeration bubble — floats up from a diffuser and fades near the surface. */
function Bubble({ x, delay, size, dur }: { x: number; delay: number; size: number; dur: number }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(t, { toValue: 1, duration: dur, delay, easing: Easing.linear, useNativeDriver: false }),
    );
    loop.start();
    return () => loop.stop();
  }, [t, delay, dur]);
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [0, -96] });
  const translateX = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, x % 2 ? 4 : -4, 0] });
  const opacity = t.interpolate({ inputRange: [0, 0.12, 0.8, 1], outputRange: [0, 0.9, 0.45, 0] });
  const scale = t.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.15] });
  return (
    <Animated.View
      style={[styles.bubble, { left: x, width: size, height: size, borderRadius: size / 2, opacity, transform: [{ translateY }, { translateX }, { scale }] }]}
    />
  );
}

/**
 * Home "STP" tile — an aeration tank: columns of bubbles rise through treated (teal)
 * water above a diffuser, with a gently flowing surface. Distinct from the Water tank tile.
 */
export function StpTile({ id }: { id: string }) {
  const router = useRouter();
  const flow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(flow, { toValue: 1, duration: 3400, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
        Animated.timing(flow, { toValue: 0, duration: 3400, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [flow]);
  const surfaceX = flow.interpolate({ inputRange: [0, 1], outputRange: [-14, 14] });

  const bubbles = [
    { x: 30, delay: 0, size: 7, dur: 2600 },
    { x: 38, delay: 900, size: 5, dur: 3000 },
    { x: 96, delay: 400, size: 8, dur: 2800 },
    { x: 104, delay: 1500, size: 5, dur: 3200 },
    { x: 165, delay: 200, size: 7, dur: 2700 },
    { x: 174, delay: 1100, size: 6, dur: 3100 },
    { x: 232, delay: 700, size: 6, dur: 2900 },
    { x: 240, delay: 1800, size: 5, dur: 3300 },
  ];

  return (
    <Pressable
      onPress={() => router.push(`/society/${id}/stp` as never)}
      style={({ pressed }) => [styles.wrap, pressed && { opacity: 0.92 }]}
    >
      <View style={styles.panel}>
        {/* treated water body */}
        <View style={styles.body} />
        {/* flowing surface sheen */}
        <Animated.View style={[styles.surface, { transform: [{ translateX: surfaceX }] }]} />
        {/* diffuser line near the floor */}
        <View style={styles.diffuser} />
        {bubbles.map((b, i) => <Bubble key={i} {...b} />)}
        {/* inlet (left) & outlet (right) pipe hints */}
        <View style={[styles.pipe, { left: 0, top: 50 }]} />
        <View style={[styles.pipe, { right: 0, top: 96 }]} />
        {/* label */}
        <View style={styles.overlay} pointerEvents="none">
          <Text style={styles.title}>STP</Text>
          <Text style={styles.desc}>Inlet · outlet · water treated</Text>
          <Text style={styles.go}>Open →</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { width: W, maxWidth: '100%' },
  panel: { height: H, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: '#07201d', overflow: 'hidden' },
  body: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 112, backgroundColor: '#0f6f61', opacity: 0.6 },
  surface: { position: 'absolute', left: -20, right: -20, bottom: 108, height: 10, borderRadius: 6, backgroundColor: TEAL, opacity: 0.5 },
  diffuser: { position: 'absolute', left: 20, right: 20, bottom: 12, height: 3, borderRadius: 2, backgroundColor: TEAL, opacity: 0.6 },
  bubble: { position: 'absolute', bottom: 14, backgroundColor: TEAL_SOFT },
  pipe: { position: 'absolute', width: 18, height: 10, backgroundColor: TEAL, opacity: 0.7, borderRadius: 2 },
  overlay: { flex: 1, padding: spacing(2) },
  title: { color: '#ffffff', fontSize: 24, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  desc: { color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: spacing(0.5), maxWidth: 210, textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
  go: { color: '#ffffff', fontSize: 13, fontWeight: '700', marginTop: 'auto', textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
});
