import type { PlatformDatabase } from '../types/platform';
import { createSeedDatabase } from '../data/seedDatabase';
import { formatDateTime } from '../utils/formatDate';
import { hydratePlatformDatabase } from '../utils/hydrateDb';
import { readDatabaseFromBoundDir, writeDatabaseToBoundDir } from './localDirStorage';

const IDB_NAME = 'aibase_platform_db';
const IDB_VERSION = 1;
const IDB_STORE = 'snapshots';
const SNAPSHOT_KEY = 'primary';
const LS_BACKUP_KEY = 'aibase_demo_db_v3';

function openIndexedDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function validateDatabaseShape(candidate: unknown): candidate is PlatformDatabase {
  if (!candidate || typeof candidate !== 'object') return false;
  const db = candidate as Partial<PlatformDatabase>;
  return (
    Array.isArray(db.users) &&
    Array.isArray(db.notifications) &&
    Array.isArray(db.models) &&
    Array.isArray(db.channels) &&
    Array.isArray(db.capabilities) &&
    Array.isArray(db.presets) &&
    Array.isArray(db.simpleApps) &&
    Array.isArray(db.workflowApps) &&
    Array.isArray(db.pipelineApps) &&
    Array.isArray(db.chatApps) &&
    Array.isArray(db.businessLines) &&
    Array.isArray(db.tasks)
  );
}

export function hydrateDatabase(candidate: PlatformDatabase): PlatformDatabase {
  return hydratePlatformDatabase(candidate, createSeedDatabase());
}

export async function loadLocalDatabase(): Promise<PlatformDatabase> {
  // 1. 若 Demo 用户绑定了本地目录并已授予读写权限，优先从本地目录读取 aibase-demo-db.json
  try {
    const fromDir = await readDatabaseFromBoundDir();
    if (validateDatabaseShape(fromDir)) {
      return hydrateDatabase(fromDir);
    }
  } catch {
    // 目录权限未授或文件尚不存在，回退至浏览器本地库
  }

  // 2. 优先从 IndexedDB 读取（大容量，适合存储图标裁剪图与多条执行记录）
  const idb = await openIndexedDB();
  if (idb) {
    try {
      const value = await new Promise<unknown>((resolve) => {
        const tx = idb.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(SNAPSHOT_KEY);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      });
      idb.close();
      if (validateDatabaseShape(value)) {
        return hydrateDatabase(value);
      }
    } catch {
      idb.close();
    }
  }

  // 3. 降级读取 localStorage 备份
  try {
    const raw = window.localStorage.getItem(LS_BACKUP_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (validateDatabaseShape(parsed)) {
        return hydrateDatabase(parsed);
      }
    }
  } catch {
    // 忽略损坏缓存
  }

  // 4. 首次访问 Demo：初始化丰富的示例种子数据并写入本地库
  const seed = createSeedDatabase();
  await saveLocalDatabase(seed);
  return seed;
}

export async function saveLocalDatabase(db: PlatformDatabase): Promise<{ dirSynced: boolean; dirError?: string }> {
  const stamped: PlatformDatabase = {
    ...db,
    updatedAt: formatDateTime(),
  };

  // 写入 IndexedDB
  const idb = await openIndexedDB();
  if (idb) {
    await new Promise<void>((resolve) => {
      try {
        const tx = idb.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(stamped, SNAPSHOT_KEY);
        tx.oncomplete = () => {
          idb.close();
          resolve();
        };
        tx.onerror = () => {
          idb.close();
          resolve();
        };
      } catch {
        idb.close();
        resolve();
      }
    });
  }

  // 同步镜像至 localStorage（若超出配额静默忽略，仍由 IndexedDB 承载）
  try {
    window.localStorage.setItem(LS_BACKUP_KEY, JSON.stringify(stamped));
  } catch {
    // Quota exceeded on large base64 assets
  }

  // 若绑定了本地目录，静默同步写入 aibase-demo-db.json
  const dirSynced = await writeDatabaseToBoundDir(stamped);
  return { dirSynced };
}

export async function resetLocalDatabase(): Promise<PlatformDatabase> {
  const seed = createSeedDatabase();
  await saveLocalDatabase(seed);
  return seed;
}

export function parseImportedDatabase(rawJson: string): PlatformDatabase {
  const parsed = JSON.parse(rawJson);
  if (!validateDatabaseShape(parsed)) {
    throw new Error('JSON 文件缺少 AIbase 必要的数据表结构，请确认是本平台导出的快照文件');
  }
  return hydrateDatabase(parsed);
}

export function exportDatabaseToFile(db: PlatformDatabase): void {
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `aibase-db-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
