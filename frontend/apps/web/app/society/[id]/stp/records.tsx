import { Redirect, useLocalSearchParams } from 'expo-router';
import React from 'react';

// STP records merged into the Logs tab — keep the old route working.
export default function StpRecordsRedirect() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={`/society/${id}/stp/logs` as never} />;
}
