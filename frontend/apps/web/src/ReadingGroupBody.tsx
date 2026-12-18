import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { ReadingLogOut, ReadingTemplateOut } from '@rwa/api';

import { api } from './api';
import { CaptureModal } from './CaptureModal';
import { Card, DateField, ErrorText } from './components';
import { dtIST } from './datetime';
import { colors, radius, spacing } from './theme';

type Row = ReadingLogOut & { _label: string };

const ICON = (name: string): string =>
  /diesel receipt|receipt/i.test(name) ? '🧾'
    : /diesel/i.test(name) ? '🛢'
    : /dg unit/i.test(name) ? '⚡'
    : /power failure|dg running/i.test(name) ? '🔌'
    : /electricity reading/i.test(name) ? '📊'
    : /alarm/i.test(name) ? '🚨'
    : /bank report|gas bank/i.test(name) ? '🛢'
    : /pressure/i.test(name) ? '📈'
    : /shift log/i.test(name) ? '📋'
    : /consumption|water/i.test(name) ? '💧' : '📝';

// Custom full-page capture forms (navigate) vs generic numeric rounds (popup).
const isCustom = (t: ReadingTemplateOut) => !!t.attrs?.form;

/**
 * Shared "capture + logs" body for a group of reading templates (used by the Electricity
 * EB / DG / Diesel tabs). Each template is a capture entry — numeric rounds open a popup,
 * custom forms (Power Failure, Diesel Receipt) navigate to their full-page form. Below,
 * the captured rounds for those templates, refreshed on save / focus.
 */
export function ReadingGroupBody({ id, templates, captureBasePath, alwaysNavigate }: {
  id: string; templates: ReadingTemplateOut[]; captureBasePath: string; alwaysNavigate?: boolean;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [capTid, setCapTid] = useState<string | null>(null);

  const fromQ = /^\d{4}-\d{2}-\d{2}$/.test(from.trim()) ? from.trim() : '';
  const toQ = /^\d{4}-\d{2}-\d{2}$/.test(to.trim()) ? to.trim() : '';
  const rangeMode = !!(fromQ || toQ);
  const tids = templates.map((t) => t.id).join(',');

  const load = useCallback(() => {
    if (!id || templates.length === 0) { setRows([]); setLoading(false); return; }
    setLoading(true);
    const groupIds = new Set(templates.map((t) => t.id));
    const nameById = new Map(templates.map((t) => [t.id, t.name]));
    // Fetch once and filter to this group's templates client-side (robust to templateId support).
    const req = rangeMode
      ? api.admin.listReadingLogs(id, { from: fromQ || undefined, to: toQ || undefined, limit: 1000 })
      : api.admin.listReadingLogs(id, { limit: 500 });  // newest first; filtered to this group below
    req
      .then((ls) => {
        const seen = new Set<string>();
        const mine = ls.filter((l) => l.template_id && groupIds.has(l.template_id) && !seen.has(l.id) && (seen.add(l.id), true));
        const sorted = mine
          .map((l) => ({ ...l, _label: nameById.get(l.template_id as string) ?? l.template_name ?? 'Reading' } as Row))
          .sort((a, b) => (a.taken_at < b.taken_at ? 1 : -1));
        setRows(rangeMode ? sorted : sorted.slice(0, 60));  // cap the default view
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, tids, rangeMode, fromQ, toQ]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const capTemplate = templates.find((t) => t.id === capTid);

  return (
    <View>
      <ErrorText>{error}</ErrorText>

      <Text style={styles.section}>Take a reading</Text>
      <View style={styles.capGrid}>
        {templates.map((t) => {
          const nav = alwaysNavigate || isCustom(t);
          return (
            <Pressable key={t.id} nativeID={`capture-${t.id}`}
              onPress={() => (nav ? router.push(`${captureBasePath}/${t.id}` as never) : setCapTid(t.id))}
              style={({ pressed }) => [styles.capCard, pressed && { opacity: 0.85 }]}>
              <Text style={styles.capIcon}>{ICON(t.name)}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.capTitle} numberOfLines={1}>{t.name}</Text>
                <Text style={styles.capSub}>{nav ? 'Open form' : 'Tap to record'}</Text>
              </View>
              <Text style={styles.capPlus}>+</Text>
            </Pressable>
          );
        })}
        {templates.length === 0 && <Text style={styles.muted}>No forms configured.</Text>}
      </View>

      <Text style={styles.section}>Captured rounds</Text>
      <Text style={styles.sub}>{rangeMode ? 'Rounds in the selected range.' : 'Most recent rounds. Pick a date range for more.'}</Text>
      <View style={styles.dateRow}>
        <View style={styles.dateField}><DateField label="From" value={from} onChange={setFrom} /></View>
        <View style={styles.dateField}><DateField label="To" value={to} onChange={setTo} /></View>
        {(from || to) ? (
          <Pressable onPress={() => { setFrom(''); setTo(''); }} style={styles.clearBtn}><Text style={styles.clearTx}>Clear</Text></Pressable>
        ) : null}
      </View>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(3) }} /> : (
        rows.length === 0 ? (
          <Card><Text style={styles.muted}>No rounds{rangeMode ? ' for this range' : ' yet'}.</Text></Card>
        ) : (
          <View style={styles.list}>
            {rows.map((l) => (
              <Pressable key={l.id} onPress={() => router.push(`/society/${id}/readings/log/${l.id}`)}
                style={({ pressed }) => [pressed && { opacity: 0.85 }]}>
                <Card style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowName}>{l.template_name ?? l._label}</Text>
                    <Text style={styles.rowMeta}>{dtIST(l.taken_at)}{l.reader ? ` · ${l.reader}` : ''} · {l.reading_count} point{l.reading_count === 1 ? '' : 's'}</Text>
                  </View>
                  {l.status && l.status !== 'final' ? (
                    <View style={styles.statusPill}><Text style={styles.statusTx}>{l.status}</Text></View>
                  ) : null}
                  <Text style={styles.chevron}>›</Text>
                </Card>
              </Pressable>
            ))}
          </View>
        )
      )}

      {capTid && (
        <CaptureModal id={id} tid={capTid} title={capTemplate?.name}
          onClose={() => setCapTid(null)} onSaved={() => { setCapTid(null); load(); }} />
      )}
      <View style={{ height: spacing(6) }} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { color: colors.textMuted, fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: spacing(2), marginBottom: spacing(1) },
  sub: { color: colors.textSecondary, fontSize: 13, marginBottom: spacing(1) },
  capGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1) },
  capCard: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 180, maxWidth: 420, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.panel, paddingHorizontal: spacing(1.5), paddingVertical: spacing(1.25) },
  capIcon: { fontSize: 22 },
  capTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  capSub: { color: colors.textSecondary, fontSize: 12, marginTop: 1 },
  capPlus: { color: colors.accent, fontSize: 22, fontWeight: '800' },
  dateRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing(1), marginBottom: spacing(1.5) },
  dateField: { flex: 1, maxWidth: 160 },
  clearBtn: { paddingVertical: spacing(0.85), paddingHorizontal: spacing(1) },
  clearTx: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  list: { gap: spacing(1) },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  rowName: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  rowMeta: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  statusPill: { borderWidth: 1, borderColor: colors.warning, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 2 },
  statusTx: { color: colors.warning, fontSize: 11, fontWeight: '700', textTransform: 'capitalize' },
  chevron: { color: colors.textMuted, fontSize: 22, fontWeight: '700' },
  muted: { color: colors.textMuted, fontSize: 13 },
});
