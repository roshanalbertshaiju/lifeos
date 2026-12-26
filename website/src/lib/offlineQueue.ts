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
let queueOpChain: Promise<void> = Promise.resolve();
let retryTimer: ReturnType<typeof globalThis.setTimeout> | null = null;

function serializeQueueOp<T>(op: () => Promise<T>): Promise<T> {
  const next = queueOpChain.then(op, op);
  queueOpChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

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

export async function clearOfflineQueue(): Promise<void> {
  if (retryTimer !== null) {
    globalThis.clearTimeout(retryTimer);
    retryTimer = null;
  }
  await serializeQueueOp(async () => {
    await set(OUTBOX_KEY, []);
  });
  await notify(0);
}

export async function enqueueOfflineMutation(
  entry: Omit<OfflineMutationRecord, 'id' | 'createdAt'>,
): Promise<void> {
  const nextLength = await serializeQueueOp(async () => {
    const queue = await readQueue();
    queue.push({
      ...entry,
      id: crypto.randomUUID(),
      createdAt: Date.now(),
    });
    await set(OUTBOX_KEY, queue);
    return queue.length;
  });
  await notify(nextLength);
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

  const queue = await serializeQueueOp(() => readQueue());
  if (queue.length === 0) return { syncedCount: 0, remainingCount: 0 };

  currentSyncing = true;
  let syncedCount = 0;
  let finalRemaining = queue.length;
  let hitRetryableError = false;
  const processedIds = new Set(queue.map((item) => item.id));
  const retryableRemaining: OfflineMutationRecord[] = [];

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
    await notify(queue.length);
    let token: string | null = null;
    try {
      token = await getToken();
    } catch {
      hitRetryableError = true;
      return { syncedCount: 0, remainingCount: queue.length };
    }

    for (let i = 0; i < queue.length; i++) {
      const item = queue[i]!;
      try {
        let res = await sendItem(item, token);
        // Never discard offline data on 401 — refresh expired session and retry once
        if (res.status === 401) {
          const refreshed = await getToken({ forceRefresh: true }).catch(() => null);
          if (refreshed && refreshed !== token) {
            token = refreshed;
            res = await sendItem(item, token);
          }
        }

        if (res.status === 401 || res.status === 408 || res.status === 429 || res.status >= 500) {
          // Retryable auth/rate-limit/server error — preserve remainder in outbox
          retryableRemaining.push(...queue.slice(i));
          hitRetryableError = true;
          break;
        }
        if (res.ok) {
          syncedCount++;
        }
        // Other 4xx (e.g., 400/404/422 validation or deleted target) — drop so queue doesn't stall
      } catch {
        // Still offline or timed out — preserve remainder
        retryableRemaining.push(...queue.slice(i));
        hitRetryableError = true;
        break;
      }
    }

    // Preserve any new mutations enqueued while this flush was in flight
    finalRemaining = await serializeQueueOp(async () => {
      const latest = await readQueue();
      const newlyQueued = latest.filter((item) => !processedIds.has(item.id));
      const merged = [...retryableRemaining, ...newlyQueued];
      await set(OUTBOX_KEY, merged);
      return merged.length;
    });
  } finally {
    currentSyncing = false;
    await notify(finalRemaining);
  }

  if (hitRetryableError && finalRemaining > 0 && typeof window !== 'undefined' && navigator.onLine) {
    if (retryTimer !== null) globalThis.clearTimeout(retryTimer);
    retryTimer = globalThis.setTimeout(() => {
      retryTimer = null;
      void flushOfflineQueue(getToken).catch(() => undefined);
    }, 15_000);
  }

  return { syncedCount, remainingCount: finalRemaining };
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
      void flushOfflineQueue(getToken)
        .then(({ syncedCount }) => {
          if (syncedCount > 0) onSynced?.();
        })
        .catch(() => undefined);
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Attempt initial flush on mount if online
    if (navigator.onLine) {
      void flushOfflineQueue(getToken)
        .then(({ syncedCount }) => {
          if (syncedCount > 0) onSynced?.();
        })
        .catch(() => undefined);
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
