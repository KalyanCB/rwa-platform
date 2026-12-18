import React from 'react';

import { ElectricityGroupScreen } from '../../../../src/ElectricityGroupScreen';

export default function DgConsumptionScreen() {
  return (
    <ElectricityGroupScreen
      active="dg" crumb="DG Consumption" title="DG Consumption"
      subtitle="Diesel-generator units generated and power-failure / DG running log."
      match={(t) => /dg unit/i.test(t.name) || /power failure|dg running/i.test(t.name)}
    />
  );
}
