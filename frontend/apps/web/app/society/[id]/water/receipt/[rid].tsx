import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import type { TankerReceiptOut } from '@rwa/api';

import { api } from '../../../../../src/api';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../../src/components';
import { colors, radius, spacing } from '../../../../../src/theme';

const fmt = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export default function TankerReceipt() {
  const { id, rid } = useLocalSearchParams<{ id: string; rid: string }>();
  const [r, setR] = useState<TankerReceiptOut | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id || !rid) return;
    api.admin.getTankerReceipt(id, rid).then(setR)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load receipt'));
  }, [id, rid]);

  const Row = ({ k, v }: { k: string; v: string }) => (
    <View style={styles.row}><Text style={styles.k}>{k}</Text><Text style={styles.v}>{v}</Text></View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.noPrint}>
        <Breadcrumb items={[
          { label: 'Tenants', href: '/' }, { label: 'Water', href: `/society/${id}/water` },
          { label: 'Records', href: `/society/${id}/water/records` }, { label: 'Receipt' },
        ]} />
        <ErrorText>{error}</ErrorText>
      </View>

      {!r ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : (
        <>
          <Card style={styles.slip}>
            <Text style={styles.society}>{r.society_name}</Text>
            <Text style={styles.docTitle}>Water Tanker — Delivery Receipt</Text>
            <View style={styles.rule} />
            <Row k="Receipt No." v={r.receipt_no} />
            <Row k="Vendor" v={r.supplier || '—'} />
            <Row k="Tanker No." v={r.tanker_no || '—'} />
            <Row k="Quantity delivered" v={r.volume_kl != null ? `${Number(r.volume_kl).toLocaleString()} KL` : '—'} />
            <Row k="Received on" v={fmt(r.received_at)} />
            <View style={styles.rule} />
            <Row k="Verified by" v={r.verified_by || '—'} />
            <Row k="Verified on" v={fmt(r.verified_at)} />
            <Text style={styles.ack}>Received the above quantity of water in good order. This acknowledgement is issued on verification by the society.</Text>
            <View style={styles.sign}>
              <View style={styles.signBox}><View style={styles.signLine} /><Text style={styles.signTx}>Society (SO / ASO)</Text></View>
              <View style={styles.signBox}><View style={styles.signLine} /><Text style={styles.signTx}>Tanker vendor</Text></View>
            </View>
          </Card>
          <View style={[styles.noPrint, { marginTop: spacing(2), alignSelf: 'center' }]}>
            <Button title="🖨 Print / Save PDF" onPress={() => { if (typeof window !== 'undefined') window.print(); }} />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 560, width: '100%', alignSelf: 'center' },
  noPrint: {},
  slip: { padding: spacing(3), backgroundColor: '#fff' },
  society: { color: '#0b1016', fontSize: 20, fontWeight: '800', textAlign: 'center' },
  docTitle: { color: '#333', fontSize: 14, fontWeight: '600', textAlign: 'center', marginTop: spacing(0.5) },
  rule: { height: 1, backgroundColor: '#ddd', marginVertical: spacing(1.5) },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing(0.75) },
  k: { color: '#555', fontSize: 13 },
  v: { color: '#0b1016', fontSize: 14, fontWeight: '700', textAlign: 'right', flexShrink: 1, marginLeft: spacing(2) },
  ack: { color: '#444', fontSize: 11.5, marginTop: spacing(2), lineHeight: 17 },
  sign: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing(4) },
  signBox: { alignItems: 'center', width: '45%' },
  signLine: { height: 1, backgroundColor: '#888', alignSelf: 'stretch' },
  signTx: { color: '#555', fontSize: 11, marginTop: spacing(0.5) },
});
