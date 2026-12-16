import React, { useEffect, useState } from 'react';
import { Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { api } from './api';
import { colors, radius, spacing } from './theme';

// A tappable photo thumbnail that shows the REAL image and opens a full-screen
// lightbox on tap. Pass `uri` for a just-picked local file (objectURL), or
// `societyId` + `photoKey` to fetch a stored upload by key. Falls back to a 📷
// placeholder while loading / if the fetch fails.
export function PhotoThumb({
  societyId, photoKey, uri: directUri, size = 44,
}: { societyId?: string; photoKey?: string; uri?: string; size?: number }) {
  const [fetched, setFetched] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (directUri || !societyId || !photoKey) return;
    let alive = true;
    api.admin.fetchReadingPhoto(societyId, photoKey)
      .then((b) => { if (alive) setFetched(URL.createObjectURL(b)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [societyId, photoKey, directUri]);

  const uri = directUri ?? fetched;
  const box = { width: size, height: size };

  if (!uri) {
    return <View style={[styles.thumb, box]}><Text style={styles.thumbTx}>📷</Text></View>;
  }
  return (
    <>
      <Pressable onPress={() => setOpen(true)}>
        <Image source={{ uri }} style={[styles.thumb, box]} resizeMode="cover" />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Image source={{ uri }} style={styles.full} resizeMode="contain" />
          <Text style={styles.hint}>Tap anywhere to close</Text>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  thumb: {
    borderRadius: radius.sm, backgroundColor: colors.border,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  thumbTx: { fontSize: 18 },
  backdrop: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.88)',
    alignItems: 'center', justifyContent: 'center', padding: spacing(2),
  },
  full: { width: '100%', height: '85%' },
  hint: { color: 'rgba(255,255,255,0.7)', fontSize: 12, marginTop: spacing(1.5) },
});
