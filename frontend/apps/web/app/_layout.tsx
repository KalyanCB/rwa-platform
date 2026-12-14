import { Slot, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuthStore } from '../src/store';
import { colors, spacing } from '../src/theme';

export default function RootLayout() {
  const pathname = usePathname();
  const router = useRouter();
  const status = useAuthStore((s) => s.status);
  const me = useAuthStore((s) => s.me);
  const clear = useAuthStore((s) => s.clear);
  const hydrate = useAuthStore((s) => s.hydrate);

  const identity = me?.kind === 'member'
    ? `${me.name} · ${me.role ?? me.tier}${me.tier ? ` (${me.tier})` : ''}`
    : 'App Admin Console';

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const isLogin = pathname === '/login';

  useEffect(() => {
    if (status === 'bootstrapping') return;
    if (status === 'unauthenticated' && !isLogin) {
      router.replace('/login');
    } else if (status === 'authenticated' && isLogin) {
      router.replace('/');
    }
  }, [status, isLogin, router]);

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {!isLogin && status === 'authenticated' && (
        <View style={styles.topbar}>
          <Text style={styles.brand}>
            RWA <Text style={styles.brandMuted}>· {identity}</Text>
          </Text>
          <View style={styles.right}>
            {me?.requires_cluster_approval && (
              <Text style={styles.approvalHint}>cluster changes need approval</Text>
            )}
            <Pressable onPress={() => void clear()}>
              <Text style={styles.logout}>Sign out</Text>
            </Pressable>
          </View>
        </View>
      )}
      <View style={styles.body}>
        {status === 'bootstrapping' ? (
          <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(6) }} />
        ) : (
          <Slot />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, height: '100%', backgroundColor: colors.background },
  topbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing(3),
    paddingVertical: spacing(2),
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    backgroundColor: colors.panel,
  },
  brand: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  brandMuted: { color: colors.textMuted, fontWeight: '400' },
  right: { flexDirection: 'row', alignItems: 'center', gap: spacing(2) },
  approvalHint: { color: colors.warning, fontSize: 12, fontWeight: '600' },
  logout: { color: colors.textSecondary, fontSize: 14 },
  body: { flex: 1 },
});
