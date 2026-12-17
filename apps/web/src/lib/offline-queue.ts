'use client';

import type { OfflinePendingOrderOp } from '@mesa-norte/contracts';

const DB_NAME = 'mesa-norte-offline-v1';
const STORE_NAME = 'pending_operations';
const DEVICE_ID_KEY = 'mesa-norte:device:id:v1';

export function getLocalDeviceId(): string {
  if (typeof window === 'undefined') return 'CAJA-WIN-PRINCIPAL';
  const existing = window.localStorage.getItem(DEVICE_ID_KEY);
  if (existing) return existing;
  const defaultId = 'CAJA-WIN-PRINCIPAL';
  window.localStorage.setItem(DEVICE_ID_KEY, defaultId);
  return defaultId;
}

export function setLocalDeviceId(deviceId: string): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(DEVICE_ID_KEY, deviceId.trim() || 'CAJA-WIN-PRINCIPAL');
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB no disponible en este entorno.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'clientOpId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('No se pudo abrir IndexedDB.'));
  });
}

export async function listOfflineOperations(
  branchId: string,
): Promise<OfflinePendingOrderOp[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise<OfflinePendingOrderOp[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const all = (req.result as OfflinePendingOrderOp[]) ?? [];
        resolve(
          all
            .filter((op) => op.branchId === branchId)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        );
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveOfflineOperation(
  op: OfflinePendingOrderOp,
): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(op);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteOfflineOperation(clientOpId: string): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(clientOpId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
