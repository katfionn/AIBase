import type { KnowledgeBase } from '../types/platform';
import { splitDocumentIntoChunks } from '../utils/ragChunker';

export interface BrowserVectorEntry {
  id: string; // `${kbId}::${docId}::${chunkId}`
  kbId: string;
  kbName: string;
  docId: string;
  docName: string;
  chunkId: string;
  chunkIndex: number;
  content: string;
  charCount: number;
  vector: number[];
  updatedAt: string;
}

export interface BrowserVectorHit {
  kbId: string;
  kbName: string;
  docId: string;
  docName: string;
  chunkId: string;
  chunkIndex: number;
  content: string;
  vectorScore: number;
  keywordScore: number;
  hybridScore: number;
  matchedTerms: string[];
}

export interface BrowserVectorStats {
  engineName: string;
  dimension: number;
  totalVectors: number;
  kbCounts: Record<string, number>;
  storageKbApprox: number;
  indexedDbReady: boolean;
}

export const VECTOR_DIMENSION = 256;
const VECTOR_DB_NAME = 'aibase_demo_vectors_v1';
const VECTOR_STORE_NAME = 'vectors';

/**
 * 确定性 256 维语义特征哈希向量（纯本地运行，支持中英文 n-gram + 词项 TF 加权与 L2 归一化）。
 * 无外部 API 依赖，可在浏览器与 Node.js 单元测试中完全一致运行。
 */
export function embedTextToVector256(text: string): number[] {
  const vec = new Float64Array(VECTOR_DIMENSION);
  const normalized = (text || '')
    .toLowerCase()
    .replace(/[^\u4e00-\u9fa5a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) {
    return Array.from(vec);
  }

  const addFeature = (token: string, weight: number) => {
    let h1 = 2166136261;
    let h2 = 0x811c9dc5;
    for (let i = 0; i < token.length; i++) {
      const code = token.charCodeAt(i);
      h1 ^= code;
      h1 = Math.imul(h1, 16777619);
      h2 = Math.imul(h2 ^ (code * 31), 2246822519);
    }
    const idx = Math.abs(h1) % VECTOR_DIMENSION;
    const sign = (h2 & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  // 英文/数字词项特征
  const asciiWords = normalized.match(/[a-z0-9]{2,}/g) || [];
  for (const w of asciiWords) {
    addFeature(`w:${w}`, 2.0);
    if (w.length >= 4) {
      for (let i = 0; i <= w.length - 3; i++) {
        addFeature(`c3:${w.slice(i, i + 3)}`, 0.7);
      }
    }
  }

  // 中文连续片段的 1-gram、2-gram、3-gram 特征
  const zhRuns = normalized.match(/[\u4e00-\u9fa5]+/g) || [];
  for (const run of zhRuns) {
    for (let i = 0; i < run.length; i++) {
      addFeature(`z1:${run[i]}`, 0.6);
      if (i + 1 < run.length) {
        addFeature(`z2:${run.slice(i, i + 2)}`, 1.8);
      }
      if (i + 2 < run.length) {
        addFeature(`z3:${run.slice(i, i + 3)}`, 1.4);
      }
    }
  }

  // L2 归一化
  let normSq = 0;
  for (let i = 0; i < VECTOR_DIMENSION; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm > 1e-12) {
    for (let i = 0; i < VECTOR_DIMENSION; i++) {
      vec[i] = Number((vec[i] / norm).toFixed(5));
    }
  }
  return Array.from(vec);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom <= 1e-12) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

function extractQueryTerms(query: string): string[] {
  const clean = query.toLowerCase().trim();
  const terms = new Set<string>();
  const ascii = clean.match(/[a-z0-9]{2,}/g) || [];
  ascii.forEach((t) => terms.add(t));
  const zhRuns = clean.match(/[\u4e00-\u9fa5]{2,}/g) || [];
  for (const run of zhRuns) {
    terms.add(run);
    for (let i = 0; i < run.length - 1; i++) {
      terms.add(run.slice(i, i + 2));
    }
  }
  return Array.from(terms).slice(0, 24);
}

/**
 * 纯函数向量 + 关键词混合检索引擎（同时用于浏览器 IndexedDB 向量集与 Node 单元测试）
 */
export function searchVectorEntries(
  entries: BrowserVectorEntry[],
  query: string,
  kbIds: string[],
  options?: {
    topK?: number;
    minScore?: number;
    searchMode?: 'vector' | 'keyword' | 'hybrid';
  }
): BrowserVectorHit[] {
  const topK = options?.topK ?? 5;
  const minScore = options?.minScore ?? 0.08;
  const searchMode = options?.searchMode ?? 'hybrid';
  const kbSet = kbIds.length > 0 ? new Set(kbIds) : null;
  const queryVec = embedTextToVector256(query);
  const terms = extractQueryTerms(query);

  const scored: BrowserVectorHit[] = [];
  for (const entry of entries) {
    if (kbSet && !kbSet.has(entry.kbId)) continue;
    const vectorScore = cosineSimilarity(queryVec, entry.vector);
    const contentLower = entry.content.toLowerCase();
    const matchedTerms = terms.filter((t) => contentLower.includes(t));
    const keywordScore = terms.length > 0 ? Math.min(1, matchedTerms.length / Math.min(terms.length, 6)) : 0;

    let hybridScore = vectorScore * 0.65 + keywordScore * 0.35;
    if (searchMode === 'vector') hybridScore = vectorScore;
    if (searchMode === 'keyword') hybridScore = keywordScore;

    if (hybridScore >= minScore) {
      scored.push({
        kbId: entry.kbId,
        kbName: entry.kbName,
        docId: entry.docId,
        docName: entry.docName,
        chunkId: entry.chunkId,
        chunkIndex: entry.chunkIndex,
        content: entry.content,
        vectorScore: Number(vectorScore.toFixed(4)),
        keywordScore: Number(keywordScore.toFixed(4)),
        hybridScore: Number(hybridScore.toFixed(4)),
        matchedTerms: matchedTerms.slice(0, 8),
      });
    }
  }

  return scored.sort((a, b) => b.hybridScore - a.hybridScore).slice(0, topK);
}

export function buildVectorEntriesFromKnowledgeBase(kb: KnowledgeBase): BrowserVectorEntry[] {
  const entries: BrowserVectorEntry[] = [];
  const now = new Date().toISOString();
  for (const doc of kb.docs || []) {
    if (doc.enabled === false) continue;
    const chunks =
      doc.chunks && doc.chunks.length > 0
        ? doc.chunks
        : splitDocumentIntoChunks(doc.content, {
            delimiter: doc.delimiter || kb.delimiter || '\\n\\n',
            chunkSize: doc.chunkSize || kb.chunkSize || 500,
            chunkOverlap: doc.chunkOverlap ?? kb.chunkOverlap ?? 50,
          });
    for (const chunk of chunks) {
      if (chunk.enabled === false || !chunk.content.trim()) continue;
      entries.push({
        id: `${kb.id}::${doc.id}::${chunk.id}`,
        kbId: kb.id,
        kbName: kb.name,
        docId: doc.id,
        docName: doc.title,
        chunkId: chunk.id,
        chunkIndex: chunk.index,
        content: chunk.content,
        charCount: chunk.charCount || chunk.content.length,
        vector: embedTextToVector256(`${doc.title} ${chunk.content}`),
        updatedAt: now,
      });
    }
  }
  return entries;
}

// 内存回退缓存（当非浏览器或隐私模式禁用了 IndexedDB 时自动兜底）
let memoryVectorFallback: BrowserVectorEntry[] = [];

function openVectorDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(VECTOR_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(VECTOR_STORE_NAME)) {
          const store = db.createObjectStore(VECTOR_STORE_NAME, { keyPath: 'id' });
          store.createIndex('by_kbId', 'kbId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readAllBrowserVectors(): Promise<{ entries: BrowserVectorEntry[]; indexedDbReady: boolean }> {
  const idb = await openVectorDb();
  if (!idb) {
    return { entries: memoryVectorFallback, indexedDbReady: false };
  }
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(VECTOR_STORE_NAME, 'readonly');
      const req = tx.objectStore(VECTOR_STORE_NAME).getAll();
      req.onsuccess = () => {
        idb.close();
        const rows = (req.result as BrowserVectorEntry[] | undefined) || [];
        memoryVectorFallback = rows;
        resolve({ entries: rows, indexedDbReady: true });
      };
      req.onerror = () => {
        idb.close();
        resolve({ entries: memoryVectorFallback, indexedDbReady: false });
      };
    } catch {
      idb.close();
      resolve({ entries: memoryVectorFallback, indexedDbReady: false });
    }
  });
}

async function replaceAllBrowserVectors(entries: BrowserVectorEntry[]): Promise<boolean> {
  memoryVectorFallback = entries;
  const idb = await openVectorDb();
  if (!idb) return false;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(VECTOR_STORE_NAME, 'readwrite');
      const store = tx.objectStore(VECTOR_STORE_NAME);
      store.clear();
      for (const entry of entries) {
        store.put(entry);
      }
      tx.oncomplete = () => {
        idb.close();
        resolve(true);
      };
      tx.onerror = () => {
        idb.close();
        resolve(false);
      };
    } catch {
      idb.close();
      resolve(false);
    }
  });
}

export async function syncAllKnowledgeBasesToBrowserVectors(kbs: KnowledgeBase[]): Promise<BrowserVectorStats> {
  const allEntries: BrowserVectorEntry[] = [];
  for (const kb of kbs) {
    allEntries.push(...buildVectorEntriesFromKnowledgeBase(kb));
  }
  const ok = await replaceAllBrowserVectors(allEntries);
  return computeStatsFromEntries(allEntries, ok);
}

export async function searchBrowserVectors(
  kbIds: string[],
  query: string,
  options?: { topK?: number; minScore?: number; searchMode?: 'vector' | 'keyword' | 'hybrid' }
): Promise<{ hits: BrowserVectorHit[]; latencyMs: number; totalSearched: number; indexedDbReady: boolean }> {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const { entries, indexedDbReady } = await readAllBrowserVectors();
  const hits = searchVectorEntries(entries, query, kbIds, options);
  const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started;
  return {
    hits,
    latencyMs: Math.max(1, Math.round(elapsed)),
    totalSearched: kbIds.length > 0 ? entries.filter((e) => kbIds.includes(e.kbId)).length : entries.length,
    indexedDbReady,
  };
}

function computeStatsFromEntries(entries: BrowserVectorEntry[], indexedDbReady: boolean): BrowserVectorStats {
  const kbCounts: Record<string, number> = {};
  let approxBytes = 0;
  for (const e of entries) {
    kbCounts[e.kbId] = (kbCounts[e.kbId] || 0) + 1;
    approxBytes += e.content.length * 2 + VECTOR_DIMENSION * 8 + 160;
  }
  return {
    engineName: indexedDbReady ? '浏览器 IndexedDB 向量索引' : '浏览器内存向量索引',
    dimension: VECTOR_DIMENSION,
    totalVectors: entries.length,
    kbCounts,
    storageKbApprox: Math.max(1, Math.round(approxBytes / 1024)),
    indexedDbReady,
  };
}

export async function getBrowserVectorStats(): Promise<BrowserVectorStats> {
  const { entries, indexedDbReady } = await readAllBrowserVectors();
  return computeStatsFromEntries(entries, indexedDbReady);
}

export async function exportBrowserVectorsSnapshot(): Promise<BrowserVectorEntry[]> {
  const { entries } = await readAllBrowserVectors();
  return entries;
}

export async function importBrowserVectorsSnapshot(entries: BrowserVectorEntry[]): Promise<BrowserVectorStats> {
  const valid = (entries || []).filter(
    (e) => e && typeof e.id === 'string' && typeof e.kbId === 'string' && Array.isArray(e.vector)
  );
  const ok = await replaceAllBrowserVectors(valid);
  return computeStatsFromEntries(valid, ok);
}
