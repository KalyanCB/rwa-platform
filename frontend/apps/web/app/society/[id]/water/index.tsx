import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { SocietyResponse, TankOut } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { WaterTabs } from '../../../../src/WaterTabs';
import { FormModal } from '../../../../src/FormModal';
import { Button, Card, ErrorText } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';

const SERVICE_COLOR: Record<string, string> = {
  raw: colors.textMuted, treated: colors.positive, municipal: colors.accent,
  emergency: colors.negative, flushing: colors.warning, fire: colors.negative, drinking: colors.accent,
  stp: colors.amenity, dewatering: colors.textMuted,
};

export default function WaterScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tanks, setTanks] = useState<TankOut[]>([]);
  const [dwtSub, setDwtSub] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const reload = () => { if (id) api.admin.listTanks(id).then(setTanks).catch(() => {}); };

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.listTanks(id), api.admin.getClusters(id)])
      .then(async ([soc, ts, cs]) => {
        if (!active) return;
        setSociety(soc);
        setTanks(ts);
        // find a sub-cluster to add tanks into (Basement 2 › Domestic Water Tanks)
        const plant = cs.find((c) => c.kind === 'plant') ?? cs.find((c) => c.code === 'B2');
        if (plant) {
          const floors = await api.admin.getClusterFloors(id, plant.id).catch(() => []);
          const dwt = floors.find((f) => f.code === 'DWT') ?? floors[0];
          if (dwt) setDwtSub(dwt.sub_cluster_id);
        }
      })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id]);

  const totalCap = tanks.reduce((n, t) => n + (t.capacity_kl ? Number(t.capacity_kl) : 0), 0);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' },
        { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Water' },
      ]} />
      {id && <WaterTabs id={id} active="tanks" />}

      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Water · Tanks</Text>
          <Text style={styles.subtitle}>{tanks.length} tanks · {totalCap.toLocaleString()} KL capacity · stock from readings (coming)</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: spacing(1) }}>
          <Button title="Inlets" onPress={() => router.push(`/society/${id}/water/inlets`)} nativeID="water-inlets" />
          {dwtSub && <Button title="+ Add tank" onPress={() => setAdding(true)} />}
        </View>
      </View>
      <ErrorText>{error}</ErrorText>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <View style={styles.grid}>
          {tanks.map((t) => (
            <Pressable key={t.id} onPress={() => router.push(`/society/${id}/water/${t.id}`)}
              style={({ pressed }) => [styles.cardWrap, pressed && styles.pressed]}>
              <Card>
                <View style={styles.cardHead}>
                  <Text style={styles.code}>{t.code}</Text>
                  <View style={[styles.badge, { borderColor: SERVICE_COLOR[t.service] ?? colors.border }]}>
                    <Text style={[styles.badgeText, { color: SERVICE_COLOR[t.service] ?? colors.textSecondary }]}>{t.service}</Text>
                  </View>
                </View>
                <Text style={styles.cap}>{t.capacity_kl ? `${Number(t.capacity_kl).toLocaleString()} KL` : '— KL'}</Text>
                <Text style={styles.meta}>fill: {t.fill_sources.length ? t.fill_sources.join(' · ') : '—'}</Text>
                <Text style={styles.calib}>calibration: {t.calibration_type}</Text>
              </Card>
            </Pressable>
          ))}
          {tanks.length === 0 && <Text style={styles.subtitle}>No tanks yet.</Text>}
        </View>
      )}

      {adding && id && dwtSub && (
        <FormModal
          title="Add tank"
          fields={[
            { key: 'code', label: 'Code', placeholder: 'e.g. R3, F1' },
            { key: 'name', label: 'Name', placeholder: 'optional' },
            { key: 'service', label: 'Service', initial: 'raw', placeholder: 'raw / treated / municipal / emergency / fire / flushing' },
            { key: 'capacity_kl', label: 'Capacity (KL)', keyboard: 'numeric' },
          ]}
          onSubmit={async (v) => {
            await api.admin.createTank(id, dwtSub, {
              code: (v.code ?? '').trim(), name: (v.name ?? '').trim() || null,
              service: (v.service ?? 'raw').trim() || 'raw',
              capacity_kl: v.capacity_kl?.trim() ? Number(v.capacity_kl) : null,
            });
            reload();
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1100, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2), marginBottom: spacing(2) },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5) },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2) },
  cardWrap: { width: 240, maxWidth: '100%' },
  pressed: { opacity: 0.85 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  code: { color: colors.textPrimary, fontSize: 20, fontWeight: '800' },
  badge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: spacing(0.25) },
  badgeText: { fontSize: 11, fontWeight: '700', textTransform: 'capitalize' },
  cap: { color: colors.textPrimary, fontSize: 15, fontWeight: '600', marginTop: spacing(1) },
  meta: { color: colors.textSecondary, fontSize: 12, marginTop: spacing(0.75) },
  calib: { color: colors.textMuted, fontSize: 12, marginTop: spacing(0.5) },
});
