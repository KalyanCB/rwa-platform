import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

import { colors, radius, spacing } from './theme';

export function Card({ children, style }: { children: React.ReactNode; style?: object }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Field({
  label,
  ...props
}: { label: string } & TextInputProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.textMuted}
        style={styles.input}
        {...props}
      />
    </View>
  );
}

// Native pickers (web). India-only, so values are IST wall-clock.
// DateField value = "YYYY-MM-DD"; DateTimeField value = "YYYY-MM-DDTHH:MM".
function PickerInput({ label, value, onChange, kind, editable = true }: {
  label: string; value: string; onChange: (v: string) => void; kind: 'date' | 'datetime-local'; editable?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {React.createElement('input', {
        type: kind,
        value: (value || '').replace(' ', 'T'),
        disabled: !editable,
        onChange: (e: { target: { value: string } }) => onChange(e.target.value),
        style: {
          height: 42, background: colors.inputBg, color: colors.textPrimary,
          border: `1px solid ${colors.border}`, borderRadius: radius.md,
          padding: '0 12px', fontSize: 15, width: '100%', boxSizing: 'border-box', colorScheme: 'dark',
          opacity: editable ? 1 : 0.6,
        },
      })}
    </View>
  );
}
export function DateField(p: { label: string; value: string; onChange: (v: string) => void; editable?: boolean }) {
  return <PickerInput {...p} kind="date" />;
}
export function DateTimeField(p: { label: string; value: string; onChange: (v: string) => void; editable?: boolean }) {
  return <PickerInput {...p} kind="datetime-local" />;
}

export function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string | null;
  options: readonly string[];
  onChange: (v: string) => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.selectRow}>
        {options.map((opt) => {
          const active = value === opt;
          return (
            <Pressable
              key={opt}
              onPress={() => onChange(opt)}
              style={[styles.selectChip, active && styles.selectChipActive]}
            >
              <Text style={[styles.selectChipText, active && styles.selectChipTextActive]}>{opt}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Button({
  title,
  onPress,
  loading,
  variant = 'primary',
  disabled,
  nativeID,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  variant?: 'primary' | 'ghost';
  disabled?: boolean;
  nativeID?: string;
}) {
  const isGhost = variant === 'ghost';
  return (
    <Pressable
      nativeID={nativeID}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        isGhost ? styles.buttonGhost : styles.buttonPrimary,
        (disabled || loading) && styles.buttonDisabled,
        pressed && styles.buttonPressed,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={isGhost ? colors.textPrimary : colors.accentText} />
      ) : (
        <Text style={[styles.buttonText, isGhost && styles.buttonTextGhost]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return <Text style={styles.error}>{children}</Text>;
}

/** Small square icon button (e.g. edit ✎). */
export function IconButton({ glyph, onPress, nativeID }: { glyph: string; onPress: () => void; nativeID?: string }) {
  return (
    <Pressable
      nativeID={nativeID}
      onPress={onPress}
      style={({ pressed }) => [styles.iconBtn, pressed && styles.buttonPressed]}
    >
      <Text style={styles.iconBtnText}>{glyph}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.panel,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing(3),
  },
  iconBtn: { width: 32, height: 32, borderRadius: radius.sm, borderColor: colors.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  iconBtnText: { fontSize: 14, color: colors.textSecondary },
  field: { marginBottom: spacing(2) },
  label: {
    color: colors.textSecondary,
    fontSize: 12,
    marginBottom: spacing(0.75),
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  input: {
    backgroundColor: colors.inputBg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    color: colors.textPrimary,
    paddingHorizontal: spacing(1.5),
    paddingVertical: spacing(1.25),
    fontSize: 15,
  },
  button: {
    borderRadius: radius.md,
    paddingVertical: spacing(1.5),
    paddingHorizontal: spacing(2),
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPrimary: { backgroundColor: colors.accent },
  buttonGhost: { backgroundColor: 'transparent', borderColor: colors.border, borderWidth: 1 },
  buttonDisabled: { opacity: 0.5 },
  buttonPressed: { opacity: 0.85 },
  buttonText: { color: colors.accentText, fontWeight: '600', fontSize: 15 },
  buttonTextGhost: { color: colors.textPrimary },
  error: { color: colors.negative, marginTop: spacing(1), fontSize: 14 },
  selectRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  selectChip: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing(1.25),
    paddingVertical: spacing(0.75),
    backgroundColor: colors.inputBg,
  },
  selectChipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  selectChipText: { color: colors.textSecondary, fontSize: 13 },
  selectChipTextActive: { color: colors.accentText, fontWeight: '600' },
});
