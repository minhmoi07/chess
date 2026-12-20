import { useEffect, useState } from 'react';
import { EngineClient } from '../lib/engineClient';
import type { EngineStatus } from '../lib/engineClient';

export function useEngine(): { client: EngineClient; status: EngineStatus } {
  const [client] = useState(() => new EngineClient());
  const [status, setStatus] = useState<EngineStatus>('connecting');

  useEffect(() => {
    const unsubscribe = client.subscribeStatus(setStatus);
    client.connect();
    return () => {
      unsubscribe();
      client.close();
    };
  }, [client]);

  return { client, status };
}
