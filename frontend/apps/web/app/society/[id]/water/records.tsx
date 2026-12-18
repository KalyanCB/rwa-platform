import { Redirect, useLocalSearchParams } from 'expo-router';
import React from 'react';

// Records merged into "Inlet Logs" — keep the old route working for bookmarks/links.
export default function RecordsRedirect() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={`/society/${id}/water/inlets` as never} />;
}
