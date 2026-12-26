import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Database,
  HardDrive,
  Layers,
  PlugZap,
  RefreshCw,
  Server,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  fetchStorageTopology,
  testExternalStorage,
  type RuntimeMode,
  type StorageTopologyReportClient,
} from '../../services/dataAdapter';
import { GlassSelect } from '../obsidian/GlassSelect';

type BizEngine = 'sqlite' | 'postgres' | 'mysql' | 'mongodb';
type LogEngine = 'follow_biz' | BizEngine;
type VectorEngine = 'local' | 'pgvector' | 'qdrant' | 'milvus';
type CacheEngine = 'local' | 'redis';
type DeployTopology = 'local' | 'external';

const BIZ_ENGINE_LABELS: Record<BizEngine, string> = {
  sqlite: 'SQLite（内置轻量）',
  postgres: 'PostgreSQL 16',
  mysql: 'MySQL 8 / MariaDB',
  mongodb: 'MongoDB 7',
};

const VECTOR_ENGINE_LABELS: Record<VectorEngine, string> = {
  local: '本地内置向量索引',
  pgvector: 'PostgreSQL pgvector',
  qdrant: 'Qdrant 向量库',
  milvus: 'Milvus v2 向量库',
};

export function StorageArchitecturePanel({ runtimeMode }: { runtimeMode: RuntimeMode }) {
  const [report, setReport] = useState<StorageTopologyReportClient | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);

  // 多库组合配置生成器（支持按服务域分别选型 + 本地伴随部署 / 外部已有库）
  const [bizEngine, setBizEngine] = useState<BizEngine>('postgres');
  const [bizMode, setBizMode] = useState<DeployTopology>('local');
  const [bizExternalUrl, setBizExternalUrl] = useState('postgresql://aibase:password@your-rds-host:5432/aibase');

  const [logEngine, setLogEngine] = useState<LogEngine>('follow_biz');
  const [logExternalUrl, setLogExternalUrl] = useState('mongodb://aibase:password@your-log-mongo:27017/aibase_logs?authSource=admin');

  const [vectorEngine, setVectorEngine] = useState<VectorEngine>('qdrant');
  const [vectorMode, setVectorMode] = useState<DeployTopology>('local');
  const [vectorExternalUrl, setVectorExternalUrl] = useState('https://your-cluster.cloud.qdrant.io:6333');

  const [cacheEngine, setCacheEngine] = useState<CacheEngine>('redis');
  const [cacheMode, setCacheMode] = useState<DeployTopology>('local');
  const [cacheExternalUrl, setCacheExternalUrl] = useState('redis://:password@your-redis-host:6379/0');

  const [autoMigrate, setAutoMigrate] = useState(true);

  // 生产模式外部连通性探针状态
  const [testingDomain, setTestingDomain] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ domain: string; ok: boolean; text: string } | null>(null);

  const loadReport = async () => {
    if (runtimeMode !== 'production') return;
    setLoadingReport(true);
    try {
      const data = await fetchStorageTopology(runtimeMode);
      setReport(data);
    } finally {
      setLoadingReport(false);
    }
  };

  useEffect(() => {
    loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtimeMode]);

  const generatedPlan = useMemo(() => {
    const profiles = new Set<string>();
    const envLines: string[] = [
      `AIBASE_DB_AUTO_MIGRATE=${autoMigrate ? 'true' : 'false'}`,
      '',
      '# 1. 主业务数据库',
      `AIBASE_BIZ_DB_TYPE=${bizEngine}`,
      `AIBASE_BIZ_DB_MODE=${bizEngine === 'sqlite' ? 'local' : bizMode}`,
    ];

    if (bizEngine === 'postgres') {
      if (bizMode === 'local') {
        const usePgVec = vectorEngine === 'pgvector' && vectorMode === 'local';
        profiles.add(usePgVec ? 'pgvector' : 'postgres');
        const host = usePgVec ? 'pgvector' : 'postgres';
        envLines.push(`AIBASE_BIZ_DB_URL=postgresql://\${POSTGRES_USER}:\${POSTGRES_PASSWORD}@${host}:5432/\${POSTGRES_DB}`);
      } else {
        envLines.push(`AIBASE_BIZ_DB_URL=${bizExternalUrl}`);
        envLines.push('AIBASE_BIZ_DB_SSL=true');
      }
    } else if (bizEngine === 'mysql') {
      if (bizMode === 'local') {
        profiles.add('mysql');
        envLines.push('AIBASE_BIZ_DB_URL=mysql://${MYSQL_USER}:${MYSQL_PASSWORD}@mysql:3306/${MYSQL_DATABASE}');
      } else {
        envLines.push(`AIBASE_BIZ_DB_URL=${bizExternalUrl.replace(/^postgresql:\/\//, 'mysql://')}`);
        envLines.push('AIBASE_BIZ_DB_SSL=true');
      }
    } else if (bizEngine === 'mongodb') {
      if (bizMode === 'local') {
        profiles.add('mongo');
        envLines.push('AIBASE_BIZ_DB_URL=mongodb://${MONGO_INITDB_ROOT_USERNAME}:${MONGO_INITDB_ROOT_PASSWORD}@mongo:27017/aibase?authSource=admin');
      } else {
        envLines.push(`AIBASE_BIZ_DB_URL=${bizExternalUrl.replace(/^postgresql:\/\//, 'mongodb://')}`);
      }
    }

    envLines.push('', '# 2. 审计与任务日志库');
    envLines.push(`AIBASE_LOG_DB_TYPE=${logEngine}`);
    if (logEngine !== 'follow_biz' && logEngine !== 'sqlite') {
      envLines.push('AIBASE_LOG_DB_MODE=external');
      envLines.push(`AIBASE_LOG_DB_URL=${logExternalUrl}`);
    }

    envLines.push('', '# 3. 知识库向量检索库');
    envLines.push(`AIBASE_VECTOR_DB_TYPE=${vectorEngine}`);
    envLines.push(`AIBASE_VECTOR_DB_MODE=${vectorEngine === 'local' ? 'local' : vectorMode}`);
    if (vectorEngine === 'pgvector') {
      if (vectorMode === 'local') {
        profiles.add('pgvector');
        envLines.push('AIBASE_VECTOR_DB_URL=postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@pgvector:5432/${POSTGRES_DB}');
      } else {
        envLines.push(`AIBASE_VECTOR_DB_URL=${vectorExternalUrl}`);
      }
    } else if (vectorEngine === 'qdrant') {
      if (vectorMode === 'local') {
        profiles.add('qdrant');
        envLines.push('AIBASE_VECTOR_DB_URL=http://qdrant:6333');
      } else {
        envLines.push(`AIBASE_VECTOR_DB_URL=${vectorExternalUrl}`);
        envLines.push('AIBASE_VECTOR_DB_API_KEY=your_qdrant_api_key');
      }
    } else if (vectorEngine === 'milvus') {
      if (vectorMode === 'local') {
        profiles.add('milvus');
        envLines.push('AIBASE_VECTOR_DB_URL=http://milvus:19530');
      } else {
        envLines.push(`AIBASE_VECTOR_DB_URL=${vectorExternalUrl}`);
        envLines.push('AIBASE_VECTOR_DB_API_KEY=your_milvus_token');
      }
    }
    envLines.push('AIBASE_VECTOR_COLLECTION=aibase_kb_chunks');
    envLines.push('AIBASE_VECTOR_DIM=256');

    envLines.push('', '# 4. 会话与限流缓存');
    envLines.push(`AIBASE_CACHE_TYPE=${cacheEngine}`);
    envLines.push(`AIBASE_CACHE_MODE=${cacheEngine === 'local' ? 'local' : cacheMode}`);
    if (cacheEngine === 'redis') {
      if (cacheMode === 'local') {
        profiles.add('redis');
        envLines.push('AIBASE_REDIS_URL=redis://:${REDIS_PASSWORD}@redis:6379/0');
      } else {
        envLines.push(`AIBASE_REDIS_URL=${cacheExternalUrl}`);
      }
    }

    const profileFlags = Array.from(profiles)
      .map((p) => `--profile ${p}`)
      .join(' ');
    const composeCmd = profileFlags
      ? `docker compose --env-file .env.production ${profileFlags} up -d`
      : 'docker compose --env-file .env.production up -d';

    return {
      envText: envLines.join('\n'),
      composeCmd,
      profiles: Array.from(profiles),
    };
  }, [
    autoMigrate,
    bizEngine,
    bizMode,
    bizExternalUrl,
    logEngine,
    logExternalUrl,
    vectorEngine,
    vectorMode,
    vectorExternalUrl,
    cacheEngine,
    cacheMode,
    cacheExternalUrl,
  ]);

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`已复制${label}`);
    } catch {
      toast.error('剪贴板写入失败，请手动选中复制');
    }
  };

  const handleTestExternal = async (domain: 'business' | 'vector' | 'cache') => {
    setTestingDomain(domain);
    setTestResult(null);
    try {
      const payload =
        domain === 'business'
          ? { domain: 'business' as const, type: bizEngine, url: bizExternalUrl, ssl: bizMode === 'external' }
          : domain === 'vector'
          ? { domain: 'vector' as const, type: vectorEngine, url: vectorExternalUrl }
          : { domain: 'cache' as const, type: cacheEngine, url: cacheExternalUrl };
      const res = await testExternalStorage(runtimeMode, payload);
      setTestResult({
        domain,
        ok: res.ok,
        text: res.ok
          ? `连通成功 (${res.latencyMs}ms)${res.detail ? ` · ${res.detail}` : ''}`
          : res.error || '连接失败',
      });
    } finally {
      setTestingDomain(null);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Layers size={16} className="text-blue-600" />
          <h3 className="text-sm font-semibold text-slate-900">
            生产多引擎数据库与向量存储架构
          </h3>
        </div>
        {runtimeMode === 'production' && (
          <button
            type="button"
            disabled={loadingReport}
            onClick={loadReport}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={12} className={loadingReport ? 'animate-spin' : ''} /> 刷新连接状态
          </button>
        )}
      </div>

      {/* 生产态实时运行拓扑卡片 */}
      {runtimeMode === 'production' && report && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[
              {
                title: '主业务数据库',
                icon: <Database size={14} className="text-blue-600" />,
                engine: report.business.type.toUpperCase(),
                mode: report.business.mode === 'external' ? '外部独立库' : '本地伴随部署',
                endpoint: report.business.endpoint,
                ok: report.business.health.ok,
                detail: report.business.health.ok
                  ? `${report.business.health.version || '已连接'} · ${report.business.health.latencyMs}ms · ${Object.keys(report.business.tables).length} 张业务表`
                  : report.business.health.error,
              },
              {
                title: '审计与任务日志库',
                icon: <HardDrive size={14} className="text-indigo-600" />,
                engine: report.logs.sharedWithBusiness
                  ? `${report.logs.type.toUpperCase()} (同主库)`
                  : report.logs.type.toUpperCase(),
                mode: report.logs.mode === 'external' ? '外部独立库' : '本地伴随部署',
                endpoint: report.logs.endpoint,
                ok: report.logs.health.ok,
                detail: report.logs.health.ok
                  ? `${Object.keys(report.logs.tables).length} 张日志表 · ${report.logs.health.latencyMs}ms`
                  : report.logs.health.error,
              },
              {
                title: '知识库向量引擎',
                icon: <Server size={14} className="text-emerald-600" />,
                engine: report.vector.type.toUpperCase(),
                mode: report.vector.mode === 'external' ? '外部向量集群' : '本地伴随部署',
                endpoint: report.vector.endpoint,
                ok: report.vector.health.ok,
                detail: report.vector.health.ok
                  ? `集合 ${report.vector.collectionName} · dim=${report.vector.dimension} · 已索引 ${report.vector.vectorCount} 分片`
                  : report.vector.health.error,
              },
              {
                title: '会话与限流缓存',
                icon: <ShieldCheck size={14} className="text-amber-600" />,
                engine: report.cache.type.toUpperCase(),
                mode: report.cache.mode === 'external' ? '外部 Redis' : '本地加密存储',
                endpoint: report.cache.endpoint,
                ok: report.cache.health.ok,
                detail: report.cache.health.ok ? report.cache.health.detail : report.cache.health.error,
              },
            ].map((card) => (
              <div key={card.title} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    {card.icon}
                    {card.title}
                  </div>
                  <span
                    className={`text-[11px] font-medium px-2 py-0.5 rounded inline-flex items-center gap-1 ${
                      card.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {card.ok ? <CheckCircle2 size={11} /> : <XCircle size={11} />}
                    {card.engine} · {card.mode}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 font-mono truncate" title={card.endpoint}>
                  {card.endpoint}
                </div>
                <div className="text-[11px] text-slate-600">{card.detail}</div>
              </div>
            ))}
          </div>
          <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-3 font-mono">
            <span>Schema 迁移版本：{report.schemaVersion}</span>
            <span>自动建表：{report.autoMigrate ? '已开启' : 'DBA 手工模式'}</span>
          </div>
        </div>
      )}

      {/* 交互式多服务存储选型与部署脚本生成器 */}
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* 1. 主业务数据库 */}
          <div className="rounded-lg border border-slate-200 p-4 space-y-2.5">
            <div className="text-xs font-semibold text-slate-900">1. 主业务与配置库（19 张实体表）</div>
            <div className="grid grid-cols-2 gap-2">
              <GlassSelect
                aria-label="主业务数据库引擎"
                value={bizEngine}
                onChange={(e) => setBizEngine(e.target.value as BizEngine)}
                className="h-8 px-2.5 text-xs border border-slate-200 rounded-md bg-white text-slate-800"
              >
                {(Object.keys(BIZ_ENGINE_LABELS) as BizEngine[]).map((k) => (
                  <option key={k} value={k}>
                    {BIZ_ENGINE_LABELS[k]}
                  </option>
                ))}
              </GlassSelect>
              <GlassSelect
                aria-label="主业务数据库部署方式"
                disabled={bizEngine === 'sqlite'}
                value={bizEngine === 'sqlite' ? 'local' : bizMode}
                onChange={(e) => setBizMode(e.target.value as DeployTopology)}
                className="h-8 px-2.5 text-xs border border-slate-200 rounded-md bg-white text-slate-800 disabled:bg-slate-50"
              >
                <option value="local">跟随本地 Compose 部署</option>
                <option value="external">连接外部已有数据库</option>
              </GlassSelect>
            </div>
            {bizEngine !== 'sqlite' && bizMode === 'external' && (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={bizExternalUrl}
                  onChange={(e) => setBizExternalUrl(e.target.value)}
                  placeholder="postgresql://user:pass@host:5432/aibase"
                  className="flex-1 h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md"
                />
                {runtimeMode === 'production' && (
                  <button
                    type="button"
                    disabled={testingDomain === 'business'}
                    onClick={() => handleTestExternal('business')}
                    className="px-2.5 h-8 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <PlugZap size={12} /> 测连通
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 2. 审计与任务日志库 */}
          <div className="rounded-lg border border-slate-200 p-4 space-y-2.5">
            <div className="text-xs font-semibold text-slate-900">2. 审计与任务日志库（4 张高频表）</div>
            <GlassSelect
              aria-label="日志库引擎"
              value={logEngine}
              onChange={(e) => setLogEngine(e.target.value as LogEngine)}
              className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded-md bg-white text-slate-800"
            >
              <option value="follow_biz">跟随主业务库（默认同库分表）</option>
              <option value="postgres">独立拆库：PostgreSQL</option>
              <option value="mysql">独立拆库：MySQL 8</option>
              <option value="mongodb">独立拆库：MongoDB 7</option>
              <option value="sqlite">独立拆库：本地 SQLite 文件</option>
            </GlassSelect>
            {logEngine !== 'follow_biz' && logEngine !== 'sqlite' && (
              <input
                type="text"
                value={logExternalUrl}
                onChange={(e) => setLogExternalUrl(e.target.value)}
                placeholder="独立日志库连接串"
                className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md"
              />
            )}
          </div>

          {/* 3. 向量检索库 */}
          <div className="rounded-lg border border-slate-200 p-4 space-y-2.5">
            <div className="text-xs font-semibold text-slate-900">3. 知识库向量检索库（RAG Embedding）</div>
            <div className="grid grid-cols-2 gap-2">
              <GlassSelect
                aria-label="向量数据库引擎"
                value={vectorEngine}
                onChange={(e) => setVectorEngine(e.target.value as VectorEngine)}
                className="h-8 px-2.5 text-xs border border-slate-200 rounded-md bg-white text-slate-800"
              >
                {(Object.keys(VECTOR_ENGINE_LABELS) as VectorEngine[]).map((k) => (
                  <option key={k} value={k}>
                    {VECTOR_ENGINE_LABELS[k]}
                  </option>
                ))}
              </GlassSelect>
              <GlassSelect
                aria-label="向量数据库部署方式"
                disabled={vectorEngine === 'local'}
                value={vectorEngine === 'local' ? 'local' : vectorMode}
                onChange={(e) => setVectorMode(e.target.value as DeployTopology)}
                className="h-8 px-2.5 text-xs border border-slate-200 rounded-md bg-white text-slate-800 disabled:bg-slate-50"
              >
                <option value="local">跟随本地 Compose 部署</option>
                <option value="external">连接外部云/独立集群</option>
              </GlassSelect>
            </div>
            {vectorEngine !== 'local' && vectorMode === 'external' && (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={vectorExternalUrl}
                  onChange={(e) => setVectorExternalUrl(e.target.value)}
                  placeholder="https://your-qdrant-or-milvus-endpoint"
                  className="flex-1 h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md"
                />
                {runtimeMode === 'production' && (
                  <button
                    type="button"
                    disabled={testingDomain === 'vector'}
                    onClick={() => handleTestExternal('vector')}
                    className="px-2.5 h-8 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <PlugZap size={12} /> 测连通
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 4. 缓存与建表策略 */}
          <div className="rounded-lg border border-slate-200 p-4 space-y-2.5">
            <div className="text-xs font-semibold text-slate-900">4. 会话缓存与自动建表策略</div>
            <div className="grid grid-cols-2 gap-2">
              <GlassSelect
                aria-label="缓存引擎"
                value={cacheEngine}
                onChange={(e) => setCacheEngine(e.target.value as CacheEngine)}
                className="h-8 px-2.5 text-xs border border-slate-200 rounded-md bg-white text-slate-800"
              >
                <option value="local">本地加密会话（单机）</option>
                <option value="redis">Redis 7（多副本集群）</option>
              </GlassSelect>
              <GlassSelect
                aria-label="Redis部署方式"
                disabled={cacheEngine === 'local'}
                value={cacheEngine === 'local' ? 'local' : cacheMode}
                onChange={(e) => setCacheMode(e.target.value as DeployTopology)}
                className="h-8 px-2.5 text-xs border border-slate-200 rounded-md bg-white text-slate-800 disabled:bg-slate-50"
              >
                <option value="local">跟随本地 Compose 部署</option>
                <option value="external">连接外部云 Redis</option>
              </GlassSelect>
            </div>
            {cacheEngine === 'redis' && cacheMode === 'external' && (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={cacheExternalUrl}
                  onChange={(e) => setCacheExternalUrl(e.target.value)}
                  placeholder="redis://:password@host:6379/0"
                  className="flex-1 h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md"
                />
                {runtimeMode === 'production' && (
                  <button
                    type="button"
                    disabled={testingDomain === 'cache'}
                    onClick={() => handleTestExternal('cache')}
                    className="px-2.5 h-8 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <PlugZap size={12} /> 测连通
                  </button>
                )}
              </div>
            )}
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={autoMigrate}
                onChange={(e) => setAutoMigrate(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              启动时自动幂等建表与索引迁移（关闭则使用 deploy/sql/*.sql 由 DBA 预建）
            </label>
          </div>
        </div>

        {testResult && (
          <div
            className={`text-xs px-3 py-2 rounded-lg border ${
              testResult.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {testResult.text}
          </div>
        )}

        {/* 自动生成的生产启动命令与 .env.production 片段 */}
        <div className="rounded-lg border border-slate-200 bg-slate-900 text-slate-100 overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-800/90 border-b border-slate-700 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-200">
              服务器一键启动命令（自动匹配所选本地/外部组合）
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopy(generatedPlan.composeCmd, '启动命令')}
                className="px-2.5 py-1 text-[11px] font-medium bg-blue-600 hover:bg-blue-500 text-white rounded inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy size={11} /> 复制启动命令
              </button>
              <button
                type="button"
                onClick={() => handleCopy(generatedPlan.envText, '.env.production 配置片段')}
                className="px-2.5 py-1 text-[11px] font-medium bg-slate-700 hover:bg-slate-600 text-slate-100 rounded inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy size={11} /> 复制环境变量片段
              </button>
            </div>
          </div>
          <div className="p-4 space-y-3">
            <pre className="text-xs font-mono text-emerald-300 overflow-x-auto whitespace-pre-wrap">
              {generatedPlan.composeCmd}
            </pre>
            <pre className="text-[11px] font-mono text-slate-300 bg-slate-950/70 rounded-md p-3 overflow-x-auto max-h-56">
              {generatedPlan.envText}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
