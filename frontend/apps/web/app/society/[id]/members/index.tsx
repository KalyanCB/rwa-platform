import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { MemberOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { ConfirmDeleteButton } from '../../../../src/ConfirmDeleteButton';
import { Button, Card, ErrorText, Field, IconButton, SelectField } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';

const CATEGORIES = ['committee', 'management', 'staff'] as const;
const CAT_LABEL: Record<string, string> = { committee: 'Committee', management: 'Management', staff: 'Staff' };
const ROLES: Record<string, string[]> = {
  committee: ['President', 'Vice President', 'Secretary', 'Joint Secretary', 'Treasurer', 'Joint Treasurer', 'MC Member'],
  management: ['CRM', 'FM', 'AFM', 'Security Officer', 'Clubhouse Executive', 'HelpDesk Executive', 'Accountant', 'Project Supervisor'],
  staff: ['Housekeeping', 'Security', 'Garden', 'MEP'],
};
const AGENCIES = ['association', 'facilities', 'security', 'garden', 'other'] as const;
const AGENCY_LABEL: Record<string, string> = {
  association: 'Association', facilities: 'Facilities', security: 'Security', garden: 'Garden', other: 'Other',
};

export default function MembersScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [members, setMembers] = useState<MemberOut[]>([]);
  const [filter, setFilter] = useState<string>('all');
  const [editing, setEditing] = useState<MemberOut | 'new' | null>(null);
  const [pinFor, setPinFor] = useState<MemberOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => { if (id) api.admin.getMembers(id).then(setMembers).catch(() => {}); };
  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.getMembers(id)])
      .then(([soc, ms]) => { if (active) { setSociety(soc); setMembers(ms); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: members.length };
    for (const m of members) c[m.category] = (c[m.category] ?? 0) + 1;
    return c;
  }, [members]);
  const rows = filter === 'all' ? members : members.filter((m) => m.category === filter);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Members' }]} />
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Members</Text>
          <Text style={styles.subtitle}>{members.length} people · committee, management & staff</Text>
        </View>
        <Button title="+ Add member" onPress={() => setEditing('new')} />
      </View>
      <ErrorText>{error}</ErrorText>

      <View style={styles.filterRow}>
        {['all', ...CATEGORIES].map((c) => (
          <Pressable key={c} onPress={() => setFilter(c)} style={[styles.fchip, filter === c && styles.fchipOn]}>
            <Text style={[styles.fchipTxt, filter === c && styles.fchipTxtOn]}>{c === 'all' ? 'All' : CAT_LABEL[c]} · {counts[c] ?? 0}</Text>
          </Pressable>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <View style={styles.table}>
          <View style={[styles.tr, styles.thead]}>
            <Text style={[styles.th, styles.colName]}>NAME</Text>
            <Text style={[styles.th, styles.colRole]}>ROLE</Text>
            <Text style={[styles.th, styles.colCat]}>CATEGORY</Text>
            <Text style={[styles.th, styles.colAgency]}>AGENCY</Text>
            <Text style={[styles.th, styles.colPhone]}>PHONE</Text>
            <Text style={[styles.th, styles.colStatus]}>STATUS</Text>
            <Text style={[styles.th, styles.colActions]} />
          </View>
          {rows.map((m) => (
            <View key={m.id} style={styles.tr}>
              <View style={styles.colName}>
                <Text style={styles.name}>{m.name}</Text>
                {m.email ? <Text style={styles.sub}>{m.email}</Text> : null}
              </View>
              <Text style={[styles.td, styles.colRole]}>{m.role ?? '—'}</Text>
              <View style={styles.colCat}><View style={styles.badge}><Text style={styles.badgeTxt}>{CAT_LABEL[m.category] ?? m.category}</Text></View></View>
              <Text style={[styles.td, styles.colAgency, styles.cap]}>{AGENCY_LABEL[m.agency] ?? m.agency}</Text>
              <Text style={[styles.td, styles.colPhone]}>{m.phone ?? '—'}</Text>
              <View style={styles.colStatus}>
                <View style={[styles.pill, m.status === 'active' ? styles.pillOn : styles.pillOff]}>
                  <Text style={[styles.pillTxt, m.status === 'active' ? styles.pillTxtOn : styles.pillTxtOff]}>{m.status}</Text>
                </View>
                <Text style={[styles.loginHint, m.has_pin && styles.loginOn]}>{m.has_pin ? '🔑 login' : 'no login'}</Text>
              </View>
              <View style={[styles.colActions, styles.rowActions]}>
                <IconButton glyph="🔑" onPress={() => setPinFor(m)} />
                <IconButton glyph="✎" onPress={() => setEditing(m)} />
                <ConfirmDeleteButton icon title={`Remove ${m.name}?`} message="Removes this member from the society directory."
                  onConfirm={async () => { await api.admin.deleteMember(id, m.id); load(); }} />
              </View>
            </View>
          ))}
          {rows.length === 0 && <Text style={[styles.subtitle, { padding: spacing(1.5) }]}>No members yet — add one above.</Text>}
        </View>
      )}

      {editing && id && (
        <MemberModal societyId={id} member={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
      {pinFor && id && (
        <PinModal societyId={id} member={pinFor}
          onClose={() => setPinFor(null)} onSaved={() => { setPinFor(null); load(); }} />
      )}
    </ScrollView>
  );
}

function PinModal({ societyId, member, onClose, onSaved }: {
  societyId: string; member: MemberOut; onClose: () => void; onSaved: () => void;
}) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (pin.trim().length < 4) { setError('PIN must be at least 4 digits'); return; }
    setBusy(true); setError(null);
    try { await api.admin.setMemberPin(societyId, member.id, pin.trim()); onSaved(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to set PIN'); } finally { setBusy(false); }
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Card style={styles.modal}>
          <Text style={styles.modalTitle}>{member.has_pin ? 'Reset' : 'Set'} login PIN — {member.name}</Text>
          <Text style={styles.pinNote}>They log in with mobile {member.phone ?? '(no mobile set — add one first)'} + this PIN.</Text>
          <Field label="PIN (4–12 digits)" value={pin} onChangeText={setPin} keyboardType="number-pad" placeholder="e.g. 4321" secureTextEntry />
          <ErrorText>{error}</ErrorText>
          <View style={styles.actions}>
            <Button title="Cancel" variant="ghost" onPress={onClose} />
            <Button title="Save PIN" onPress={save} loading={busy} nativeID="pin-save" />
          </View>
        </Card>
      </View>
    </Modal>
  );
}

function MemberModal({ societyId, member, onClose, onSaved }: {
  societyId: string; member?: MemberOut; onClose: () => void; onSaved: () => void;
}) {
  const isEdit = !!member;
  const [name, setName] = useState(member?.name ?? '');
  const [phone, setPhone] = useState(member?.phone ?? '');
  const [email, setEmail] = useState(member?.email ?? '');
  const [category, setCategory] = useState(member?.category ?? 'committee');
  const [role, setRole] = useState(member?.role ?? '');
  const [agency, setAgency] = useState(member?.agency ?? 'association');
  const [status, setStatus] = useState(member?.status ?? 'active');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!name.trim()) { setError('Name is required'); return; }
    setBusy(true); setError(null);
    try {
      const body = {
        name: name.trim(), phone: phone.trim() || null, email: email.trim() || null,
        category, role: role.trim() || null, agency, status,
      };
      if (isEdit && member) await api.admin.updateMember(societyId, member.id, body);
      else await api.admin.addMember(societyId, body);
      onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); } finally { setBusy(false); }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Card style={styles.modal}>
          <Text style={styles.modalTitle}>{isEdit ? `Edit ${member?.name}` : 'Add member'}</Text>
          <ScrollView style={{ maxHeight: 460 }}>
            <Field label="Name" value={name} onChangeText={setName} placeholder="Full name" />
            <SelectField label="Category" value={category} options={CATEGORIES} onChange={(v) => { setCategory(v); setRole(''); }} />
            <Field label="Role / designation" value={role} onChangeText={setRole} placeholder="pick below or type" />
            <View style={styles.suggestRow}>
              {(ROLES[category] ?? []).map((r) => (
                <Pressable key={r} onPress={() => setRole(r)} style={[styles.sChip, role === r && styles.sChipOn]}>
                  <Text style={[styles.sChipTxt, role === r && styles.sChipTxtOn]}>{r}</Text>
                </Pressable>
              ))}
            </View>
            <SelectField label="Agency / employer" value={agency} options={AGENCIES} onChange={setAgency} />
            <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="10-digit mobile" />
            <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" placeholder="optional" />
            <SelectField label="Status" value={status} options={['active', 'inactive']} onChange={setStatus} />
          </ScrollView>
          <ErrorText>{error}</ErrorText>
          <View style={styles.actions}>
            <Button title="Cancel" variant="ghost" onPress={onClose} />
            <Button title={isEdit ? 'Save' : 'Add member'} onPress={save} loading={busy} nativeID="member-save" />
          </View>
        </Card>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1100, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2), marginBottom: spacing(2) },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5) },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75), marginBottom: spacing(1.5) },
  fchip: { borderColor: colors.border, borderWidth: 1, borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  fchipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  fchipTxt: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  fchipTxtOn: { color: colors.accentText },
  table: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), paddingHorizontal: spacing(1.5), paddingVertical: spacing(1.25), borderTopColor: colors.border, borderTopWidth: 1 },
  thead: { borderTopWidth: 0, backgroundColor: colors.panelElevated },
  th: { color: colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  td: { color: colors.textSecondary, fontSize: 14 },
  cap: { textTransform: 'capitalize' },
  name: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  sub: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
  badge: { alignSelf: 'flex-start', backgroundColor: colors.panelElevated, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: spacing(0.25) },
  badgeTxt: { color: colors.accent, fontSize: 11, fontWeight: '600' },
  pill: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: spacing(0.25) },
  pillOn: { backgroundColor: 'rgba(52,199,89,0.15)' },
  pillOff: { backgroundColor: colors.panelElevated },
  pillTxt: { fontSize: 11, fontWeight: '700', textTransform: 'capitalize' },
  pillTxtOn: { color: colors.positive },
  pillTxtOff: { color: colors.textMuted },
  rowActions: { flexDirection: 'row', gap: spacing(0.5), justifyContent: 'flex-end' },
  colName: { flex: 1, minWidth: 150 },
  colRole: { width: 140 },
  colCat: { width: 110 },
  colAgency: { width: 100 },
  colPhone: { width: 110 },
  colStatus: { width: 90 },
  colActions: { width: 112 },
  loginHint: { color: colors.textMuted, fontSize: 10, marginTop: 2 },
  loginOn: { color: colors.positive },
  pinNote: { color: colors.textSecondary, fontSize: 13, marginBottom: spacing(1.5) },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing(3) },
  modal: { width: '100%', maxWidth: 460 },
  modalTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700', marginBottom: spacing(1.5) },
  suggestRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.5), marginTop: -spacing(0.5), marginBottom: spacing(1.5) },
  sChip: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(0.75), paddingVertical: spacing(0.25) },
  sChipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  sChipTxt: { color: colors.textSecondary, fontSize: 12 },
  sChipTxtOn: { color: colors.accentText, fontWeight: '700' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing(1), marginTop: spacing(2) },
});
