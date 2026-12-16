import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import type { AgreedCapacityOut, ChecklistTemplateOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

const NONE = 'None (reference only)';
// Suggested starter departments + rosters — MC can add/edit freely.
const PRESETS: { department: string; label: string; roster: Record<string, number> }[] = [
  { department: 'HK', label: 'Housekeeping', roster: { staff: 42, supervisors: 4 } },
  { department: 'Mgmt', label: 'Management', roster: { fm: 1, afm: 1 } },
  { department: 'Security', label: 'Security', roster: { guards: 0, supervisors: 0 } },
  { department: 'Garden', label: 'Garden / Landscaping', roster: { gardeners: 0, supervisors: 0 } },
  { department: 'STP', label: 'STP / Plumbing', roster: { operators: 0 } },
  { department: 'MEP', label: 'MEP / Electrical', roster: { technicians: 0 } },
];

type RoleRow = { role: string; count: string };
type Draft = {
  department: string; label: string; templateId: string | null;
  roles: RoleRow[]; active: boolean; notes: string; isNew: boolean;
};

const toDraft = (c: AgreedCapacityOut): Draft => ({
  department: c.department, label: c.label, templateId: c.template_id,
  roles: Object.entries(c.roster).map(([role, count]) => ({ role, count: String(count) })),
  active: c.active, notes: c.notes ?? '', isNew: false,
});

export default function AgreedCapacityScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const canManage = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [templates, setTemplates] = useState<ChecklistTemplateOut[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.listAgreedCapacity(id), api.admin.listChecklistTemplates(id, undefined, 'staff')])
      .then(([soc, caps, tpls]) => { setSociety(soc); setDrafts(caps.map(toDraft)); setTemplates(tpls); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const tplName = (tid: string | null) => templates.find((t) => t.id === tid)?.name ?? null;
  const update = (i: number, patch: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  const addPreset = (p: typeof PRESETS[number]) => {
    if (drafts.some((d) => d.department.toLowerCase() === p.department.toLowerCase())) return;
    setDrafts((ds) => [...ds, {
      department: p.department, label: p.label, templateId: null,
      roles: Object.entries(p.roster).map(([role, count]) => ({ role, count: String(count) })),
      active: true, notes: '', isNew: true,
    }]);
  };
  const addBlank = () => setDrafts((ds) => [...ds, {
    department: '', label: '', templateId: null, roles: [{ role: '', count: '0' }], active: true, notes: '', isNew: true,
  }]);

  const save = async (i: number) => {
    const d = drafts[i];
    if (!id || !d) return;
    const dept = d.department.trim();
    if (!dept) { setError('Department code is required'); return; }
    const roster: Record<string, number> = {};
    for (const r of d.roles) {
      const role = r.role.trim();
      if (role) roster[role] = parseInt(r.count, 10) || 0;
    }
    setBusy(dept); setError(null);
    try {
      await api.admin.upsertAgreedCapacity(id, {
        department: dept, label: d.label.trim() || dept, template_id: d.templateId,
        roster, active: d.active, notes: d.notes.trim() || null, display_order: i,
      });
      load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); }
    finally { setBusy(null); }
  };

  const remove = async (i: number) => {
    const d = drafts[i];
    if (!d) return;
    if (d.isNew) { setDrafts((ds) => ds.filter((_, j) => j !== i)); return; }
    if (!id) return;
    setBusy(d.department); setError(null);
    try { await api.admin.deleteAgreedCapacity(id, d.department); load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Delete failed'); }
    finally { setBusy(null); }
  };

  const total = (d: Draft) => d.roles.reduce((n, r) => n + (parseInt(r.count, 10) || 0), 0);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services', href: `/society/${id}/softservices` }, { label: 'Agreed Capacity' },
      ]} />
      <Text style={styles.title}>Agreed Capacity</Text>
      <Text style={styles.sub}>
        The contracted roster each department is measured against on the Executive Dashboard. Managed by the MC.
      </Text>
      <ErrorText>{error}</ErrorText>

      {!canManage && <Card><Text style={styles.muted}>Only the Managing Committee can edit the agreed roster.</Text></Card>}

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : (
        <>
          {drafts.map((d, i) => (
            <Card key={`${d.department}-${i}`} style={styles.dept}>
              <View style={styles.deptHead}>
                <TextInput
                  style={styles.deptLabel} value={d.label} editable={canManage}
                  placeholder="Department name" placeholderTextColor={colors.textMuted}
                  onChangeText={(v) => update(i, { label: v })}
                />
                <Text style={styles.deptTotal}>{total(d)} agreed</Text>
              </View>
              <View style={styles.codeRow}>
                <Text style={styles.codeLbl}>Code</Text>
                <TextInput
                  style={styles.codeInput} value={d.department} editable={canManage && d.isNew}
                  placeholder="HK" placeholderTextColor={colors.textMuted} autoCapitalize="characters"
                  onChangeText={(v) => update(i, { department: v })}
                />
              </View>

              {/* roster rows */}
              <Text style={styles.miniHead}>Roster</Text>
              {d.roles.map((r, ri) => (
                <View key={ri} style={styles.roleRow}>
                  <TextInput
                    style={styles.roleName} value={r.role} editable={canManage}
                    placeholder="role (e.g. staff)" placeholderTextColor={colors.textMuted}
                    onChangeText={(v) => update(i, { roles: d.roles.map((x, k) => (k === ri ? { ...x, role: v } : x)) })}
                  />
                  <TextInput
                    style={styles.roleCount} value={r.count} editable={canManage} keyboardType="number-pad"
                    onChangeText={(v) => update(i, { roles: d.roles.map((x, k) => (k === ri ? { ...x, count: v.replace(/[^0-9]/g, '') } : x)) })}
                  />
                  {canManage && (
                    <Pressable onPress={() => update(i, { roles: d.roles.filter((_, k) => k !== ri) })}>
                      <Text style={styles.rmRole}>✕</Text>
                    </Pressable>
                  )}
                </View>
              ))}
              {canManage && (
                <Pressable onPress={() => update(i, { roles: [...d.roles, { role: '', count: '0' }] })}>
                  <Text style={styles.addRole}>+ Add role</Text>
                </Pressable>
              )}

              {/* attendance source */}
              <Text style={styles.miniHead}>Attendance source (daily deployment sheet)</Text>
              <View style={styles.tplRow}>
                {[NONE, ...templates.map((t) => t.name)].map((name) => {
                  const selected = name === NONE ? d.templateId == null : tplName(d.templateId) === name;
                  return (
                    <Pressable key={name} disabled={!canManage}
                      onPress={() => update(i, { templateId: name === NONE ? null : (templates.find((t) => t.name === name)?.id ?? null) })}
                      style={[styles.tplChip, selected && styles.tplChipOn, !canManage && { opacity: 0.6 }]}>
                      <Text style={[styles.tplChipTx, selected && styles.tplChipTxOn]}>{name}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {d.templateId == null && <Text style={styles.refNote}>Reference only — no daily attendance comparison.</Text>}

              {canManage && (
                <View style={styles.footer}>
                  <View style={styles.activeRow}>
                    <Switch value={d.active} onValueChange={(v) => update(i, { active: v })}
                      trackColor={{ true: colors.accent, false: colors.border }} />
                    <Text style={styles.activeTx}>{d.active ? 'Active' : 'Hidden'}</Text>
                  </View>
                  <View style={styles.footBtns}>
                    <Button title="Remove" variant="ghost" onPress={() => remove(i)} disabled={busy === d.department} />
                    <Button title={busy === d.department ? 'Saving…' : 'Save'} onPress={() => save(i)} disabled={busy === d.department} />
                  </View>
                </View>
              )}
            </Card>
          ))}

          {canManage && (
            <Card style={styles.addCard}>
              <Text style={styles.miniHead}>Add a department</Text>
              <View style={styles.presets}>
                {PRESETS.filter((p) => !drafts.some((d) => d.department.toLowerCase() === p.department.toLowerCase())).map((p) => (
                  <Pressable key={p.department} onPress={() => addPreset(p)} style={styles.presetChip}>
                    <Text style={styles.presetTx}>+ {p.label}</Text>
                  </Pressable>
                ))}
                <Pressable onPress={addBlank} style={[styles.presetChip, styles.presetBlank]}>
                  <Text style={styles.presetTx}>+ Custom…</Text>
                </Pressable>
              </View>
            </Card>
          )}
          <View style={{ height: spacing(6) }} />
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 720, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800', marginTop: spacing(1) },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5), marginBottom: spacing(1.5) },
  muted: { color: colors.textMuted, fontSize: 13 },
  dept: { marginBottom: spacing(1.5), gap: spacing(0.75) },
  deptHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(1) },
  deptLabel: { flex: 1, color: colors.textPrimary, fontSize: 17, fontWeight: '800' },
  deptTotal: { color: colors.accent, fontSize: 13, fontWeight: '800' },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  codeLbl: { color: colors.textMuted, fontSize: 12 },
  codeInput: { color: colors.textSecondary, fontSize: 13, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.4), minWidth: 80 },
  miniHead: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4, marginTop: spacing(1), marginBottom: spacing(0.5) },
  roleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(0.5) },
  roleName: { flex: 1, color: colors.textPrimary, fontSize: 14, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.6) },
  roleCount: { width: 72, color: colors.textPrimary, fontSize: 14, textAlign: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingVertical: spacing(0.6) },
  rmRole: { color: colors.negative, fontSize: 16, paddingHorizontal: spacing(0.5) },
  addRole: { color: colors.accent, fontSize: 13, fontWeight: '700', marginTop: spacing(0.25) },
  tplRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  tplChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  tplChipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  tplChipTx: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  tplChipTxOn: { color: '#0b1016', fontWeight: '800' },
  refNote: { color: colors.textMuted, fontSize: 11.5, marginTop: spacing(0.5) },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing(1.25), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing(1.25) },
  activeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(0.75) },
  activeTx: { color: colors.textSecondary, fontSize: 13 },
  footBtns: { flexDirection: 'row', gap: spacing(1) },
  addCard: { marginTop: spacing(0.5) },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  presetChip: { borderWidth: 1, borderColor: colors.accent, borderRadius: 999, paddingHorizontal: spacing(1.5), paddingVertical: spacing(0.6) },
  presetBlank: { borderColor: colors.border },
  presetTx: { color: colors.accent, fontSize: 13, fontWeight: '700' },
});
