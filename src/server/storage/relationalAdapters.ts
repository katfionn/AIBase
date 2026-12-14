import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Pool as PgPool } from 'pg';
import mysql from 'mysql2/promise';
import { MongoClient, type Db as MongoDb } from 'mongodb';
import type { PlatformDatabase } from '../../app/types/platform.ts';
import {
  ENTITY_TABLE_SPECS,
  SCHEMA_VERSION,
  extractDomainCollections,
  getSpecsForDomain,
  validateStorageTargetUrl,
  type BizDbType,
} from './config.ts';

export interface DriverPingResult {
  ok: boolean;
  latencyMs: number;
  version?: string;
  error?: string;
}

export interface EntityStoreDriver {
  readonly driverType: BizDbType;
  init(domains: Array<'business' | 'log'>, autoMigrate: boolean): Promise<void>;
  close(): Promise<void>;
  ping(): Promise<DriverPingResult>;
  loadDomain(domain: 'business' | 'log'): Promise<{
    hasData: boolean;
    collections: Partial<PlatformDatabase>;
    updatedAt?: string;
    version?: string;
  }>;
  saveDomain(domain: 'business' | 'log', db: PlatformDatabase): Promise<void>;
  getTableCounts(domain: 'business' | 'log'): Promise<Record<string, number>>;
}

// =========================================================================
// 1. SQLite 驱动（Node 22 原生 node:sqlite，零外部依赖，默认本地内置数据库）
// =========================================================================
export class SqliteEntityDriver implements EntityStoreDriver {
  readonly driverType: BizDbType = 'sqlite';
  private db: DatabaseSync | null = null;
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  private ensureOpen(): DatabaseSync {
    if (!this.db) {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      this.db = new DatabaseSync(this.filePath);
      this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
    }
    return this.db;
  }

  async init(domains: Array<'business' | 'log'>, autoMigrate: boolean): Promise<void> {
    const db = this.ensureOpen();
    if (!autoMigrate) return;

    db.exec(`
      CREATE TABLE IF NOT EXISTS aibase_schema_migrations (
        version TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS aibase_meta_kv (
        meta_key TEXT PRIMARY KEY,
        meta_value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    const specs = ENTITY_TABLE_SPECS.filter((s) => domains.includes(s.domain));
    for (const spec of specs) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS ${spec.tableName} (
          id TEXT PRIMARY KEY,
          tag TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT '',
          sort_order INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT '',
          payload_json TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_${spec.tableName}_status ON ${spec.tableName} (status);
        CREATE INDEX IF NOT EXISTS idx_${spec.tableName}_tag ON ${spec.tableName} (tag);
      `);
    }

    db.prepare(
      `INSERT OR IGNORE INTO aibase_schema_migrations (version, name, applied_at) VALUES (?, ?, ?)`
    ).run(SCHEMA_VERSION, `init_${domains.join('_')}`, new Date().toISOString());
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  async ping(): Promise<DriverPingResult> {
    const started = Date.now();
    try {
      const db = this.ensureOpen();
      const row = db.prepare('SELECT sqlite_version() AS ver').get() as { ver?: string } | undefined;
      return { ok: true, latencyMs: Date.now() - started, version: `SQLite ${row?.ver || '3'}` };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async loadDomain(domain: 'business' | 'log') {
    const db = this.ensureOpen();
    const specs = getSpecsForDomain(domain);
    const collections: Record<string, unknown[]> = {};
    let totalRows = 0;

    for (const spec of specs) {
      const rows = db
        .prepare(`SELECT payload_json FROM ${spec.tableName} ORDER BY sort_order ASC`)
        .all() as Array<{ payload_json: string }>;
      collections[spec.key] = rows.map((r) => JSON.parse(r.payload_json));
      totalRows += rows.length;
    }

    let updatedAt: string | undefined;
    let version: string | undefined;
    const metaRows = db
      .prepare(`SELECT meta_key, meta_value FROM aibase_meta_kv WHERE meta_key IN (?, ?, ?)`)
      .all(`domain_initialized_${domain}`, 'updatedAt', 'version') as Array<{
      meta_key: string;
      meta_value: string;
    }>;

    let domainMarkedInit = false;
    for (const m of metaRows) {
      if (m.meta_key === `domain_initialized_${domain}` && m.meta_value === '1') domainMarkedInit = true;
      if (m.meta_key === 'updatedAt') updatedAt = m.meta_value;
      if (m.meta_key === 'version') version = m.meta_value;
    }

    return {
      hasData: domainMarkedInit || totalRows > 0,
      collections: collections as Partial<PlatformDatabase>,
      updatedAt,
      version,
    };
  }

  async saveDomain(domain: 'business' | 'log', data: PlatformDatabase): Promise<void> {
    const db = this.ensureOpen();
    const entries = extractDomainCollections(data, domain);
    const now = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const { spec, rows } of entries) {
        db.prepare(`DELETE FROM ${spec.tableName}`).run();
        const insertStmt = db.prepare(
          `INSERT INTO ${spec.tableName} (id, tag, status, sort_order, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?)`
        );
        for (let i = 0; i < rows.length; i++) {
          const item = rows[i];
          insertStmt.run(
            spec.getId(item, i),
            spec.getTag(item),
            spec.getStatus(item),
            i,
            spec.getTimestamp(item) || now,
            JSON.stringify(item)
          );
        }
      }

      const upsertMeta = db.prepare(
        `INSERT INTO aibase_meta_kv (meta_key, meta_value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(meta_key) DO UPDATE SET meta_value = excluded.meta_value, updated_at = excluded.updated_at`
      );
      upsertMeta.run(`domain_initialized_${domain}`, '1', now);
      if (domain === 'business') {
        upsertMeta.run('updatedAt', data.updatedAt || now, now);
        upsertMeta.run('version', data.version || '3.0.0', now);
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  async getTableCounts(domain: 'business' | 'log'): Promise<Record<string, number>> {
    const db = this.ensureOpen();
    const result: Record<string, number> = {};
    for (const spec of getSpecsForDomain(domain)) {
      const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${spec.tableName}`).get() as { cnt?: number };
      result[spec.tableName] = Number(row?.cnt || 0);
    }
    return result;
  }
}

// =========================================================================
// 2. PostgreSQL 驱动（支持本地 Docker PG 与外部云 RDS / PolarDB / Aurora）
// =========================================================================
export class PostgresEntityDriver implements EntityStoreDriver {
  readonly driverType: BizDbType = 'postgres';
  private pool: PgPool;

  constructor(connectionString: string, ssl: boolean) {
    const check = validateStorageTargetUrl(connectionString, ['postgres:', 'postgresql:']);
    if (!check.ok) throw new Error(`PostgreSQL 配置错误：${check.error}`);
    this.pool = new PgPool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 8_000,
      ssl: ssl ? { rejectUnauthorized: false } : undefined,
    });
  }

  async init(domains: Array<'business' | 'log'>, autoMigrate: boolean): Promise<void> {
    if (!autoMigrate) return;
    const client = await this.pool.connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS aibase_schema_migrations (
          version VARCHAR(64) PRIMARY KEY,
          name VARCHAR(128) NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS aibase_meta_kv (
          meta_key VARCHAR(128) PRIMARY KEY,
          meta_value TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      const specs = ENTITY_TABLE_SPECS.filter((s) => domains.includes(s.domain));
      for (const spec of specs) {
        await client.query(`
          CREATE TABLE IF NOT EXISTS ${spec.tableName} (
            id VARCHAR(128) PRIMARY KEY,
            tag VARCHAR(255) NOT NULL DEFAULT '',
            status VARCHAR(64) NOT NULL DEFAULT '',
            sort_order INTEGER NOT NULL DEFAULT 0,
            updated_at VARCHAR(64) NOT NULL DEFAULT '',
            payload_json JSONB NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_${spec.tableName}_status ON ${spec.tableName} (status);
          CREATE INDEX IF NOT EXISTS idx_${spec.tableName}_tag ON ${spec.tableName} (tag);
        `);
      }

      await client.query(
        `INSERT INTO aibase_schema_migrations (version, name) VALUES ($1, $2) ON CONFLICT (version) DO NOTHING`,
        [SCHEMA_VERSION, `init_${domains.join('_')}`]
      );
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async ping(): Promise<DriverPingResult> {
    const started = Date.now();
    try {
      const res = await this.pool.query('SELECT version() AS ver');
      const fullVer = String(res.rows[0]?.ver || 'PostgreSQL');
      return { ok: true, latencyMs: Date.now() - started, version: fullVer.split(',')[0] };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async loadDomain(domain: 'business' | 'log') {
    const specs = getSpecsForDomain(domain);
    const collections: Record<string, unknown[]> = {};
    let totalRows = 0;

    for (const spec of specs) {
      const res = await this.pool.query(
        `SELECT payload_json FROM ${spec.tableName} ORDER BY sort_order ASC`
      );
      collections[spec.key] = res.rows.map((r: { payload_json: unknown }) =>
        typeof r.payload_json === 'string' ? JSON.parse(r.payload_json) : r.payload_json
      );
      totalRows += res.rows.length;
    }

    const metaRes = await this.pool.query(
      `SELECT meta_key, meta_value FROM aibase_meta_kv WHERE meta_key = ANY($1::text[])`,
      [[`domain_initialized_${domain}`, 'updatedAt', 'version']]
    );
    let domainMarkedInit = false;
    let updatedAt: string | undefined;
    let version: string | undefined;
    for (const row of metaRes.rows as Array<{ meta_key: string; meta_value: string }>) {
      if (row.meta_key === `domain_initialized_${domain}` && row.meta_value === '1') domainMarkedInit = true;
      if (row.meta_key === 'updatedAt') updatedAt = row.meta_value;
      if (row.meta_key === 'version') version = row.meta_value;
    }

    return {
      hasData: domainMarkedInit || totalRows > 0,
      collections: collections as Partial<PlatformDatabase>,
      updatedAt,
      version,
    };
  }

  async saveDomain(domain: 'business' | 'log', data: PlatformDatabase): Promise<void> {
    const entries = extractDomainCollections(data, domain);
    const now = new Date().toISOString();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      for (const { spec, rows } of entries) {
        await client.query(`DELETE FROM ${spec.tableName}`);
        for (let i = 0; i < rows.length; i++) {
          const item = rows[i];
          await client.query(
            `INSERT INTO ${spec.tableName} (id, tag, status, sort_order, updated_at, payload_json)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
            [
              spec.getId(item, i),
              spec.getTag(item),
              spec.getStatus(item),
              i,
              spec.getTimestamp(item) || now,
              JSON.stringify(item),
            ]
          );
        }
      }

      const upsertMeta = async (k: string, v: string) => {
        await client.query(
          `INSERT INTO aibase_meta_kv (meta_key, meta_value, updated_at) VALUES ($1, $2, NOW())
           ON CONFLICT (meta_key) DO UPDATE SET meta_value = EXCLUDED.meta_value, updated_at = NOW()`,
          [k, v]
        );
      };
      await upsertMeta(`domain_initialized_${domain}`, '1');
      if (domain === 'business') {
        await upsertMeta('updatedAt', data.updatedAt || now);
        await upsertMeta('version', String(data.version || 3));
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getTableCounts(domain: 'business' | 'log'): Promise<Record<string, number>> {
    const result: Record<string, number> = {};
    for (const spec of getSpecsForDomain(domain)) {
      const res = await this.pool.query(`SELECT COUNT(*)::int AS cnt FROM ${spec.tableName}`);
      result[spec.tableName] = Number(res.rows[0]?.cnt || 0);
    }
    return result;
  }
}

// =========================================================================
// 3. MySQL 8 / MariaDB 驱动（支持本地 Docker MySQL 与外部云 RDS）
// =========================================================================
export class MysqlEntityDriver implements EntityStoreDriver {
  readonly driverType: BizDbType = 'mysql';
  private pool: mysql.Pool;

  constructor(connectionString: string, ssl: boolean) {
    const check = validateStorageTargetUrl(connectionString, ['mysql:', 'mariadb:']);
    if (!check.ok) throw new Error(`MySQL 配置错误：${check.error}`);
    this.pool = mysql.createPool({
      uri: connectionString,
      waitForConnections: true,
      connectionLimit: 10,
      connectTimeout: 8_000,
      ssl: ssl ? { rejectUnauthorized: false } : undefined,
    });
  }

  async init(domains: Array<'business' | 'log'>, autoMigrate: boolean): Promise<void> {
    if (!autoMigrate) return;
    const conn = await this.pool.getConnection();
    try {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS aibase_schema_migrations (
          version VARCHAR(64) PRIMARY KEY,
          name VARCHAR(128) NOT NULL,
          applied_at VARCHAR(64) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await conn.query(`
        CREATE TABLE IF NOT EXISTS aibase_meta_kv (
          meta_key VARCHAR(128) PRIMARY KEY,
          meta_value TEXT NOT NULL,
          updated_at VARCHAR(64) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      const specs = ENTITY_TABLE_SPECS.filter((s) => domains.includes(s.domain));
      for (const spec of specs) {
        await conn.query(`
          CREATE TABLE IF NOT EXISTS ${spec.tableName} (
            id VARCHAR(128) PRIMARY KEY,
            tag VARCHAR(255) NOT NULL DEFAULT '',
            status VARCHAR(64) NOT NULL DEFAULT '',
            sort_order INT NOT NULL DEFAULT 0,
            updated_at VARCHAR(64) NOT NULL DEFAULT '',
            payload_json LONGTEXT NOT NULL,
            INDEX idx_status (status),
            INDEX idx_tag (tag)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
      }

      await conn.execute(
        `INSERT IGNORE INTO aibase_schema_migrations (version, name, applied_at) VALUES (?, ?, ?)`,
        [SCHEMA_VERSION, `init_${domains.join('_')}`, new Date().toISOString()]
      );
    } finally {
      conn.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async ping(): Promise<DriverPingResult> {
    const started = Date.now();
    try {
      const [rows] = await this.pool.query('SELECT VERSION() AS ver');
      const ver = Array.isArray(rows) && rows[0] ? (rows[0] as { ver?: string }).ver : '8';
      return { ok: true, latencyMs: Date.now() - started, version: `MySQL ${ver}` };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async loadDomain(domain: 'business' | 'log') {
    const specs = getSpecsForDomain(domain);
    const collections: Record<string, unknown[]> = {};
    let totalRows = 0;

    for (const spec of specs) {
      const [rows] = await this.pool.query(
        `SELECT payload_json FROM ${spec.tableName} ORDER BY sort_order ASC`
      );
      const list = Array.isArray(rows) ? (rows as Array<{ payload_json: string }>) : [];
      collections[spec.key] = list.map((r) => JSON.parse(r.payload_json));
      totalRows += list.length;
    }

    const [metaRows] = await this.pool.execute(
      `SELECT meta_key, meta_value FROM aibase_meta_kv WHERE meta_key IN (?, ?, ?)`,
      [`domain_initialized_${domain}`, 'updatedAt', 'version']
    );
    let domainMarkedInit = false;
    let updatedAt: string | undefined;
    let version: string | undefined;
    for (const row of (Array.isArray(metaRows) ? metaRows : []) as Array<{
      meta_key: string;
      meta_value: string;
    }>) {
      if (row.meta_key === `domain_initialized_${domain}` && row.meta_value === '1') domainMarkedInit = true;
      if (row.meta_key === 'updatedAt') updatedAt = row.meta_value;
      if (row.meta_key === 'version') version = row.meta_value;
    }

    return {
      hasData: domainMarkedInit || totalRows > 0,
      collections: collections as Partial<PlatformDatabase>,
      updatedAt,
      version,
    };
  }

  async saveDomain(domain: 'business' | 'log', data: PlatformDatabase): Promise<void> {
    const entries = extractDomainCollections(data, domain);
    const now = new Date().toISOString();
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const { spec, rows } of entries) {
        await conn.query(`DELETE FROM ${spec.tableName}`);
        for (let i = 0; i < rows.length; i++) {
          const item = rows[i];
          await conn.execute(
            `INSERT INTO ${spec.tableName} (id, tag, status, sort_order, updated_at, payload_json)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              spec.getId(item, i),
              spec.getTag(item),
              spec.getStatus(item),
              i,
              spec.getTimestamp(item) || now,
              JSON.stringify(item),
            ]
          );
        }
      }

      const upsertMeta = async (k: string, v: string) => {
        await conn.execute(
          `INSERT INTO aibase_meta_kv (meta_key, meta_value, updated_at) VALUES (?, ?, ?)
           ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value), updated_at = VALUES(updated_at)`,
          [k, v, now]
        );
      };
      await upsertMeta(`domain_initialized_${domain}`, '1');
      if (domain === 'business') {
        await upsertMeta('updatedAt', data.updatedAt || now);
        await upsertMeta('version', String(data.version || 3));
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async getTableCounts(domain: 'business' | 'log'): Promise<Record<string, number>> {
    const result: Record<string, number> = {};
    for (const spec of getSpecsForDomain(domain)) {
      const [rows] = await this.pool.query(`SELECT COUNT(*) AS cnt FROM ${spec.tableName}`);
      const cnt = Array.isArray(rows) && rows[0] ? (rows[0] as { cnt?: number }).cnt : 0;
      result[spec.tableName] = Number(cnt || 0);
    }
    return result;
  }
}

// =========================================================================
// 4. MongoDB 驱动（支持本地 Docker MongoDB 与外部 MongoDB Atlas / 自建集群）
// =========================================================================
export class MongoEntityDriver implements EntityStoreDriver {
  readonly driverType: BizDbType = 'mongodb';
  private client: MongoClient;
  private db: MongoDb | null = null;
  private readonly dbName: string;

  constructor(connectionString: string, databaseName: string) {
    const check = validateStorageTargetUrl(connectionString, ['mongodb:', 'mongodb+srv:']);
    if (!check.ok) throw new Error(`MongoDB 配置错误：${check.error}`);
    this.client = new MongoClient(connectionString, {
      serverSelectionTimeoutMS: 8_000,
      connectTimeoutMS: 8_000,
    });
    this.dbName = databaseName;
  }

  private async ensureDb(): Promise<MongoDb> {
    if (!this.db) {
      await this.client.connect();
      this.db = this.client.db(this.dbName);
    }
    return this.db;
  }

  async init(domains: Array<'business' | 'log'>, autoMigrate: boolean): Promise<void> {
    const db = await this.ensureDb();
    if (!autoMigrate) return;

    const specs = ENTITY_TABLE_SPECS.filter((s) => domains.includes(s.domain));
    for (const spec of specs) {
      const col = db.collection(spec.tableName);
      await col.createIndex({ entityId: 1 }, { unique: true });
      await col.createIndex({ status: 1 });
      await col.createIndex({ sortOrder: 1 });
    }
    await db.collection('aibase_meta_kv').createIndex({ metaKey: 1 }, { unique: true });
    await db.collection('aibase_schema_migrations').updateOne(
      { version: SCHEMA_VERSION },
      { $setOnInsert: { version: SCHEMA_VERSION, name: `init_${domains.join('_')}`, appliedAt: new Date().toISOString() } },
      { upsert: true }
    );
  }

  async close(): Promise<void> {
    await this.client.close();
    this.db = null;
  }

  async ping(): Promise<DriverPingResult> {
    const started = Date.now();
    try {
      const db = await this.ensureDb();
      const info = await db.command({ buildInfo: 1 });
      return { ok: true, latencyMs: Date.now() - started, version: `MongoDB ${info.version || ''}`.trim() };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async loadDomain(domain: 'business' | 'log') {
    const db = await this.ensureDb();
    const specs = getSpecsForDomain(domain);
    const collections: Record<string, unknown[]> = {};
    let totalRows = 0;

    for (const spec of specs) {
      const docs = await db
        .collection(spec.tableName)
        .find({}, { sort: { sortOrder: 1 } })
        .toArray();
      collections[spec.key] = docs.map((d) => d.payload);
      totalRows += docs.length;
    }

    const metaDocs = await db
      .collection('aibase_meta_kv')
      .find({ metaKey: { $in: [`domain_initialized_${domain}`, 'updatedAt', 'version'] } })
      .toArray();
    let domainMarkedInit = false;
    let updatedAt: string | undefined;
    let version: string | undefined;
    for (const doc of metaDocs) {
      if (doc.metaKey === `domain_initialized_${domain}` && doc.metaValue === '1') domainMarkedInit = true;
      if (doc.metaKey === 'updatedAt') updatedAt = String(doc.metaValue);
      if (doc.metaKey === 'version') version = String(doc.metaValue);
    }

    return {
      hasData: domainMarkedInit || totalRows > 0,
      collections: collections as Partial<PlatformDatabase>,
      updatedAt,
      version,
    };
  }

  async saveDomain(domain: 'business' | 'log', data: PlatformDatabase): Promise<void> {
    const db = await this.ensureDb();
    const entries = extractDomainCollections(data, domain);
    const now = new Date().toISOString();

    for (const { spec, rows } of entries) {
      const col = db.collection(spec.tableName);
      await col.deleteMany({});
      if (rows.length > 0) {
        const docs = rows.map((item, i) => ({
          entityId: String(spec.getId(item, i)),
          tag: String(spec.getTag(item)),
          status: String(spec.getStatus(item)),
          sortOrder: i,
          updatedAt: String(spec.getTimestamp(item) || now),
          payload: item,
        }));
        await col.insertMany(docs);
      }
    }

    const metaCol = db.collection('aibase_meta_kv');
    await metaCol.updateOne(
      { metaKey: `domain_initialized_${domain}` },
      { $set: { metaKey: `domain_initialized_${domain}`, metaValue: '1', updatedAt: now } },
      { upsert: true }
    );
    if (domain === 'business') {
      await metaCol.updateOne(
        { metaKey: 'updatedAt' },
        { $set: { metaKey: 'updatedAt', metaValue: data.updatedAt || now, updatedAt: now } },
        { upsert: true }
      );
      await metaCol.updateOne(
        { metaKey: 'version' },
        { $set: { metaKey: 'version', metaValue: data.version || '3.0.0', updatedAt: now } },
        { upsert: true }
      );
    }
  }

  async getTableCounts(domain: 'business' | 'log'): Promise<Record<string, number>> {
    const db = await this.ensureDb();
    const result: Record<string, number> = {};
    for (const spec of getSpecsForDomain(domain)) {
      result[spec.tableName] = await db.collection(spec.tableName).countDocuments();
    }
    return result;
  }
}

export function createEntityDriver(opts: {
  type: BizDbType;
  url: string;
  sqlitePath: string;
  ssl: boolean;
  databaseName: string;
}): EntityStoreDriver {
  switch (opts.type) {
    case 'postgres':
      return new PostgresEntityDriver(opts.url, opts.ssl);
    case 'mysql':
      return new MysqlEntityDriver(opts.url, opts.ssl);
    case 'mongodb':
      return new MongoEntityDriver(opts.url, opts.databaseName);
    case 'sqlite':
    default:
      return new SqliteEntityDriver(opts.sqlitePath);
  }
}
