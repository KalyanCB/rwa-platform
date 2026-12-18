import { Redirect, useLocalSearchParams } from 'expo-router';
import React from 'react';

// MEP landing → first discipline (Water).
export default function MepIndex() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={`/society/${id}/mep/water` as never} />;
}
