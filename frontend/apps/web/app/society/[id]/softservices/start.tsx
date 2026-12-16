import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistTemplateOut, ChecklistTowerOption, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Card, ErrorText } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';

type Step = 'root' | 'tower' | 'floor' | 'common';

export default function StartRound() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [templates, setTemplates] = useState<ChecklistTemplateOut[]>([]);
  const [towers, setTowers] = useState<ChecklistTowerOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [step, setStep] = useState<Step>('root');
  const [tower, setTower] = useState<ChecklistTowerOption | null>(null);
  const [commonSections, setCommonSections] = useState<{ id: string; name: string }[]>([]);
  const [commonBusy, setCommonBusy] = useState(false);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.listChecklistTemplates(id), api.admin.getChecklistLocations(id)])
      .then(([soc, ts, tw]) => { setSociety(soc); setTemplates(ts); setTowers(tw); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const commonTpl = templates.find((t) => t.area === 'common_area' && t.active) ?? templates.find((t) => t.area === 'common_area');
  const towerTpl = templates.find((t) => t.area === 'tower' && t.active) ?? templates.find((t) => t.area === 'tower');

  const goFill = (tplId: string, q: Record<string, string>) => {
    const qs = new URLSearchParams(q).toString();
    router.push(`/society/${id}/softservices/fill/${tplId}${qs ? `?${qs}` : ''}`);
  };

  const pickTower = (c: ChecklistTowerOption) => { setTower(c); setStep('floor'); };

  const pickCommon = async () => {
    if (!commonTpl) return;
    setStep('common'); setCommonBusy(true); setError(null);
    try {
      const detail = await api.admin.getChecklistTemplate(id!, commonTpl.id);
      setCommonSections(detail.sections.map((s) => ({ id: s.id, name: s.name })));
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load locations'); }
    finally { setCommonBusy(false); }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services', href: `/society/${id}/softservices` }, { label: 'New round' },
      ]} />
      <Text style={styles.title}>Log a round</Text>
      <Text style={styles.subtitle}>Pick where you are, then fill the checklist.</Text>
      <ErrorText>{error}</ErrorText>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : (
        <>
          {step === 'root' && (
            <>
              <Pressable onPress={pickCommon} disabled={!commonTpl}>
                <Card style={styles.pickCard}>
                  <Text style={styles.pickIcon}>🌳</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pickName}>Common area → location</Text>
                    <Text style={styles.muted}>{commonTpl ? `${commonTpl.section_count} locations · pick one` : 'No common-area checklist set up'}</Text>
                  </View>
                  <Text style={styles.chev}>›</Text>
                </Card>
              </Pressable>
              <Pressable onPress={() => setStep('tower')}>
                <Card style={styles.pickCard}>
                  <Text style={styles.pickIcon}>🏢</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pickName}>Tower → floor</Text>
                    <Text style={styles.muted}>{towers.length} towers · one floor per round</Text>
                  </View>
                  <Text style={styles.chev}>›</Text>
                </Card>
              </Pressable>
            </>
          )}

          {step === 'common' && (
            <>
              <Pressable onPress={() => setStep('root')}><Text style={styles.back}>‹ Back</Text></Pressable>
              <Text style={styles.section}>Common area · choose location</Text>
              {commonBusy && <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(2) }} />}
              {!commonBusy && commonSections.length === 0 && <Card><Text style={styles.muted}>No locations in this checklist.</Text></Card>}
              {commonSections.map((s) => (
                <Pressable key={s.id} onPress={() => commonTpl && goFill(commonTpl.id, {
                  section_id: s.id, loc: `Common area · ${s.name}`,
                })}>
                  <Card style={styles.pickCard}>
                    <Text style={styles.pickIcon}>📍</Text>
                    <View style={{ flex: 1 }}><Text style={styles.pickName}>{s.name}</Text></View>
                    <Text style={styles.chev}>›</Text>
                  </Card>
                </Pressable>
              ))}
            </>
          )}

          {step === 'tower' && (
            <>
              <Pressable onPress={() => setStep('root')}><Text style={styles.back}>‹ Back</Text></Pressable>
              <Text style={styles.section}>Choose a tower</Text>
              {towers.length === 0 && <Card><Text style={styles.muted}>No towers found.</Text></Card>}
              {towers.map((c) => (
                <Pressable key={c.cluster_id} onPress={() => pickTower(c)}>
                  <Card style={styles.pickCard}>
                    <View style={styles.codeBadge}><Text style={styles.codeTx}>{c.code}</Text></View>
                    <View style={{ flex: 1 }}><Text style={styles.pickName}>{c.name}</Text><Text style={styles.muted}>{c.floors.length} floors</Text></View>
                    <Text style={styles.chev}>›</Text>
                  </Card>
                </Pressable>
              ))}
            </>
          )}

          {step === 'floor' && tower && (
            <>
              <Pressable onPress={() => setStep('tower')}><Text style={styles.back}>‹ Back to towers</Text></Pressable>
              <Text style={styles.section}>{tower.name} · choose floor</Text>
              {tower.floors.length === 0 && <Card><Text style={styles.muted}>No floors found.</Text></Card>}
              <View style={styles.floorGrid}>
                {[...tower.floors].reverse().map((f) => (
                  <Pressable key={f.sub_cluster_id} onPress={() => towerTpl && goFill(towerTpl.id, {
                    cluster_id: tower.cluster_id, sub_cluster_id: f.sub_cluster_id,
                    loc: `${tower.name} · ${f.name}`,
                  })} style={styles.floorChip}>
                    <Text style={styles.floorTx}>{f.name}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          )}
        </>
      )}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(2) },
  section: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginTop: spacing(2), marginBottom: spacing(1) },
  muted: { color: colors.textMuted, fontSize: 13 },
  back: { color: colors.accent, fontSize: 14, fontWeight: '600', marginBottom: spacing(1) },
  pickCard: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), marginBottom: spacing(1.5) },
  pickIcon: { fontSize: 24 },
  pickName: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  chev: { color: colors.textMuted, fontSize: 22, fontWeight: '400' },
  codeBadge: { width: 40, height: 40, borderRadius: radius.sm, backgroundColor: colors.panelElevated, alignItems: 'center', justifyContent: 'center' },
  codeTx: { color: colors.accent, fontSize: 13, fontWeight: '800' },
  floorGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1) },
  floorChip: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingVertical: spacing(1.25), paddingHorizontal: spacing(2), minWidth: 72, alignItems: 'center' },
  floorTx: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
});
