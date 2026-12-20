import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ScanResolveOut, FloorCleanSessionOut } from '@rwa/api';

import { api } from '../../src/api';
import { LE_LOGO_DATA_URI } from '../../src/brandLogo';
import { useAuthStore } from '../../src/store';

// Bright, mobile-first landing a QR/NFC floor tag opens. Resolves the floor + the caller's
// role, then: HK Supervisor → the floor checklist; ground HK staff → Start/Complete clean
// capture; FM/managers/admin → floor status; everyone else (residents) → floor info.
const CLAY = '#A85F32';
const INK = '#2a2320';

const tenantSlug = (): string | null => {
  if (typeof window === 'undefined') return null;
  const h = window.location.hostname;
  if (!h || h === 'localhost' || /^[0-9.]+$/.test(h)) return null;
  const parts = h.split('.');
  if (parts.length < 3) return null;
  const first = parts[0];
  return !first || first === 'www' ? null : first;
};

const fmtTime = (iso: string): string => {
  try {
    return new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  } catch { return ''; }
};
const fmtDur = (s: number | null | undefined): string => {
  if (s == null) return '';
  const m = Math.round(s / 60);
  return m < 1 ? `${s}s` : `${m} min`;
};

export default function ScanLanding() {
  const router = useRouter();
  const { code, sid: sidParam } = useLocalSearchParams<{ code: string; sid?: string }>();
  const status = useAuthStore((s) => s.status);
  const me = useAuthStore((s) => s.me);

  const [societyId, setSocietyId] = useState<string | null>(null);
  const [data, setData] = useState<ScanResolveOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  // Resolve which society this tag belongs to: a member's own, else the subdomain tenant, else ?sid=.
  useEffect(() => {
    if (status !== 'authenticated') return;
    let active = true;
    (async () => {
      if (me?.society_id) { setSocietyId(me.society_id); return; }
      const slug = tenantSlug();
      if (slug) {
        try { const soc = await api.resolveTenant(slug); if (active) setSocietyId(soc.id); return; }
        catch { /* fall through */ }
      }
      if (typeof sidParam === 'string' && sidParam) { setSocietyId(sidParam); return; }
      if (active) setError('Could not tell which community this tag belongs to.');
    })();
    return () => { active = false; };
  }, [status, me?.society_id, sidParam]);

  const load = useCallback(async () => {
    if (!societyId || !code) return;
    setError(null);
    try {
      const res = await api.admin.scanResolve(societyId, String(code));
      setData(res);
      // HK Supervisor goes straight into the floor checklist.
      if (res.landing === 'supervisor_checklist' && res.tower_template_id) {
        const q = new URLSearchParams({
          cluster_id: res.cluster.id, sub_cluster_id: res.sub_cluster.id, loc: res.location_label,
        }).toString();
        router.replace(`/society/${societyId}/softservices/fill/${res.tower_template_id}?${q}` as never);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'This tag could not be read.');
    }
  }, [societyId, code, router]);

  useEffect(() => { void load(); }, [load]);

  const onStart = async () => {
    if (!societyId || !data || busy) return;
    setBusy(true); setError(null); setFlash(null);
    try {
      await api.admin.floorCleanStart(societyId, {
        cluster_id: data.cluster.id, sub_cluster_id: data.sub_cluster.id, location_label: data.location_label,
      });
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not start.'); }
    finally { setBusy(false); }
  };

  const onComplete = async () => {
    if (!societyId || !data?.my_open_session || busy) return;
    setBusy(true); setError(null); setFlash(null);
    try {
      const res = await api.admin.floorCleanComplete(societyId, data.my_open_session.id);
      setFlash(res.message ?? (res.discarded ? 'Not recorded — too quick.' : 'Clean recorded.'));
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not complete.'); }
    finally { setBusy(false); }
  };

  // ── render states ────────────────────────────────────────────────────────────
  if (status === 'bootstrapping') return <Center><ActivityIndicator color={CLAY} /></Center>;

  const header = (
    <View style={styles.header}>
      <Image source={{ uri: LE_LOGO_DATA_URI }} style={styles.logo} resizeMode="contain" />
      {data ? (
        <>
          <Text style={styles.floor}>{data.sub_cluster.name}</Text>
          <Text style={styles.tower}>{data.cluster.name}</Text>
        </>
      ) : (
        <Text style={styles.tower}>{String(code ?? '').toUpperCase()}</Text>
      )}
      <View style={styles.rule} />
    </View>
  );

  if (error) {
    return (
      <Shell>{header}
        <Text style={styles.err}>{error}</Text>
        <Pressable style={styles.ghost} onPress={() => (societyId ? router.replace(`/society/${societyId}` as never) : router.replace('/' as never))}>
          <Text style={styles.ghostTx}>Go to the app</Text>
        </Pressable>
      </Shell>
    );
  }
  if (!data || data.landing === 'supervisor_checklist') {
    return <Shell>{header}<ActivityIndicator color={CLAY} style={{ marginTop: 24 }} /></Shell>;
  }

  const completedToday = data.today_sessions.filter((s) => s.status === 'completed');
  const lastClean = completedToday[completedToday.length - 1];

  return (
    <Shell>
      {header}

      {data.landing === 'staff_clean' && (
        <View>
          {data.my_open_session ? (
            <>
              <Text style={styles.statusLine}>Started at <Text style={styles.bold}>{fmtTime(data.my_open_session.started_at)}</Text></Text>
              <Text style={styles.sub}>Clean the floor, then tap Complete.</Text>
              <Pressable style={[styles.bigBtn, styles.completeBtn, busy && styles.dim]} onPress={onComplete} disabled={busy}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.bigBtnTx}>✓ Complete</Text>}
              </Pressable>
            </>
          ) : (
            <>
              <Text style={styles.sub}>Tap Start when you begin cleaning this floor.</Text>
              <Pressable style={[styles.bigBtn, styles.startBtn, busy && styles.dim]} onPress={onStart} disabled={busy}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.bigBtnTx}>▶ Start</Text>}
              </Pressable>
            </>
          )}
          {flash ? <Text style={styles.flash}>{flash}</Text> : null}
          <TodayList sessions={data.today_sessions} />
        </View>
      )}

      {data.landing === 'manager_status' && (
        <View>
          <RoundBadge status={data.supervisor_round_status} />
          <TodayList sessions={data.today_sessions} showEmpty />
          {data.tower_template_id ? (
            <Pressable
              style={styles.ghost}
              onPress={() => {
                const q = new URLSearchParams({ cluster_id: data.cluster.id, sub_cluster_id: data.sub_cluster.id, loc: data.location_label }).toString();
                router.push(`/society/${societyId}/softservices/fill/${data.tower_template_id}?${q}` as never);
              }}>
              <Text style={styles.ghostTx}>Open floor checklist</Text>
            </Pressable>
          ) : null}
        </View>
      )}

      {data.landing === 'floor_info' && (
        <View>
          {lastClean ? (
            <Text style={styles.statusLine}>✓ Cleaned today — last at <Text style={styles.bold}>{fmtTime(lastClean.started_at)}</Text>{lastClean.staff_name ? ` by ${lastClean.staff_name}` : ''}</Text>
          ) : (
            <Text style={styles.sub}>No clean recorded on this floor yet today.</Text>
          )}
          <Text style={styles.infoNote}>For any housekeeping issue on this floor, please contact the FM / help desk.</Text>
        </View>
      )}
    </Shell>
  );
}

function RoundBadge({ status }: { status: string | null }) {
  const map: Record<string, { tx: string; bg: string; fg: string }> = {
    open: { tx: 'Supervisor round: in progress', bg: '#fff3dc', fg: '#8a6d1b' },
    live: { tx: 'Supervisor round: submitted', bg: '#e3f1ff', fg: '#215e92' },
    verified: { tx: 'Supervisor round: verified ✓', bg: '#e4f6ec', fg: '#1f7a46' },
  };
  const m = status ? map[status] : null;
  return (
    <View style={[styles.badge, { backgroundColor: m?.bg ?? '#f1ece2' }]}>
      <Text style={[styles.badgeTx, { color: m?.fg ?? '#7a6f5f' }]}>{m?.tx ?? 'Supervisor round: not started'}</Text>
    </View>
  );
}

function TodayList({ sessions, showEmpty }: { sessions: FloorCleanSessionOut[]; showEmpty?: boolean }) {
  const real = sessions.filter((s) => s.status !== 'discarded');
  if (real.length === 0) return showEmpty ? <Text style={styles.listEmpty}>No ground-staff cleans logged today.</Text> : null;
  return (
    <View style={styles.list}>
      <Text style={styles.listHead}>Today on this floor</Text>
      {real.map((s) => (
        <View key={s.id} style={styles.listRow}>
          <Text style={styles.listName} numberOfLines={1}>{s.staff_name ?? 'Staff'}</Text>
          <Text style={styles.listMeta}>
            {fmtTime(s.started_at)}{s.completed_at ? `–${fmtTime(s.completed_at)}` : ' · in progress'}
            {s.status === 'completed' && s.duration_seconds != null ? `  (${fmtDur(s.duration_seconds)})` : ''}
          </Text>
        </View>
      ))}
    </View>
  );
}

const Center = ({ children }: { children: React.ReactNode }) => (
  <View style={styles.center}>{children}</View>
);
const Shell = ({ children }: { children: React.ReactNode }) => (
  <ScrollView contentContainerStyle={styles.screen}><View style={styles.card}>{children}</View></ScrollView>
);

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f4efe7' },
  screen: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: '#f4efe7' },
  card: {
    width: '100%', maxWidth: 440, backgroundColor: '#fff', borderRadius: 18, padding: 24,
    borderWidth: 1, borderColor: '#ece3d4',
    shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 6,
  },
  header: { alignItems: 'center' },
  logo: { height: 46, width: '100%' },
  floor: { color: INK, fontSize: 26, fontWeight: '800', marginTop: 10, textAlign: 'center' },
  tower: { color: CLAY, fontSize: 13, fontWeight: '800', letterSpacing: 2, marginTop: 2, textAlign: 'center', textTransform: 'uppercase' },
  rule: { height: 2, width: 54, backgroundColor: CLAY, opacity: 0.5, borderRadius: 2, marginTop: 14, marginBottom: 18 },
  sub: { color: '#7a6f5f', fontSize: 15, textAlign: 'center', marginBottom: 18 },
  statusLine: { color: INK, fontSize: 16, textAlign: 'center', marginBottom: 6 },
  bold: { fontWeight: '800' },
  bigBtn: { borderRadius: 14, paddingVertical: 20, alignItems: 'center' },
  startBtn: { backgroundColor: '#1f7a46' },
  completeBtn: { backgroundColor: CLAY },
  dim: { opacity: 0.7 },
  bigBtnTx: { color: '#fff', fontSize: 22, fontWeight: '800', letterSpacing: 0.4 },
  flash: { color: '#1f7a46', fontSize: 14, textAlign: 'center', marginTop: 16, fontWeight: '600' },
  err: { color: '#c0392b', fontSize: 15, textAlign: 'center', marginTop: 8, marginBottom: 16, fontWeight: '600' },
  badge: { borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center', marginBottom: 6 },
  badgeTx: { fontSize: 15, fontWeight: '800' },
  list: { marginTop: 18 },
  listHead: { color: '#6b6153', fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 },
  listEmpty: { color: '#9a8f7d', fontSize: 13.5, textAlign: 'center', marginTop: 12 },
  listRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#f0e9db', gap: 10 },
  listName: { color: INK, fontSize: 14.5, fontWeight: '600', flexShrink: 1 },
  listMeta: { color: '#7a6f5f', fontSize: 13 },
  infoNote: { color: '#9a8f7d', fontSize: 13, textAlign: 'center', marginTop: 18, lineHeight: 19 },
  ghost: { borderWidth: 1.4, borderColor: CLAY, borderRadius: 11, paddingVertical: 13, alignItems: 'center', marginTop: 18 },
  ghostTx: { color: CLAY, fontSize: 15, fontWeight: '800' },
});
