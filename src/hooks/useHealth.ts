import { useEffect, useState } from 'react';
import type { HealthResponse } from '../lib/types';

interface HealthState {
  health: HealthResponse | null;
  error: string | null;
}

export function useHealth(): HealthState {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch('/api/health', { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as HealthResponse;
        if (cancelled) return;
        setHealth(data);
        setError(null);
      } catch {
        if (cancelled) return;
        setError('Không kết nối được máy chủ.');
      }
    }

    void load();
    const timer = window.setInterval(load, 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  return { health, error };
}
