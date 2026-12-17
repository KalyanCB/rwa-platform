import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import type { ChecklistTemplateOut, ServiceContractOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, DateField, ErrorText } from '../../../../src/components';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

const NONE = 'None (reference only)';
const PERIODS = ['monthly', 'annual', 'one_time'] as const;
const STATUSES = ['active', 'expired', 'terminated'] as const;
// Suggested starter departments + agreed rosters — MC can add/edit freely. A preset may carry a
// per-shift roster (shiftRoster) for departments deployed across named shifts (e.g. MEP).
type Preset = {
  department: string; label: string;
  roster?: Record<string, number>;
  shiftRoster?: Record<string, Record<string, number>>;
};
const PRESETS: Preset[] = [
  { department: 'HK', label: 'Housekeeping', roster: { staff: 42, supervisors: 4 } },
  { department: 'Mgmt', label: 'Management', roster: { fm: 1, afm: 1 } },
  { department: 'Security', label: 'Security', roster: { guards: 0, supervisors: 0 } },
  { department: 'Garden', label: 'Garden / Landscaping', roster: { gardeners: 0, supervisors: 0 } },
  { department: 'STP', label: 'STP / Plumbing', roster: { operators: 0 } },
  { department: 'MEP', label: 'MEP / Technical', shiftRoster: {
    A: { 'HK Supervisor': 1, Plumber: 1, Electrician: 1 },
    B: { 'HK Supervisor': 1, Plumber: 1, Electrician: 1 },
    C: { 'HK Supervisor': 1, Plumber: 1, Electrician: 1 },
    General: { Plumber: 1, Electrician: 1, Carpenter: 1, Mason: 1, 'Fire Officer': 1 },
  } },
];

type RoleRow = { role: string; count: string };
type ShiftGroup = { shift: string; roles: RoleRow[] };
type Draft = {
  department: string; label: string; templateId: string | null;
  shiftMode: boolean; roles: RoleRow[]; shifts: ShiftGroup[];
  vendor: string; reference: string; startOn: string; endOn: string;
  cost: string; costPeriod: string; status: string;
  active: boolean; notes: string; isNew: boolean;
};

const toRoleRows = (r: Record<string, number>): RoleRow[] =>
  Object.entries(r).map(([role, count]) => ({ role, count: String(count) }));

const toDraft = (c: ServiceContractOut): Draft => {
  const shiftMode = Object.keys(c.shift_roster ?? {}).length > 0;
  return {
    department: c.department, label: c.label, templateId: c.template_id,
    shiftMode,
    roles: toRoleRows(c.roster),
    shifts: Object.entries(c.shift_roster ?? {}).map(([shift, roles]) => ({ shift, roles: toRoleRows(roles) })),
    vendor: c.vendor ?? '', reference: c.reference ?? '', startOn: c.start_on ?? '', endOn: c.end_on ?? '',
    cost: c.cost != null ? String(c.cost) : '', costPeriod: c.cost_period, status: c.status,
    active: c.active, notes: c.notes ?? '', isNew: false,
  };
};

export default function ServiceContractsScreen() {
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
    Promise.all([api.admin.getSociety(id), api.admin.listServiceContracts(id), api.admin.listChecklistTemplates(id, undefined, 'staff')])
      .then(([soc, caps, tpls]) => { setSociety(soc); setDrafts(caps.map(toDraft)); setTemplates(tpls); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const tplName = (tid: string | null) => templates.find((t) => t.id === tid)?.name ?? null;
  const update = (i: number, patch: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  const addPreset = (p: Preset) => {
    if (drafts.some((d) => d.department.toLowerCase() === p.department.toLowerCase())) return;
    const shiftMode = !!p.shiftRoster;
    setDrafts((ds) => [...ds, {
      department: p.department, label: p.label, templateId: null,
      shiftMode,
      roles: toRoleRows(p.roster ?? {}),
      shifts: Object.entries(p.shiftRoster ?? {}).map(([shift, roles]) => ({ shift, roles: toRoleRows(roles) })),
      vendor: '', reference: '', startOn: '', endOn: '', cost: '', costPeriod: 'monthly', status: 'active',
      active: true, notes: '', isNew: true,
    }]);
  };
  const addBlank = () => setDrafts((ds) => [...ds, {
    department: '', label: '', templateId: null,
    shiftMode: false, roles: [{ role: '', count: '0' }], shifts: [],
    vendor: '', reference: '', startOn: '', endOn: '', cost: '', costPeriod: 'monthly', status: 'active',
    active: true, notes: '', isNew: true,
  }]);

  const save = async (i: number) => {
    const d = drafts[i];
    if (!id || !d) return;
    const dept = d.department.trim();
    if (!dept) { setError('Department code is required'); return; }
    const roster: Record<string, number> = {};
    const shiftRoster: Record<string, Record<string, number>> = {};
    if (d.shiftMode) {
      for (const g of d.shifts) {
        const shift = g.shift.trim();
        if (!shift) continue;
        const rr: Record<string, number> = {};
        for (const r of g.roles) {
          const role = r.role.trim();
          if (role) rr[role] = parseInt(r.count, 10) || 0;
        }
        if (Object.keys(rr).length) shiftRoster[shift] = rr;
      }
    } else {
      for (const r of d.roles) {
        const role = r.role.trim();
        if (role) roster[role] = parseInt(r.count, 10) || 0;
      }
    }
    setBusy(dept); setError(null);
    try {
      await api.admin.upsertServiceContract(id, {
        department: dept, label: d.label.trim() || dept, template_id: d.templateId,
        roster, shift_roster: shiftRoster,
        vendor: d.vendor.trim() || null, reference: d.reference.trim() || null,
        start_on: d.startOn.trim() || null, end_on: d.endOn.trim() || null,
        cost: d.cost.trim() ? Number(d.cost) : null, cost_period: d.costPeriod, status: d.status,
        active: d.active, notes: d.notes.trim() || null, display_order: i,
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
    try { await api.admin.deleteServiceContract(id, d.department); load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Delete failed'); }
    finally { setBusy(null); }
  };

  const total = (d: Draft) => d.shiftMode
    ? d.shifts.reduce((n, g) => n + g.roles.reduce((m, r) => m + (parseInt(r.count, 10) || 0), 0), 0)
    : d.roles.reduce((n, r) => n + (parseInt(r.count, 10) || 0), 0);

  // helpers to mutate a shift group's roles immutably
  const setShiftRole = (i: number, gi: number, ri: number, patch: Partial<RoleRow>) =>
    update(i, { shifts: drafts[i]!.shifts.map((g, k) => k === gi
      ? { ...g, roles: g.roles.map((x, j) => (j === ri ? { ...x, ...patch } : x)) } : g) });

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Configuration', href: `/society/${id}/config` }, { label: 'Service Contracts' },
      ]} />
      <Text style={styles.title}>Service Contracts</Text>
      <Text style={styles.sub}>
        Manpower contracts with each agency (HK, Security, Garden, STP, MEP, …). The roster is the
        agreed capacity the Executive Dashboard tracks deployment against. Managed by the MC.
      </Text>
      <ErrorText>{error}</ErrorText>

      {!canManage && <Card><Text style={styles.muted}>Only the Managing Committee can edit service contracts.</Text></Card>}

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
                <View style={styles.statusPick}>
                  {STATUSES.map((st) => (
                    <Pressable key={st} disabled={!canManage} onPress={() => update(i, { status: st })}
                      style={[styles.stChip, d.status === st && styles.stChipOn]}>
                      <Text style={[styles.stTx, d.status === st && styles.stTxOn]}>{st}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {/* contract header */}
              <Text style={styles.miniHead}>Contract</Text>
              <View style={styles.row2}>
                <TextInput style={styles.in} value={d.vendor} editable={canManage}
                  placeholder="Agency / vendor" placeholderTextColor={colors.textMuted}
                  onChangeText={(v) => update(i, { vendor: v })} />
                <TextInput style={styles.in} value={d.reference} editable={canManage}
                  placeholder="Contract no." placeholderTextColor={colors.textMuted}
                  onChangeText={(v) => update(i, { reference: v })} />
              </View>
              <View style={styles.row2}>
                <View style={{ flex: 1 }}><DateField label="Start" value={d.startOn} editable={canManage} onChange={(v) => update(i, { startOn: v })} /></View>
                <View style={{ flex: 1 }}><DateField label="End" value={d.endOn} editable={canManage} onChange={(v) => update(i, { endOn: v })} /></View>
              </View>
              <View style={styles.row2}>
                <TextInput style={styles.in} value={d.cost} editable={canManage} keyboardType="numeric"
                  placeholder="Value (₹)" placeholderTextColor={colors.textMuted}
                  onChangeText={(v) => update(i, { cost: v.replace(/[^0-9.]/g, '') })} />
                <View style={styles.periodPick}>
                  {PERIODS.map((p) => (
                    <Pressable key={p} disabled={!canManage} onPress={() => update(i, { costPeriod: p })}
                      style={[styles.stChip, d.costPeriod === p && styles.stChipOn]}>
                      <Text style={[styles.stTx, d.costPeriod === p && styles.stTxOn]}>{p.replace('_', ' ')}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {/* agreed roster */}
              <View style={styles.rosterHead}>
                <Text style={styles.miniHead}>Agreed roster (capacity)</Text>
                <View style={styles.shiftToggle}>
                  <Text style={styles.shiftToggleTx}>Per-shift</Text>
                  <Switch value={d.shiftMode} disabled={!canManage}
                    onValueChange={(v) => update(i, {
                      shiftMode: v,
                      shifts: v && d.shifts.length === 0
                        ? [{ shift: 'General', roles: d.roles.length ? d.roles : [{ role: '', count: '0' }] }]
                        : d.shifts,
                    })}
                    trackColor={{ true: colors.accent, false: colors.border }} />
                </View>
              </View>

              {!d.shiftMode ? (
                <>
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
                </>
              ) : (
                <>
                  {d.shifts.map((g, gi) => (
                    <View key={gi} style={styles.shiftGroup}>
                      <View style={styles.shiftGroupHead}>
                        <TextInput
                          style={styles.shiftName} value={g.shift} editable={canManage}
                          placeholder="Shift (e.g. A / General)" placeholderTextColor={colors.textMuted}
                          onChangeText={(v) => update(i, { shifts: d.shifts.map((x, k) => (k === gi ? { ...x, shift: v } : x)) })}
                        />
                        <Text style={styles.shiftSub}>
                          {g.roles.reduce((m, r) => m + (parseInt(r.count, 10) || 0), 0)}
                        </Text>
                        {canManage && (
                          <Pressable onPress={() => update(i, { shifts: d.shifts.filter((_, k) => k !== gi) })}>
                            <Text style={styles.rmRole}>✕</Text>
                          </Pressable>
                        )}
                      </View>
                      {g.roles.map((r, ri) => (
                        <View key={ri} style={styles.roleRow}>
                          <TextInput
                            style={styles.roleName} value={r.role} editable={canManage}
                            placeholder="role (e.g. Plumber)" placeholderTextColor={colors.textMuted}
                            onChangeText={(v) => setShiftRole(i, gi, ri, { role: v })}
                          />
                          <TextInput
                            style={styles.roleCount} value={r.count} editable={canManage} keyboardType="number-pad"
                            onChangeText={(v) => setShiftRole(i, gi, ri, { count: v.replace(/[^0-9]/g, '') })}
                          />
                          {canManage && (
                            <Pressable onPress={() => update(i, { shifts: d.shifts.map((x, k) => (k === gi ? { ...x, roles: x.roles.filter((_, j) => j !== ri) } : x)) })}>
                              <Text style={styles.rmRole}>✕</Text>
                            </Pressable>
                          )}
                        </View>
                      ))}
                      {canManage && (
                        <Pressable onPress={() => update(i, { shifts: d.shifts.map((x, k) => (k === gi ? { ...x, roles: [...x.roles, { role: '', count: '0' }] } : x)) })}>
                          <Text style={styles.addRole}>+ Add role</Text>
                        </Pressable>
                      )}
                    </View>
                  ))}
                  {canManage && (
                    <Pressable onPress={() => update(i, { shifts: [...d.shifts, { shift: '', roles: [{ role: '', count: '0' }] }] })}>
                      <Text style={styles.addRole}>+ Add shift</Text>
                    </Pressable>
                  )}
                  <Text style={styles.refNote}>Each shift's crew is compared to its own deployment sheet. Shift names must match the sheet (A / B / C / General).</Text>
                </>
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
                    <Text style={styles.activeTx}>{d.active ? 'Shown on dashboard' : 'Hidden'}</Text>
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
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), flexWrap: 'wrap' },
  codeLbl: { color: colors.textMuted, fontSize: 12 },
  codeInput: { color: colors.textSecondary, fontSize: 13, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.4), minWidth: 70 },
  statusPick: { flexDirection: 'row', gap: spacing(0.5), marginLeft: 'auto' },
  periodPick: { flexDirection: 'row', gap: spacing(0.5), flex: 1, flexWrap: 'wrap' },
  stChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: spacing(0.4) },
  stChipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  stTx: { color: colors.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'capitalize' },
  stTxOn: { color: '#0b1016' },
  miniHead: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4, marginTop: spacing(1), marginBottom: spacing(0.5) },
  row2: { flexDirection: 'row', gap: spacing(1), marginBottom: spacing(0.5) },
  in: { flex: 1, color: colors.textPrimary, fontSize: 14, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.6) },
  rosterHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  shiftToggle: { flexDirection: 'row', alignItems: 'center', gap: spacing(0.5) },
  shiftToggleTx: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  shiftGroup: { borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: spacing(1), marginBottom: spacing(0.75) },
  shiftGroupHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(0.5) },
  shiftName: { flex: 1, color: colors.textPrimary, fontSize: 14, fontWeight: '700', borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.5) },
  shiftSub: { color: colors.accent, fontSize: 12, fontWeight: '800', minWidth: 20, textAlign: 'center' },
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
