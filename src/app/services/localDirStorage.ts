import type { PlatformDatabase } from '../types/platform';

const HANDLE_DB_NAME = 'aibase_demo_dir_handles';
const HANDLE_STORE = 'handles';
const DIR_KEY = 'primary_dir';
const DB_FILENAME = 'aibase-demo-db.json';

interface FsWritableStream {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
}

interface FsFileHandle {
  getFile: () => Promise<File>;
  createWritable: () => Promise<FsWritableStream>;
}

export interface FsDirectoryHandle {
  name: string;
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<FsFileHandle>;
  getDirectoryHandle?: (name: string, options?: { create?: boolean }) => Promise<FsDirectoryHandle>;
}

export interface LocalDirStatus {
  supported: boolean;
  bound: boolean;
  dirName: string | null;
  permission: 'granted' | 'prompt' | 'denied' | 'none';
  lastSyncedAt: string | null;
  fileName: string;
  syncedFileCount?: number;
  unsupportedReason?: string;
}

let cachedHandle: FsDirectoryHandle | null = null;
let lastSyncedAt: string | null = null;

function isCrossOriginIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function isLocalDirSupported(): { supported: boolean; reason?: string } {
  if (typeof window === 'undefined') {
    return { supported: false, reason: '非浏览器运行环境' };
  }
  const hasPicker = typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
  if (!hasPicker) {
    return {
      supported: false,
      reason: '当前浏览器不支持 File System Access 目录授权（建议使用桌面版 Chrome / Edge，或使用下方 IndexedDB 与 JSON 导入导出）',
    };
  }
  if (isCrossOriginIframe()) {
    return {
      supported: false,
      reason: '当前处于内嵌预览框中，浏览器限制调用本地文件夹选择器；独立打开 Demo 页面后可直接绑定本地目录，当前已自动使用浏览器 IndexedDB 持久化',
    };
  }
  return { supported: true };
}

function openHandleDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(HANDLE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(HANDLE_STORE)) {
          db.createObjectStore(HANDLE_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function persistHandle(handle: FsDirectoryHandle | null): Promise<void> {
  const idb = await openHandleDb();
  if (!idb) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = idb.transaction(HANDLE_STORE, 'readwrite');
      const store = tx.objectStore(HANDLE_STORE);
      if (handle) store.put(handle, DIR_KEY);
      else store.delete(DIR_KEY);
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

async function restoreHandle(): Promise<FsDirectoryHandle | null> {
  if (cachedHandle) return cachedHandle;
  const idb = await openHandleDb();
  if (!idb) return null;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(HANDLE_STORE, 'readonly');
      const req = tx.objectStore(HANDLE_STORE).get(DIR_KEY);
      req.onsuccess = () => {
        idb.close();
        const handle = (req.result as FsDirectoryHandle | undefined) || null;
        cachedHandle = handle;
        resolve(handle);
      };
      req.onerror = () => {
        idb.close();
        resolve(null);
      };
    } catch {
      idb.close();
      resolve(null);
    }
  });
}

export async function getLocalDirStatus(): Promise<LocalDirStatus> {
  const sup = isLocalDirSupported();
  const handle = await restoreHandle();
  if (!handle) {
    return {
      supported: sup.supported,
      bound: false,
      dirName: null,
      permission: 'none',
      lastSyncedAt,
      fileName: DB_FILENAME,
      unsupportedReason: sup.reason,
    };
  }
  let permission: LocalDirStatus['permission'] = 'granted';
  try {
    if (handle.queryPermission) {
      permission = await handle.queryPermission({ mode: 'readwrite' });
    }
  } catch {
    permission = 'prompt';
  }
  return {
    supported: sup.supported,
    bound: true,
    dirName: handle.name,
    permission,
    lastSyncedAt,
    fileName: DB_FILENAME,
    syncedFileCount: lastSyncedFileCount,
    unsupportedReason: sup.reason,
  };
}

/**
 * 唤起本地目录选择器并绑定为 Demo 数据持久化目录
 */
export async function pickLocalDataDirectory(): Promise<{
  ok: boolean;
  dirName?: string;
  existingDb?: PlatformDatabase | null;
  error?: string;
}> {
  const sup = isLocalDirSupported();
  if (!sup.supported) {
    return { ok: false, error: sup.reason || '当前环境不支持目录选择' };
  }
  try {
    const picker = (window as unknown as {
      showDirectoryPicker: (opts?: { id?: string; mode?: 'read' | 'readwrite' }) => Promise<FsDirectoryHandle>;
    }).showDirectoryPicker;
    const handle = await picker({ id: 'aibase-demo-data', mode: 'readwrite' });
    cachedHandle = handle;
    await persistHandle(handle);

    const existingDb = await readDatabaseFromBoundDir();
    return { ok: true, dirName: handle.name, existingDb };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '已取消目录选择';
    return { ok: false, error: msg };
  }
}

export async function requestBoundDirPermission(): Promise<boolean> {
  const handle = await restoreHandle();
  if (!handle) return false;
  try {
    if (handle.requestPermission) {
      const res = await handle.requestPermission({ mode: 'readwrite' });
      return res === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

export async function unbindLocalDataDirectory(): Promise<void> {
  cachedHandle = null;
  lastSyncedAt = null;
  await persistHandle(null);
}

export async function readDatabaseFromBoundDir(): Promise<PlatformDatabase | null> {
  const handle = await restoreHandle();
  if (!handle) return null;
  try {
    if (handle.queryPermission) {
      const perm = await handle.queryPermission({ mode: 'read' });
      if (perm !== 'granted') return null;
    }
    const fileHandle = await handle.getFileHandle(DB_FILENAME, { create: false });
    const file = await fileHandle.getFile();
    const text = await file.text();
    const parsed = JSON.parse(text) as PlatformDatabase;
    if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.capabilities)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

let lastSyncedFileCount = 0;

function sanitizeFileSlug(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'item';
}

export async function writeDatabaseToBoundDir(
  db: PlatformDatabase,
  vectorSnapshot?: Array<Record<string, unknown>>
): Promise<boolean> {
  const handle = await restoreHandle();
  if (!handle) return false;
  try {
    if (handle.queryPermission) {
      const perm = await handle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted') return false;
    }
    let fileCount = 0;
    const writeTextFile = async (dir: FsDirectoryHandle, fileName: string, content: string) => {
      const fh = await dir.getFileHandle(fileName, { create: true });
      const writable = await fh.createWritable();
      await writable.write(content);
      await writable.close();
      fileCount += 1;
    };

    await writeTextFile(handle, DB_FILENAME, JSON.stringify(db, null, 2));

    if (vectorSnapshot) {
      await writeTextFile(
        handle,
        'aibase-vectors.json',
        JSON.stringify(
          {
            schemaVersion: '1.0',
            dimension: 256,
            updatedAt: new Date().toISOString(),
            count: vectorSnapshot.length,
            entries: vectorSnapshot,
          },
          null,
          2
        )
      );
    }

    if (handle.getDirectoryHandle) {
      // 同步数据集为标准 JSONL 文件，方便本地脚本/评测复用
      try {
        const dsDir = await handle.getDirectoryHandle('datasets', { create: true });
        for (const ds of db.datasets || []) {
          const jsonl = (ds.samples || [])
            .map((s) =>
              JSON.stringify({
                id: s.id,
                instruction: s.input,
                output: s.output,
                rejectedOutput: s.rejectedOutput,
                quality: s.quality,
                tags: s.tags || [],
              })
            )
            .join('\n');
          await writeTextFile(dsDir, `${sanitizeFileSlug(ds.id)}.jsonl`, jsonl);
        }
      } catch {
        // ignore sub-folder write error
      }

      // 同步知识库文档与切片至 knowledge_bases 目录
      try {
        const kbDir = await handle.getDirectoryHandle('knowledge_bases', { create: true });
        for (const kb of db.knowledgeBases || []) {
          await writeTextFile(kbDir, `${sanitizeFileSlug(kb.id)}.json`, JSON.stringify(kb, null, 2));
        }
      } catch {
        // ignore sub-folder write error
      }
    }

    lastSyncedFileCount = fileCount;
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    lastSyncedAt = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    return true;
  } catch {
    return false;
  }
}

export function getLastSyncedFileCount(): number {
  return lastSyncedFileCount;
}
