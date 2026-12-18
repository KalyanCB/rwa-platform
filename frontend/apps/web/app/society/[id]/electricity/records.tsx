import { Redirect, useLocalSearchParams } from 'expo-router';
import React from 'react';

// Electricity records merged into the EB / DG / Diesel tabs — keep the old route working.
export default function ElectricityRecordsRedirect() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={`/society/${id}/electricity/eb` as never} />;
}
