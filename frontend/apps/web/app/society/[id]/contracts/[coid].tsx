import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { AssetBrief, ContractDetail, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { ConfirmDeleteButton } from '../../../../src/ConfirmDeleteButton';
import { Button, Card, ErrorText, Field, SelectField } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';

const COVERAGE = ['comprehensive', 'non_comprehensive', 'parts_only', 'labour_only'] as const;
const PPM = ['none', 'monthly', 'quarterly', 'half_yearly', 'annual'] as const;
const STATUS = ['active', 'expired', 'terminated'] as const;
const COST_PERIOD = ['annual', 'one_time', 'monthly'] as const;

export default function ContractDetailScreen() {
  const { id, coid } = useLocalSearchParams<{ id: string; coid: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [contract, setContract] = useState<ContractDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // terms form
  const [vendor, setVendor] = useState('');
  const [reference, setReference] = useState('');
  const [coverage, setCoverage] = useState('comprehensive');
  const [ppm, setPpm] = useState('none');
  const [status, setStatus] = useState('active');
  const [startOn, setStartOn] = useState('');
  const [endOn, setEndOn] = useState('');
  const [cost, setCost] = useState('');
  const [costPeriod, setCostPeriod] = useState('annual');
  const [notes, setNotes] = useState('');

  // picker
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AssetBrief[] | null>(null);
  const [searching, setSearching] = useState(false);

  const hydrate = (c: ContractDetail) => {
    setContract(c);
    setVendor(c.vendor); setReference(c.reference ?? ''); setCoverage(c.coverage);
    setPpm(c.ppm_frequency ?? 'none'); setStatus(c.status);
    setStartOn(c.start_on ?? ''); setEndOn(c.end_on ?? '');
    setCost(c.cost ?? ''); setCostPeriod(c.cost_period); setNotes(c.notes ?? '');
  };
  const reload = () => { if (id && coid) api.admin.getContract(id, coid).then(hydrate).catch(() => {}); };

  useEffect(() => {
    if (!id || !coid) return;
    let active = true;
    Promise.all([api.admin.getSociety(id), api.admin.getContract(id, coid)])
      .then(([soc, c]) => { if (active) { setSociety(soc); hydrate(c); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'));
    return () => { active = false; };
  }, [id, coid]);

  const saveTerms = async () => {
    if (!id || !coid) return;
    setSaving(true); setError(null);
    try {
      await api.admin.updateContract(id, coid, {
        vendor: vendor.trim(), reference: reference.trim() || null, coverage,
        ppm_frequency: ppm === 'none' ? null : ppm, status,
        start_on: startOn.trim() || null, end_on: endOn.trim() || null,
        cost: cost.trim() || null, cost_period: costPeriod, notes: notes.trim() || null,
      });
      reload();
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); } finally { setSaving(false); }
  };

  const runSearch = async () => {
    if (!id) return;
    setSearching(true);
    try { setResults(await api.admin.listAssets(id, { q: query.trim() || undefined })); }
    finally { setSearching(false); }
  };

  const coveredIds = new Set((contract?.assets ?? []).map((a) => a.id));
  const pickable = (results ?? []).filter((a) => !coveredIds.has(a.id));

  const addOne = async (assetId: string) => {
    if (!id || !coid) return;
    await api.admin.addCoverage(id, coid, [assetId]);
    reload();
  };
  const addAll = async () => {
    if (!id || !coid || pickable.length === 0) return;
    await api.admin.addCoverage(id, coid, pickable.map((a) => a.id));
    reload();
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' },
        { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'AMC contracts', href: `/society/${id}/contracts` },
        { label: contract?.vendor ?? '…' },
      ]} />

      {!contract ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{contract.vendor}</Text>
              <Text style={styles.subtitle}>{contract.coverage} · {contract.status} · {contract.asset_count} assets</Text>
            </View>
            {id && coid && (
              <ConfirmDeleteButton label="Delete contract" title={`Delete ${contract.vendor} contract?`}
                message="Removes the contract and un-covers its assets (assets stay)."
                onConfirm={async () => { await api.admin.deleteContract(id, coid); history.back(); }} />
            )}
          </View>
          <ErrorText>{error}</ErrorText>

          {/* Terms */}
          <Card style={styles.section}>
            <Text style={styles.sectionTitle}>Terms</Text>
            <Field label="Vendor" value={vendor} onChangeText={setVendor} />
            <Field label="Reference / no." value={reference} onChangeText={setReference} />
            <SelectField label="Coverage" value={coverage} options={COVERAGE} onChange={setCoverage} />
            <SelectField label="PPM frequency" value={ppm} options={PPM} onChange={setPpm} />
            <SelectField label="Status" value={status} options={STATUS} onChange={setStatus} />
            <Field label="Start (YYYY-MM-DD)" value={startOn} onChangeText={setStartOn} />
            <Field label="End (YYYY-MM-DD)" value={endOn} onChangeText={setEndOn} />
            <Field label="Cost" value={cost} onChangeText={setCost} keyboardType="numeric" />
            <SelectField label="Cost period" value={costPeriod} options={COST_PERIOD} onChange={setCostPeriod} />
            <Field label="Notes" value={notes} onChangeText={setNotes} />
            <View style={styles.saveRow}><Button title="Save changes" onPress={saveTerms} loading={saving} nativeID="contract-save" /></View>
          </Card>

          {/* Covered assets */}
          <Card style={styles.section}>
            <Text style={styles.sectionTitle}>Covered assets ({contract.assets.length})</Text>
            {contract.assets.length === 0 && <Text style={styles.muted}>No assets covered yet — search & add below.</Text>}
            {contract.assets.map((a) => (
              <View key={a.id} style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{a.name ?? 'Asset'}{a.identifier ? ` · ${a.identifier}` : ''}</Text>
                  <Text style={styles.muted}>{a.make ? `${a.make} · ` : ''}{a.status}</Text>
                </View>
                {id && coid && (
                  <ConfirmDeleteButton icon title="Remove from contract?" confirmLabel="Remove"
                    message="Un-cover this asset (the asset stays)."
                    onConfirm={async () => { await api.admin.removeCoverage(id, coid, a.id); reload(); }} />
                )}
              </View>
            ))}
          </Card>

          {/* Add coverage picker */}
          <Card style={styles.section}>
            <Text style={styles.sectionTitle}>Add coverage</Text>
            <View style={styles.searchRow}>
              <View style={{ flex: 1 }}>
                <Field label="Search assets (name / serial / make)" value={query} onChangeText={setQuery} placeholder="e.g. lift, Toshiba, RO" />
              </View>
              <Button title="Search" onPress={runSearch} loading={searching} nativeID="asset-search" />
            </View>
            {results !== null && (
              <>
                <View style={styles.resultHead}>
                  <Text style={styles.muted}>{pickable.length} assignable{results.length !== pickable.length ? ` (${results.length - pickable.length} already covered)` : ''}</Text>
                  {pickable.length > 0 && <Button title={`Add all ${pickable.length}`} variant="ghost" onPress={addAll} />}
                </View>
                {pickable.map((a) => (
                  <View key={a.id} style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>{a.name ?? 'Asset'}{a.identifier ? ` · ${a.identifier}` : ''}</Text>
                      <Text style={styles.muted}>{a.type_label}{a.make ? ` · ${a.make}` : ''}{a.location_name ? ` · ${a.location_name}` : ''}</Text>
                    </View>
                    <Pressable onPress={() => addOne(a.id)} style={styles.addBtn}><Text style={styles.addBtnText}>+ Add</Text></Pressable>
                  </View>
                ))}
              </>
            )}
          </Card>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 720, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(2) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5), textTransform: 'capitalize' },
  section: { marginBottom: spacing(2) },
  sectionTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700', marginBottom: spacing(1.5), marginTop: spacing(1) },
  muted: { color: colors.textMuted, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), borderTopColor: colors.border, borderTopWidth: 1, paddingVertical: spacing(1) },
  rowTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  saveRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(1) },
  searchRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing(1) },
  resultHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing(1) },
  addBtn: { borderColor: colors.accent, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  addBtnText: { color: colors.accent, fontSize: 13, fontWeight: '600' },
});
