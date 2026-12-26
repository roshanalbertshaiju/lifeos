import { useCallback, useEffect, useState } from 'react';
import { get, set } from 'idb-keyval';

export interface OfflineMutationRecord {
  id: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: string;
  createdAt: number;
}

const OUTBOX_KEY = 'daily-os-offline-outbox-v1';
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '/api';

type Listener = (count: number, syncing: boolean) => void;
const listeners = new Set<Listener>();
let currentSyncing = false;

async function readQueue(): Promise<OfflineMutationRecord[]> {
  try {
    const items = await get<OfflineMutationRecord[]>(OUTBOX_KEY);
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

async function notify(count?: number) {
  const c = count ?? (await readQueue()).length;
  for (const fn of listeners) fn(c, currentSyncing);
}

export async function enqueueOfflineMutation(
  entry: Omit<OfflineMutationRecord, 'id' | 'createdAt'>,
): Promise<void> {
  const queue = await readQueue();
  queue.push({
    ...entry,
    id: crypto.randomUUID(),
    createdAt: Date.now(),
  });
  await set(OUTBOX_KEY, queue);
  await notify(queue.length);
}

export async function flushOfflineQueue(
  getToken: (options?: { forceRefresh?: boolean }) => Promise<string | null>,
): Promise<{ syncedCount: number; remainingCount: number }> {
  if (currentSyncing) {
    const q = await readQueue();
    return { syncedCount: 0, remainingCount: q.length };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const q = await readQueue();
    return { syncedCount: 0, remainingCount: q.length };
  }

  const queue = await readQueue();
  if (queue.length === 0) return { syncedCount: 0, remainingCount: 0 };

  currentSyncing = true;
  await notify(queue.length);

  let syncedCount = 0;
  const remaining: OfflineMutationRecord[] = [];
  let token = await getToken();

  const sendItem = async (item: OfflineMutationRecord, bearer: string | null) => {
    const headers = new Headers();
    if (item.body) headers.set('Content-Type', 'application/json');
    if (bearer) headers.set('Authorization', `Bearer ${bearer}`);
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 15_000);
    try {
      return await fetch(`${API_BASE}${item.path}`, {
        method: item.method,
        headers,
        body: item.body,
        signal: controller.signal,
      });
    } finally {
      globalThis.clearTimeout(timer);
    }
  };

  try {
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i]!;
      try {
        let res = await sendItem(item, token);
        // Never discard offline data on 401 — refresh expired session and retry once
        if (res.status === 401) {
          const refreshed = await getToken({ forceRefresh: true });
          if (refreshed && refreshed !== token) {
            token = refreshed;
            res = await sendItem(item, token);
          }
        }

        if (res.status === 401 || res.status === 408 || res.status === 429 || res.status >= 500) {
          // Retryable auth/rate-limit/server error — preserve remainder in outbox
          remaining.push(...queue.slice(i));
          break;
        }
        if (res.ok) {
          syncedCount++;
        }
        // Other 4xx (e.g., 400/404/422 validation or deleted target) — drop so queue doesn't stall
      } catch {
        // Still offline or timed out — preserve remainder
        remaining.push(...queue.slice(i));
        break;
      }
    }
    await set(OUTBOX_KEY, remaining);
  } finally {
    currentSyncing = false;
    await notify(remaining.length);
  }

  return { syncedCount, remainingCount: remaining.length };
}

export function useOfflineSync(
  getToken: (options?: { forceRefresh?: boolean }) => Promise<string | null>,
  onSynced?: () => void,
) {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);

  useEffect(() => {
    const listener: Listener = (count, syncing) => {
      setPendingCount(count);
      setIsSyncing(syncing);
    };
    listeners.add(listener);
    void readQueue().then((q) => setPendingCount(q.length));

    const handleOnline = () => {
      setIsOnline(true);
      void flushOfflineQueue(getToken).then(({ syncedCount }) => {
        if (syncedCount > 0) onSynced?.();
      });
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Attempt initial flush on mount if online
    if (navigator.onLine) {
      void flushOfflineQueue(getToken).then(({ syncedCount }) => {
        if (syncedCount > 0) onSynced?.();
      });
    }

    return () => {
      listeners.delete(listener);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [getToken, onSynced]);

  const flushNow = useCallback(async () => {
    const res = await flushOfflineQueue(getToken);
    if (res.syncedCount > 0) onSynced?.();
  }, [getToken, onSynced]);

  return {
    isOnline,
    pendingCount,
    isSyncing,
    flushNow,
  };
}
