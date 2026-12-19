import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { PpmChecklistOut, PpmDueItem, PpmDueOut, PpmItem, PpmLogRow } from '@rwa/api';

import { api } from './api';
import { Button, Card, ErrorText } from './components';
import { fmtISTDate } from './datetime';
import { useAuthStore } from './store';
import { colors, radius, spacing } from './theme';

const FILL_ROLES = new Set([
  'Housekeeping', 'HK Supervisor', 'AFM', 'ASO', 'Security Officer', 'FM', 'CRM', 'MC',
  'MEP', 'MEP Supervisor', 'Plumber', 'Electrician', 'STP Operator', 'Gas Operator', 'Fire Operator',
]);
const VERIFY_ROLES = new Set(['AFM', 'FM']);
const LEVEL_COLOR: Record<string, string> = {
  M: colors.accent, Q: colors.positive, H: colors.warning, A: colors.negative,
};

/** MEP · PPM execution — what's due, fill the checklist, FM verifies. */
export function PpmTasks({ id }: { id: string }) {
  const me = useAuthStore((s) => s.me);
  const isAdmin = me?.kind === 'platform_admin' || !!me?.is_superuser || me?.tier === 'committee';
  const canFill = isAdmin || FILL_ROLES.has(me?.role ?? '');
  const canVerify = isAdmin || VERIFY_ROLES.has(me?.role ?? '');

  const [due, setDue] = useState<PpmDueOut | null>(null);
  const [logs, setLogs] = useState<PpmLogRow[]>([]);
  const [err, setErr] = useState('');
  const [fill, setFill] = useState<PpmDueItem | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    Promise.all([api.admin.ppmDue(id), api.admin.ppmLog(id, undefined, 100)])
      .then(([d, l]) => { setDue(d); setLogs(l); })
      .catch((e) => setErr(e instanceof Error ? e.message : 'Failed'));
  }, [id]);
  React.useEffect(() => { load(); }, [load]);

  const verify = async (logId: string, approve: boolean) => {
    try { await api.admin.ppmVerify(id, logId, approve); load(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Failed'); }
  };

  if (err) return <ErrorText>{err}</ErrorText>;
  if (!due) return <ActivityIndicator style={{ marginTop: spacing(3) }} />;

  const pending = logs.filter((l) => l.status === 'done');
  const history = logs.filter((l) => l.status !== 'done');

  return (
    <View>
      <View style={styles.statRow}>
        <Stat n={due.due.length} label="Due this week" tone={colors.accent} />
        <Stat n={due.overdue.length} label="Overdue" tone={colors.negative} />
        <Stat n={pending.length} label="To verify" tone={colors.warning} />
      </View>

      <Section title={`Due this week · week ${due.week}`}>
        {due.due.length === 0 ? <Empty>Nothing due this week.</Empty>
          : due.due.slice(0, 80).map((it) => <DueRow key={rk(it)} it={it} canFill={canFill} onFill={() => setFill(it)} />)}
      </Section>

      {due.overdue.length > 0 && (
        <Section title="Overdue">
          {due.overdue.slice(0, 80).map((it) => <DueRow key={rk(it)} it={it} canFill={canFill} onFill={() => setFill(it)} overdue />)}
        </Section>
      )}

      <Section title={`To verify${pending.length ? ` · ${pending.length}` : ''}`}>
        {pending.length === 0 ? <Empty>Nothing awaiting verification.</Empty>
          : pending.map((l) => (
            <View key={l.id} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rName}>{l.asset_name} <Text style={styles.rMeta}>· {l.class_label}</Text></Text>
                <Text style={styles.rMeta}>wk{l.week} · {l.level_label} · done by {l.performed_by_role ?? 'staff'} · {fmtISTDate(l.performed_at)}</Text>
              </View>
              {canVerify ? (
                <View style={styles.acts}>
                  <Pressable onPress={() => verify(l.id, true)}><Text style={styles.ok}>Verify</Text></Pressable>
                  <Pressable onPress={() => verify(l.id, false)}><Text style={styles.no}>Reject</Text></Pressable>
                </View>
              ) : <Text style={[styles.pill, styles.pDone]}>submitted</Text>}
            </View>
          ))}
      </Section>

      {history.length > 0 && (
        <Section title="Recent">
          {history.slice(0, 30).map((l) => (
            <View key={l.id} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rName}>{l.asset_name} <Text style={styles.rMeta}>· {l.class_label}</Text></Text>
                <Text style={styles.rMeta}>wk{l.week} · {l.level_label} · {fmtISTDate(l.performed_at)}</Text>
              </View>
              <Text style={[styles.pill, l.status === 'verified' ? styles.pOk : styles.pNo]}>{l.status}</Text>
            </View>
          ))}
        </Section>
      )}

      {fill && <FillModal id={id} item={fill} year={due.year} onClose={() => setFill(null)} onDone={() => { setFill(null); load(); }} />}
    </View>
  );
}

const rk = (it: PpmDueItem) => `${it.asset_id}-${it.week}-${it.level}`;

function DueRow({ it, canFill, onFill, overdue }: { it: PpmDueItem; canFill: boolean; onFill: () => void; overdue?: boolean }) {
  return (
    <View style={styles.row}>
      <View style={[styles.lvl, { backgroundColor: LEVEL_COLOR[it.level] ?? colors.textMuted }]}>
        <Text style={styles.lvlTxt}>{it.level}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rName}>{it.name} <Text style={styles.rMeta}>· {it.class_label}</Text></Text>
        <Text style={styles.rMeta}>{[it.location, `wk${it.week}`, it.level_label].filter(Boolean).join(' · ')}{overdue && <Text style={{ color: colors.negative }}>  · overdue</Text>}</Text>
      </View>
      {canFill && <Pressable onPress={onFill} style={styles.fillBtn}><Text style={styles.fillTxt}>Fill</Text></Pressable>}
    </View>
  );
}

function FillModal({ id, item, year, onClose, onDone }: { id: string; item: PpmDueItem; year: number; onClose: () => void; onDone: () => void }) {
  const [chk, setChk] = useState<PpmChecklistOut | null>(null);
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  React.useEffect(() => {
    api.admin.ppmChecklist(id, item.class_key).then((c) => {
      setChk(c);
      const init: Record<string, boolean> = {};
      c.sections.forEach((s) => s.tasks.forEach((t) => { init[`${s.name}|${t}`] = true; }));
      setChecks(init);
    }).catch((e) => setErr(e instanceof Error ? e.message : 'Failed'));
  }, [id, item.class_key]);

  const submit = async () => {
    if (!chk) return;
    setBusy(true); setErr('');
    const items: PpmItem[] = [];
    chk.sections.forEach((s) => s.tasks.forEach((t) => items.push({ section: s.name, task: t, ok: checks[`${s.name}|${t}`] ?? true })));
    try {
      await api.admin.ppmComplete(id, { asset_id: item.asset_id, year, week: item.week, level: item.level, items, notes: notes || null });
      onDone();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed'); setBusy(false); }
  };

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.modal}>
          <Text style={styles.mTitle}>{item.name}</Text>
          <Text style={styles.mSub}>{item.class_label} · {item.level_label} · week {item.week}</Text>
          {!chk ? <ActivityIndicator style={{ marginVertical: spacing(2) }} /> : (
            <ScrollView style={{ maxHeight: 360, marginTop: spacing(1) }}>
              {chk.sections.map((s) => (
                <View key={s.name} style={{ marginBottom: spacing(1) }}>
                  <Text style={styles.secHead}>{s.name}</Text>
                  {s.tasks.map((t) => {
                    const key = `${s.name}|${t}`;
                    const on = checks[key] ?? true;
                    return (
                      <Pressable key={key} onPress={() => setChecks((m) => ({ ...m, [key]: !on }))} style={styles.task}>
                        <View style={[styles.box, on && styles.boxOn]}>{on && <Text style={styles.tick}>✓</Text>}</View>
                        <Text style={[styles.taskTxt, !on && styles.taskOff]}>{t}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
              <Text style={styles.secHead}>Notes</Text>
              <TextInput value={notes} onChangeText={setNotes} placeholder="Observations, readings, defects…"
                placeholderTextColor={colors.textMuted} multiline style={styles.notes} />
            </ScrollView>
          )}
          {!!err && <ErrorText>{err}</ErrorText>}
          <View style={styles.mActions}>
            <Pressable onPress={onClose} style={styles.cancel}><Text style={styles.cancelTxt}>Cancel</Text></Pressable>
            <View style={{ flex: 1 }}><Button title={busy ? 'Submitting…' : 'Submit service'} onPress={submit} loading={busy} /></View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card style={{ marginTop: spacing(1.25) }}>
      <Text style={styles.secTitle}>{title}</Text>
      {children}
    </Card>
  );
}
function Empty({ children }: { children: React.ReactNode }) { return <Text style={styles.empty}>{children}</Text>; }
function Stat({ n, label, tone }: { n: number; label: string; tone: string }) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statN, { color: tone }]}>{n}</Text>
      <Text style={styles.statL}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', gap: spacing(1), marginBottom: spacing(0.5) },
  stat: { flex: 1, alignItems: 'center', backgroundColor: colors.panel, borderRadius: radius.md, paddingVertical: spacing(1.25) },
  statN: { fontSize: 24, fontWeight: '800' },
  statL: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  secTitle: { color: colors.textSecondary, fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: spacing(0.75) },
  empty: { color: colors.textMuted, fontSize: 13, paddingVertical: spacing(0.5) },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingVertical: spacing(0.75), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  lvl: { width: 22, height: 22, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  lvlTxt: { color: '#0b0f14', fontSize: 11, fontWeight: '800' },
  rName: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  rMeta: { color: colors.textMuted, fontSize: 11, fontWeight: '400' },
  fillBtn: { backgroundColor: colors.accent, paddingHorizontal: spacing(1.5), paddingVertical: spacing(0.75), borderRadius: radius.sm },
  fillTxt: { color: '#0b0f14', fontSize: 12, fontWeight: '800' },
  acts: { flexDirection: 'row', gap: spacing(1.25) },
  ok: { color: colors.positive, fontSize: 12, fontWeight: '800' },
  no: { color: colors.negative, fontSize: 12, fontWeight: '800' },
  pill: { fontSize: 10, fontWeight: '800', paddingHorizontal: spacing(0.75), paddingVertical: 2, borderRadius: radius.sm, overflow: 'hidden', textTransform: 'uppercase' },
  pDone: { backgroundColor: 'rgba(255,179,0,0.15)', color: colors.warning },
  pOk: { backgroundColor: 'rgba(52,199,89,0.15)', color: colors.positive },
  pNo: { backgroundColor: 'rgba(255,69,58,0.15)', color: colors.negative },
  // modal
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing(2) },
  modal: { width: '100%', maxWidth: 460, backgroundColor: colors.panelElevated, borderRadius: radius.md, padding: spacing(2), borderWidth: 1, borderColor: colors.border },
  mTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '800' },
  mSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  secHead: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginBottom: spacing(0.5), marginTop: spacing(0.5) },
  task: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingVertical: spacing(0.5) },
  box: { width: 20, height: 20, borderRadius: 4, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.positive, borderColor: colors.positive },
  tick: { color: '#0b0f14', fontSize: 13, fontWeight: '900' },
  taskTxt: { color: colors.textPrimary, fontSize: 13, flex: 1 },
  taskOff: { color: colors.textMuted, textDecorationLine: 'line-through' },
  notes: { color: colors.textPrimary, backgroundColor: colors.panel, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, padding: spacing(1), minHeight: 64, fontSize: 13, textAlignVertical: 'top' },
  mActions: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginTop: spacing(1.5) },
  cancel: { paddingHorizontal: spacing(1.5), paddingVertical: spacing(1) },
  cancelTxt: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
});
