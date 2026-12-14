import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ResourceCatalog, RoleOut, RolesResponse, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';

const CAT_LABEL: Record<string, string> = { committee: 'Committee', management: 'Management', staff: 'Staff' };
const CAT_ORDER = ['committee', 'management', 'staff'];

export default function AccessScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [catalog, setCatalog] = useState<ResourceCatalog[]>([]);
  const [roles, setRoles] = useState<RoleOut[]>([]);
  const [selId, setSelId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const apply = (r: RolesResponse) => {
    setCatalog(r.catalog); setRoles(r.roles);
    setSelId((cur) => cur ?? r.roles.find((x) => x.category !== 'committee')?.id ?? r.roles[0]?.id ?? null);
  };
  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    Promise.all([api.admin.getSociety(id), api.admin.getRoles(id)])
      .then(([soc, r]) => { if (active) { setSociety(soc); apply(r); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id]);

  const selected = roles.find((r) => r.id === selId) ?? null;
  const editable = !!selected && !selected.is_superuser && selected.category !== 'committee';
  useEffect(() => { if (selected) setDraft(new Set(selected.permissions)); }, [selId]); // eslint-disable-line

  const dirty = useMemo(() => {
    if (!selected) return false;
    const orig = new Set(selected.permissions);
    return orig.size !== draft.size || [...draft].some((p) => !orig.has(p));
  }, [draft, selected]);

  const toggle = (perm: string) => {
    if (!editable) return;
    setDraft((d) => { const n = new Set(d); n.has(perm) ? n.delete(perm) : n.add(perm); return n; });
  };
  const save = async () => {
    if (!id || !selected) return;
    setSaving(true); setError(null);
    try {
      const updated = await api.admin.setRolePermissions(id, selected.id, [...draft]);
      setRoles((rs) => rs.map((r) => (r.id === updated.id ? updated : r)));
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); } finally { setSaving(false); }
  };

  const grouped = CAT_ORDER.map((c) => ({ cat: c, items: roles.filter((r) => r.category === c) })).filter((g) => g.items.length);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Role Access' }]} />
      <Text style={styles.title}>Role Access</Text>
      <Text style={styles.subtitle}>What each role can do, per resource. Committee roles are absolute; the MC sets Management & Staff.</Text>
      <ErrorText>{error}</ErrorText>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <View style={styles.cols}>
          <View style={styles.roleList}>
            {grouped.map((g) => (
              <View key={g.cat} style={{ marginBottom: spacing(1.5) }}>
                <Text style={styles.groupLabel}>{CAT_LABEL[g.cat] ?? g.cat}</Text>
                {g.items.map((r) => (
                  <Pressable key={r.id} onPress={() => setSelId(r.id)} style={[styles.roleRow, selId === r.id && styles.roleRowOn]}>
                    <Text style={[styles.roleName, selId === r.id && styles.roleNameOn]}>{r.label}</Text>
                    <Text style={styles.roleMeta}>{r.is_superuser ? 'absolute' : `${r.permissions.length}`}</Text>
                  </Pressable>
                ))}
              </View>
            ))}
          </View>

          <Card style={styles.matrix}>
            {!selected ? <Text style={styles.subtitle}>Select a role.</Text> : (
              <>
                <View style={styles.matrixHead}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.matrixTitle}>{selected.label}</Text>
                    <Text style={styles.matrixSub}>{CAT_LABEL[selected.category]}{editable ? ' · tick what this role may do' : ''}</Text>
                  </View>
                  {editable && <Button title={dirty ? 'Save changes' : 'Saved'} onPress={save} loading={saving} nativeID="access-save" />}
                </View>
                {!editable ? (
                  <View style={styles.absoluteBox}>
                    <Text style={styles.absoluteText}>Absolute access — this role can do everything (Committee / App Admin equivalent). Cluster & sub-cluster changes still go through maker-checker.</Text>
                  </View>
                ) : (
                  <View>
                    {catalog.map((res) => (
                      <View key={res.code} style={styles.resRow}>
                        <Text style={styles.resLabel}>{res.label}</Text>
                        <View style={styles.acts}>
                          {res.actions.map((a) => {
                            const perm = `${res.code}:${a}`;
                            const on = draft.has(perm);
                            return (
                              <Pressable key={a} onPress={() => toggle(perm)} style={[styles.cell, on && styles.cellOn]}>
                                <Text style={[styles.cellTxt, on && styles.cellTxtOn]}>{on ? '✓ ' : ''}{a}</Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </>
            )}
          </Card>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1100, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5), marginBottom: spacing(2) },
  cols: { flexDirection: 'row', gap: spacing(2), alignItems: 'flex-start', flexWrap: 'wrap' },
  roleList: { width: 220, maxWidth: '100%' },
  groupLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.5, marginBottom: spacing(0.75) },
  roleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing(1.25), paddingVertical: spacing(1), borderRadius: radius.sm, borderColor: colors.border, borderWidth: 1, marginBottom: spacing(0.5) },
  roleRowOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  roleName: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
  roleNameOn: { color: colors.accentText },
  roleMeta: { color: colors.textMuted, fontSize: 11 },
  matrix: { flex: 1, minWidth: 300 },
  matrixHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(1.5) },
  matrixTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  matrixSub: { color: colors.textSecondary, fontSize: 13, marginTop: 1 },
  absoluteBox: { backgroundColor: colors.panelElevated, borderRadius: radius.md, padding: spacing(2) },
  absoluteText: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  resRow: { borderTopColor: colors.border, borderTopWidth: 1, paddingVertical: spacing(1.25) },
  resLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', marginBottom: spacing(0.75) },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  cell: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.5), minWidth: 64, alignItems: 'center' },
  cellOn: { backgroundColor: 'rgba(52,199,89,0.15)', borderColor: colors.positive },
  cellTxt: { color: colors.textSecondary, fontSize: 13, textTransform: 'capitalize' },
  cellTxtOn: { color: colors.positive, fontWeight: '700' },
});
