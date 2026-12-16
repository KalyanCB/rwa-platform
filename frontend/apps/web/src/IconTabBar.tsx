import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from './icons';
import { colors, radius, spacing } from './theme';

export type IconTabItem = {
  key: string;
  label: string;
  icon: IconName;
  active: boolean;
  onPress: () => void;
};

/**
 * A compact, space-saving tab strip: the active tab shows icon + label, the rest collapse
 * to just their icon. Desktop reveals a collapsed tab's label on hover. Touch has no hover,
 * so the first tap on a collapsed tab expands it (peek) and a second tap navigates.
 * Horizontally scrollable so it never overflows.
 */
export function IconTabBar({ tabs }: { tabs: IconTabItem[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const [peek, setPeek] = useState<string | null>(null); // touch: tab revealed but not yet navigated
  const canHover = useMemo(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  }, []);

  const press = (t: IconTabItem) => {
    if (canHover || t.active || peek === t.key) { setPeek(null); t.onPress(); }
    else setPeek(t.key); // first tap on a collapsed tab reveals its label
  };

  return (
    <View style={styles.bar}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {tabs.map((t) => {
          const expanded = t.active || hover === t.key || peek === t.key;
          return (
            <Pressable
              key={t.key}
              onPress={() => press(t)}
              onHoverIn={() => setHover(t.key)}
              onHoverOut={() => setHover((h) => (h === t.key ? null : h))}
              style={[styles.tab, expanded && styles.tabWide, t.active && styles.tabOn]}
              hitSlop={4}
              accessibilityLabel={t.label}
            >
              <Icon name={t.icon} size={19} color={t.active ? colors.accent : colors.textSecondary} />
              {expanded && (
                <Text numberOfLines={1} style={[styles.label, t.active && styles.labelOn]}>{t.label}</Text>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: spacing(2) },
  row: { flexDirection: 'row', gap: spacing(0.5), paddingHorizontal: spacing(0.5) },
  tab: {
    flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: spacing(0.75),
    paddingVertical: spacing(1), paddingHorizontal: spacing(1.25),
    borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -1,
    borderTopLeftRadius: radius.sm, borderTopRightRadius: radius.sm,
  },
  tabWide: { backgroundColor: colors.panel },
  tabOn: { borderBottomColor: colors.accent, backgroundColor: 'transparent' },
  label: { color: colors.textSecondary, fontSize: 14, fontWeight: '700' },
  labelOn: { color: colors.accent, fontWeight: '800' },
});
