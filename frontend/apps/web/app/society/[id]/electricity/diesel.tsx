import React from 'react';

import { ElectricityGroupScreen } from '../../../../src/ElectricityGroupScreen';

export default function DieselLogsScreen() {
  return (
    <ElectricityGroupScreen
      active="diesel" crumb="Diesel Logs" title="Diesel Logs"
      subtitle="Diesel received (receipts) and tank / barrel availability."
      match={(t) => /diesel availab/i.test(t.name) || /diesel receipt/i.test(t.name)}
    />
  );
}
