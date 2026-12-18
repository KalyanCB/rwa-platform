import { Redirect, useLocalSearchParams } from 'expo-router';
import React from 'react';

// Fire records merged into the Logs tab — keep the old route working.
export default function FireRecordsRedirect() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={`/society/${id}/fire/logs` as never} />;
}
