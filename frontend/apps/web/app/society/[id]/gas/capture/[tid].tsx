import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';

import type { ReadingTemplateDetail, SocietyResponse } from '@rwa/api';

import { api } from '../../../../../src/api';
import { Breadcrumb } from '../../../../../src/Breadcrumb';
import { GasBankForm } from '../../../../../src/GasBankForm';
import { GasPressureForm } from '../../../../../src/GasPressureForm';
import { ErrorText } from '../../../../../src/components';
import { colors, spacing } from '../../../../../src/theme';

export default function GasCapture() {
  const { id, tid } = useLocalSearchParams<{ id: string; tid: string }>();
  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tpl, setTpl] = useState<ReadingTemplateDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!id || !tid) return;
    (async () => {
      try {
        const [s, detail] = await Promise.all([api.admin.getSociety(id), api.admin.getReadingTemplate(id, tid)]);
        setSociety(s); setTpl(detail);
      } catch (e: any) {
        setErr(e?.message ?? 'Failed to load');
      } finally {
        setLoading(false);
      }
    })();
  }, [id, tid]);

  if (loading) return <ActivityIndicator style={{ marginTop: spacing(4) }} color={colors.accent} />;
  if (err || !tpl) {
    return (
      <ScrollView contentContainerStyle={{ padding: spacing(2) }}>
        <Breadcrumb items={[{ label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` }, { label: 'Gas Bank', href: `/society/${id}/gas` }, { label: 'Reading' }]} />
        <ErrorText>{err ?? 'Template not found'}</ErrorText>
      </ScrollView>
    );
  }

  const form = tpl.attrs?.form;
  if (form === 'pressure') return <GasPressureForm id={id ?? ''} tid={tid ?? ''} society={society} tpl={tpl} />;
  return <GasBankForm id={id ?? ''} tid={tid ?? ''} society={society} tpl={tpl} />;
}
