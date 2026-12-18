import React from 'react';

import { GasGroupScreen } from '../../../../src/GasGroupScreen';

export default function GasLogsScreen() {
  return (
    <GasGroupScreen
      active="logs" crumb="Logs" title="Gas Logs"
      subtitle="Gas bank consumption report and manifold pressure log — capture here, review every round below."
    />
  );
}
