import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, G, LinearGradient, Rect, Stop } from 'react-native-svg';

import { ICON_PATHS, type IconName } from './icons';
import type { MenuItem } from './nav';
import { colors, radius, spacing } from './theme';

// iOS-style "app icon" tiles — a glossy rounded-square badge with a white glyph,
// one vivid gradient per section. Replaces the earlier animated home tiles
// (parked in frontend/_animated_tiles_backup). No animation — clean & static.

type Grad = readonly [string, string];

// top → bottom gradient per section key (Apple-ish vivid duotones)
const PALETTE: Record<string, Grad> = {
  water: ['#5bb0ff', '#2563eb'],
  electricity: ['#ffd45e', '#f59e0b'],
  stp: ['#3ad8c2', '#0e9f8b'],
  fire: ['#ff9a62', '#ef4444'],
  gas: ['#f6c177', '#d9730d'],
  softservices: ['#a78bfa', '#7c3aed'],
  action: ['#fb7aa8', '#e0407f'],
  issue: ['#f6a35c', '#dd6b20'],
  inventory: ['#7fd1c0', '#148f77'],
  payments: ['#8ea2c4', '#4f628a'],
  utilities: ['#7bd389', '#2f9e5e'],
  garden: ['#8bc34a', '#4a7c2f'],
  exec: ['#5fd38a', '#16a34a'],
  clusters: ['#8ab4ff', '#4f74e3'],
  amc: ['#9aa7bd', '#5b6b86'],
  assets: ['#b7c0cf', '#6b7687'],
  config: ['#b7c0cf', '#6b7687'],
  readings: ['#5fd0e8', '#0ea5c4'],
  members: ['#6ab8ff', '#3d8fd1'],
  access: ['#f0b86e', '#c2821f'],
  approvals: ['#5fd38a', '#16a34a'],
  leases: ['#ffd45e', '#e0a800'],
  compliance: ['#8fb3d9', '#4a73a8'],
};
const DEFAULT_GRAD: Grad = ['#6aa9e0', '#3d8fd1'];

function AppIcon({ icon, grad, size = 56 }: { icon: IconName; grad: Grad; size?: number }) {
  const gid = `aig-${icon}-${grad[1].replace('#', '')}`;
  return (
    <Svg width={size} height={size} viewBox="0 0 56 56">
      <Defs>
        <LinearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={grad[0]} />
          <Stop offset="1" stopColor={grad[1]} />
        </LinearGradient>
        {/* subtle top gloss */}
        <LinearGradient id={`${gid}-gloss`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#ffffff" stopOpacity="0.28" />
          <Stop offset="0.5" stopColor="#ffffff" stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="56" height="56" rx="14" ry="14" fill={`url(#${gid})`} />
      <Rect x="0" y="0" width="56" height="28" rx="14" ry="14" fill={`url(#${gid}-gloss)`} />
      <G transform="translate(16 16)" stroke="#ffffff" strokeWidth={1.9} fill="none"
        strokeLinecap="round" strokeLinejoin="round">
        {ICON_PATHS[icon]}
      </G>
    </Svg>
  );
}

export function AppIconTile({ item }: { item: MenuItem }) {
  const router = useRouter();
  const icon: IconName = item.icon ?? 'grid';
  const grad = PALETTE[item.key] ?? DEFAULT_GRAD;
  const soon = !!item.soon;

  return (
    <Pressable
      disabled={soon}
      onPress={() => item.href && router.push(item.href as never)}
      style={({ pressed }) => [styles.wrap, soon && styles.soon, pressed && !soon && styles.pressed]}
    >
      <View style={styles.card}>
        <View style={styles.head}>
          <AppIcon icon={icon} grad={grad} />
          <View style={styles.headText}>
            <View style={styles.titleRow}>
              <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
              {soon && <View style={styles.badge}><Text style={styles.badgeText}>coming soon</Text></View>}
            </View>
          </View>
        </View>
        <Text style={styles.desc} numberOfLines={3}>{item.desc}</Text>
        {!soon && <Text style={styles.go}>Open →</Text>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { width: 300, maxWidth: '100%' },
  soon: { opacity: 0.5 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  card: {
    backgroundColor: colors.panel, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: spacing(2), minHeight: 150,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5) },
  headText: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), flexWrap: 'wrap' },
  title: { color: colors.textPrimary, fontSize: 17, fontWeight: '700', flexShrink: 1 },
  desc: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(1.25), lineHeight: 18 },
  go: { color: colors.accent, fontSize: 13, fontWeight: '600', marginTop: spacing(1.5) },
  badge: { backgroundColor: colors.panelElevated, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: spacing(0.25) },
  badgeText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
});
