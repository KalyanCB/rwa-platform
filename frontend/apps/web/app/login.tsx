import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api } from '../src/api';
import { Button, Card, ErrorText, Field } from '../src/components';
import { useAuthStore } from '../src/store';
import { colors, spacing } from '../src/theme';

export default function LoginScreen() {
  const router = useRouter();
  const setToken = useAuthStore((s) => s.setToken);
  const [mobile, setMobile] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async () => {
    setError(null);
    setLoading(true);
    const creds = { mobile: mobile.trim(), pin: pin.trim() };
    try {
      // App Admin first; fall back to member (committee / management / staff) login.
      let token: string;
      try {
        token = (await api.auth.adminLogin(creds)).access_token;
      } catch {
        token = (await api.auth.memberLogin(creds)).access_token;
      }
      await setToken(token);
      router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Invalid mobile or PIN');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.screen}>
      <Card style={styles.card}>
        <Text style={styles.title}>Sign in</Text>
        <Text style={styles.subtitle}>App Admin, committee, management & staff</Text>
        <View style={styles.form}>
          <Field
            label="Mobile"
            value={mobile}
            onChangeText={setMobile}
            autoCapitalize="none"
            keyboardType="phone-pad"
            placeholder="9620199899"
          />
          <Field
            label="PIN"
            value={pin}
            onChangeText={setPin}
            secureTextEntry
            keyboardType="number-pad"
            maxLength={12}
            placeholder="••••"
            onSubmitEditing={onSubmit}
          />
          <ErrorText>{error}</ErrorText>
          <View style={{ height: spacing(1) }} />
          <Button title="Sign in" onPress={onSubmit} loading={loading} />
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing(3) },
  card: { width: '100%', maxWidth: 400 },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: spacing(0.5) },
  form: { marginTop: spacing(3) },
});
