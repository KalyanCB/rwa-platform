import { useRouter } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from './theme';

const TANK_W = 300;
const TANK_H = 150;
const LINE = TANK_H * 0.52;        // waterline from the top
const BLOB = 560;                  // wave blob size (wider than the tank so it fills edge-to-edge)
const BLOB_LEFT = (TANK_W - BLOB) / 2;

/** A rising air bubble inside the water. */
function Bubble({ delay, left, size }: { delay: number; left: number; size: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(v, { toValue: 1, duration: 2600, easing: Easing.out(Easing.quad), useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v, delay]);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [0, -(TANK_H - LINE - 14)] });
  const opacity = v.interpolate({ inputRange: [0, 0.1, 0.85, 1], outputRange: [0, 0.55, 0.45, 0] });
  return (
    <Animated.View
      style={[styles.bubble, { left, width: size, height: size, borderRadius: size / 2, transform: [{ translateY }], opacity }]}
    />
  );
}

/** Home "Water" tile — a glass tank with two counter-rotating wave crests. */
export function WaterTankTile({ id }: { id: string }) {
  const router = useRouter();
  const rotA = useRef(new Animated.Value(0)).current;
  const rotB = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const spin = (v: Animated.Value, ms: number) =>
      Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: false }));
    const a = spin(rotA, 9000);
    const b = spin(rotB, 7000);
    a.start();
    b.start();
    return () => { a.stop(); b.stop(); };
  }, [rotA, rotB]);

  const spinA = rotA.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const spinB = rotB.interpolate({ inputRange: [0, 1], outputRange: ['360deg', '0deg'] });

  return (
    <Pressable
      onPress={() => router.push(`/society/${id}/water/dashboard` as never)}
      style={({ pressed }) => [styles.wrap, pressed && { opacity: 0.92 }]}
    >
      <View style={styles.tank}>
        {/* solid water body below the line */}
        <View style={styles.body} />
        {/* two spinning squircles whose curved edges sweep as waves at the surface */}
        <Animated.View style={[styles.wave, styles.waveBack, { transform: [{ rotate: spinB }] }]} />
        <Animated.View style={[styles.wave, styles.waveFront, { transform: [{ rotate: spinA }] }]} />
        {/* bubbles rising through the water */}
        <Bubble delay={0} left={42} size={8} />
        <Bubble delay={800} left={120} size={6} />
        <Bubble delay={1600} left={210} size={11} />
        <Bubble delay={1150} left={165} size={5} />
        <Bubble delay={400} left={255} size={7} />
        {/* label (kept on the dark upper glass) */}
        <View style={styles.overlay} pointerEvents="none">
          <Text style={styles.title}>Water</Text>
          <Text style={styles.desc}>Dashboard · readings · inlets · tanks</Text>
          <Text style={styles.go}>Open →</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { width: TANK_W, maxWidth: '100%' },
  tank: {
    height: TANK_H, borderRadius: 16, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.inputBg, overflow: 'hidden',
  },
  body: { position: 'absolute', left: 0, right: 0, bottom: 0, height: TANK_H - LINE, backgroundColor: '#2d74ab' },
  wave: { position: 'absolute', width: BLOB, height: BLOB, left: BLOB_LEFT, borderRadius: BLOB * 0.42 },
  // the squircle's rounded top edge sits at the waterline; spinning sweeps the crest.
  // back wave sits a touch lower & lighter; front wave is the main crest.
  waveBack: { top: LINE + 2, backgroundColor: 'rgba(74,150,205,0.55)' },
  waveFront: { top: LINE - 6, backgroundColor: '#2d74ab' },
  bubble: { position: 'absolute', bottom: 10, backgroundColor: 'rgba(255,255,255,0.55)' },
  overlay: { flex: 1, padding: spacing(2) },
  title: {
    color: '#ffffff', fontSize: 24, fontWeight: '800',
    textShadowColor: 'rgba(0,0,0,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3,
  },
  desc: { color: 'rgba(255,255,255,0.82)', fontSize: 12, marginTop: spacing(0.5), maxWidth: 210 },
  go: {
    color: '#ffffff', fontSize: 13, fontWeight: '700', marginTop: 'auto',
    textShadowColor: 'rgba(0,0,0,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3,
  },
});
