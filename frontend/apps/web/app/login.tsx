import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { api } from '../src/api';
import { LE_LOGO_DATA_URI } from '../src/brandLogo';
import { useAuthStore } from '../src/store';

// Bright, branded sign-in — its own light palette (the console theme is dark and would wash out
// on a white card). Honors ?next=<path> so a scanned QR/NFC floor tag returns here after login.
const CLAY = '#A85F32';
const INK = '#2a2320';

export default function LoginScreen() {
  const router = useRouter();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const setToken = useAuthStore((s) => s.setToken);
  const [mobile, setMobile] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async () => {
    if (loading) return;
    setError(null);
    setLoading(true);
    const creds = { mobile: mobile.trim(), pin: pin.trim() };
    try {
      let token: string;
      try {
        token = (await api.auth.adminLogin(creds)).access_token;
      } catch {
        token = (await api.auth.memberLogin(creds)).access_token;
      }
      await setToken(token);
      const dest = typeof next === 'string' && next.startsWith('/') ? next : '/';
      router.replace(dest as never);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Invalid mobile or PIN');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.screen}>
      <View style={styles.card}>
        <Image source={{ uri: LE_LOGO_DATA_URI }} style={styles.logo} resizeMode="contain" />
        <Text style={styles.tower}>LANSUM ETANIA</Text>
        <View style={styles.rule} />
        <Text style={styles.title}>Sign in</Text>
        <Text style={styles.subtitle}>Residents, committee, management & staff</Text>

        <Text style={styles.label}>Mobile number</Text>
        <TextInput
          value={mobile}
          onChangeText={setMobile}
          autoCapitalize="none"
          keyboardType="phone-pad"
          placeholder="e.g. 9620199899"
          placeholderTextColor="#b3a893"
          style={styles.input}
        />

        <Text style={styles.label}>PIN</Text>
        <TextInput
          value={pin}
          onChangeText={setPin}
          secureTextEntry
          keyboardType="number-pad"
          maxLength={12}
          placeholder="••••"
          placeholderTextColor="#b3a893"
          style={styles.input}
          onSubmitEditing={onSubmit}
          returnKeyType="go"
        />

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Pressable onPress={onSubmit} disabled={loading} style={[styles.btn, loading && { opacity: 0.7 }]}>
          {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnTx}>Sign in</Text>}
        </Pressable>

        <Text style={styles.hint}>Forgot your PIN? Contact your FM or the MC office.</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#f4efe7' },
  card: {
    width: '100%', maxWidth: 400, backgroundColor: '#ffffff', borderRadius: 18, padding: 28,
    alignItems: 'stretch', borderWidth: 1, borderColor: '#ece3d4',
    shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 6,
  },
  logo: { height: 58, width: '100%', alignSelf: 'center' },
  tower: { color: CLAY, fontSize: 12, fontWeight: '800', letterSpacing: 3, textAlign: 'center', marginTop: 8 },
  rule: { height: 2, width: 54, backgroundColor: CLAY, opacity: 0.5, alignSelf: 'center', borderRadius: 2, marginTop: 10, marginBottom: 18 },
  title: { color: INK, fontSize: 24, fontWeight: '800', textAlign: 'center' },
  subtitle: { color: '#7a6f5f', fontSize: 13.5, textAlign: 'center', marginTop: 4, marginBottom: 20 },
  label: { color: '#6b6153', fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6, marginTop: 10 },
  input: {
    backgroundColor: '#faf7f1', borderWidth: 1.4, borderColor: '#e4dac8', borderRadius: 10,
    color: INK, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16,
  },
  error: { color: '#c0392b', fontSize: 13.5, marginTop: 12, fontWeight: '600' },
  btn: { backgroundColor: CLAY, borderRadius: 11, paddingVertical: 14, alignItems: 'center', marginTop: 22 },
  btnTx: { color: '#ffffff', fontSize: 16, fontWeight: '800', letterSpacing: 0.3 },
  hint: { color: '#9a8f7d', fontSize: 12, textAlign: 'center', marginTop: 16 },
});
