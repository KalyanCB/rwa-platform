import React from 'react';

import { StpGroupScreen } from '../../../../src/StpGroupScreen';

export default function StpLogsScreen() {
  return (
    <StpGroupScreen
      active="logs" crumb="Logs" title="STP Logs"
      subtitle="STP water consumption reading and shift log — capture here, review every round below."
    />
  );
}
