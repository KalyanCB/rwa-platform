import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import type { SocietyResponse, TankStockOut, WaterDashboardOut } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';
import { useAuthStore } from '../../../../src/store';
import { fmtIST } from '../../../../src/datetime';

const MAIN: { key: string; label: string }[] = [
  { key: 'municipal', label: 'Municipal' },
  { key: 'raw', label: 'Raw' },
  { key: 'treated', label: 'Treated' },
  { key: 'emergency', label: 'Emergency' },
];
const plain = (s: string | number | null | undefined) =>
  (s == null || s === '' ? '' : String(Number(s)));
// KL inputs: digits only, max 4 integer digits + 1 optional decimal
const capKL = (t: string): string => {
  let s = t.replace(/[^\d.]/g, '');
  const dot = s.indexOf('.');
  if (dot !== -1) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '');
  const [intp = '', dec] = s.split('.');
  const i4 = intp.slice(0, 4);
  return dec !== undefined ? `${i4}.${dec.slice(0, 1)}` : i4;
};

export default function MorningCloseScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const { width } = useWindowDimensions();
  const isPhone = width < 640;

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [data, setData] = useState<WaterDashboardOut | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canClose = me?.kind === 'platform_admin' || me?.tier === 'committee'
    || me?.role === 'AFM' || me?.role === 'Security Officer' || me?.role === 'FM';

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.getWaterDashboard(id, 1), api.admin.getWaterMorningRound(id)])
      .then(([soc, d, round]) => {
        setSociety(soc); setData(d);
        const mainTanks = (d.stock?.services ?? [])
          .filter((sv) => MAIN.some((m) => m.key === sv.service))
          .flatMap((sv) => sv.tanks);
        // If today's 6:30 round is already recorded, pre-fill the ALREADY-CALIBRATED levels so a
        // mistaken save re-writes the same values — never the live current reading. Only fall back
        // to the current level for the first calibration of the day (nothing recorded yet).
        const recorded: Record<string, string> = round.recorded
          ? Object.fromEntries(round.tanks.map((t) => [t.location_id, plain(t.value)]))
          : {};
        const next: Record<string, string> = {};
        for (const t of mainTanks) {
          const rv = recorded[t.id];
          next[t.id] = rv != null && rv !== '' ? rv : plain(t.current_kl);
        }
        setVals(next);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);

  const alreadyDone = !!data?.today_live?.opening_fresh;
  const openTs = data?.today_live?.t0 ? (fmtIST(data.today_live.t0) ?? '') : '';

  const tanksOf = (service: string): TankStockOut[] =>
    (data?.stock?.services ?? []).find((sv) => sv.service === service)?.tanks ?? [];

  const save = async () => {
    if (!id) return;
    const readings = Object.entries(vals)
      .filter(([, v]) => v.trim() !== '')
      .map(([location_id, v]) => ({ location_id, value: Number(v) }));
    if (readings.length === 0) { setError('Enter at least one tank level.'); return; }
    if (alreadyDone && typeof window !== 'undefined' && !window.confirm(
      "You are about to recalibrate — today's 6:30 round is already recorded. "
      + "Saving overwrites the earlier round and recalculates yesterday's consumption. Proceed?"
    )) return;
    setBusy(true); setError(null);
    try {
      await api.admin.waterMorningClose(id, { readings, reader: me?.name ?? null });
      router.replace(`/society/${id}/water/dashboard`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally { setBusy(false); }
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, isPhone && { padding: spacing(2) }]}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Water', href: `/society/${id}/water` },
        { label: 'Dashboard', href: `/society/${id}/water/dashboard` }, { label: 'Calibrate' },
      ]} />
      <Text style={styles.title}>Calibrate Yesterday's Consumption</Text>
      <Text style={styles.subtitle}>
        Enter today's 6:30 AM Main-tank levels (6:30 yesterday → 6:30 today). This calibrates yesterday's consumption and opens today off the same reading.
        {openTs ? `  Recorded at ${openTs}.` : ''}
      </Text>
      <ErrorText>{error}</ErrorText>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : !canClose ? (
        <Card style={styles.note}><Text style={styles.noteTx}>Only AFM and above can calibrate the 6:30 round.</Text></Card>
      ) : (
        <>
          {alreadyDone && (
            <Card style={styles.note}>
              <Text style={styles.noteTx}>⚠ Today's 6:30 is already recorded. The levels below are the values you calibrated — edit only the tank(s) that were wrong. Saving recalibrates: it overwrites the 6:30 round and recalculates yesterday's consumption.</Text>
            </Card>
          )}
          {MAIN.map((m) => {
            const tanks = tanksOf(m.key);
            if (tanks.length === 0) return null;
            return (
              <View key={m.key} style={styles.group}>
                <Text style={styles.groupTitle}>{m.label}</Text>
                {tanks.map((t) => (
                  <View key={t.id} style={styles.row}>
                    <Text style={styles.tankName} numberOfLines={2}>{t.name ?? t.service}</Text>
                    <View style={styles.inputWrap}>
                      <TextInput
                        style={styles.input}
                        value={vals[t.id] ?? ''}
                        onChangeText={(x) => setVals((p) => ({ ...p, [t.id]: capKL(x) }))}
                        keyboardType="numeric"
                        maxLength={6}
                        placeholder="0"
                        placeholderTextColor={colors.textMuted}
                      />
                      <Text style={styles.kl}>KL</Text>
                    </View>
                  </View>
                ))}
              </View>
            );
          })}
          <Button
            title={busy ? 'Saving…' : alreadyDone ? "Recalibrate Yesterday's Consumption" : "Calibrate Yesterday's Consumption"}
            onPress={save} disabled={busy} />
          <Text style={styles.footHint}>Fire tanks are a static reserve — not part of the daily round.</Text>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(4), maxWidth: 680, width: '100%', alignSelf: 'center' },
  title: { fontSize: 24, fontWeight: '800', color: colors.textPrimary, marginTop: spacing(1) },
  subtitle: { fontSize: 14, color: colors.textSecondary, marginTop: spacing(1), marginBottom: spacing(2), lineHeight: 20 },
  group: { marginTop: spacing(2) },
  groupTitle: { fontSize: 13, fontWeight: '700', color: colors.accent, marginBottom: spacing(1), textTransform: 'uppercase', letterSpacing: 0.5 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(2),
    paddingVertical: spacing(1.5), borderBottomWidth: 1, borderBottomColor: colors.border },
  tankName: { flex: 1, fontSize: 15, color: colors.textPrimary },
  inputWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  input: { width: 90, backgroundColor: colors.inputBg, borderColor: colors.border, borderWidth: 1,
    borderRadius: radius.md, paddingHorizontal: spacing(1.5), paddingVertical: spacing(1.5),
    fontSize: 18, fontWeight: '700', color: colors.textPrimary, textAlign: 'right' },
  kl: { fontSize: 13, color: colors.textMuted, width: 22 },
  footHint: { fontSize: 12, color: colors.textMuted, marginTop: spacing(2), textAlign: 'center' },
  note: { padding: spacing(3), marginTop: spacing(2), borderColor: colors.warning, borderWidth: 1 },
  noteTx: { fontSize: 14, color: colors.warning },
  noteOk: { padding: spacing(3), marginTop: spacing(2), borderColor: colors.positive, borderWidth: 1, gap: spacing(1) },
  noteOkTx: { fontSize: 16, fontWeight: '700', color: colors.positive },
  noteSub: { fontSize: 13, color: colors.textSecondary, marginBottom: spacing(1) },
});
