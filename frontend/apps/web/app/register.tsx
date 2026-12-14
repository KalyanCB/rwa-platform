import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { api } from '../src/api';
import { Button, Card, ErrorText, Field } from '../src/components';
import { colors, spacing } from '../src/theme';

export default function RegisterScreen() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [dayBoundary, setDayBoundary] = useState('06:00');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async () => {
    setError(null);
    if (!name.trim() || !adminName.trim()) {
      setError('Society name and admin name are required');
      return;
    }
    setLoading(true);
    try {
      await api.admin.registerSociety({
        name: name.trim(),
        city: city.trim() || null,
        timezone: timezone.trim() || 'Asia/Kolkata',
        day_boundary: dayBoundary.trim() || '06:00',
        admin: {
          display_name: adminName.trim(),
          email: adminEmail.trim() || null,
          phone: adminPhone.trim() || null,
        },
      });
      router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Register a society</Text>
      <Text style={styles.subtitle}>
        Creates the tenant + its first management-tier admin (Stage 1 onboarding).
      </Text>

      <Card style={styles.card}>
        <Text style={styles.section}>Society</Text>
        <Field label="Name" value={name} onChangeText={setName} placeholder="Lansum Etania" />
        <Field label="City" value={city} onChangeText={setCity} placeholder="Hyderabad" />
        <View style={styles.row}>
          <View style={styles.col}>
            <Field label="Timezone" value={timezone} onChangeText={setTimezone} autoCapitalize="none" />
          </View>
          <View style={styles.col}>
            <Field label="Day boundary" value={dayBoundary} onChangeText={setDayBoundary} placeholder="06:00" />
          </View>
        </View>

        <Text style={[styles.section, { marginTop: spacing(2) }]}>Initial admin (CRM / FM sponsor)</Text>
        <Field label="Name" value={adminName} onChangeText={setAdminName} placeholder="Kalyan (CRM)" />
        <Field
          label="Email"
          value={adminEmail}
          onChangeText={setAdminEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="crm@lewa.io"
        />
        <Field label="Phone" value={adminPhone} onChangeText={setAdminPhone} placeholder="+9190000..." />

        <ErrorText>{error}</ErrorText>
        <View style={styles.actions}>
          <Button title="Cancel" variant="ghost" onPress={() => router.replace('/')} />
          <Button title="Register" onPress={onSubmit} loading={loading} />
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 640, width: '100%', alignSelf: 'center' },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5), marginBottom: spacing(2) },
  card: {},
  section: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: spacing(1.5),
  },
  row: { flexDirection: 'row', gap: spacing(1.5) },
  col: { flex: 1 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing(1), marginTop: spacing(2) },
});
