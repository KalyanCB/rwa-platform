import React from 'react';

import { ElectricityGroupScreen } from '../../../../src/ElectricityGroupScreen';

export default function EbConsumptionScreen() {
  return (
    <ElectricityGroupScreen
      active="eb" crumb="EB Consumption" title="EB Consumption"
      subtitle="Daily grid (EB) meter readings — HT, common areas and flats."
      match={(t) => /electricity reading/i.test(t.name)}
    />
  );
}
