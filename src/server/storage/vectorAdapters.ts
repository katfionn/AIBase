import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Pool as PgPool } from 'pg';
import type { KnowledgeBase } from '../../app/types/platform.ts';
import {
  sanitizeIdentifier,
  validateStorageTargetUrl,
  type VectorDbType,
} from './config.ts';

export interface VectorSearchHit {
  kbId: string;
  kbName: string;
  docId: string;
  docName: string;
  chunkIndex: number;
  content: string;
  score: number;
}

export interface VectorPingResult {
  ok: boolean;
  latencyMs: number;
  detail?: string;
  error?: string;
}

export interface VectorStoreDriver {
  readonly driverType: VectorDbType;
  init(autoMigrate: boolean): Promise<void>;
  close(): Promise<void>;
  ping(): Promise<VectorPingResult>;
  upsertKnowledgeBase(kb: KnowledgeBase): Promise<number>;
  deleteKnowledgeBase(kbId: string): Promise<void>;
  search(kbIds: string[], query: string, topK: number): Promise<VectorSearchHit[]>;
  countVectors(): Promise<number>;
}

/**
 * 确定性归一化语义特征向量生成器（支持中英文字符 n-gram + 词元哈希投影到固定维度单位球面）
 * 当未配置外部 Embedding 模型 API 时，确保 pgvector / Qdrant / Milvus 与本地向量库均可写入真实浮点向量并执行余弦检索。
 */
export function computeNormalizedVector(text: string, dim = 256): number[] {
  const vec = new Float64Array(dim);
  const normalized = text.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!normalized) {
    vec[0] = 1;
    return Array.from(vec);
  }

  const tokens: string[] = [];
  // 英文/数字词元
  const wordMatches = normalized.match(/[a-z0-9_]{2,}/g) || [];
  tokens.push(...wordMatches);
  // 中文单字与双字 bigram（提升中文语义检索召回）
  const cjk = normalized.replace(/[^\u4e00-\u9fa5]/g, '');
  for (let i = 0; i < cjk.length; i++) {
    tokens.push(cjk[i]);
    if (i + 1 < cjk.length) tokens.push(cjk.slice(i, i + 2));
  }
  if (tokens.length === 0) {
    tokens.push(normalized.slice(0, 16));
  }

  for (const tok of tokens) {
    const hash = crypto.createHash('sha256').update(tok).digest();
    const bucket1 = hash.readUInt16BE(0) % dim;
    const sign1 = hash[2] % 2 === 0 ? 1 : -1;
    const bucket2 = hash.readUInt16BE(4) % dim;
    const sign2 = hash[6] % 2 === 0 ? 1 : -1;
    vec[bucket1] += sign1;
    vec[bucket2] += sign2 * 0.5;
  }

  let normSq = 0;
  for (let i = 0; i < dim; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq) || 1;
  const out = new Array<number>(dim);
  for (let i = 0; i < dim; i++) {
    out[i] = Number((vec[i] / norm).toFixed(6));
  }
  return out;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

interface FlatChunkRecord {
  id: string;
  kbId: string;
  kbName: string;
  docId: string;
  docName: string;
  chunkIndex: number;
  content: string;
  vector: number[];
}

function flattenKbChunks(kb: KnowledgeBase, dim: number): FlatChunkRecord[] {
  const records: FlatChunkRecord[] = [];
  for (const doc of kb.docs || []) {
    if (doc.enabled === false) continue;
    const chunks =
      doc.chunks && doc.chunks.length > 0
        ? doc.chunks.filter((c) => c.enabled !== false)
        : doc.content?.trim()
        ? [{ id: `${kb.id}_${doc.id}_0`, index: 0, content: doc.content }]
        : [];
    for (let idx = 0; idx < chunks.length; idx++) {
      const chunk = chunks[idx];
      const text = chunk.content || '';
      if (!text.trim()) continue;
      const chunkId = chunk.id || `${kb.id}_${doc.id}_${idx}`;
      records.push({
        id: chunkId,
        kbId: kb.id,
        kbName: kb.name,
        docId: doc.id,
        docName: doc.title || doc.fileName || doc.id,
        chunkIndex: chunk.index ?? idx,
        content: text,
        vector: computeNormalizedVector(text, dim),
      });
    }
  }
  return records;
}

// =========================================================================
// 1. 本地内置 SQLite 向量引擎（默认零依赖，自动落盘 aibase-vectors.sqlite）
// =========================================================================
export class LocalVectorDriver implements VectorStoreDriver {
  readonly driverType: VectorDbType = 'local';
  private db: DatabaseSync | null = null;
  private readonly filePath: string;
  private readonly dim: number;

  constructor(filePath: string, dim = 256) {
    this.filePath = filePath;
    this.dim = dim;
  }

  private ensureOpen(): DatabaseSync {
    if (!this.db) {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      this.db = new DatabaseSync(this.filePath);
      this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
    }
    return this.db;
  }

  async init(autoMigrate: boolean): Promise<void> {
    const db = this.ensureOpen();
    if (!autoMigrate) return;
    db.exec(`
      CREATE TABLE IF NOT EXISTS aibase_vector_chunks (
        id TEXT PRIMARY KEY,
        kb_id TEXT NOT NULL,
        kb_name TEXT NOT NULL,
        doc_id TEXT NOT NULL,
        doc_name TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        content TEXT NOT NULL,
        embedding_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_vec_kb_id ON aibase_vector_chunks (kb_id);
    `);
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  async ping(): Promise<VectorPingResult> {
    const started = Date.now();
    try {
      const count = await this.countVectors();
      return {
        ok: true,
        latencyMs: Date.now() - started,
        detail: `本地 SQLite 向量索引（dim=${this.dim}，已索引 ${count} 分片）`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async upsertKnowledgeBase(kb: KnowledgeBase): Promise<number> {
    const db = this.ensureOpen();
    const records = flattenKbChunks(kb, this.dim);
    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM aibase_vector_chunks WHERE kb_id = ?').run(kb.id);
      const stmt = db.prepare(`
        INSERT INTO aibase_vector_chunks
          (id, kb_id, kb_name, doc_id, doc_name, chunk_index, content, embedding_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const r of records) {
        stmt.run(
          r.id,
          r.kbId,
          r.kbName,
          r.docId,
          r.docName,
          r.chunkIndex,
          r.content,
          JSON.stringify(r.vector),
          now
        );
      }
      db.exec('COMMIT');
      return records.length;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  async deleteKnowledgeBase(kbId: string): Promise<void> {
    const db = this.ensureOpen();
    db.prepare('DELETE FROM aibase_vector_chunks WHERE kb_id = ?').run(kbId);
  }

  async search(kbIds: string[], query: string, topK: number): Promise<VectorSearchHit[]> {
    if (!kbIds.length || !query.trim()) return [];
    const db = this.ensureOpen();
    const placeholders = kbIds.map(() => '?').join(', ');
    const rows = db
      .prepare(
        `SELECT kb_id, kb_name, doc_id, doc_name, chunk_index, content, embedding_json
         FROM aibase_vector_chunks WHERE kb_id IN (${placeholders})`
      )
      .all(...kbIds) as Array<{
      kb_id: string;
      kb_name: string;
      doc_id: string;
      doc_name: string;
      chunk_index: number;
      content: string;
      embedding_json: string;
    }>;

    const qVec = computeNormalizedVector(query, this.dim);
    const qLower = query.toLowerCase();

    return rows
      .map((row) => {
        const emb = JSON.parse(row.embedding_json) as number[];
        const cos = cosineSimilarity(qVec, emb);
        const exactBonus = row.content.toLowerCase().includes(qLower) ? 0.25 : 0;
        const score = Number(Math.min(1, Math.max(0, (cos + 1) / 2 * 0.75 + exactBonus)).toFixed(4));
        return {
          kbId: row.kb_id,
          kbName: row.kb_name,
          docId: row.doc_id,
          docName: row.doc_name,
          chunkIndex: row.chunk_index,
          content: row.content,
          score,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, topK));
  }

  async countVectors(): Promise<number> {
    const db = this.ensureOpen();
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM aibase_vector_chunks').get() as { cnt?: number };
    return Number(row?.cnt || 0);
  }
}

// =========================================================================
// 2. PostgreSQL pgvector 驱动（支持同库复用于 PG 或独立外部 pgvector 集群）
// =========================================================================
export class PgVectorDriver implements VectorStoreDriver {
  readonly driverType: VectorDbType = 'pgvector';
  private pool: PgPool;
  private readonly tableName: string;
  private readonly dim: number;

  constructor(connectionString: string, collectionName: string, dim: number, ssl: boolean) {
    const check = validateStorageTargetUrl(connectionString, ['postgres:', 'postgresql:']);
    if (!check.ok) throw new Error(`pgvector 配置错误：${check.error}`);
    this.tableName = sanitizeIdentifier(collectionName, 'aibase_kb_chunks');
    this.dim = dim;
    this.pool = new PgPool({
      connectionString,
      max: 8,
      connectionTimeoutMillis: 8_000,
      ssl: ssl ? { rejectUnauthorized: false } : undefined,
    });
  }

  async init(autoMigrate: boolean): Promise<void> {
    if (!autoMigrate) return;
    const client = await this.pool.connect();
    try {
      await client.query('CREATE EXTENSION IF NOT EXISTS vector');
      await client.query(`
        CREATE TABLE IF NOT EXISTS ${this.tableName} (
          id VARCHAR(128) PRIMARY KEY,
          kb_id VARCHAR(128) NOT NULL,
          kb_name VARCHAR(255) NOT NULL,
          doc_id VARCHAR(128) NOT NULL,
          doc_name VARCHAR(255) NOT NULL,
          chunk_index INTEGER NOT NULL,
          content TEXT NOT NULL,
          embedding vector(${this.dim}) NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_${this.tableName}_kb_id ON ${this.tableName} (kb_id);
      `);
      // 若数据表支持 HNSW 索引则自动创建，低版本 pgvector 静默跳过
      await client
        .query(
          `CREATE INDEX IF NOT EXISTS idx_${this.tableName}_hnsw ON ${this.tableName} USING hnsw (embedding vector_cosine_ops)`
        )
        .catch(() => {});
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async ping(): Promise<VectorPingResult> {
    const started = Date.now();
    try {
      const res = await this.pool.query(
        `SELECT extversion FROM pg_extension WHERE extname = 'vector'`
      );
      const extVer = res.rows[0]?.extversion || '未安装 vector 扩展';
      return {
        ok: Boolean(res.rows[0]?.extversion),
        latencyMs: Date.now() - started,
        detail: `pgvector ${extVer} (table=${this.tableName}, dim=${this.dim})`,
        error: res.rows[0]?.extversion ? undefined : '目标 PostgreSQL 实例尚未安装 pgvector 扩展',
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async upsertKnowledgeBase(kb: KnowledgeBase): Promise<number> {
    const records = flattenKbChunks(kb, this.dim);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`DELETE FROM ${this.tableName} WHERE kb_id = $1`, [kb.id]);
      for (const r of records) {
        const vecLiteral = `[${r.vector.join(',')}]`;
        await client.query(
          `INSERT INTO ${this.tableName} (id, kb_id, kb_name, doc_id, doc_name, chunk_index, content, embedding)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::vector)`,
          [r.id, r.kbId, r.kbName, r.docId, r.docName, r.chunkIndex, r.content, vecLiteral]
        );
      }
      await client.query('COMMIT');
      return records.length;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async deleteKnowledgeBase(kbId: string): Promise<void> {
    await this.pool.query(`DELETE FROM ${this.tableName} WHERE kb_id = $1`, [kbId]);
  }

  async search(kbIds: string[], query: string, topK: number): Promise<VectorSearchHit[]> {
    if (!kbIds.length || !query.trim()) return [];
    const vecLiteral = `[${computeNormalizedVector(query, this.dim).join(',')}]`;
    const res = await this.pool.query(
      `SELECT kb_id, kb_name, doc_id, doc_name, chunk_index, content,
              1 - (embedding <=> $1::vector) AS score
       FROM ${this.tableName}
       WHERE kb_id = ANY($2::text[])
       ORDER BY embedding <=> $1::vector ASC
       LIMIT $3`,
      [vecLiteral, kbIds, Math.max(1, topK)]
    );
    return res.rows.map((r: Record<string, unknown>) => ({
      kbId: String(r.kb_id),
      kbName: String(r.kb_name),
      docId: String(r.doc_id),
      docName: String(r.doc_name),
      chunkIndex: Number(r.chunk_index || 0),
      content: String(r.content || ''),
      score: Number(Number(r.score || 0).toFixed(4)),
    }));
  }

  async countVectors(): Promise<number> {
    const res = await this.pool.query(`SELECT COUNT(*)::int AS cnt FROM ${this.tableName}`);
    return Number(res.rows[0]?.cnt || 0);
  }
}

// =========================================================================
// 3. Qdrant 向量数据库驱动（官方 HTTP REST API，支持本地容器与 Qdrant Cloud）
// =========================================================================
export class QdrantVectorDriver implements VectorStoreDriver {
  readonly driverType: VectorDbType = 'qdrant';
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly collection: string;
  private readonly dim: number;

  constructor(baseUrl: string, apiKey: string, collectionName: string, dim: number) {
    const check = validateStorageTargetUrl(baseUrl, ['http:', 'https:']);
    if (!check.ok) throw new Error(`Qdrant 配置错误：${check.error}`);
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.collection = sanitizeIdentifier(collectionName, 'aibase_kb_chunks');
    this.dim = dim;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) h['api-key'] = this.apiKey;
    return h;
  }

  private toUuidPointId(rawId: string): string {
    const hex = crypto.createHash('md5').update(rawId).digest('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  }

  async init(autoMigrate: boolean): Promise<void> {
    if (!autoMigrate) return;
    const checkRes = await fetch(`${this.baseUrl}/collections/${this.collection}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(8_000),
    });
    if (checkRes.status === 404) {
      const createRes = await fetch(`${this.baseUrl}/collections/${this.collection}`, {
        method: 'PUT',
        headers: this.headers(),
        body: JSON.stringify({
          vectors: { size: this.dim, distance: 'Cosine' },
        }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!createRes.ok) {
        throw new Error(`Qdrant 自动建集合失败：HTTP ${createRes.status}`);
      }
    }
  }

  async close(): Promise<void> {
    // Stateless HTTP client
  }

  async ping(): Promise<VectorPingResult> {
    const started = Date.now();
    try {
      const res = await fetch(`${this.baseUrl}/collections/${this.collection}`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(6_000),
      });
      if (!res.ok && res.status !== 404) {
        return { ok: false, latencyMs: Date.now() - started, error: `HTTP ${res.status}` };
      }
      return {
        ok: true,
        latencyMs: Date.now() - started,
        detail: `Qdrant REST (${this.collection}, dim=${this.dim})`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async upsertKnowledgeBase(kb: KnowledgeBase): Promise<number> {
    await this.deleteKnowledgeBase(kb.id);
    const records = flattenKbChunks(kb, this.dim);
    if (records.length === 0) return 0;

    const points = records.map((r) => ({
      id: this.toUuidPointId(r.id),
      vector: r.vector,
      payload: {
        kb_id: r.kbId,
        kb_name: r.kbName,
        doc_id: r.docId,
        doc_name: r.docName,
        chunk_index: r.chunkIndex,
        content: r.content,
      },
    }));

    const res = await fetch(`${this.baseUrl}/collections/${this.collection}/points?wait=true`, {
      method: 'PUT',
      headers: this.headers(),
      body: JSON.stringify({ points }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Qdrant 写入分片失败：HTTP ${res.status}`);
    return points.length;
  }

  async deleteKnowledgeBase(kbId: string): Promise<void> {
    await fetch(`${this.baseUrl}/collections/${this.collection}/points/delete?wait=true`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        filter: { must: [{ key: 'kb_id', match: { value: kbId } }] },
      }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});
  }

  async search(kbIds: string[], query: string, topK: number): Promise<VectorSearchHit[]> {
    if (!kbIds.length || !query.trim()) return [];
    const res = await fetch(`${this.baseUrl}/collections/${this.collection}/points/search`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        vector: computeNormalizedVector(query, this.dim),
        limit: Math.max(1, topK),
        with_payload: true,
        filter: { must: [{ key: 'kb_id', match: { any: kbIds } }] },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      result?: Array<{ score?: number; payload?: Record<string, unknown> }>;
    };
    return (json.result || []).map((item) => ({
      kbId: String(item.payload?.kb_id || ''),
      kbName: String(item.payload?.kb_name || ''),
      docId: String(item.payload?.doc_id || ''),
      docName: String(item.payload?.doc_name || ''),
      chunkIndex: Number(item.payload?.chunk_index || 0),
      content: String(item.payload?.content || ''),
      score: Number(Number(item.score || 0).toFixed(4)),
    }));
  }

  async countVectors(): Promise<number> {
    const res = await fetch(`${this.baseUrl}/collections/${this.collection}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) return 0;
    const json = (await res.json()) as { result?: { points_count?: number } };
    return Number(json.result?.points_count || 0);
  }
}

// =========================================================================
// 4. Milvus v2 向量数据库驱动（支持本地 Standalone 与 Zilliz Cloud）
// =========================================================================
export class MilvusVectorDriver implements VectorStoreDriver {
  readonly driverType: VectorDbType = 'milvus';
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly collection: string;
  private readonly dim: number;

  constructor(baseUrl: string, apiKey: string, collectionName: string, dim: number) {
    const check = validateStorageTargetUrl(baseUrl, ['http:', 'https:']);
    if (!check.ok) throw new Error(`Milvus 配置错误：${check.error}`);
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.collection = sanitizeIdentifier(collectionName, 'aibase_kb_chunks');
    this.dim = dim;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) h['Authorization'] = `Bearer ${this.apiKey}`;
    return h;
  }

  async init(autoMigrate: boolean): Promise<void> {
    if (!autoMigrate) return;
    const hasRes = await fetch(`${this.baseUrl}/v2/vectordb/collections/has`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ collectionName: this.collection }),
      signal: AbortSignal.timeout(8_000),
    });
    const hasJson = (await hasRes.json()) as { data?: { has?: boolean } };
    if (!hasJson.data?.has) {
      const createRes = await fetch(`${this.baseUrl}/v2/vectordb/collections/create`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({
          collectionName: this.collection,
          dimension: this.dim,
          metricType: 'COSINE',
          idType: 'VarChar',
          primaryFieldName: 'id',
          vectorFieldName: 'vector',
          params: { max_length: '128' },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!createRes.ok) {
        throw new Error(`Milvus 自动建集合失败：HTTP ${createRes.status}`);
      }
    }
  }

  async close(): Promise<void> {
    // Stateless HTTP client
  }

  async ping(): Promise<VectorPingResult> {
    const started = Date.now();
    try {
      const res = await fetch(`${this.baseUrl}/v2/vectordb/collections/list`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(6_000),
      });
      if (!res.ok) return { ok: false, latencyMs: Date.now() - started, error: `HTTP ${res.status}` };
      return {
        ok: true,
        latencyMs: Date.now() - started,
        detail: `Milvus v2 REST (${this.collection}, dim=${this.dim})`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async upsertKnowledgeBase(kb: KnowledgeBase): Promise<number> {
    await this.deleteKnowledgeBase(kb.id);
    const records = flattenKbChunks(kb, this.dim);
    if (records.length === 0) return 0;

    const data = records.map((r) => ({
      id: r.id.slice(0, 128),
      vector: r.vector,
      kb_id: r.kbId,
      kb_name: r.kbName,
      doc_id: r.docId,
      doc_name: r.docName,
      chunk_index: r.chunkIndex,
      content: r.content,
    }));

    const res = await fetch(`${this.baseUrl}/v2/vectordb/entities/upsert`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ collectionName: this.collection, data }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Milvus 写入分片失败：HTTP ${res.status}`);
    return data.length;
  }

  async deleteKnowledgeBase(kbId: string): Promise<void> {
    const safeKbId = sanitizeIdentifier(kbId, '');
    if (!safeKbId) return;
    await fetch(`${this.baseUrl}/v2/vectordb/entities/delete`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        collectionName: this.collection,
        filter: `kb_id == "${safeKbId}"`,
      }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});
  }

  async search(kbIds: string[], query: string, topK: number): Promise<VectorSearchHit[]> {
    const safeIds = kbIds.map((id) => sanitizeIdentifier(id, '')).filter(Boolean);
    if (!safeIds.length || !query.trim()) return [];
    const filterExpr = `kb_id in [${safeIds.map((id) => `"${id}"`).join(', ')}]`;
    const res = await fetch(`${this.baseUrl}/v2/vectordb/entities/search`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        collectionName: this.collection,
        data: [computeNormalizedVector(query, this.dim)],
        limit: Math.max(1, topK),
        filter: filterExpr,
        outputFields: ['kb_id', 'kb_name', 'doc_id', 'doc_name', 'chunk_index', 'content'],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
    return (json.data || []).map((item) => ({
      kbId: String(item.kb_id || ''),
      kbName: String(item.kb_name || ''),
      docId: String(item.doc_id || ''),
      docName: String(item.doc_name || ''),
      chunkIndex: Number(item.chunk_index || 0),
      content: String(item.content || ''),
      score: Number(Number(item.distance || 0).toFixed(4)),
    }));
  }

  async countVectors(): Promise<number> {
    const res = await fetch(`${this.baseUrl}/v2/vectordb/collections/get_stats`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ collectionName: this.collection }),
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) return 0;
    const json = (await res.json()) as { data?: { rowCount?: number } };
    return Number(json.data?.rowCount || 0);
  }
}

export function createVectorDriver(opts: {
  type: VectorDbType;
  url: string;
  apiKey: string;
  collectionName: string;
  dimension: number;
  sqlitePath: string;
  ssl: boolean;
}): VectorStoreDriver {
  switch (opts.type) {
    case 'pgvector':
      return new PgVectorDriver(opts.url, opts.collectionName, opts.dimension, opts.ssl);
    case 'qdrant':
      return new QdrantVectorDriver(opts.url, opts.apiKey, opts.collectionName, opts.dimension);
    case 'milvus':
      return new MilvusVectorDriver(opts.url, opts.apiKey, opts.collectionName, opts.dimension);
    case 'local':
    default:
      return new LocalVectorDriver(opts.sqlitePath, opts.dimension);
  }
}
