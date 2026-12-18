import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { JobCardOut, SocietyResponse } from '@rwa/api';

import { api } from './api';
import { Breadcrumb } from './Breadcrumb';
import { Button, Card, ErrorText, Field } from './components';
import { MepTabs } from './MepTabs';
import { useAuthStore } from './store';
import { colors, spacing } from './theme';

/** "2h 15m" / "45m" / "just now" from a minute count. */
function fmtDur(mins: number | null): string {
  if (mins == null || mins < 1) return 'just now';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

/** Live elapsed minutes for an open card, recomputed client-side so the timer ticks. */
function elapsed(c: JobCardOut, now: number): number | null {
  if (c.status !== 'open') return c.duration_mins;
  const start = new Date(c.started_at).getTime();
  if (Number.isNaN(start)) return c.duration_mins;
  return Math.max(0, Math.floor((now - start) / 60000));
}

/**
 * MEP → Job Card. Any MEP staff opens a job card describing what they're doing (free text —
 * a HelpDesk ticket, a flat issue, a checklist) with a start time, then closes it when done.
 * FM / management see every open card as a live workload board, plus what closed today.
 */
export function MepJobCardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [cards, setCards] = useState<JobCardOut[]>([]);
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [now, setNow] = useState(Date.now());

  const role = me?.role ?? '';
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const canManage = privileged || ['FM', 'AFM', 'CRM', 'MC'].includes(role);
  const myMid = me?.membership_id ?? null;

  const load = useCallback(() => {
    if (!id) return;
    // FM/mgmt see everyone's cards (workload); staff see their own.
    const params = canManage ? undefined : (myMid ? { mineMembershipId: myMid } : undefined);
    api.admin.listJobCards(id, params).then(setCards).catch(() => {});
  }, [id, canManage, myMid]);

  useFocusEffect(useCallback(() => {
    if (!id) return;
    api.admin.getSociety(id).then(setSociety).catch(() => {});
    load();
  }, [id, load]));

  // tick every 30s so the elapsed timers on open cards stay fresh
  useEffect(() => {
    const t = setInterval(() => { setNow(Date.now()); load(); }, 30000);
    return () => clearInterval(t);
  }, [load]);

  const start = async () => {
    if (!id || !title.trim()) return;
    setBusy(true); setErr('');
    try {
      await api.admin.openJobCard(id, { title: title.trim(), details: details.trim() || null });
      setTitle(''); setDetails('');
      load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Could not start the job card');
    } finally {
      setBusy(false);
    }
  };

  const close = async (cardId: string) => {
    if (!id) return;
    setBusy(true); setErr('');
    try {
      await api.admin.closeJobCard(id, cardId, { close_notes: (notes[cardId] || '').trim() || null });
      setNotes((n) => { const x = { ...n }; delete x[cardId]; return x; });
      load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Could not close the job card');
    } finally {
      setBusy(false);
    }
  };

  const open = cards.filter((c) => c.status === 'open');
  const closed = cards.filter((c) => c.status === 'closed');

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'MEP', href: `/society/${id}/mep` }, { label: 'Job Card' },
      ]} />
      {id && <MepTabs id={id} active="job-cards" />}
      <Text style={styles.title}>MEP · Job Card</Text>
      <Text style={styles.subtitle}>
        Start a job card when you begin a task — a HelpDesk ticket, a flat issue, a checklist — and close
        it when you're done. FM & management see every open card as a live workload board.
      </Text>

      {/* Start a new job card */}
      <Card>
        <Text style={styles.cardHead}>Start a job card</Text>
        <Field
          label="What are you doing?"
          placeholder="e.g. HelpDesk ticket 123456 · D-1403 tap leak · MEP plumbing checklist"
          value={title}
          onChangeText={setTitle}
        />
        <Field
          label="Details (optional)"
          placeholder="Any extra note — location, what's involved…"
          value={details}
          onChangeText={setDetails}
          multiline
        />
        <View style={{ height: spacing(1) }} />
        <Button title="Start job card" onPress={start} loading={busy} disabled={!title.trim()} />
        <ErrorText>{err}</ErrorText>
      </Card>

      {/* Open now */}
      <Text style={styles.section}>{canManage ? 'Open now — live workload' : 'My open cards'} ({open.length})</Text>
      {open.length === 0 && <Text style={styles.empty}>Nothing open right now.</Text>}
      {open.map((c) => (
        <Card key={c.id} style={styles.openCard}>
          <View style={styles.rowTop}>
            <Text style={styles.jcTitle}>{c.title}</Text>
            <Text style={styles.timer}>⏱ {fmtDur(elapsed(c, now))}</Text>
          </View>
          {!!c.details && <Text style={styles.details}>{c.details}</Text>}
          <Text style={styles.meta}>
            {c.opened_by_name ?? 'Staff'}{c.opened_by_role ? ` · ${c.opened_by_role}` : ''} · started {new Date(c.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </Text>
          <View style={{ height: spacing(0.5) }} />
          <Field
            label="Closing note (optional)"
            placeholder="What was done / outcome"
            value={notes[c.id] || ''}
            onChangeText={(v) => setNotes((n) => ({ ...n, [c.id]: v }))}
          />
          <Button title="Close job card" variant="ghost" onPress={() => close(c.id)} loading={busy} />
        </Card>
      ))}

      {/* Recent closed */}
      {closed.length > 0 && (
        <>
          <Text style={styles.section}>Recently closed ({closed.length})</Text>
          {closed.map((c) => (
            <Card key={c.id} style={styles.closedCard}>
              <View style={styles.rowTop}>
                <Text style={styles.jcTitleDim}>{c.title}</Text>
                <Text style={styles.durPill}>{fmtDur(c.duration_mins)}</Text>
              </View>
              {!!c.close_notes && <Text style={styles.details}>“{c.close_notes}”</Text>}
              <Text style={styles.meta}>
                {c.opened_by_name ?? 'Staff'}{c.opened_by_role ? ` · ${c.opened_by_role}` : ''}
                {' · '}{new Date(c.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                {c.closed_at ? ` → ${new Date(c.closed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
              </Text>
            </Card>
          ))}
        </>
      )}
      <View style={{ height: spacing(2) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1000, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1.5) },
  cardHead: { color: colors.textPrimary, fontSize: 16, fontWeight: '700', marginBottom: spacing(1) },
  section: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginTop: spacing(2.5), marginBottom: spacing(1) },
  empty: { color: colors.textSecondary, fontSize: 13, fontStyle: 'italic' },
  openCard: { borderLeftWidth: 3, borderLeftColor: colors.accent },
  closedCard: { opacity: 0.85 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  jcTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '600', flex: 1, paddingRight: spacing(1) },
  jcTitleDim: { color: colors.textSecondary, fontSize: 15, fontWeight: '600', flex: 1, paddingRight: spacing(1) },
  timer: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  durPill: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  details: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5) },
  meta: { color: colors.textSecondary, fontSize: 12, marginTop: spacing(0.5) },
});
