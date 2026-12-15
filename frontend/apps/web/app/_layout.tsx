import { Slot, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { api } from '../src/api';
import { useAuthStore } from '../src/store';
import { colors, spacing } from '../src/theme';

export default function RootLayout() {
  const pathname = usePathname();
  const router = useRouter();
  const status = useAuthStore((s) => s.status);
  const me = useAuthStore((s) => s.me);
  const clear = useAuthStore((s) => s.clear);
  const hydrate = useAuthStore((s) => s.hydrate);
  const [pinOpen, setPinOpen] = useState(false);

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
            {me?.kind === 'member' && (
              <Pressable onPress={() => setPinOpen(true)}>
                <Text style={styles.logout}>Change PIN</Text>
              </Pressable>
            )}
            <Pressable onPress={() => void clear()}>
              <Text style={styles.logout}>Sign out</Text>
            </Pressable>
          </View>
        </View>
      )}
      {pinOpen && <ChangePinModal onClose={() => setPinOpen(false)} />}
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

function ChangePinModal({ onClose }: { onClose: () => void }) {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const save = async () => {
    setErr(null);
    if (next.length < 4) return setErr('New PIN must be at least 4 digits');
    if (next !== confirm) return setErr('New PIN and confirmation do not match');
    if (next === cur) return setErr('New PIN must differ from the current one');
    setBusy(true);
    try {
      await api.auth.changePin({ current_pin: cur, new_pin: next });
      setDone(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not change PIN');
    } finally { setBusy(false); }
  };

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={pinStyles.backdrop} onPress={onClose}>
        <Pressable style={pinStyles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={pinStyles.head}>
            <Text style={pinStyles.title}>Change PIN</Text>
            <Pressable onPress={onClose} hitSlop={8}><Text style={pinStyles.close}>✕</Text></Pressable>
          </View>
          {done ? (
            <>
              <Text style={pinStyles.okMsg}>✓ Your PIN has been updated. Use it next time you sign in.</Text>
              <Pressable onPress={onClose} style={pinStyles.primaryBtn}><Text style={pinStyles.primaryTx}>Done</Text></Pressable>
            </>
          ) : (
            <>
              <Text style={pinStyles.lbl}>Current PIN</Text>
              <TextInput value={cur} onChangeText={setCur} secureTextEntry keyboardType="number-pad"
                placeholder="current PIN" placeholderTextColor={colors.textMuted} style={pinStyles.input} />
              <Text style={pinStyles.lbl}>New PIN</Text>
              <TextInput value={next} onChangeText={setNext} secureTextEntry keyboardType="number-pad"
                placeholder="4–12 digits" placeholderTextColor={colors.textMuted} style={pinStyles.input} />
              <Text style={pinStyles.lbl}>Confirm new PIN</Text>
              <TextInput value={confirm} onChangeText={setConfirm} secureTextEntry keyboardType="number-pad"
                placeholder="re-enter new PIN" placeholderTextColor={colors.textMuted} style={pinStyles.input} />
              {err && <Text style={pinStyles.err}>{err}</Text>}
              <Text style={pinStyles.hint}>Forgot your current PIN? Contact your MC or admin to reset it.</Text>
              <View style={pinStyles.actions}>
                <Pressable onPress={onClose} style={pinStyles.ghostBtn}><Text style={pinStyles.ghostTx}>Cancel</Text></Pressable>
                <Pressable onPress={save} disabled={busy} style={[pinStyles.primaryBtn, busy && { opacity: 0.6 }]}>
                  <Text style={pinStyles.primaryTx}>{busy ? 'Saving…' : 'Update PIN'}</Text>
                </Pressable>
              </View>
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const pinStyles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: spacing(2) },
  sheet: { backgroundColor: colors.panel, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: spacing(3), width: '100%', maxWidth: 380 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing(1) },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: '800' },
  close: { color: colors.textSecondary, fontSize: 16, fontWeight: '800' },
  lbl: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4, marginTop: spacing(1.25), marginBottom: spacing(0.5) },
  input: { backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border, borderRadius: 8, color: colors.textPrimary, paddingHorizontal: spacing(1.25), paddingVertical: spacing(1), fontSize: 15 },
  err: { color: colors.negative, fontSize: 13, marginTop: spacing(1) },
  hint: { color: colors.textMuted, fontSize: 12, marginTop: spacing(1.5), fontStyle: 'italic' },
  okMsg: { color: colors.positive, fontSize: 14, marginVertical: spacing(2), lineHeight: 20 },
  actions: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing(2) },
  ghostBtn: { paddingVertical: spacing(1), paddingHorizontal: spacing(2) },
  ghostTx: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
  primaryBtn: { backgroundColor: colors.accent, borderRadius: 8, paddingVertical: spacing(1), paddingHorizontal: spacing(2.5), alignItems: 'center' },
  primaryTx: { color: colors.accentText, fontSize: 14, fontWeight: '800' },
});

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
