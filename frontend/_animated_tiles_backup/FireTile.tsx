import { useRouter } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { colors, spacing } from './theme';

const W = 300;
const H = 150;
const AFlame = Animated.createAnimatedComponent(Svg);

/** A single flickering flame — flutters in height and glow on its own rhythm. */
function Flame({ left, bottom, size, delay, dur, color }: { left: number; bottom: number; size: number; delay: number; dur: number; color: string }) {
  const f = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(f, { toValue: 1, duration: dur, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(f, { toValue: 0, duration: dur * 1.1, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [f, delay, dur]);
  const scaleY = f.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1.15] });
  const scaleX = f.interpolate({ inputRange: [0, 1], outputRange: [1.05, 0.9] });
  const opacity = f.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] });
  return (
    <AFlame
      width={size} height={size} viewBox="0 0 24 24"
      style={{ position: 'absolute', left, bottom, opacity, transform: [{ scaleY }, { scaleX }] }}
    >
      <Path
        d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"
        fill={color}
      />
    </AFlame>
  );
}

/** A rising ember that drifts up and fades. */
function Ember({ x, delay, dur, size }: { x: number; delay: number; dur: number; size: number }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: dur, delay, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [t, delay, dur]);
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [0, -70] });
  const translateX = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, x % 2 ? 6 : -6, 0] });
  const opacity = t.interpolate({ inputRange: [0, 0.2, 0.8, 1], outputRange: [0, 1, 0.4, 0] });
  return <Animated.View style={[styles.ember, { left: x, width: size, height: size, borderRadius: size / 2, opacity, transform: [{ translateY }, { translateX }] }]} />;
}

/** Home "Fire" tile — flickering flames with drifting embers over a warm glow. */
export function FireTile({ id }: { id: string }) {
  const router = useRouter();
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 1200, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
        Animated.timing(glow, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [glow]);
  const glowOpacity = glow.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.5] });

  const flames = [
    { left: 20, bottom: 2, size: 58, delay: 0, dur: 420, color: '#ff8a3d' },
    { left: 44, bottom: 0, size: 86, delay: 160, dur: 520, color: '#ff5b2e' },
    { left: 82, bottom: 4, size: 52, delay: 320, dur: 380, color: '#ffb547' },
  ];
  const embers = [
    { x: 40, delay: 0, dur: 2200, size: 4 },
    { x: 70, delay: 700, dur: 2600, size: 3 },
    { x: 95, delay: 1200, dur: 2400, size: 4 },
    { x: 58, delay: 1800, dur: 2800, size: 3 },
  ];

  return (
    <Pressable
      onPress={() => router.push(`/society/${id}/fire` as never)}
      style={({ pressed }) => [styles.wrap, pressed && { opacity: 0.92 }]}
    >
      <View style={styles.panel}>
        {/* warm floor glow */}
        <Animated.View style={[styles.glow, { opacity: glowOpacity }]} />
        {flames.map((f, i) => <Flame key={i} {...f} />)}
        {embers.map((e, i) => <Ember key={i} {...e} />)}
        {/* label */}
        <View style={styles.overlay} pointerEvents="none">
          <Text style={styles.title}>Fire</Text>
          <Text style={styles.desc}>Alarm status · block-wise daily check</Text>
          <Text style={styles.go}>Open →</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { width: W, maxWidth: '100%' },
  panel: { height: H, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: '#1c0d07', overflow: 'hidden' },
  glow: { position: 'absolute', left: -20, right: 120, bottom: -30, height: 90, borderRadius: 60, backgroundColor: '#ff5b2e' },
  ember: { position: 'absolute', bottom: 40, backgroundColor: '#ffcf8a' },
  overlay: { flex: 1, padding: spacing(2), alignItems: 'flex-end' },
  title: { color: '#ffffff', fontSize: 24, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  desc: { color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: spacing(0.5), maxWidth: 190, textAlign: 'right', textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
  go: { color: '#ffffff', fontSize: 13, fontWeight: '700', marginTop: 'auto', textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
});
