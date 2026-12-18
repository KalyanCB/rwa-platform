import { Redirect, useLocalSearchParams } from 'expo-router';
import React from 'react';

// Gas records merged into the Logs tab — keep the old route working.
export default function GasRecordsRedirect() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={`/society/${id}/gas/logs` as never} />;
}
