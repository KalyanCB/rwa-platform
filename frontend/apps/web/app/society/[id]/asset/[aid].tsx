import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type {
  AssetDetail, AssetType, ContractOut, ScheduleOut, ServiceEventOut, SocietyResponse,
} from '@rwa/api';

import { api } from '../../../../src/api';
import { AssetAttributes } from '../../../../src/AssetAttributes';
import { MoveAssetModal } from '../../../../src/MoveAssetModal';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { ConfirmDeleteButton } from '../../../../src/ConfirmDeleteButton';
import { Button, Card, ErrorText, Field, SelectField } from '../../../../src/components';
import { colors, radius, spacing } from '../../../../src/theme';

const STATUS = ['active', 'inactive', 'removed'] as const;
const SOURCES = ['contract', 'inhouse'] as const;
const FREQS = ['monthly', 'quarterly', 'half_yearly', 'annual', 'custom'] as const;
const EVENT_TYPES = ['ppm', 'breakdown', 'inspection', 'install', 'replacement'] as const;
const PERFORMED_BY = ['vendor', 'inhouse'] as const;
const SEVERITY = ['normal', 'safety', 'entrapment'] as const;

const toIso = (d: string) => (d.trim() ? (d.includes('T') ? d : `${d.trim()}T00:00:00Z`) : null);
const fmt = (s: string | null) => (s ? s.slice(0, 10) : '—');

export default function AssetDetailScreen() {
  const { id, aid } = useLocalSearchParams<{ id: string; aid: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [asset, setAsset] = useState<AssetDetail | null>(null);
  const [types, setTypes] = useState<AssetType[]>([]);
  const [contracts, setContracts] = useState<ContractOut[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [moving, setMoving] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [schedOpen, setSchedOpen] = useState(false);

  // identity + warranty form
  const [name, setName] = useState('');
  const [typeId, setTypeId] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [make, setMake] = useState('');
  const [provider, setProvider] = useState('');
  const [installedOn, setInstalledOn] = useState('');
  const [cost, setCost] = useState('');
  const [status, setStatus] = useState('active');
  const [warrantyUntil, setWarrantyUntil] = useState('');
  const [warrantyProvider, setWarrantyProvider] = useState('');

  const hydrate = (a: AssetDetail) => {
    setAsset(a);
    setName(a.name ?? ''); setTypeId(a.type_id); setIdentifier(a.identifier ?? '');
    setMake(a.make ?? ''); setProvider(a.provider ?? ''); setInstalledOn(a.installed_on ?? '');
    setCost(a.cost ?? '');
    setStatus(a.status); setWarrantyUntil(a.warranty_until ?? ''); setWarrantyProvider(a.warranty_provider ?? '');
  };
  const reload = () => { if (id && aid) api.admin.getAsset(id, aid).then(hydrate).catch(() => {}); };

  useEffect(() => {
    if (!id || !aid) return;
    let active = true;
    Promise.all([api.admin.getSociety(id), api.admin.getAsset(id, aid), api.admin.getAssetTypes(id), api.admin.listContracts(id)])
      .then(([soc, a, t, cs]) => { if (active) { setSociety(soc); hydrate(a); setTypes(t); setContracts(cs); } })
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : 'Failed to load'));
    return () => { active = false; };
  }, [id, aid]);

  const saveIdentity = async () => {
    if (!id || !aid) return;
    setSaving(true); setError(null);
    try {
      await api.admin.updateAsset(id, aid, {
        name: name.trim() || null, type_id: typeId, identifier: identifier.trim() || null,
        make: make.trim() || null, provider: provider.trim() || null,
        cost: cost.trim() || null,
        installed_on: installedOn.trim() || null, status,
        warranty_until: warrantyUntil.trim() || null, warranty_provider: warrantyProvider.trim() || null,
      });
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally { setSaving(false); }
  };

  const coveringIds = new Set((asset?.contracts ?? []).map((c) => c.id));
  const assignable = contracts.filter((c) => !coveringIds.has(c.id));

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' },
        { label: society?.name ?? '…', href: `/society/${id}` },
        { label: asset?.name ?? asset?.type_label ?? 'Asset' },
      ]} />

      {!asset ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : (
        <>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{asset.name ?? asset.type_label}</Text>
              <Text style={styles.subtitle}>{asset.type_label}{asset.identifier ? ` · ${asset.identifier}` : ''} · {asset.status}</Text>
            </View>
            {id && aid && (
              <View style={styles.headerActions}>
                <Button title="Move" variant="ghost" onPress={() => setMoving(true)} />
                <ConfirmDeleteButton
                  label="Delete asset"
                  title={`Delete ${asset.name ?? 'this asset'}?`}
                  message="The asset and its coverage, schedules and service log are removed."
                  onConfirm={async () => { await api.admin.deleteLocationAsset(id, asset.location_id, aid); history.back(); }}
                />
              </View>
            )}
          </View>
          <ErrorText>{error}</ErrorText>

          {/* Identity + Warranty */}
          <Card style={styles.section}>
            <Text style={styles.sectionTitle}>Identity</Text>
            <Field label="Name" value={name} onChangeText={setName} />
            <Text style={styles.label}>Discipline</Text>
            <View style={styles.chipRow}>
              {types.map((t) => (
                <Pressable key={t.id} onPress={() => setTypeId(t.id)} style={[styles.chip, typeId === t.id && styles.chipOn]}>
                  <Text style={[styles.chipText, typeId === t.id && styles.chipTextOn]}>{t.label}</Text>
                </Pressable>
              ))}
            </View>
            <Field label="Identifier / serial" value={identifier} onChangeText={setIdentifier} />
            <Field label="Make" value={make} onChangeText={setMake} />
            <Field label="Provider" value={provider} onChangeText={setProvider} />
            <Field label="Cost (₹)" value={cost} onChangeText={setCost} keyboardType="numeric" placeholder="e.g. 6500000" />
            <Field label="Installed on (YYYY-MM-DD)" value={installedOn} onChangeText={setInstalledOn} placeholder="2024-01-01" />
            <SelectField label="Status" value={status} options={STATUS} onChange={setStatus} />
            <Text style={styles.sectionTitle}>Warranty</Text>
            <Field label="Under warranty until (YYYY-MM-DD)" value={warrantyUntil} onChangeText={setWarrantyUntil} placeholder="2027-01-01" />
            <Field label="Warranty provider" value={warrantyProvider} onChangeText={setWarrantyProvider} />
            <View style={styles.saveRow}>
              <Button title="Save changes" onPress={saveIdentity} loading={saving} nativeID="asset-save" />
            </View>
          </Card>

          {/* Extended attributes (configurable spec fields) */}
          {id && aid && <AssetAttributes societyId={id} assetId={aid} />}

          {/* AMC */}
          <Card style={styles.section}>
            <Text style={styles.sectionTitle}>AMC contracts</Text>
            {asset.contracts.length === 0 && <Text style={styles.muted}>Not under any AMC.</Text>}
            {asset.contracts.map((c) => (
              <View key={c.id} style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{c.vendor}{c.reference ? ` · ${c.reference}` : ''}</Text>
                  <Text style={styles.muted}>{c.coverage} · {c.status}{c.end_on ? ` · ends ${fmt(c.end_on)}` : ''}</Text>
                </View>
                {id && (
                  <ConfirmDeleteButton icon title={`Remove from ${c.vendor}?`} confirmLabel="Remove"
                    message="Uncover this asset from the contract (the contract stays)."
                    onConfirm={async () => { await api.admin.removeCoverage(id, c.id, aid); reload(); }} />
                )}
              </View>
            ))}
            {assignable.length > 0 && (
              <>
                <Text style={[styles.label, { marginTop: spacing(1.5) }]}>Assign to contract</Text>
                <View style={styles.chipRow}>
                  {assignable.map((c) => (
                    <Pressable key={c.id} style={styles.assignChip}
                      onPress={async () => { if (id) { await api.admin.addCoverage(id, c.id, [aid]); reload(); } }}>
                      <Text style={styles.assignChipText}>+ {c.vendor}{c.reference ? ` · ${c.reference}` : ''}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            )}
            {contracts.length === 0 && <Text style={styles.muted}>No contracts yet — create them in Manage AMC (Tenant › Manage AMC).</Text>}
          </Card>

          {/* Service schedule */}
          <Card style={styles.section}>
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>Service schedule (PPM)</Text>
              <Button title={schedOpen ? 'Close' : '+ Add schedule'} variant="ghost" onPress={() => setSchedOpen((v) => !v)} />
            </View>
            {asset.schedules.length === 0 && <Text style={styles.muted}>No PPM schedule yet.</Text>}
            {asset.schedules.map((s) => (
              <View key={s.id} style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{s.source} · {s.frequency}{s.frequency === 'custom' && s.interval_days ? ` (${s.interval_days}d)` : ''}</Text>
                  <Text style={styles.muted}>last {fmt(s.last_serviced_on)} · next due {s.next_due_on ? fmt(s.next_due_on) : '—'}</Text>
                </View>
                {id && (
                  <ConfirmDeleteButton icon title="Delete schedule?" message="Removes this PPM plan."
                    onConfirm={async () => { await api.admin.deleteSchedule(id, aid, s.id); reload(); }} />
                )}
              </View>
            ))}
            {schedOpen && (
              <ScheduleForm
                societyId={id!} assetId={aid!} contracts={asset.contracts}
                onAdded={() => { setSchedOpen(false); reload(); }}
              />
            )}
          </Card>

          {/* Service log */}
          <Card style={styles.section}>
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>Service log</Text>
              <Button title="+ Log service" onPress={() => setLogOpen(true)} />
            </View>
            {asset.recent_events.length === 0 && <Text style={styles.muted}>No service events logged.</Text>}
            {asset.recent_events.map((e) => <ServiceEventRow key={e.id} e={e} />)}
          </Card>

          {logOpen && id && aid && (
            <ServiceEventModal
              societyId={id} assetId={aid} contracts={asset.contracts}
              onClose={() => setLogOpen(false)} onSaved={() => { setLogOpen(false); reload(); }}
            />
          )}

          {moving && id && aid && (
            <MoveAssetModal
              societyId={id} assetId={aid}
              onClose={() => setMoving(false)}
              onMoved={() => { setMoving(false); reload(); }}
            />
          )}
        </>
      )}
    </ScrollView>
  );
}

function ServiceEventRow({ e }: { e: ServiceEventOut }) {
  const superseded = e.superseded_by != null;
  return (
    <View style={[styles.row, superseded && styles.superseded]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>
          {e.event_type} · {e.performed_by}{e.severity ? ` · ${e.severity}` : ''}{superseded ? ' · superseded' : ''}
        </Text>
        <Text style={styles.muted}>
          {fmt(e.reported_at)}{e.restored_at ? ` → ${fmt(e.restored_at)}` : ''}
          {e.downtime_min != null ? ` · ${e.downtime_min}m down` : ''}{e.vendor ? ` · ${e.vendor}` : ''}
        </Text>
        {e.notes ? <Text style={styles.muted}>{e.notes}</Text> : null}
      </View>
    </View>
  );
}

function ScheduleForm({ societyId, assetId, contracts, onAdded }: {
  societyId: string; assetId: string; contracts: { id: string; vendor: string }[]; onAdded: () => void;
}) {
  const [source, setSource] = useState('contract');
  const [frequency, setFrequency] = useState('quarterly');
  const [intervalDays, setIntervalDays] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const add = async () => {
    setBusy(true); setErr(null);
    try {
      await api.admin.addSchedule(societyId, assetId, {
        source, frequency,
        interval_days: frequency === 'custom' && intervalDays.trim() ? Number(intervalDays) : null,
        contract_id: source === 'contract' ? (contracts[0]?.id ?? null) : null,
      });
      onAdded();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed'); } finally { setBusy(false); }
  };

  return (
    <View style={styles.subForm}>
      <SelectField label="Source" value={source} options={SOURCES} onChange={setSource} />
      <SelectField label="Frequency" value={frequency} options={FREQS} onChange={setFrequency} />
      {frequency === 'custom' && <Field label="Interval (days)" value={intervalDays} onChangeText={setIntervalDays} keyboardType="numeric" />}
      <ErrorText>{err}</ErrorText>
      <View style={styles.saveRow}><Button title="Add schedule" onPress={add} loading={busy} nativeID="sched-save" /></View>
    </View>
  );
}

function ServiceEventModal({ societyId, assetId, contracts, onClose, onSaved }: {
  societyId: string; assetId: string; contracts: { id: string; vendor: string }[];
  onClose: () => void; onSaved: () => void;
}) {
  const [eventType, setEventType] = useState('ppm');
  const [performedBy, setPerformedBy] = useState('vendor');
  const [vendor, setVendor] = useState('');
  const [technician, setTechnician] = useState('');
  const [reported, setReported] = useState('');
  const [responded, setResponded] = useState('');
  const [restored, setRestored] = useState('');
  const [downtime, setDowntime] = useState('');
  const [severity, setSeverity] = useState('normal');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await api.admin.addServiceEvent(societyId, assetId, {
        event_type: eventType, performed_by: performedBy,
        contract_id: performedBy === 'vendor' ? (contracts[0]?.id ?? null) : null,
        vendor: vendor.trim() || null, technician: technician.trim() || null,
        reported_at: toIso(reported), responded_at: toIso(responded), restored_at: toIso(restored),
        downtime_min: downtime.trim() ? Number(downtime) : null,
        severity: eventType === 'breakdown' ? severity : null,
        notes: notes.trim() || null,
      });
      onSaved();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed'); } finally { setBusy(false); }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Card style={styles.modal}>
          <Text style={styles.sectionTitle}>Log service</Text>
          <ScrollView style={{ flexShrink: 1 }}>
            <SelectField label="Type" value={eventType} options={EVENT_TYPES} onChange={setEventType} />
            <SelectField label="Performed by" value={performedBy} options={PERFORMED_BY} onChange={setPerformedBy} />
            {eventType === 'breakdown' && <SelectField label="Severity" value={severity} options={SEVERITY} onChange={setSeverity} />}
            <Field label="Vendor" value={vendor} onChangeText={setVendor} />
            <Field label="Technician" value={technician} onChangeText={setTechnician} />
            <Field label="Reported (YYYY-MM-DD)" value={reported} onChangeText={setReported} placeholder="2026-02-01" />
            <Field label="Responded / on-site (YYYY-MM-DD)" value={responded} onChangeText={setResponded} />
            <Field label="Restored (YYYY-MM-DD)" value={restored} onChangeText={setRestored} />
            <Field label="Downtime (minutes)" value={downtime} onChangeText={setDowntime} keyboardType="numeric" />
            <Field label="Notes" value={notes} onChangeText={setNotes} />
            <ErrorText>{err}</ErrorText>
          </ScrollView>
          <View style={styles.modalActions}>
            <Button title="Cancel" variant="ghost" onPress={onClose} />
            <Button title="Save event" onPress={save} loading={busy} nativeID="event-save" />
          </View>
        </Card>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 720, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), marginBottom: spacing(2) },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5), textTransform: 'capitalize' },
  section: { marginBottom: spacing(2) },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700', marginBottom: spacing(1.5), marginTop: spacing(1) },
  label: { color: colors.textSecondary, fontSize: 12, marginBottom: spacing(0.75), textTransform: 'uppercase', letterSpacing: 0.5 },
  muted: { color: colors.textMuted, fontSize: 13, marginTop: spacing(0.25) },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.5), marginBottom: spacing(2) },
  chip: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.4), backgroundColor: colors.inputBg },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.textSecondary, fontSize: 12 },
  chipTextOn: { color: colors.accentText, fontWeight: '600' },
  assignChip: { borderColor: colors.accent, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(1), paddingVertical: spacing(0.5) },
  assignChipText: { color: colors.accent, fontSize: 12, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), borderTopColor: colors.border, borderTopWidth: 1, paddingVertical: spacing(1) },
  rowTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', textTransform: 'capitalize' },
  superseded: { opacity: 0.5 },
  saveRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(1) },
  subForm: { borderTopColor: colors.border, borderTopWidth: 1, marginTop: spacing(1.5), paddingTop: spacing(1.5) },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing(3) },
  modal: { width: '100%', maxWidth: 460, maxHeight: '90%' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing(1), marginTop: spacing(2) },
});
