import { useRouter } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from './theme';

const W = 300;
const H = 150;
const GOLD = '#d4a017';
const GOLD_DIM = 'rgba(212,160,23,0.45)';

/** An animated energy-meter bar that eases up and down. */
function Bar({ left, delay, min, max, dur }: { left: number; delay: number; min: number; max: number; dur: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(v, { toValue: 1, duration: dur, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
        Animated.timing(v, { toValue: 0, duration: dur, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v, delay, dur]);
  const height = v.interpolate({ inputRange: [0, 1], outputRange: [min, max] });
  const opacity = v.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0.95] });
  return <Animated.View style={[styles.bar, { left, height, opacity }]} />;
}

/** Home "Electricity" tile — an equalizer of energy bars under a pulsing bolt. */
export function ElectricityTile({ id }: { id: string }) {
  const router = useRouter();
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: false }),
        Animated.timing(pulse, { toValue: 0, duration: 1100, easing: Easing.in(Easing.quad), useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const boltOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] });
  const boltScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1.08] });

  // seven bars across the base, each with its own rhythm
  const bars = [
    { left: 16, delay: 0, min: 20, max: 70, dur: 760 },
    { left: 54, delay: 220, min: 30, max: 96, dur: 900 },
    { left: 92, delay: 120, min: 24, max: 58, dur: 680 },
    { left: 130, delay: 360, min: 36, max: 104, dur: 980 },
    { left: 168, delay: 80, min: 22, max: 64, dur: 720 },
    { left: 206, delay: 300, min: 34, max: 90, dur: 860 },
    { left: 244, delay: 160, min: 26, max: 76, dur: 800 },
  ];

  return (
    <Pressable
      onPress={() => router.push(`/society/${id}/electricity` as never)}
      style={({ pressed }) => [styles.wrap, pressed && { opacity: 0.92 }]}
    >
      <View style={styles.panel}>
        {/* equalizer bars anchored to the base */}
        {bars.map((b) => <Bar key={b.left} {...b} />)}
        {/* floor glow line */}
        <View style={styles.floor} />
        {/* pulsing bolt */}
        <Animated.Text style={[styles.bolt, { opacity: boltOpacity, transform: [{ scale: boltScale }] }]}>⚡</Animated.Text>
        {/* label */}
        <View style={styles.overlay} pointerEvents="none">
          <Text style={styles.title}>Electricity</Text>
          <Text style={styles.desc}>Consumption · DG · diesel</Text>
          <Text style={styles.go}>Open →</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { width: W, maxWidth: '100%' },
  panel: {
    height: H, borderRadius: 16, borderWidth: 1, borderColor: colors.border,
    backgroundColor: '#1a1407', overflow: 'hidden',
  },
  bar: { position: 'absolute', bottom: 0, width: 26, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: GOLD },
  floor: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: GOLD_DIM },
  bolt: { position: 'absolute', right: 14, top: 10, fontSize: 40 },
  overlay: { flex: 1, padding: spacing(2) },
  title: {
    color: '#ffffff', fontSize: 24, fontWeight: '800',
    textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4,
  },
  desc: {
    color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: spacing(0.5), maxWidth: 210,
    textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3,
  },
  go: {
    color: '#ffffff', fontSize: 13, fontWeight: '700', marginTop: 'auto',
    textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3,
  },
});
