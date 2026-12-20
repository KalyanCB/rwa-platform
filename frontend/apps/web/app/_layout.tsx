import { Slot, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { api } from '../src/api';
import { Icon } from '../src/icons';
import { buildConsoleMenu } from '../src/nav';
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [societyName, setSocietyName] = useState<string | null>(null);
  const { width } = useWindowDimensions();
  const wide = width >= 760;

  const identity = me?.kind === 'member'
    ? `${me.name} · ${me.role ?? me.tier}${me.tier ? ` (${me.tier})` : ''}`
    : 'App Admin Console';

  // The society in context: a member's own society, or the one an App-Admin is viewing.
  const pathMatch = /\/society\/([0-9a-f-]+)/i.exec(pathname);
  const societyId = me?.kind === 'member' ? me.society_id : (pathMatch?.[1] ?? null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Resolve the society name for the header brand. Wait for auth to hydrate first —
  // firing this tokenless (path-derived id on a cold load) would 401 and clear the token.
  useEffect(() => {
    let active = true;
    if (!societyId || status !== 'authenticated') { if (!societyId) setSocietyName(null); return; }
    api.admin.getSociety(societyId)
      .then((s) => { if (active) setSocietyName(s.name); })
      .catch(() => { if (active) setSocietyName(null); });
    return () => { active = false; };
  }, [societyId, status]);

  const isLogin = pathname === '/login';
  const brand = societyName ?? (me?.kind === 'member' ? '…' : 'RWA Console');

  useEffect(() => {
    if (status === 'bootstrapping') return;
    if (status === 'unauthenticated' && !isLogin) {
      // Preserve where they were headed (e.g. a scanned /s/E-15 floor tag) across sign-in.
      const target = pathname && pathname !== '/' ? `/login?next=${encodeURIComponent(pathname)}` : '/login';
      router.replace(target as never);
    } else if (status === 'authenticated' && isLogin) {
      const search = typeof window !== 'undefined' ? window.location.search : '';
      const n = new URLSearchParams(search).get('next');
      router.replace(((n && n.startsWith('/')) ? n : '/') as never);
    }
  }, [status, isLogin, pathname, router]);

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {!isLogin && status === 'authenticated' && (
        <View style={styles.topbar}>
          <View style={styles.left}>
            {societyId && (
              <Pressable onPress={() => setMenuOpen(true)} hitSlop={8} style={styles.burger}
                accessibilityLabel="Open menu">
                <Text style={styles.burgerIcon}>☰</Text>
              </Pressable>
            )}
            <View>
              <Text style={styles.brand} numberOfLines={1}>{brand}</Text>
              {wide && <Text style={styles.brandMuted} numberOfLines={1}>{identity}</Text>}
            </View>
          </View>
          <View style={styles.right}>
            {wide && me?.requires_cluster_approval && (
              <Text style={styles.approvalHint}>cluster changes need approval</Text>
            )}
            <Pressable onPress={() => void clear()}>
              <Text style={styles.logout}>Sign out</Text>
            </Pressable>
          </View>
        </View>
      )}
      {menuOpen && societyId && (
        <ConsoleMenu
          societyId={societyId}
          onClose={() => setMenuOpen(false)}
          onChangePin={me?.kind === 'member' ? () => { setMenuOpen(false); setPinOpen(true); } : undefined}
          onSignOut={() => { setMenuOpen(false); void clear(); }}
        />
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

function ConsoleMenu({ societyId, onClose, onChangePin, onSignOut }: {
  societyId: string; onClose: () => void; onChangePin?: () => void; onSignOut: () => void;
}) {
  const router = useRouter();
  const me = useAuthStore((s) => s.me);
  const items = buildConsoleMenu(societyId, me).filter((it) => it.href); // skip "coming soon"
  const go = (href?: string) => { if (!href) return; onClose(); router.push(href as never); };

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={drawer.backdrop} onPress={onClose}>
        <Pressable style={drawer.panel} onPress={(e) => e.stopPropagation()}>
          <View style={drawer.head}>
            <Text style={drawer.title}>Menu</Text>
            <Pressable onPress={onClose} hitSlop={8}><Text style={drawer.close}>✕</Text></Pressable>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: spacing(2) }}>
            <Pressable style={drawer.item} onPress={() => go(`/society/${societyId}`)}>
              <View style={drawer.itemRow}>
                <Icon name="home" size={20} color={colors.textSecondary} />
                <Text style={drawer.itemTitle}>Console home</Text>
              </View>
            </Pressable>
            {items.map((it) => (
              <Pressable key={it.key} style={drawer.item} onPress={() => go(it.href)}>
                <View style={drawer.itemRow}>
                  {it.icon && <Icon name={it.icon} size={20} color={colors.textSecondary} />}
                  <View style={{ flex: 1 }}>
                    <Text style={drawer.itemTitle}>{it.title}</Text>
                    <Text style={drawer.itemDesc} numberOfLines={1}>{it.desc}</Text>
                  </View>
                </View>
              </Pressable>
            ))}
            <View style={drawer.sep} />
            {onChangePin && (
              <Pressable style={drawer.item} onPress={onChangePin}>
                <Text style={drawer.itemTitle}>Change PIN</Text>
              </Pressable>
            )}
            <Pressable style={drawer.item} onPress={onSignOut}>
              <Text style={[drawer.itemTitle, { color: colors.negative }]}>Sign out</Text>
            </Pressable>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const drawer = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', flexDirection: 'row' },
  panel: { width: 300, maxWidth: '85%', backgroundColor: colors.panel, borderRightWidth: 1, borderRightColor: colors.border, height: '100%', paddingTop: spacing(2) },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing(2.5), paddingBottom: spacing(1.5), borderBottomWidth: 1, borderBottomColor: colors.border },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: '800' },
  close: { color: colors.textSecondary, fontSize: 18, fontWeight: '800' },
  item: { paddingHorizontal: spacing(2.5), paddingVertical: spacing(1.5), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5) },
  itemTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  itemDesc: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  sep: { height: spacing(1) },
});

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
    paddingHorizontal: spacing(2),
    paddingVertical: spacing(1.5),
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    backgroundColor: colors.panel,
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), flex: 1, minWidth: 0 },
  burger: { paddingHorizontal: spacing(0.5), paddingVertical: spacing(0.25) },
  burgerIcon: { color: colors.textPrimary, fontSize: 22, lineHeight: 24 },
  brand: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  brandMuted: { color: colors.textMuted, fontWeight: '400', fontSize: 12, marginTop: 1 },
  right: { flexDirection: 'row', alignItems: 'center', gap: spacing(2), paddingLeft: spacing(1) },
  approvalHint: { color: colors.warning, fontSize: 12, fontWeight: '600' },
  logout: { color: colors.textSecondary, fontSize: 14 },
  body: { flex: 1 },
});
