import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { InletSupplier, ReadingTemplateDetail, SocietyResponse } from '@rwa/api';

import { api } from './api';
import { Breadcrumb } from './Breadcrumb';
import { ElectricityTabs } from './ElectricityTabs';
import { Button, Card, DateTimeField, ErrorText, Field } from './components';
import { nowIST, istLocalToIso } from './datetime';
import { colors, radius, spacing } from './theme';

const winOk = (s: string) => /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s.trim());
const num = (s: string): number | null => (s.trim() === '' ? null : Number(s));

/** Diesel Receipts — a fuel-intake delivery slip (feeds the dashboard's 'Received'). One receipt
 * per submit; the server stamps a sequential receipt no. and shows a printable acknowledgement. */
export function DieselReceiptForm({ id, tid, society, tpl }: { id: string; tid: string; society: SocietyResponse | null; tpl: ReadingTemplateDetail }) {
  const router = useRouter();
  const [t, setT] = useState(tpl);
  const [receivedAt, setReceivedAt] = useState(nowIST());
  const [supplier, setSupplier] = useState('');
  const [qty, setQty] = useState('');
  const [invoice, setInvoice] = useState('');
  const [vehicle, setVehicle] = useState('');
  const [rate, setRate] = useState('');
  const [amount, setAmount] = useState('');
  const [verifiedBy, setVerifiedBy] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const suppliers: InletSupplier[] = (t.attrs?.suppliers as InletSupplier[]) ?? [];

  const addSupplier = async () => {
    const name = (typeof window !== 'undefined' ? window.prompt('New diesel supplier') : '')?.trim();
    if (!name) return;
    try {
      const updated = await api.admin.addReadingSupplier(id, tid, name);
      setT((p) => ({ ...p, attrs: updated.attrs }));
      setSupplier(name);
    } catch (e: any) { setErr(e?.message ?? 'Could not add supplier'); }
  };

  const submit = async () => {
    if (!winOk(receivedAt)) return setErr('Pick a valid received-at time.');
    const q = num(qty);
    if (q == null || q <= 0) return setErr('Enter the quantity received (litres).');
    setBusy(true); setErr(null);
    try {
      const { reading_id } = await api.admin.createDieselReceipt(id, {
        received_at: istLocalToIso(receivedAt),
        supplier: supplier.trim() || null,
        quantity_l: q,
        invoice_no: invoice.trim() || null,
        vehicle_no: vehicle.trim() || null,
        rate: num(rate),
        amount: num(amount),
        verified_by: verifiedBy.trim() || null,
      });
      router.replace(`/society/${id}/electricity/receipt/${reading_id}` as never);
    } catch (e: any) { setErr(e?.message ?? 'Submit failed'); setBusy(false); }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Electricity', href: `/society/${id}/electricity` }, { label: t.name }]} />
      <ElectricityTabs id={id} active="form" activeTid={tid} />
      <Text style={styles.h1}>{t.name}</Text>
      <Text style={styles.sub}>Record a diesel delivery. On submit you get a printable acknowledgement slip; the quantity adds to the day's “Received”.</Text>
      <ErrorText>{err}</ErrorText>

      <Card style={{ gap: spacing(1) }}>
        <DateTimeField label="Received at" value={receivedAt} onChange={setReceivedAt} />

        <Text style={styles.lbl}>Supplier</Text>
        <View style={styles.chips}>
          {suppliers.filter((s) => s.active !== false).map((s) => (
            <Pressable key={s.id} onPress={() => setSupplier(s.name)} style={[styles.chip, supplier === s.name && styles.chipOn]}>
              <Text style={[styles.chipTx, supplier === s.name && styles.chipTxOn]}>{s.name}</Text>
            </Pressable>
          ))}
          <Pressable onPress={addSupplier} style={[styles.chip, styles.chipAdd]}><Text style={styles.chipAddTx}>+ Add</Text></Pressable>
        </View>

        <View style={styles.row2}>
          <View style={{ flex: 1 }}><Field label="Quantity (L)" value={qty} onChangeText={setQty} keyboardType="numeric" placeholder="e.g. 500" /></View>
          <View style={{ flex: 1 }}><Field label="Invoice / DC no." value={invoice} onChangeText={setInvoice} placeholder="optional" /></View>
        </View>
        <View style={styles.row2}>
          <View style={{ flex: 1 }}><Field label="Tanker / vehicle no." value={vehicle} onChangeText={setVehicle} placeholder="optional" /></View>
          <View style={{ flex: 1 }}><Field label="Verified by" value={verifiedBy} onChangeText={setVerifiedBy} placeholder="e.g. FM / SO" /></View>
        </View>
        <View style={styles.row2}>
          <View style={{ flex: 1 }}><Field label="Rate (₹/L)" value={rate} onChangeText={setRate} keyboardType="numeric" placeholder="optional" /></View>
          <View style={{ flex: 1 }}><Field label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="optional" /></View>
        </View>
      </Card>

      <View style={styles.submitRow}>
        <Button title="Save & issue receipt" onPress={submit} loading={busy} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing(2), gap: spacing(1.5), maxWidth: 680, width: '100%', alignSelf: 'center' },
  h1: { fontSize: 22, fontWeight: '700', color: colors.textPrimary },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: -spacing(0.5) },
  lbl: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  chip: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipTx: { color: colors.textSecondary, fontSize: 13 },
  chipTxOn: { color: '#fff', fontWeight: '700' },
  chipAdd: { borderStyle: 'dashed' },
  chipAddTx: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  row2: { flexDirection: 'row', gap: spacing(1) },
  submitRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing(1) },
});
