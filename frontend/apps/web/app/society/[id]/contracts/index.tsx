import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ContractOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { ConfirmDeleteButton } from '../../../../src/ConfirmDeleteButton';
import { FormModal } from '../../../../src/FormModal';
import { Button, Card, ErrorText } from '../../../../src/components';
import { colors, spacing } from '../../../../src/theme';

const fmt = (s: string | null) => (s ? s.slice(0, 10) : '—');

export default function ContractsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [contracts, setContracts] = useState<ContractOut[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const reload = () => { if (id) api.admin.listContracts(id).then(setContracts).catch(() => {}); };

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.listContracts(id)])
      .then(([soc, cs]) => { if (active) { setSociety(soc); setContracts(cs); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' },
        { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'AMC contracts' },
      ]} />

      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>AMC contracts</Text>
          <Text style={styles.subtitle}>{contracts.length} contracts · tap a card to manage coverage</Text>
        </View>
        <Button title="+ Add contract" onPress={() => setAdding(true)} />
      </View>
      <ErrorText>{error}</ErrorText>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <View style={styles.grid}>
          {contracts.map((c) => (
            <View key={c.id} style={styles.cardWrap}>
              <Pressable onPress={() => router.push(`/society/${id}/contracts/${c.id}`)} style={({ pressed }) => [pressed && styles.pressed]}>
                <Card>
                  <Text style={styles.vendor}>{c.vendor}</Text>
                  <Text style={styles.meta}>{c.reference ? `${c.reference} · ` : ''}{c.coverage} · {c.status}</Text>
                  <Text style={styles.foot}>{c.asset_count} assets{c.ppm_frequency ? ` · ${c.ppm_frequency} PPM` : ''}{c.end_on ? ` · ends ${fmt(c.end_on)}` : ''}</Text>
                </Card>
              </Pressable>
              <View style={styles.cardActions}>
                <ConfirmDeleteButton icon title={`Delete ${c.vendor} contract?`}
                  message="Removes the contract and un-covers its assets (assets stay)."
                  onConfirm={async () => { await api.admin.deleteContract(id, c.id); reload(); }} />
              </View>
            </View>
          ))}
          {contracts.length === 0 && <Text style={styles.subtitle}>No contracts yet — add one above.</Text>}
        </View>
      )}

      {adding && id && (
        <FormModal
          title="Add AMC contract"
          fields={[
            { key: 'vendor', label: 'Vendor', placeholder: 'e.g. Toshiba' },
            { key: 'reference', label: 'Reference / no.', placeholder: 'optional' },
            { key: 'coverage', label: 'Coverage', initial: 'comprehensive', placeholder: 'comprehensive / non_comprehensive / parts_only' },
            { key: 'ppm_frequency', label: 'PPM frequency', placeholder: 'monthly / quarterly / annual' },
            { key: 'status', label: 'Status', initial: 'active' },
          ]}
          onSubmit={async (v) => {
            await api.admin.createContract(id, {
              vendor: (v.vendor ?? '').trim(), reference: (v.reference ?? '').trim() || null,
              coverage: (v.coverage ?? '').trim() || 'comprehensive',
              ppm_frequency: (v.ppm_frequency ?? '').trim() || null, status: (v.status ?? '').trim() || 'active',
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
  cardWrap: { width: 300, maxWidth: '100%', position: 'relative' },
  pressed: { opacity: 0.85 },
  vendor: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
  meta: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), textTransform: 'capitalize' },
  foot: { color: colors.textMuted, fontSize: 12, marginTop: spacing(1.5) },
  cardActions: { position: 'absolute', top: spacing(1), right: spacing(1), zIndex: 5 },
});
