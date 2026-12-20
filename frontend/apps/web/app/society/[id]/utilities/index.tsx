import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { SocietyResponse, UtilitiesPeriodSummary } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft', fm_complete: 'FM done', accountant_complete: 'Accountant done',
  mc_signed: 'MC signed', locked: 'Locked',
};
const STATUS_COLOR: Record<string, string> = {
  draft: '#8a93a6', fm_complete: '#2f9e5e', accountant_complete: '#2f9e5e',
  mc_signed: '#16a34a', locked: '#16a34a',
};

function StatusPill({ status }: { status: string }) {
  const c = STATUS_COLOR[status] ?? '#8a93a6';
  return (
    <View style={[styles.pill, { borderColor: c }]}>
      <Text style={[styles.pillText, { color: c }]}>{STATUS_LABEL[status] ?? status}</Text>
    </View>
  );
}

function monthLabel(iso: string) {
  const y = Number(iso.slice(0, 4)); const m = Number(iso.slice(5, 7));
  return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'long', year: 'numeric' });
}

export default function UtilitiesHome() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const canFill = privileged || me?.tier === 'management'
    || ['FM', 'AFM', 'CRM', 'MC', 'Accountant'].includes(me?.role ?? '');

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [periods, setPeriods] = useState<UtilitiesPeriodSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // default new month = the month just ended
  const now = new Date();
  const defMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const [newMonth, setNewMonth] = useState(
    `${defMonth.getFullYear()}-${String(defMonth.getMonth() + 1).padStart(2, '0')}`);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.utilities.listPeriods(id).catch(() => [])])
      .then(([soc, ps]) => { setSociety(soc); setPeriods(ps); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const createMonth = async () => {
    if (!id) return;
    setCreating(true); setError(null);
    try {
      const p = await api.admin.utilities.createPeriod(id, `${newMonth}-01`);
      router.push(`/society/${id}/utilities/${p.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the month');
    } finally { setCreating(false); }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Utilities Book' },
      ]} />
      <Text style={styles.title}>Monthly Utilities Book</Text>
      <Text style={styles.subtitle}>
        Prepaid electricity + water reconciliation. Upload the four monthly exports, step through each
        sheet, download an in-progress book any time, and sign it off. Every number is computed — no estimates.
      </Text>
      <ErrorText>{error}</ErrorText>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : (
        <>
          {canFill && (
            <Card style={styles.newCard}>
              <Text style={styles.newLabel}>Start a billing month</Text>
              <View style={styles.newRow}>
                {React.createElement('input', {
                  type: 'month', value: newMonth,
                  onChange: (e: { target: { value: string } }) => setNewMonth(e.target.value),
                  style: {
                    height: 42, background: colors.inputBg, color: colors.textPrimary,
                    border: `1px solid ${colors.border}`, borderRadius: radius.md,
                    padding: '0 12px', fontSize: 15, colorScheme: 'dark',
                  },
                })}
                <Button title={creating ? 'Creating…' : 'Create / open month'} onPress={createMonth} loading={creating} />
              </View>
            </Card>
          )}

          <Text style={styles.sectionTitle}>Billing months</Text>
          {periods.length === 0 ? (
            <Text style={styles.empty}>No months yet. Create one above to begin.</Text>
          ) : (
            <View style={styles.list}>
              {periods.map((p) => (
                <Pressable key={p.id} onPress={() => router.push(`/society/${id}/utilities/${p.id}`)}>
                  <Card style={styles.rowCard}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.monthText}>{monthLabel(p.period_month)}</Text>
                      <Text style={styles.filesText}>
                        {p.files && p.files.length ? `Files: ${p.files.join(', ')}` : 'No files uploaded'}
                      </Text>
                    </View>
                    <StatusPill status={p.status} />
                    <Text style={styles.chevron}>›</Text>
                  </Card>
                </Pressable>
              ))}
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), paddingBottom: spacing(8), maxWidth: 1100, width: '100%', alignSelf: 'center' },
  title: { fontSize: 26, fontWeight: '800', color: colors.textPrimary, marginTop: spacing(1) },
  subtitle: { fontSize: 14, color: colors.textMuted, marginTop: spacing(1), marginBottom: spacing(2), lineHeight: 20 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary, marginTop: spacing(3), marginBottom: spacing(1) },
  newCard: { padding: spacing(2) },
  newLabel: { fontSize: 14, fontWeight: '600', color: colors.textPrimary, marginBottom: spacing(1) },
  newRow: { flexDirection: 'row', gap: spacing(2), alignItems: 'center', flexWrap: 'wrap' },
  list: { gap: spacing(1) },
  rowCard: { flexDirection: 'row', alignItems: 'center', gap: spacing(2), padding: spacing(2) },
  monthText: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  filesText: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  empty: { fontSize: 14, color: colors.textMuted, fontStyle: 'italic' },
  chevron: { fontSize: 24, color: colors.textMuted },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  pillText: { fontSize: 12, fontWeight: '700' },
});
