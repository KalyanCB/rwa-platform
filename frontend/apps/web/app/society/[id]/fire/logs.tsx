import React from 'react';

import { FireGroupScreen } from '../../../../src/FireGroupScreen';

export default function FireLogsScreen() {
  return (
    <FireGroupScreen
      active="logs" crumb="Logs" title="Fire Logs"
      subtitle="Fire-alarm system status — capture here, review every round below."
    />
  );
}
