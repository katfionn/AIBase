import fs from 'node:fs';
import path from 'node:path';
import Redis from 'ioredis';
import type { KnowledgeBase, PlatformDatabase } from '../../app/types/platform.ts';
import {
  createProductionBootstrapDatabase,
  hydrateProductionDatabase,
} from '../../app/data/productionBootstrap.ts';
import {
  SCHEMA_VERSION,
  resolveStorageConfigFromEnv,
  validateStorageTargetUrl,
  type BizDbType,
  type CacheType,
  type StorageConfig,
  type VectorDbType,
} from './config.ts';
import {
  createEntityDriver,
  type DriverPingResult,
  type EntityStoreDriver,
} from './relationalAdapters.ts';
import {
  createVectorDriver,
  type VectorPingResult,
  type VectorSearchHit,
  type VectorStoreDriver,
} from './vectorAdapters.ts';

export interface StorageTopologyReport {
  schemaVersion: string;
  autoMigrate: boolean;
  business: {
    type: BizDbType;
    mode: 'local' | 'external';
    endpoint: string;
    health: DriverPingResult;
    tables: Record<string, number>;
  };
  logs: {
    type: BizDbType;
    sharedWithBusiness: boolean;
    mode: 'local' | 'external';
    endpoint: string;
    health: DriverPingResult;
    tables: Record<string, number>;
  };
  vector: {
    type: VectorDbType;
    mode: 'local' | 'external';
    endpoint: string;
    collectionName: string;
    dimension: number;
    vectorCount: number;
    health: VectorPingResult;
  };
  cache: {
    type: CacheType;
    mode: 'local' | 'external';
    endpoint: string;
    health: { ok: boolean; latencyMs: number; detail?: string; error?: string };
  };
}

export class ProductionStorageManager {
  readonly config: StorageConfig;
  private businessDriver: EntityStoreDriver;
  private logDriver: EntityStoreDriver;
  private vectorDriver: VectorStoreDriver;
  private redisClient: Redis | null = null;
  private persistQueue: Promise<void> = Promise.resolve();
  private lastPersistError: string | null = null;

  constructor(dataDir: string, env: Record<string, string | undefined> = process.env) {
    this.config = resolveStorageConfigFromEnv(dataDir, env);
    this.businessDriver = createEntityDriver({
      type: this.config.business.type,
      url: this.config.business.url,
      sqlitePath: this.config.business.sqlitePath,
      ssl: this.config.business.ssl,
      databaseName: this.config.business.databaseName,
    });

    if (this.config.logs.sharedWithBusiness) {
      this.logDriver = this.businessDriver;
    } else {
      this.logDriver = createEntityDriver({
        type: this.config.logs.effectiveType,
        url: this.config.logs.url,
        sqlitePath: this.config.logs.sqlitePath,
        ssl: this.config.logs.ssl,
        databaseName: this.config.logs.databaseName,
      });
    }

    this.vectorDriver = createVectorDriver({
      type: this.config.vector.type,
      url: this.config.vector.url,
      apiKey: this.config.vector.apiKey,
      collectionName: this.config.vector.collectionName,
      dimension: this.config.vector.dimension,
      sqlitePath: this.config.vector.sqlitePath,
      ssl: this.config.vector.ssl,
    });

    if (this.config.cache.type === 'redis' && this.config.cache.url) {
      const check = validateStorageTargetUrl(this.config.cache.url, ['redis:', 'rediss:']);
      if (!check.ok) {
        throw new Error(`Redis 缓存配置错误：${check.error}`);
      }
      this.redisClient = new Redis(this.config.cache.url, {
        lazyConnect: true,
        maxRetriesPerRequest: 2,
        connectTimeout: 6_000,
      });
    }
  }

  async initAndLoadDatabase(): Promise<PlatformDatabase> {
    if (this.config.logs.sharedWithBusiness) {
      await this.businessDriver.init(['business', 'log'], this.config.autoMigrate);
    } else {
      await this.businessDriver.init(['business'], this.config.autoMigrate);
      await this.logDriver.init(['log'], this.config.autoMigrate);
    }

    await this.vectorDriver.init(this.config.autoMigrate);

    if (this.redisClient) {
      await this.redisClient.connect().catch((err) => {
        console.warn('[AIbase] Redis 缓存初始化连接失败，将降级使用本地加密会话:', err instanceof Error ? err.message : err);
      });
    }

    const bizLoaded = await this.businessDriver.loadDomain('business');
    const logLoaded = await this.logDriver.loadDomain('log');

    // 平滑兼容迁移旧版单文件 data/aibase-prod-db.json
    const legacyJsonPath = path.join(this.config.dataDir, 'aibase-prod-db.json');
    if (!bizLoaded.hasData && fs.existsSync(legacyJsonPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(legacyJsonPath, 'utf8'));
        const hydrated = hydrateProductionDatabase(parsed);
        await this.persistNow(hydrated);
        fs.renameSync(legacyJsonPath, `${legacyJsonPath}.migrated.bak`);
        console.info('[AIbase] 已将旧版 aibase-prod-db.json 自动迁移至关系型/多引擎数据库表');
        return hydrated;
      } catch (err) {
        console.warn('[AIbase] 旧版 JSON 迁移跳过:', err instanceof Error ? err.message : err);
      }
    }

    if (!bizLoaded.hasData) {
      const fresh = createProductionBootstrapDatabase();
      await this.persistNow(fresh);
      return fresh;
    }

    const parsedVer = Number(bizLoaded.version);
    const mergedRaw = {
      ...createProductionBootstrapDatabase(),
      ...bizLoaded.collections,
      ...(logLoaded.hasData ? logLoaded.collections : {}),
      updatedAt: bizLoaded.updatedAt || createProductionBootstrapDatabase().updatedAt,
      version: Number.isFinite(parsedVer) && parsedVer > 0 ? parsedVer : createProductionBootstrapDatabase().version,
    };
    return hydrateProductionDatabase(mergedRaw);
  }

  /**
   * 串行排队落盘（保证并发写入严格按顺序写入 PG / MySQL / MongoDB / SQLite，避免事务竞争）
   */
  schedulePersist(nextDb: PlatformDatabase): void {
    const snapshot = structuredClone(nextDb);
    this.persistQueue = this.persistQueue
      .then(async () => {
        await this.persistNow(snapshot);
        this.lastPersistError = null;
      })
      .catch((err) => {
        this.lastPersistError = err instanceof Error ? err.message : String(err);
        console.error('[AIbase Storage] 持久化失败:', this.lastPersistError);
      });
  }

  async persistNow(db: PlatformDatabase): Promise<void> {
    await this.businessDriver.saveDomain('business', db);
    await this.logDriver.saveDomain('log', db);
  }

  async flushPendingWrites(): Promise<void> {
    await this.persistQueue;
  }

  getLastPersistError(): string | null {
    return this.lastPersistError;
  }

  async syncKnowledgeBaseVectors(kb: KnowledgeBase): Promise<number> {
    return this.vectorDriver.upsertKnowledgeBase(kb);
  }

  async deleteKnowledgeBaseVectors(kbId: string): Promise<void> {
    return this.vectorDriver.deleteKnowledgeBase(kbId);
  }

  async searchKnowledgeBaseVectors(kbIds: string[], query: string, topK: number): Promise<VectorSearchHit[]> {
    return this.vectorDriver.search(kbIds, query, topK);
  }

  getRedisClient(): Redis | null {
    return this.redisClient;
  }

  async getTopologyReport(): Promise<StorageTopologyReport> {
    const [bizPing, logPing, vecPing, bizCounts, logCounts, vectorCount] = await Promise.all([
      this.businessDriver.ping(),
      this.config.logs.sharedWithBusiness ? this.businessDriver.ping() : this.logDriver.ping(),
      this.vectorDriver.ping(),
      this.businessDriver.getTableCounts('business').catch(() => ({})),
      this.logDriver.getTableCounts('log').catch(() => ({})),
      this.vectorDriver.countVectors().catch(() => 0),
    ]);

    let cacheHealth: { ok: boolean; latencyMs: number; detail?: string; error?: string };
    if (this.config.cache.type === 'redis' && this.redisClient) {
      const t0 = Date.now();
      try {
        const pong = await this.redisClient.ping();
        cacheHealth = {
          ok: pong === 'PONG',
          latencyMs: Date.now() - t0,
          detail: 'Redis 会话与限流缓存已连接',
        };
      } catch (err) {
        cacheHealth = {
          ok: false,
          latencyMs: Date.now() - t0,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    } else {
      cacheHealth = {
        ok: true,
        latencyMs: 0,
        detail: '本地 AES-256-GCM 加密会话存储',
      };
    }

    return {
      schemaVersion: SCHEMA_VERSION,
      autoMigrate: this.config.autoMigrate,
      business: {
        type: this.config.business.type,
        mode: this.config.business.mode,
        endpoint: this.config.business.maskedUrl,
        health: bizPing,
        tables: bizCounts,
      },
      logs: {
        type: this.config.logs.effectiveType,
        sharedWithBusiness: this.config.logs.sharedWithBusiness,
        mode: this.config.logs.mode,
        endpoint: this.config.logs.maskedUrl,
        health: logPing,
        tables: logCounts,
      },
      vector: {
        type: this.config.vector.type,
        mode: this.config.vector.mode,
        endpoint: this.config.vector.maskedUrl,
        collectionName: this.config.vector.collectionName,
        dimension: this.config.vector.dimension,
        vectorCount,
        health: vecPing,
      },
      cache: {
        type: this.config.cache.type,
        mode: this.config.cache.mode,
        endpoint: this.config.cache.maskedUrl,
        health: cacheHealth,
      },
    };
  }

  async close(): Promise<void> {
    await this.flushPendingWrites();
    await this.businessDriver.close();
    if (!this.config.logs.sharedWithBusiness) {
      await this.logDriver.close();
    }
    await this.vectorDriver.close();
    if (this.redisClient) {
      await this.redisClient.quit().catch(() => {});
    }
  }
}

/**
 * 独立连接探测器（用于系统设置面板中测试外部 PostgreSQL / MySQL / MongoDB / Qdrant / Milvus / Redis 连通性）
 */
export async function testExternalStorageConnection(params: {
  domain: 'business' | 'logs' | 'vector' | 'cache';
  type: string;
  url: string;
  apiKey?: string;
  databaseName?: string;
  collectionName?: string;
  dimension?: number;
  ssl?: boolean;
}): Promise<{ ok: boolean; latencyMs: number; detail?: string; error?: string }> {
  const started = Date.now();
  try {
    if (params.domain === 'business' || params.domain === 'logs') {
      const t = params.type as BizDbType;
      if (t === 'sqlite') {
        return { ok: true, latencyMs: 1, detail: '内置 SQLite 无需外部网络连接' };
      }
      const driver = createEntityDriver({
        type: t,
        url: params.url,
        sqlitePath: '',
        ssl: Boolean(params.ssl),
        databaseName: params.databaseName || 'aibase',
      });
      try {
        const res = await driver.ping();
        return { ok: res.ok, latencyMs: res.latencyMs, detail: res.version, error: res.error };
      } finally {
        await driver.close().catch(() => {});
      }
    }

    if (params.domain === 'vector') {
      const vt = params.type as VectorDbType;
      if (vt === 'local') {
        return { ok: true, latencyMs: 1, detail: '内置本地向量索引无需外部网络连接' };
      }
      const vDriver = createVectorDriver({
        type: vt,
        url: params.url,
        apiKey: params.apiKey || '',
        collectionName: params.collectionName || 'aibase_kb_chunks',
        dimension: params.dimension || 256,
        sqlitePath: '',
        ssl: Boolean(params.ssl),
      });
      try {
        return await vDriver.ping();
      } finally {
        await vDriver.close().catch(() => {});
      }
    }

    if (params.domain === 'cache') {
      if (params.type === 'local') {
        return { ok: true, latencyMs: 1, detail: '本地加密会话模式无需外部 Redis' };
      }
      const check = validateStorageTargetUrl(params.url, ['redis:', 'rediss:']);
      if (!check.ok) return { ok: false, latencyMs: Date.now() - started, error: check.error };
      const redis = new Redis(params.url, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        connectTimeout: 5_000,
      });
      try {
        await redis.connect();
        const pong = await redis.ping();
        return { ok: pong === 'PONG', latencyMs: Date.now() - started, detail: 'Redis 连通成功 (PONG)' };
      } finally {
        await redis.quit().catch(() => {});
      }
    }

    return { ok: false, latencyMs: Date.now() - started, error: '未知的存储域类型' };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
