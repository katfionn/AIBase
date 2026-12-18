import path from 'node:path';
import type { PlatformDatabase } from '../../app/types/platform.ts';

export type BizDbType = 'sqlite' | 'postgres' | 'mysql' | 'mongodb';
export type LogDbType = 'follow_biz' | BizDbType;
export type VectorDbType = 'local' | 'pgvector' | 'qdrant' | 'milvus';
export type CacheType = 'local' | 'redis';
export type StorageDeployMode = 'local' | 'external';

export const SCHEMA_VERSION = '2026.06.v1';

export interface StorageConfig {
  autoMigrate: boolean;
  dataDir: string;
  business: {
    type: BizDbType;
    mode: StorageDeployMode;
    url: string;
    maskedUrl: string;
    sqlitePath: string;
    ssl: boolean;
    databaseName: string;
  };
  logs: {
    type: LogDbType;
    effectiveType: BizDbType;
    mode: StorageDeployMode;
    url: string;
    maskedUrl: string;
    sqlitePath: string;
    ssl: boolean;
    databaseName: string;
    sharedWithBusiness: boolean;
  };
  vector: {
    type: VectorDbType;
    mode: StorageDeployMode;
    url: string;
    maskedUrl: string;
    apiKey: string;
    hasApiKey: boolean;
    collectionName: string;
    dimension: number;
    sqlitePath: string;
    ssl: boolean;
  };
  cache: {
    type: CacheType;
    mode: StorageDeployMode;
    url: string;
    maskedUrl: string;
    keyPrefix: string;
  };
}

export type EntityCollectionKey =
  | 'users'
  | 'businessLines'
  | 'simpleApps'
  | 'workflowApps'
  | 'pipelineApps'
  | 'chatApps'
  | 'capabilities'
  | 'presets'
  | 'guardrailRules'
  | 'models'
  | 'channels'
  | 'computeNodes'
  | 'deployments'
  | 'trainingJobs'
  | 'evaluations'
  | 'evaluators'
  | 'knowledgeBases'
  | 'datasets'
  | 'notifications'
  | 'alertRules'
  | 'tasks'
  | 'workflowExecutions'
  | 'guardrailLogs'
  | 'alertLogs';

export interface EntityTableSpec {
  key: EntityCollectionKey;
  tableName: string;
  domain: 'business' | 'log';
  /** 提取唯一主键（统一转为字符串以便关系型与文档型共享契约） */
  getId: (item: Record<string, unknown>, idx: number) => string;
  /** 提取便于索引检索的二级分类列 */
  getTag: (item: Record<string, unknown>) => string;
  /** 提取状态列 */
  getStatus: (item: Record<string, unknown>) => string;
  /** 提取排序时间戳 */
  getTimestamp: (item: Record<string, unknown>) => string;
}

const str = (v: unknown, fallback = ''): string =>
  v === null || v === undefined ? fallback : String(v);

/**
 * 静态编译期白名单表映射（绝不接受外部动态表名拼接，彻底杜绝 SQL 标识符注入）
 */
export const ENTITY_TABLE_SPECS: readonly EntityTableSpec[] = [
  // === 主业务与配置域 (Business Domain) ===
  {
    key: 'users',
    tableName: 'aibase_users',
    domain: 'business',
    getId: (r, i) => str(r.id, `user_${i}`),
    getTag: (r) => str(r.email),
    getStatus: (r) => str(r.status, 'active'),
    getTimestamp: (r) => str(r.createdAt),
  },
  {
    key: 'businessLines',
    tableName: 'aibase_business_lines',
    domain: 'business',
    getId: (r, i) => str(r.id, `biz_${i}`),
    getTag: (r) => str(r.appCode || r.name),
    getStatus: (r) => str(r.status, 'active'),
    getTimestamp: (r) => str(r.updatedAt || r.createdAt),
  },
  {
    key: 'simpleApps',
    tableName: 'aibase_simple_apps',
    domain: 'business',
    getId: (r, i) => str(r.id, `sapp_${i}`),
    getTag: (r) => str(r.name),
    getStatus: (r) => str(r.status, 'active'),
    getTimestamp: (r) => str(r.updatedAt || r.createTime),
  },
  {
    key: 'workflowApps',
    tableName: 'aibase_workflow_apps',
    domain: 'business',
    getId: (r, i) => str(r.id, `wapp_${i}`),
    getTag: (r) => str(r.name),
    getStatus: (r) => str(r.status, 'active'),
    getTimestamp: (r) => str(r.updatedAt || r.createTime),
  },
  {
    key: 'pipelineApps',
    tableName: 'aibase_pipeline_apps',
    domain: 'business',
    getId: (r, i) => str(r.id, `papp_${i}`),
    getTag: (r) => str(r.name),
    getStatus: (r) => str(r.status, 'active'),
    getTimestamp: (r) => str(r.updatedAt || r.createTime),
  },
  {
    key: 'chatApps',
    tableName: 'aibase_chat_apps',
    domain: 'business',
    getId: (r, i) => str(r.id, `capp_${i}`),
    getTag: (r) => str(r.name),
    getStatus: (r) => str(r.status, 'active'),
    getTimestamp: (r) => str(r.updatedAt || r.createTime),
  },
  {
    key: 'capabilities',
    tableName: 'aibase_capabilities',
    domain: 'business',
    getId: (r, i) => str(r.id, `cap_${i}`),
    getTag: (r) => str(r.category),
    getStatus: (r) => str(r.status, 'active'),
    getTimestamp: (r) => str(r.updatedAt),
  },
  {
    key: 'presets',
    tableName: 'aibase_presets',
    domain: 'business',
    getId: (r, i) => str(r.id, `preset_${i}`),
    getTag: (r) => str(r.category),
    getStatus: () => 'active',
    getTimestamp: (r) => str(r.updatedAt),
  },
  {
    key: 'guardrailRules',
    tableName: 'aibase_guardrail_rules',
    domain: 'business',
    getId: (r, i) => str(r.id, `rule_${i}`),
    getTag: (r) => str(r.scope),
    getStatus: (r) => (r.enabled ? 'enabled' : 'disabled'),
    getTimestamp: (r) => str(r.updatedAt),
  },
  {
    key: 'models',
    tableName: 'aibase_models',
    domain: 'business',
    getId: (r, i) => str(r.id || r.modelId, `model_${i}`),
    getTag: (r) => str(r.provider),
    getStatus: (r) => (r.enabled ? 'enabled' : 'disabled'),
    getTimestamp: () => '',
  },
  {
    key: 'channels',
    tableName: 'aibase_channels',
    domain: 'business',
    getId: (r, i) => str(r.id, `ch_${i}`),
    getTag: (r) => str(r.provider),
    getStatus: (r) => (r.enabled ? 'enabled' : 'disabled'),
    getTimestamp: () => '',
  },
  {
    key: 'computeNodes',
    tableName: 'aibase_compute_nodes',
    domain: 'business',
    getId: (r, i) => str(r.id, `node_${i}`),
    getTag: (r) => str(r.host),
    getStatus: (r) => str(r.status, 'unverified'),
    getTimestamp: (r) => str(r.lastCheckedAt),
  },
  {
    key: 'deployments',
    tableName: 'aibase_model_deployments',
    domain: 'business',
    getId: (r, i) => str(r.id, `dep_${i}`),
    getTag: (r) => str(r.engine),
    getStatus: (r) => str(r.status, 'stopped'),
    getTimestamp: (r) => str(r.updatedAt || r.createdAt),
  },
  {
    key: 'trainingJobs',
    tableName: 'aibase_training_jobs',
    domain: 'business',
    getId: (r, i) => str(r.id, `train_${i}`),
    getTag: (r) => str(r.method),
    getStatus: (r) => str(r.status, 'queued'),
    getTimestamp: (r) => str(r.startedAt),
  },
  {
    key: 'evaluations',
    tableName: 'aibase_evaluation_jobs',
    domain: 'business',
    getId: (r, i) => str(r.id, `eval_${i}`),
    getTag: (r) => str(r.modelId),
    getStatus: (r) => str(r.status, 'running'),
    getTimestamp: (r) => str(r.createdAt),
  },
  {
    key: 'evaluators',
    tableName: 'aibase_evaluators',
    domain: 'business',
    getId: (r, i) => str(r.id, `evtr_${i}`),
    getTag: (r) => str(r.modality, 'text'),
    getStatus: (r) => str(r.type, 'hybrid'),
    getTimestamp: (r) => str(r.updatedAt),
  },
  {
    key: 'knowledgeBases',
    tableName: 'aibase_knowledge_bases',
    domain: 'business',
    getId: (r, i) => str(r.id, `kb_${i}`),
    getTag: (r) => str(r.embeddingModel),
    getStatus: (r) => str(r.status, 'ready'),
    getTimestamp: (r) => str(r.updatedAt),
  },
  {
    key: 'datasets',
    tableName: 'aibase_datasets',
    domain: 'business',
    getId: (r, i) => str(r.id, `ds_${i}`),
    getTag: (r) => str(r.type),
    getStatus: () => 'ready',
    getTimestamp: (r) => str(r.updatedAt),
  },
  {
    key: 'notifications',
    tableName: 'aibase_notifications',
    domain: 'business',
    getId: (r, i) => str(r.id, `notif_${i}`),
    getTag: (r) => str(r.type),
    getStatus: (r) => (r.enabled ? 'enabled' : 'disabled'),
    getTimestamp: () => '',
  },
  {
    key: 'alertRules',
    tableName: 'aibase_alert_rules',
    domain: 'business',
    getId: (r, i) => str(r.id, `alert_${i}`),
    getTag: (r) => str(r.channelId),
    getStatus: (r) => (r.enabled ? 'enabled' : 'disabled'),
    getTimestamp: () => '',
  },

  // === 高频审计与任务日志域 (Log Domain，可独立拆库) ===
  {
    key: 'tasks',
    tableName: 'aibase_tasks',
    domain: 'log',
    getId: (r, i) => str(r.id, `task_${i}`),
    getTag: (r) => str(r.appId || r.businessLine),
    getStatus: (r) => str(r.status, 'success'),
    getTimestamp: (r) => str(r.createTime),
  },
  {
    key: 'workflowExecutions',
    tableName: 'aibase_workflow_executions',
    domain: 'log',
    getId: (r, i) => str(r.id, `wfexec_${i}`),
    getTag: (r) => str(r.appId),
    getStatus: (r) => str(r.status, 'success'),
    getTimestamp: (r) => str(r.startedAt),
  },
  {
    key: 'guardrailLogs',
    tableName: 'aibase_guardrail_audit_logs',
    domain: 'log',
    getId: (r, i) => str(r.id, `gaudit_${i}`),
    getTag: (r) => str(r.ruleId),
    getStatus: (r) => str(r.action),
    getTimestamp: (r) => str(r.timestamp || r.createdAt),
  },
  {
    key: 'alertLogs',
    tableName: 'aibase_alert_dispatch_logs',
    domain: 'log',
    getId: (r, i) => str(r.id, `alog_${i}`),
    getTag: (r) => str(r.channelName || r.errorCode),
    getStatus: (r) => str(r.status),
    getTimestamp: (r) => str(r.sentAt || r.createdAt),
  },
] as const;

export function getSpecsForDomain(domain: 'business' | 'log'): EntityTableSpec[] {
  return ENTITY_TABLE_SPECS.filter((s) => s.domain === domain);
}

export function sanitizeIdentifier(raw: string | undefined, fallback: string): string {
  const trimmed = (raw || '').trim();
  if (/^[a-zA-Z0-9_-]{1,64}$/.test(trimmed)) return trimmed;
  return fallback;
}

export function maskConnectionUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.password) {
      parsed.password = '••••••';
    }
    return parsed.toString();
  } catch {
    return trimmed.replace(/:([^:@/]+)@/, ':••••••@');
  }
}

/**
 * 校验外部数据库 / 向量库 / Redis 连接地址安全性：
 * - 校验协议白名单；
 * - 屏蔽云元数据保留地址 (169.254.169.254 / metadata.google.internal)，防止云主机元数据泄露。
 */
export function validateStorageTargetUrl(
  rawUrl: string,
  allowedProtocols: string[]
): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, error: '连接地址不能为空' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: '连接地址格式无效，请检查协议与主机格式' };
  }
  if (!allowedProtocols.includes(parsed.protocol)) {
    return { ok: false, error: `不支持的协议 ${parsed.protocol}，允许：${allowedProtocols.join(', ')}` };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host.startsWith('169.254.') ||
    host === '0.0.0.0'
  ) {
    return { ok: false, error: '目标主机属于受限云元数据或非法通配地址，已拒绝连接' };
  }
  return { ok: true, url: parsed };
}

function parseBizDbType(raw: string | undefined): BizDbType {
  const v = (raw || '').trim().toLowerCase();
  if (v === 'postgres' || v === 'postgresql' || v === 'pg') return 'postgres';
  if (v === 'mysql' || v === 'mariadb') return 'mysql';
  if (v === 'mongodb' || v === 'mongo') return 'mongodb';
  return 'sqlite';
}

function parseLogDbType(raw: string | undefined): LogDbType {
  const v = (raw || '').trim().toLowerCase();
  if (!v || v === 'follow_biz' || v === 'follow') return 'follow_biz';
  return parseBizDbType(v);
}

function parseVectorDbType(raw: string | undefined): VectorDbType {
  const v = (raw || '').trim().toLowerCase();
  if (v === 'pgvector' || v === 'pg') return 'pgvector';
  if (v === 'qdrant') return 'qdrant';
  if (v === 'milvus') return 'milvus';
  return 'local';
}

function parseCacheType(raw: string | undefined): CacheType {
  const v = (raw || '').trim().toLowerCase();
  if (v === 'redis') return 'redis';
  return 'local';
}

function parseDeployMode(raw: string | undefined, fallback: StorageDeployMode): StorageDeployMode {
  const v = (raw || '').trim().toLowerCase();
  if (v === 'external' || v === 'remote') return 'external';
  if (v === 'local' || v === 'bundled') return 'local';
  return fallback;
}

function parseBool(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw === '') return fallback;
  return !['0', 'false', 'no', 'off'].includes(raw.trim().toLowerCase());
}

function inferDbNameFromUrl(url: string, fallback: string): string {
  try {
    const parsed = new URL(url);
    const name = parsed.pathname.replace(/^\/+/, '').split('/')[0];
    return sanitizeIdentifier(name, fallback);
  } catch {
    return fallback;
  }
}

export function resolveStorageConfigFromEnv(
  dataDir: string,
  env: Record<string, string | undefined> = process.env
): StorageConfig {
  const bizType = parseBizDbType(env.AIBASE_BIZ_DB_TYPE);
  const bizUrl = (env.AIBASE_BIZ_DB_URL || '').trim();
  const bizMode = parseDeployMode(
    env.AIBASE_BIZ_DB_MODE,
    bizType === 'sqlite' ? 'local' : bizUrl.includes('127.0.0.1') || bizUrl.includes('localhost') || !bizUrl ? 'local' : 'external'
  );
  const bizSqlitePath = path.resolve(
    dataDir,
    (env.AIBASE_BIZ_SQLITE_FILE || 'aibase.sqlite').trim()
  );

  const logType = parseLogDbType(env.AIBASE_LOG_DB_TYPE);
  const logUrl = (env.AIBASE_LOG_DB_URL || '').trim();
  const sharedWithBusiness = logType === 'follow_biz' || (logType === bizType && !logUrl);
  const effectiveLogType: BizDbType = sharedWithBusiness ? bizType : (logType as BizDbType);
  const logMode = sharedWithBusiness
    ? bizMode
    : parseDeployMode(env.AIBASE_LOG_DB_MODE, effectiveLogType === 'sqlite' ? 'local' : 'external');
  const logSqlitePath = path.resolve(
    dataDir,
    (env.AIBASE_LOG_SQLITE_FILE || 'aibase-logs.sqlite').trim()
  );

  const vectorType = parseVectorDbType(env.AIBASE_VECTOR_DB_TYPE);
  const vectorUrl =
    (env.AIBASE_VECTOR_DB_URL || '').trim() ||
    (vectorType === 'pgvector' && bizType === 'postgres' ? bizUrl : '');
  const vectorMode = parseDeployMode(
    env.AIBASE_VECTOR_DB_MODE,
    vectorType === 'local' ? 'local' : 'external'
  );
  const vectorApiKey = (env.AIBASE_VECTOR_DB_API_KEY || '').trim();
  const vectorDimRaw = Number(env.AIBASE_VECTOR_DIM || 256);
  const vectorDim = Number.isFinite(vectorDimRaw) && vectorDimRaw >= 32 && vectorDimRaw <= 4096
    ? Math.floor(vectorDimRaw)
    : 256;

  const cacheType = parseCacheType(env.AIBASE_CACHE_TYPE);
  const redisUrl = (env.AIBASE_REDIS_URL || '').trim();
  const cacheMode = parseDeployMode(
    env.AIBASE_CACHE_MODE,
    cacheType === 'local' ? 'local' : 'external'
  );

  return {
    autoMigrate: parseBool(env.AIBASE_DB_AUTO_MIGRATE, true),
    dataDir,
    business: {
      type: bizType,
      mode: bizMode,
      url: bizUrl,
      maskedUrl: bizType === 'sqlite' ? bizSqlitePath : maskConnectionUrl(bizUrl),
      sqlitePath: bizSqlitePath,
      ssl: parseBool(env.AIBASE_BIZ_DB_SSL, false),
      databaseName: sanitizeIdentifier(env.AIBASE_BIZ_DB_NAME, inferDbNameFromUrl(bizUrl, 'aibase')),
    },
    logs: {
      type: logType,
      effectiveType: effectiveLogType,
      mode: logMode,
      url: sharedWithBusiness ? bizUrl : logUrl,
      maskedUrl:
        effectiveLogType === 'sqlite'
          ? sharedWithBusiness
            ? bizSqlitePath
            : logSqlitePath
          : maskConnectionUrl(sharedWithBusiness ? bizUrl : logUrl),
      sqlitePath: sharedWithBusiness ? bizSqlitePath : logSqlitePath,
      ssl: parseBool(env.AIBASE_LOG_DB_SSL, parseBool(env.AIBASE_BIZ_DB_SSL, false)),
      databaseName: sanitizeIdentifier(
        env.AIBASE_LOG_DB_NAME,
        inferDbNameFromUrl(sharedWithBusiness ? bizUrl : logUrl, 'aibase_logs')
      ),
      sharedWithBusiness,
    },
    vector: {
      type: vectorType,
      mode: vectorMode,
      url: vectorUrl,
      maskedUrl:
        vectorType === 'local'
          ? path.resolve(dataDir, 'aibase-vectors.sqlite')
          : maskConnectionUrl(vectorUrl),
      apiKey: vectorApiKey,
      hasApiKey: Boolean(vectorApiKey),
      collectionName: sanitizeIdentifier(env.AIBASE_VECTOR_COLLECTION, 'aibase_kb_chunks'),
      dimension: vectorDim,
      sqlitePath: path.resolve(dataDir, 'aibase-vectors.sqlite'),
      ssl: parseBool(env.AIBASE_VECTOR_DB_SSL, false),
    },
    cache: {
      type: cacheType,
      mode: cacheMode,
      url: redisUrl,
      maskedUrl: cacheType === 'local' ? path.resolve(dataDir, 'aibase-sessions.enc.json') : maskConnectionUrl(redisUrl),
      keyPrefix: sanitizeIdentifier(env.AIBASE_REDIS_PREFIX, 'aibase:'),
    },
  };
}

export function extractDomainCollections(
  db: PlatformDatabase,
  domain: 'business' | 'log'
): Array<{ spec: EntityTableSpec; rows: Array<Record<string, unknown>> }> {
  return getSpecsForDomain(domain).map((spec) => {
    const raw = (db as unknown as Record<string, unknown>)[spec.key];
    const rows = Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : [];
    return { spec, rows };
  });
}
