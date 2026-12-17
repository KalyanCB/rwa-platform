import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ChecklistTemplateDetail, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { Button, Card, ErrorText, Field } from '../../../../../src/components';
import { colors, radius, spacing } from '../../../../../src/theme';

export default function EditChecklist() {
  const router = useRouter();
  const { id, tid } = useLocalSearchParams<{ id: string; tid: string }>();

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tpl, setTpl] = useState<ChecklistTemplateDetail | null>(null);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [cadence, setCadence] = useState('daily');   // daily | weekly | monthly | quarterly (checklist forms)
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newSection, setNewSection] = useState('');
  const [newTask, setNewTask] = useState<Record<string, string>>({});
  const [newOpts, setNewOpts] = useState<Record<string, string>>({});
  const [photoFlag, setPhotoFlag] = useState<Record<string, boolean>>({});

  const load = useCallback(() => {
    if (!id || !tid) return;
    Promise.all([api.admin.getSociety(id), api.admin.getChecklistTemplate(id, tid)])
      .then(([soc, t]) => {
        setSociety(soc); setTpl(t); setName(t.name); setDesc(t.description ?? '');
        const c = (t.attrs as { cadence?: string } | undefined)?.cadence;
        setCadence(c === 'weekly' || c === 'monthly' || c === 'quarterly' ? c : 'daily');
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, [id, tid]);

  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await fn(); load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  };

  const saveMeta = () => run(() => api.admin.updateChecklistTemplate(id!, tid!, {
    name: name.trim() || 'Checklist', description: desc.trim() || null,
    ...(tpl?.kind === 'staff' ? {} : { attrs: { ...(tpl?.attrs ?? {}), cadence } }),
  }));
  const addSection = () => { const n = newSection.trim(); if (!n) return; setNewSection(''); run(() => api.admin.addChecklistSection(id!, tid!, { name: n, display_order: (tpl?.sections.length ?? 0) + 1 })); };
  const delSection = (sidv: string) => { if (typeof window !== 'undefined' && !window.confirm('Delete this section and its tasks?')) return; run(() => api.admin.deleteChecklistSection(id!, sidv)); };
  // "Running, Standby, Tripped" → single-select chips; "number:kg/cm²" → numeric reading field.
  const parseFieldSpec = (raw: string): Record<string, unknown> => {
    const spec = raw.trim();
    if (!spec) return {};
    const m = spec.match(/^number\s*:?\s*(.*)$/i);
    if (m) { const u = (m[1] ?? '').trim(); return u ? { input: 'number', unit: u } : { input: 'number' }; }
    const options = spec.split(',').map((o) => o.trim()).filter(Boolean);
    return options.length ? { input: 'options', options } : {};
  };
  const addTask = (sectionId: string) => {
    const txt = (newTask[sectionId] ?? '').trim(); if (!txt) return;
    setNewTask((m) => ({ ...m, [sectionId]: '' }));
    const rp = !!photoFlag[sectionId];
    setPhotoFlag((m) => ({ ...m, [sectionId]: false }));
    const attrs = parseFieldSpec(newOpts[sectionId] ?? '');
    setNewOpts((m) => ({ ...m, [sectionId]: '' }));
    run(() => api.admin.addChecklistTask(id!, sectionId, {
      text: txt, requires_photo: rp, ...(Object.keys(attrs).length ? { attrs } : {}),
    }));
  };
  const taskTypeHint = (attrs: Record<string, unknown>): string => {
    if (attrs?.input === 'number') return `  · number${attrs.unit ? ` (${attrs.unit})` : ''}`;
    if (Array.isArray(attrs?.options) && (attrs.options as unknown[]).length) {
      return `  · ${(attrs.options as unknown[]).map(String).join(' / ')}`;
    }
    return '';
  };
  const delTask = (taskId: string) => run(() => api.admin.deleteChecklistTask(id!, taskId));

  if (!tpl) {
    return (
      <View style={styles.container}>
        <ErrorText>{error}</ErrorText>
        {!error && <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />}
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Soft Services', href: `/society/${id}/softservices` }, { label: 'Edit' },
      ]} />
      <Text style={styles.title}>{tpl.kind === 'staff' ? 'Edit staff layout' : 'Edit checklist'}</Text>
      {tpl.kind === 'staff' && (
        <Text style={styles.staffHint}>Sections are departments (e.g. Housekeeping, Security — name a section “Security” to get morning/evening shifts in the daily sheet). Rows are the areas/posts staff get deployed to.</Text>
      )}
      <ErrorText>{error}</ErrorText>

      <Card style={{ marginBottom: spacing(2) }}>
        <Field label={tpl.kind === 'staff' ? 'Layout name' : 'Checklist name'} value={name} onChangeText={setName} placeholder={tpl.kind === 'staff' ? 'e.g. Daily Staff Deployment' : 'e.g. Common Area HK Round'} />
        <Field label="Description" value={desc} onChangeText={setDesc} placeholder="Optional" />
        {tpl.kind !== 'staff' && (
          <View style={{ marginBottom: spacing(1.5) }}>
            <Text style={styles.fieldLabel}>Cadence</Text>
            <View style={styles.cadenceRow}>
              {(['daily', 'weekly', 'monthly', 'quarterly'] as const).map((c) => (
                <Pressable key={c} onPress={() => setCadence(c)} style={StyleSheet.flatten([styles.cadChip, cadence === c && styles.cadChipOn])}>
                  <Text style={StyleSheet.flatten([styles.cadChipTx, cadence === c && styles.cadChipTxOn])}>{{ daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly' }[c]}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.cadHint}>Daily forms are mandatory in “Planned for Today”; weekly/monthly are opt-in each day.</Text>
          </View>
        )}
        <Button title="Save" onPress={saveMeta} disabled={busy} />
      </Card>

      {tpl.sections.map((sec) => (
        <Card key={sec.id} style={styles.secCard}>
          <View style={styles.secHead}>
            <Text style={styles.secName}>{sec.name}</Text>
            <Pressable onPress={() => delSection(sec.id)}><Text style={styles.del}>Delete</Text></Pressable>
          </View>
          {sec.tasks.map((tk) => (
            <View key={tk.id} style={styles.taskRow}>
              <Text style={styles.taskText}>
                {tk.text}{tk.requires_photo ? '  📷' : ''}
                <Text style={styles.taskType}>{taskTypeHint(tk.attrs)}</Text>
              </Text>
              <Pressable onPress={() => delTask(tk.id)}><Text style={styles.del}>✕</Text></Pressable>
            </View>
          ))}
          <View style={styles.addTaskRow}>
            <View style={{ flex: 1 }}>
              <Field label="" value={newTask[sec.id] ?? ''} onChangeText={(t) => setNewTask((m) => ({ ...m, [sec.id]: t }))} placeholder={tpl.kind === 'staff' ? 'New row — area / post…' : 'New task…'} />
            </View>
          </View>
          {tpl.kind !== 'staff' && (
            <View style={styles.addTaskRow}>
              <View style={{ flex: 1 }}>
                <Field label="" value={newOpts[sec.id] ?? ''} onChangeText={(t) => setNewOpts((m) => ({ ...m, [sec.id]: t }))}
                  placeholder="Options e.g. Running, Standby, Tripped  ·  or  number:kg/cm²  (blank = Not started/Done)" />
              </View>
            </View>
          )}
          <View style={styles.addTaskCtrls}>
            {tpl.kind === 'staff' ? <View /> : (
              <Pressable onPress={() => setPhotoFlag((m) => ({ ...m, [sec.id]: !m[sec.id] }))} style={styles.chkBox}>
                <View style={[styles.box, photoFlag[sec.id] && styles.boxOn]}>{photoFlag[sec.id] && <Text style={styles.tick}>✓</Text>}</View>
                <Text style={styles.chkLabel}>Requires photo</Text>
              </Pressable>
            )}
            <Button title={tpl.kind === 'staff' ? 'Add row' : 'Add task'} variant="ghost" onPress={() => addTask(sec.id)} disabled={busy} />
          </View>
        </Card>
      ))}

      <Card style={{ marginBottom: spacing(2) }}>
        <Field label={tpl.kind === 'staff' ? 'New department' : 'New section'} value={newSection} onChangeText={setNewSection} placeholder={tpl.kind === 'staff' ? 'e.g. Housekeeping, Security' : 'e.g. Podium, Basement 1'} />
        <Button title={tpl.kind === 'staff' ? 'Add department' : 'Add section'} onPress={addSection} disabled={busy} />
      </Card>

      <Button title="Done" variant="ghost" onPress={() => router.replace(`/society/${id}/softservices`)} />
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800', marginBottom: spacing(1) },
  staffHint: { color: colors.textMuted, fontSize: 12.5, marginBottom: spacing(1.5), lineHeight: 18 },
  secCard: { marginBottom: spacing(1.5) },
  secHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing(1) },
  secName: { color: colors.accent, fontSize: 15, fontWeight: '800' },
  del: { color: colors.negative, fontSize: 13, fontWeight: '600' },
  taskRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing(0.75), borderBottomWidth: 1, borderBottomColor: colors.border },
  taskText: { color: colors.textPrimary, fontSize: 14, flex: 1 },
  taskType: { color: colors.accent, fontSize: 12.5, fontWeight: '600' },
  addTaskRow: { marginTop: spacing(1) },
  addTaskCtrls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(1) },
  chkBox: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  box: { width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.positive, borderColor: colors.positive },
  tick: { color: '#0b1016', fontSize: 12, fontWeight: '900' },
  chkLabel: { color: colors.textSecondary, fontSize: 13 },
  fieldLabel: { color: colors.textSecondary, fontSize: 13, fontWeight: '600', marginBottom: spacing(0.75) },
  cadenceRow: { flexDirection: 'row', gap: spacing(1) },
  cadChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingVertical: spacing(0.75), paddingHorizontal: spacing(2) },
  cadChipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  cadChipTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  cadChipTxOn: { color: '#0b1016' },
  cadHint: { color: colors.textMuted, fontSize: 12, marginTop: spacing(0.75) },
});
