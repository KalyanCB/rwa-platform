import { useRouter } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { colors, spacing } from './theme';

const W = 300;
const H = 150;
const LINE = H * 0.46;            // waterline from the top

// A seamless wave: 2 identical periods across 2·W, closed to the floor to fill the body.
// Translating the layer by exactly W loops seamlessly.
function wavePath(amp: number, base: number): string {
  const steps = 48;
  const span = W * 2;
  let d = `M0 ${base.toFixed(1)}`;
  for (let i = 1; i <= steps; i++) {
    const x = (span / steps) * i;
    const y = base - amp * Math.sin((i / steps) * 2 * (2 * Math.PI)); // 2 full waves over 2W → wavelength W
    d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return `${d} L${span} ${H} L0 ${H} Z`;
}

/** One translating wave layer (an SVG wave 2·W wide sliding left on a seamless loop). */
function WaveLayer({ amp, base, dur, fill, opacity }: { amp: number; base: number; dur: number; fill: string; opacity: number }) {
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(x, { toValue: 1, duration: dur, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [x, dur]);
  const translateX = x.interpolate({ inputRange: [0, 1], outputRange: [0, -W] });
  return (
    <Animated.View style={[styles.wave, { opacity, transform: [{ translateX }] }]}>
      <Svg width={W * 2} height={H}>
        <Path d={wavePath(amp, base)} fill={fill} />
      </Svg>
    </Animated.View>
  );
}

/** A rising, gently swaying air bubble. */
function Bubble({ delay, left, size }: { delay: number; left: number; size: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(v, { toValue: 1, duration: 2800, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v, delay]);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [0, -(H - LINE - 16)] });
  const translateX = v.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, 3, -3, 2, 0] });
  const opacity = v.interpolate({ inputRange: [0, 0.1, 0.85, 1], outputRange: [0, 0.6, 0.45, 0] });
  return <Animated.View style={[styles.bubble, { left, width: size, height: size, borderRadius: size / 2, opacity, transform: [{ translateY }, { translateX }] }]} />;
}

/** Home "Water" tile — a glass tank with two parallax SVG waves and rising bubbles. */
export function WaterTankTile({ id }: { id: string }) {
  const router = useRouter();
  const shimmer = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(shimmer, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(shimmer, { toValue: 0, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [shimmer]);
  const glintX = shimmer.interpolate({ inputRange: [0, 1], outputRange: [-60, W + 60] });

  return (
    <Pressable onPress={() => router.push(`/society/${id}/water/dashboard` as never)} style={({ pressed }) => [styles.wrap, pressed && { opacity: 0.92 }]}>
      <View style={styles.tank}>
        {/* solid deep-water base below the waves */}
        <View style={styles.deep} />
        {/* back then front wave (parallax: back slower & lighter) */}
        <WaveLayer amp={6} base={LINE + 6} dur={8200} fill="rgba(74,150,205,0.5)" opacity={1} />
        <WaveLayer amp={9} base={LINE} dur={5200} fill="#2d74ab" opacity={1} />
        {/* surface glint sweeping across the waterline */}
        <Animated.View style={[styles.glint, { top: LINE - 10, transform: [{ translateX: glintX }, { rotate: '18deg' }] }]} pointerEvents="none" />
        {/* bubbles */}
        <Bubble delay={0} left={46} size={8} />
        <Bubble delay={900} left={120} size={6} />
        <Bubble delay={1700} left={210} size={11} />
        <Bubble delay={1250} left={168} size={5} />
        <Bubble delay={450} left={258} size={7} />
        {/* label */}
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
  wrap: { width: W, maxWidth: '100%' },
  tank: { height: H, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.inputBg, overflow: 'hidden' },
  deep: { position: 'absolute', left: 0, right: 0, bottom: 0, height: H - LINE, backgroundColor: '#235d8a' },
  wave: { position: 'absolute', left: 0, top: 0, width: W * 2, height: H },
  glint: { position: 'absolute', left: 0, width: 46, height: 60, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 24 },
  bubble: { position: 'absolute', bottom: 12, backgroundColor: 'rgba(255,255,255,0.55)' },
  overlay: { flex: 1, padding: spacing(2) },
  title: { color: '#ffffff', fontSize: 24, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
  desc: { color: 'rgba(255,255,255,0.82)', fontSize: 12, marginTop: spacing(0.5), maxWidth: 210 },
  go: { color: '#ffffff', fontSize: 13, fontWeight: '700', marginTop: 'auto', textShadowColor: 'rgba(0,0,0,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
});
