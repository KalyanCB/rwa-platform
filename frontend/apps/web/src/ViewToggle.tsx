import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radius, spacing } from './theme';

export type ViewMode = 'card' | 'table';

// Session-shared preference so the choice carries across Clusters → Sub-clusters → Spaces.
let shared: ViewMode = 'card';

export function useViewMode(): [ViewMode, (m: ViewMode) => void] {
  const [mode, setMode] = useState<ViewMode>(shared);
  return [mode, (m: ViewMode) => { shared = m; setMode(m); }];
}

export function ViewToggle({ mode, onChange }: { mode: ViewMode; onChange: (m: ViewMode) => void }) {
  return (
    <View style={styles.wrap}>
      {(['card', 'table'] as const).map((m) => (
        <Pressable key={m} onPress={() => onChange(m)} style={[styles.btn, mode === m && styles.btnActive]}>
          <Text style={[styles.txt, mode === m && styles.txtActive]}>{m === 'card' ? '▦ Cards' : '☰ Table'}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  btn: { paddingHorizontal: spacing(1.5), paddingVertical: spacing(0.75) },
  btnActive: { backgroundColor: colors.panelElevated },
  txt: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  txtActive: { color: colors.textPrimary },
});
