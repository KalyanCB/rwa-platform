import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { Card } from './components';
import { colors, radius, spacing } from './theme';

/**
 * Red delete button that opens a confirmation popup. The destructive action only
 * runs when the user confirms in the dialog (never on the first press).
 */
export function ConfirmDeleteButton({
  label = 'Delete',
  title,
  message,
  confirmLabel = 'Delete',
  onConfirm,
  compact,
  icon,
  nativeID,
}: {
  label?: string;
  title: string;
  message?: string;
  confirmLabel?: string;
  onConfirm: () => Promise<void>;
  compact?: boolean;
  icon?: boolean;
  nativeID?: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Pressable
        nativeID={nativeID}
        onPress={() => { setError(null); setOpen(true); }}
        style={icon ? styles.icon : compact ? styles.compact : styles.full}
      >
        <Text style={icon ? styles.iconText : compact ? styles.compactText : styles.fullText}>
          {icon ? '🗑' : label}
        </Text>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <Card style={styles.dialog}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.message}>{message ?? 'This cannot be undone.'}</Text>
            {error && <Text style={styles.error}>{error}</Text>}
            <View style={styles.actions}>
              <Pressable onPress={() => setOpen(false)} style={styles.cancel} disabled={busy}>
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={run} style={[styles.confirm, busy && styles.confirmBusy]} nativeID="confirm-delete">
                <Text style={styles.confirmText}>{busy ? 'Deleting…' : confirmLabel}</Text>
              </Pressable>
            </View>
          </Card>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  full: {
    borderColor: colors.negative, borderWidth: 1, borderRadius: radius.md,
    paddingVertical: spacing(1.5), paddingHorizontal: spacing(2), alignItems: 'center', justifyContent: 'center',
  },
  fullText: { color: colors.negative, fontWeight: '600', fontSize: 15 },
  compact: {
    borderColor: colors.negative, borderWidth: 1, borderRadius: radius.sm,
    paddingVertical: spacing(0.25), paddingHorizontal: spacing(0.75), alignSelf: 'flex-start',
  },
  compactText: { color: colors.negative, fontSize: 11, fontWeight: '600' },
  icon: { width: 32, height: 32, borderRadius: radius.sm, borderColor: colors.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 15 },
  overlay: {
    position: 'fixed' as 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing(3), zIndex: 100,
  },
  dialog: { width: '100%', maxWidth: 400 },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: '700', marginBottom: spacing(1) },
  message: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  error: { color: colors.negative, fontSize: 13, marginTop: spacing(1) },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing(1.5), marginTop: spacing(3) },
  cancel: { paddingVertical: spacing(1.25), paddingHorizontal: spacing(2), borderRadius: radius.md },
  cancelText: { color: colors.textSecondary, fontSize: 15, fontWeight: '600' },
  confirm: { backgroundColor: colors.negative, paddingVertical: spacing(1.25), paddingHorizontal: spacing(2.5), borderRadius: radius.md },
  confirmBusy: { opacity: 0.7 },
  confirmText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
});
