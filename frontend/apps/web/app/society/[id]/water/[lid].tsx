import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { SocietyResponse, TankDetail } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { ConfirmDeleteButton } from '../../../../src/ConfirmDeleteButton';
import { Button, Card, ErrorText, Field, SelectField } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';

const SERVICES = ['raw', 'treated', 'municipal', 'emergency', 'flushing', 'fire', 'drinking', 'stp', 'dewatering'] as const;
const LEVEL_UNITS = ['cm', 'm', '%'] as const;
const CALIBRATION = ['none', 'linear', 'chart'] as const;
const FILL = ['board', 'borewell', 'tanker', 'wtp', 'e1pump', 'transfer'] as const;

export default function TankDetailScreen() {
  const { id, lid } = useLocalSearchParams<{ id: string; lid: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tank, setTank] = useState<TankDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [service, setService] = useState('raw');
  const [capacity, setCapacity] = useState('');
  const [levelUnit, setLevelUnit] = useState('cm');
  const [calib, setCalib] = useState('none');
  const [fullLevel, setFullLevel] = useState('');
  const [minReserve, setMinReserve] = useState('');
  const [notes, setNotes] = useState('');
  const [fills, setFills] = useState<string[]>([]);

  const hydrate = (t: TankDetail) => {
    setTank(t);
    setName(t.name ?? ''); setService(t.service); setCapacity(t.capacity_kl ?? '');
    setLevelUnit(t.level_unit); setCalib(t.calibration_type); setFullLevel(t.full_level ?? '');
    setMinReserve(t.min_reserve_kl ?? ''); setNotes(t.notes ?? ''); setFills(t.fill_sources ?? []);
  };
  const reload = () => { if (id && lid) api.admin.getTank(id, lid).then(hydrate).catch(() => {}); };

  useEffect(() => {
    if (!id || !lid) return;
    let active = true;
    Promise.all([api.admin.getSociety(id), api.admin.getTank(id, lid)])
      .then(([soc, t]) => { if (active) { setSociety(soc); hydrate(t); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'));
    return () => { active = false; };
  }, [id, lid]);

  const toggleFill = (f: string) => setFills((p) => (p.includes(f) ? p.filter((x) => x !== f) : [...p, f]));

  const save = async () => {
    if (!id || !lid) return;
    setSaving(true); setError(null);
    try {
      await api.admin.updateTank(id, lid, {
        name: name.trim() || null, service, capacity_kl: capacity.trim() ? Number(capacity) : null,
        level_unit: levelUnit, calibration_type: calib,
        full_level: calib === 'linear' && fullLevel.trim() ? Number(fullLevel) : null,
        min_reserve_kl: minReserve.trim() ? Number(minReserve) : null,
        notes: notes.trim() || null, fill_sources: fills,
      });
      reload();
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); } finally { setSaving(false); }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' },
        { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Water', href: `/society/${id}/water` },
        { label: tank?.code ?? tank?.name ?? '…' },
      ]} />

      {!tank ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{tank.code}{tank.name && tank.name !== tank.code ? ` · ${tank.name}` : ''}</Text>
              <Text style={styles.subtitle}>{tank.service} · {tank.capacity_kl ? `${Number(tank.capacity_kl).toLocaleString()} KL` : '—'} · current stock —</Text>
            </View>
            {id && lid && (
              <ConfirmDeleteButton label="Delete tank" title={`Delete ${tank.code}?`}
                message="The tank and its detail are permanently removed."
                onConfirm={async () => { await api.admin.deleteLocation(id, lid); history.back(); }} />
            )}
          </View>
          <ErrorText>{error}</ErrorText>

          <Card style={styles.section}>
            <Text style={styles.sectionTitle}>Identity</Text>
            <Field label="Name" value={name} onChangeText={setName} />
            <SelectField label="Service" value={service} options={SERVICES} onChange={setService} />
            <Field label="Capacity (KL)" value={capacity} onChangeText={setCapacity} keyboardType="numeric" />
            <Field label="Min reserve (KL) — fire/emergency floor" value={minReserve} onChangeText={setMinReserve} keyboardType="numeric" />

            <Text style={styles.sectionTitle}>Filled by</Text>
            <View style={styles.chipRow}>
              {FILL.map((f) => (
                <Pressable key={f} onPress={() => toggleFill(f)} style={[styles.chip, fills.includes(f) && styles.chipOn]}>
                  <Text style={[styles.chipText, fills.includes(f) && styles.chipTextOn]}>{f}</Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.sectionTitle}>Calibration (level → volume)</Text>
            <SelectField label="Level unit" value={levelUnit} options={LEVEL_UNITS} onChange={setLevelUnit} />
            <SelectField label="Type" value={calib} options={CALIBRATION} onChange={setCalib} />
            {calib === 'linear' && <Field label={`Full level (${levelUnit}) at capacity`} value={fullLevel} onChangeText={setFullLevel} keyboardType="numeric" />}
            {calib === 'chart' && <Text style={styles.hint}>{tank.calibration_points.length} dip-chart points · point editor comes with readings.</Text>}
            {calib === 'none' && <Text style={styles.hint}>Levels stay raw until a depth or dip chart is added — history upgrades automatically.</Text>}

            <Text style={styles.sectionTitle}>Notes</Text>
            <Field label="Notes" value={notes} onChangeText={setNotes} />

            <View style={styles.saveRow}><Button title="Save changes" onPress={save} loading={saving} nativeID="tank-save" /></View>
          </Card>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 640, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(2) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5), textTransform: 'capitalize' },
  section: { marginBottom: spacing(2) },
  sectionTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700', marginBottom: spacing(1.5), marginTop: spacing(2) },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75), marginBottom: spacing(1) },
  chip: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5), backgroundColor: colors.inputBg },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.textSecondary, fontSize: 12, textTransform: 'capitalize' },
  chipTextOn: { color: colors.accentText, fontWeight: '600' },
  hint: { color: colors.textMuted, fontSize: 12 },
  saveRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(2) },
});
