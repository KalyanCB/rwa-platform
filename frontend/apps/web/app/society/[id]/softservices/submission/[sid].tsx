import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistEntryOut, ChecklistSubmissionDetail, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { Button, Card, ErrorText, Field } from '../../../../../src/components';
import { fmtIST } from '../../../../../src/datetime';
import { useAuthStore } from '../../../../../src/store';
import { colors, radius, spacing } from '../../../../../src/theme';

const STATUS_LABEL: Record<string, string> = {
  not_started: 'Not started', in_progress: 'In progress', completed: 'Completed',
};

function PhotoThumb({ societyId, photoKey }: { societyId: string; photoKey: string }) {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api.admin.fetchReadingPhoto(societyId, photoKey)
      .then((b) => { if (alive) setUri(URL.createObjectURL(b)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [societyId, photoKey]);
  if (!uri) return <View style={styles.thumb}><Text style={styles.thumbTx}>📷</Text></View>;
  return <Image source={{ uri }} style={styles.thumb} resizeMode="cover" />;
}

export default function SubmissionDetailScreen() {
  const router = useRouter();
  const { id, sid } = useLocalSearchParams<{ id: string; sid: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const canVerify = privileged || ['AFM', 'Security Officer', 'FM'].includes(me?.role ?? '');
  const canFill = privileged || ['HK Supervisor', 'AFM', 'Security Officer', 'FM', 'CRM', 'MC'].includes(me?.role ?? '');

  const continueRound = () => {
    if (!id || !sub?.template_id) return;
    const p = new URLSearchParams();
    if (sub.cluster_id) p.set('cluster_id', sub.cluster_id);
    if (sub.sub_cluster_id) p.set('sub_cluster_id', sub.sub_cluster_id);
    if (sub.section_id) p.set('section_id', sub.section_id);
    if (sub.location_label) p.set('loc', sub.location_label);
    const qs = p.toString();
    router.push(`/society/${id}/softservices/fill/${sub.template_id}${qs ? `?${qs}` : ''}`);
  };

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [sub, setSub] = useState<ChecklistSubmissionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [obsText, setObsText] = useState('');
  const [obsSev, setObsSev] = useState('normal');
  const [obsKind, setObsKind] = useState<'observation' | 'issue'>('observation');
  const [obsBusy, setObsBusy] = useState(false);
  const [obsMsg, setObsMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id || !sid) return;
    Promise.all([api.admin.getSociety(id), api.admin.getChecklistSubmission(id, sid)])
      .then(([soc, s]) => { setSociety(soc); setSub(s); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id, sid]);

  useEffect(() => { load(); }, [load]);

  const verify = async () => {
    if (!id || !sid) return;
    setBusy(true); setError(null);
    try {
      const updated = await api.admin.verifyChecklistSubmission(id, sid, { verified_by: me?.name ?? null });
      setSub(updated);
    } catch (e) { setError(e instanceof Error ? e.message : 'Verify failed'); }
    finally { setBusy(false); }
  };

  // Severity → issue priority
  const SEV_TO_PRIO: Record<string, string> = { low: 'low', normal: 'med', high: 'high' };

  const raiseObservation = async () => {
    if (!id || !sub || !obsText.trim()) return;
    setObsBusy(true); setError(null); setObsMsg(null);
    try {
      if (obsKind === 'issue') {
        // Promote to the Issue Tracker, tagged as raised in a round/checklist.
        const loc = sub.location_label ?? sub.template_name ?? null;
        await api.admin.createIssueItem(id, {
          title: obsText.trim(),
          owner_role: 'FM',
          priority: SEV_TO_PRIO[obsSev] ?? 'med',
          category: loc,
          source: 'round',
          round_location: loc,
          round_submission_id: sub.id,
        });
        setObsText(''); setObsSev('normal');
        setObsMsg('Issue raised — tracked in the Issue Tracker (Rounds/Checklist).');
      } else {
        await api.admin.createChecklistObservation(id, {
          text: obsText.trim(), severity: obsSev,
          cluster_id: sub.cluster_id, sub_cluster_id: sub.sub_cluster_id, section_id: sub.section_id,
          submission_id: sub.id, location_label: sub.location_label,
          raised_by: me?.name ?? null, assigned_to: sub.performer ?? null,
        });
        setObsText(''); setObsSev('normal');
        setObsMsg('Observation raised — added to the HK fix-list.');
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to raise'); }
    finally { setObsBusy(false); }
  };

  if (!sub) {
    return (
      <View style={styles.container}>
        <ErrorText>{error}</ErrorText>
        {!error && <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />}
      </View>
    );
  }

  // group entries by section, preserving order
  const groups: { name: string; entries: ChecklistEntryOut[] }[] = [];
  for (const e of sub.entries) {
    const name = e.section_name ?? 'Tasks';
    let g = groups.find((x) => x.name === name);
    if (!g) { g = { name, entries: [] }; groups.push(g); }
    g.entries.push(e);
  }
  const verified = sub.status === 'verified';

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services', href: `/society/${id}/softservices` }, { label: sub.template_name ?? 'Submission' },
      ]} />
      <View style={styles.titleRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{sub.location_label ?? sub.template_name ?? 'Checklist'}</Text>
          <Text style={styles.subtitle}>
            {sub.location_label ? `${sub.template_name ?? ''} · ` : ''}{fmtIST(sub.performed_at)} · {sub.performer ?? '—'} · {sub.completed_count}/{sub.entry_count} done
          </Text>
          {(sub.workers_attended != null || sub.time_in || sub.time_out) && (
            <Text style={styles.subtitle}>
              {sub.workers_attended != null ? `${sub.workers_attended} workers` : ''}
              {sub.time_in ? ` · in ${fmtIST(sub.time_in)}` : ''}
              {sub.time_out ? ` · out ${fmtIST(sub.time_out)}` : ''}
            </Text>
          )}
        </View>
        <View style={[styles.statusBadge, verified ? styles.stVerified : sub.status === 'open' ? styles.stOpen : styles.stLive]}>
          <Text style={styles.statusTx}>{verified ? 'VERIFIED' : sub.status === 'open' ? 'OPEN' : 'LIVE'}</Text>
        </View>
      </View>
      {verified && <Text style={styles.verifiedBy}>Verified by {sub.verified_by ?? '—'} · {sub.verified_at ? fmtIST(sub.verified_at) : ''}</Text>}
      <ErrorText>{error}</ErrorText>

      {(sub.notes || sub.photos.length > 0) ? (
        <Card style={{ marginBottom: spacing(2) }}>
          <Text style={styles.notesLabel}>Round remarks & attachments</Text>
          {sub.notes ? <Text style={styles.notes}>{sub.notes}</Text> : null}
          {sub.photos.length > 0 && id && (
            <View style={styles.photoRow}>
              {sub.photos.map((k) => <PhotoThumb key={k} societyId={id} photoKey={k} />)}
            </View>
          )}
        </Card>
      ) : null}

      {groups.map((g) => (
        <View key={g.name} style={{ marginBottom: spacing(2) }}>
          <Text style={styles.secName}>{g.name}</Text>
          {g.entries.map((e) => (
            <Card key={e.id} style={styles.entryCard}>
              <View style={styles.entryHead}>
                <Text style={styles.entryText}>{e.task_text ?? 'Task'}</Text>
                <View style={[styles.pill, e.status === 'completed' ? styles.pillDone : e.status === 'in_progress' ? styles.pillWip : styles.pillNone]}>
                  <Text style={styles.pillTx}>{STATUS_LABEL[e.status] ?? e.status}</Text>
                </View>
              </View>
              <Text style={styles.meta}>{e.checked ? '✓ Checked on floor' : '— Not marked checked'}</Text>
              {e.remarks ? <Text style={styles.remarks}>“{e.remarks}”</Text> : null}
              {e.photos.length > 0 && id && (
                <View style={styles.photoRow}>
                  {e.photos.map((k) => <PhotoThumb key={k} societyId={id} photoKey={k} />)}
                </View>
              )}
            </Card>
          ))}
        </View>
      ))}

      {canVerify && (
        <Card style={{ marginBottom: spacing(2) }}>
          <Text style={styles.notesLabel}>Raise from this round</Text>
          <View style={styles.kindRow}>
            <Button title="Observation" variant={obsKind === 'observation' ? 'primary' : 'ghost'} onPress={() => { setObsKind('observation'); setObsMsg(null); }} />
            <Button title="Issue" variant={obsKind === 'issue' ? 'primary' : 'ghost'} onPress={() => { setObsKind('issue'); setObsMsg(null); }} />
          </View>
          <Text style={styles.kindHint}>
            {obsKind === 'issue'
              ? 'Issue → tracked in the Issue Tracker (tagged Rounds/Checklist), managed to closure by FM/CRM/MC.'
              : 'Observation → added to the HK fix-list for the housekeeping round.'}
          </Text>
          <Field label="" value={obsText} onChangeText={(t) => { setObsText(t); setObsMsg(null); }} placeholder={obsKind === 'issue' ? 'e.g. Lift 3 door sensor intermittent' : 'e.g. Brass lamp not polished; redo exit gate sweep'} multiline />
          <View style={styles.sevRow}>
            {(['low', 'normal', 'high'] as const).map((s) => (
              <Button key={s} title={s} variant={obsSev === s ? 'primary' : 'ghost'} onPress={() => setObsSev(s)} />
            ))}
          </View>
          <Button title={obsBusy ? 'Raising…' : obsKind === 'issue' ? 'Raise issue' : 'Raise observation'} onPress={raiseObservation} loading={obsBusy} disabled={obsBusy || !obsText.trim()} />
          {obsMsg ? <Text style={styles.obsOk}>{obsMsg}</Text> : null}
        </Card>
      )}

      {sub.status === 'open' && (
        <>
          {canFill && <Button title="Continue logging →" onPress={continueRound} />}
          <Text style={styles.muted}>Round still open — it will consolidate when the supervisor submits, or automatically at 4:45 PM.</Text>
        </>
      )}
      {sub.status === 'live' && canVerify && (
        <Button title={busy ? 'Verifying…' : 'Verify this round'} onPress={verify} loading={busy} disabled={busy} />
      )}
      {sub.status === 'live' && !canVerify && (
        <Text style={styles.muted}>Awaiting FM/AFM verification.</Text>
      )}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5) },
  verifiedBy: { color: colors.positive, fontSize: 12, marginTop: spacing(0.5) },
  muted: { color: colors.textMuted, fontSize: 13, marginTop: spacing(1) },
  notesLabel: { color: colors.textMuted, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 },
  notes: { color: colors.textPrimary, fontSize: 14, marginTop: spacing(0.5) },
  secName: { color: colors.accent, fontSize: 15, fontWeight: '800', marginTop: spacing(1), marginBottom: spacing(1), textTransform: 'uppercase', letterSpacing: 0.5 },
  entryCard: { marginBottom: spacing(1.25) },
  entryHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing(1) },
  entryText: { color: colors.textPrimary, fontSize: 15, fontWeight: '600', flex: 1 },
  meta: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.75) },
  remarks: { color: colors.textSecondary, fontSize: 13, fontStyle: 'italic', marginTop: spacing(0.5) },
  pill: { borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: spacing(0.25) },
  pillDone: { backgroundColor: colors.positive },
  pillWip: { backgroundColor: colors.warning },
  pillNone: { backgroundColor: colors.border },
  pillTx: { color: '#0b1016', fontSize: 11, fontWeight: '800' },
  statusBadge: { borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  stLive: { backgroundColor: colors.accent },
  stOpen: { backgroundColor: colors.warning },
  stVerified: { backgroundColor: colors.positive },
  sevRow: { flexDirection: 'row', gap: spacing(1), marginVertical: spacing(1) },
  kindRow: { flexDirection: 'row', gap: spacing(1), marginTop: spacing(1) },
  kindHint: { color: colors.textMuted, fontSize: 12, marginTop: spacing(0.75), marginBottom: spacing(0.5), fontStyle: 'italic' },
  obsOk: { color: colors.positive, fontSize: 13, marginTop: spacing(1) },
  statusTx: { color: '#0b1016', fontSize: 11, fontWeight: '800' },
  photoRow: { flexDirection: 'row', gap: spacing(1), flexWrap: 'wrap', marginTop: spacing(1) },
  thumb: { width: 60, height: 60, borderRadius: radius.sm, backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  thumbTx: { fontSize: 20 },
});
